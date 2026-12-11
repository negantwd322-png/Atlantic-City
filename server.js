/*
 * Bloque principal del servidor:
 * capa de aplicación REST, autenticación por token de sesión y persistencia
 * automática sobre data/db.json.
 */

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const {
  validarCliente,
  validarMembresia,
  validarUsuario,
  esPasswordValido,
  estadoMembresia
} = require("./validaciones");

const app = express();
const PORT = process.env.PORT || 3001;
const DB_PATH = path.join(__dirname, "data", "db.json");
const ENTIDADES = ["usuarios", "clientes", "visitas", "membresias", "promociones", "cliente_promocion"];

/* Carga centralizada: valida las seis entidades y conserva una copia de respaldo
   si el archivo principal estuviera corrupto o incompleto. */
function cargarDb() {
  try {
    const contenido = fs.readFileSync(DB_PATH, "utf8");
    const datos = JSON.parse(contenido);
    ENTIDADES.forEach((entidad) => {
      if (!Array.isArray(datos[entidad])) datos[entidad] = [];
    });
    return datos;
  } catch (error) {
    const respaldo = `${DB_PATH}.backup.json`;
    if (fs.existsSync(respaldo)) {
      const datos = JSON.parse(fs.readFileSync(respaldo, "utf8"));
      ENTIDADES.forEach((entidad) => {
        if (!Array.isArray(datos[entidad])) datos[entidad] = [];
      });
      console.error("data/db.json no pudo cargarse; se restauró el respaldo seguro.");
      return datos;
    }
    throw new Error(`No fue posible cargar data/db.json: ${error.message}`);
  }
}

let db = cargarDb();
const sesiones = new Map();

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

/* Persistencia: escritura segura sobre el único almacén del modelo relacional. */
function guardarDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      fs.copyFileSync(DB_PATH, `${DB_PATH}.backup.json`);
    }
    const temporal = `${DB_PATH}.tmp`;
    fs.writeFileSync(temporal, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(temporal, DB_PATH);
  } catch (error) {
    console.error("Error al persistir data/db.json:", error.message);
    throw error;
  }
}

function siguienteId(entidad) {
  return db[entidad].reduce((maximo, item) => Math.max(maximo, Number(item.id) || 0), 0) + 1;
}

function enviarErrores(res, errores) {
  return res.status(400).json({ errores });
}

/* Sesión: valida el token Bearer y adjunta el usuario autenticado. */
function requiereSesion(req, res, next) {
  const encabezado = req.headers.authorization || "";
  const token = encabezado.startsWith("Bearer ") ? encabezado.slice(7) : "";
  const usuarioId = sesiones.get(token);
  const usuario = usuarioId ? db.usuarios.find((item) => item.id === usuarioId) : null;
  if (!usuario || !usuario.activo) {
    return res.status(401).json({ error: "Sesión no válida. Inicie sesión nuevamente." });
  }
  req.usuario = usuario;
  next();
}

function requiereRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.usuario.rol)) {
      return res.status(403).json({ error: "No tiene permisos para realizar esta acción." });
    }
    next();
  };
}

function clienteExiste(id) {
  return db.clientes.some((cliente) => cliente.id === Number(id));
}

/* Vincula cada cuenta registrada con su ficha de socio en la entidad clientes.
   Las cuentas base conservan su acceso y reciben un DNI técnico de gestión. */
function asegurarClienteUsuario(usuario) {
  let cliente = db.clientes.find((item) =>
    item.usuario_id === usuario.id ||
    (item.correo && usuario.correo && item.correo.toLowerCase() === usuario.correo.toLowerCase())
  );
  if (!cliente) {
    let dni = String(70000000 + usuario.id);
    while (db.clientes.some((item) => item.dni === dni)) dni = String(Number(dni) + 1).padStart(8, "0");
    cliente = {
      id: siguienteId("clientes"),
      usuario_id: usuario.id,
      dni,
      nombres: usuario.nombres || String(usuario.nombre_completo || "").trim().split(/\s+/)[0] || "Usuario",
      apellidos: usuario.apellidos || String(usuario.nombre_completo || "").trim().split(/\s+/).slice(1).join(" ") || "",
      telefono: usuario.telefono || "",
      correo: usuario.correo || "",
      creado_en: usuario.creado_en || new Date().toISOString()
    };
    db.clientes.push(cliente);
  } else {
    cliente.usuario_id = usuario.id;
    cliente.nombres = usuario.nombres || cliente.nombres;
    cliente.apellidos = usuario.apellidos || cliente.apellidos;
    cliente.correo = usuario.correo || cliente.correo;
    cliente.fecha_nacimiento = usuario.fecha_nacimiento || cliente.fecha_nacimiento || "";
    if (!cliente.dni) cliente.dni = String(70000000 + usuario.id).padStart(8, "0");
  }
  return cliente;
}

function sincronizarUsuariosClientes() {
  db.usuarios.forEach((usuario) => asegurarClienteUsuario(usuario));
}

sincronizarUsuariosClientes();
guardarDb();

/* Autenticación y cierre de sesión. */
app.post("/api/auth/login", (req, res) => {
  const correo = String(req.body.correo || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const usuario = db.usuarios.find((item) =>
    item.correo.toLowerCase() === correo && item.password === password
  );
  if (!usuario) return res.status(401).json({ error: "Correo o contraseña incorrectos." });
  if (!usuario.activo) return res.status(403).json({ error: "El usuario está inactivo." });

  const token = crypto.randomBytes(24).toString("hex");
  sesiones.set(token, usuario.id);
  res.json({
    token,
    usuario: {
      id: usuario.id,
      nombres: usuario.nombres,
      apellidos: usuario.apellidos,
      correo: usuario.correo,
      rol: usuario.rol,
      saldo: usuario.saldo,
      rango: usuario.rango
    }
  });
});

/* Registro público: crea únicamente usuarios con rol base Usuario. */
app.post("/api/auth/register", (req, res) => {
  const nombreCompleto = String(req.body.nombre_completo || "").trim();
  const correo = String(req.body.correo || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const confirmar = String(req.body.confirmar_password || "");
  const fechaNacimiento = String(req.body.fecha_nacimiento || "");

  if (nombreCompleto.length < 3) return res.status(400).json({ error: "Ingrese su nombre completo." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return res.status(400).json({ error: "El correo no es válido." });
  if (!esPasswordValido(password)) return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
  if (password !== confirmar) return res.status(400).json({ error: "Las contraseñas no coinciden." });
  if (!fechaNacimiento) return res.status(400).json({ error: "La fecha de nacimiento es obligatoria." });

  const nacimiento = new Date(`${fechaNacimiento}T00:00:00`);
  const hoy = new Date();
  let edad = hoy.getFullYear() - nacimiento.getFullYear();
  if (hoy.getMonth() < nacimiento.getMonth() ||
      (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() < nacimiento.getDate())) edad--;
  if (Number.isNaN(nacimiento.getTime()) || edad < 18) {
    return res.status(400).json({ error: "Debe tener al menos 18 años para registrarse." });
  }
  if (db.usuarios.some((item) => item.correo.toLowerCase() === correo)) {
    return res.status(409).json({ error: "Ya existe una cuenta con ese correo." });
  }

  const partes = nombreCompleto.split(/\s+/);
  const usuario = {
    id: siguienteId("usuarios"),
    nombres: partes.slice(0, Math.max(1, partes.length - 1)).join(" "),
    apellidos: partes.length > 1 ? partes[partes.length - 1] : "",
    nombre_completo: nombreCompleto,
    correo,
    password,
    fecha_nacimiento: fechaNacimiento,
    rol: "Usuario",
    activo: true,
    saldo: 500,
    rango: "Bronce",
    gasto_acumulado: 0,
    foto_perfil: null,
    movimientos: [{
      id: 1,
      fecha: new Date().toISOString(),
      tipo: "Recarga",
      detalle: "Saldo inicial de bienvenida",
      monto: 500,
      estado: "Completado"
    }]
  };
  db.usuarios.push(usuario);
  asegurarClienteUsuario(usuario);
  guardarDb();
  const token = crypto.randomBytes(24).toString("hex");
  sesiones.set(token, usuario.id);
  res.status(201).json({
    token,
    usuario: {
      id: usuario.id,
      nombres: usuario.nombres,
      apellidos: usuario.apellidos,
      nombre_completo: usuario.nombre_completo,
      correo: usuario.correo,
      rol: usuario.rol,
      saldo: usuario.saldo,
      rango: usuario.rango
    }
  });
});

app.post("/api/auth/logout", requiereSesion, (req, res) => {
  const token = (req.headers.authorization || "").slice(7);
  sesiones.delete(token);
  res.json({ mensaje: "Sesión cerrada." });
});

app.get("/api/auth/sesion", requiereSesion, (req, res) => {
  res.json({
    usuario: {
      id: req.usuario.id,
      nombres: req.usuario.nombres,
      apellidos: req.usuario.apellidos,
      correo: req.usuario.correo,
      nombre_completo: req.usuario.nombre_completo,
      rol: req.usuario.rol,
      saldo: req.usuario.saldo,
      rango: req.usuario.rango
    }
  });
});

/* Portal de usuario: escala de rangos según actividad/gasto acumulado. */
function rangoPorGasto(gasto) {
  const actividad = Number(gasto || 0);
  if (actividad >= 2000) return "Platino";
  if (actividad >= 1000) return "Oro";
  if (actividad >= 500) return "Plata";
  return "Bronce";
}

function siguienteRango(gasto) {
  const actividad = Number(gasto || 0);
  if (actividad < 500) return { nombre: "Plata", objetivo: 500 };
  if (actividad < 1000) return { nombre: "Oro", objetivo: 1000 };
  if (actividad < 2000) return { nombre: "Platino", objetivo: 2000 };
  return { nombre: "Máximo Platino", objetivo: actividad };
}

app.get("/api/portal/resumen", requiereSesion, requiereRoles("Usuario"), (req, res) => {
  const usuario = db.usuarios.find((item) => item.id === req.usuario.id);
  const cliente = asegurarClienteUsuario(usuario);
  const membresiaActiva = db.membresias
    .filter((item) => item.cliente_id === cliente.id)
    .map((item) => ({ ...item, estado: estadoMembresia(item) }))
    .find((item) => item.estado === "Activa");
  const promociones = db.cliente_promocion
    .filter((item) => item.cliente_id === cliente.id)
    .map((item) => db.promociones.find((promocion) => promocion.id === item.promocion_id))
    .filter(Boolean);
  const saldo = Number(usuario.saldo || 0);
  const gasto = Number(usuario.gasto_acumulado || 0);
  usuario.rango = rangoPorGasto(gasto);
  guardarDb();
  const siguiente = siguienteRango(gasto);
  res.json({
    usuario: {
      id: usuario.id,
      nombre_completo: usuario.nombre_completo || `${usuario.nombres} ${usuario.apellidos}`.trim(),
      correo: usuario.correo,
      rol: usuario.rol,
      rango: usuario.rango,
      saldo,
      gasto_acumulado: gasto,
      foto_perfil: usuario.foto_perfil || null
    },
    membresia: membresiaActiva || null,
    promociones,
    siguiente,
    movimientos: [...(usuario.movimientos || [])].sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
  });
});

app.post("/api/portal/movimiento", requiereSesion, requiereRoles("Usuario"), (req, res) => {
  const usuario = db.usuarios.find((item) => item.id === req.usuario.id);
  const tipo = String(req.body.tipo || "");
  const detalle = String(req.body.detalle || "").trim();
  const monto = Number(req.body.monto);
  if (!["Recarga", "Retiro"].includes(tipo)) return res.status(400).json({ error: "Tipo de movimiento no válido." });
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: "Ingrese un monto válido mayor a cero." });
  if (tipo === "Retiro" && monto > Number(usuario.saldo || 0)) {
    return res.status(400).json({ error: "Saldo insuficiente para realizar el retiro." });
  }
  usuario.saldo = Number(usuario.saldo || 0) + (tipo === "Recarga" ? monto : -monto);
  if (tipo === "Retiro") usuario.gasto_acumulado = Number(usuario.gasto_acumulado || 0) + monto;
  usuario.rango = rangoPorGasto(usuario.gasto_acumulado);
  const movimiento = {
    id: (usuario.movimientos || []).reduce((maximo, item) => Math.max(maximo, Number(item.id) || 0), 0) + 1,
    fecha: new Date().toISOString(),
    tipo,
    detalle: detalle || (tipo === "Recarga" ? "Recarga de saldo" : "Retiro de fondos"),
    monto: tipo === "Recarga" ? monto : -monto,
    estado: "Completado"
  };
  usuario.movimientos = [...(usuario.movimientos || []), movimiento];
  guardarDb();
  res.json({ saldo: usuario.saldo, rango: usuario.rango, movimiento });
});

/* Foto de perfil del Usuario, almacenada como Data URL dentro de db.json. */
app.put("/api/portal/foto", requiereSesion, requiereRoles("Usuario"), (req, res) => {
  const usuario = db.usuarios.find((item) => item.id === req.usuario.id);
  const foto = typeof req.body.foto_perfil === "string" ? req.body.foto_perfil : "";
  if (foto && !/^data:image\/(png|jpeg|webp);base64,/i.test(foto)) {
    return res.status(400).json({ error: "Formato de imagen no válido." });
  }
  if (foto.length > 1200000) {
    return res.status(400).json({ error: "La imagen es demasiado grande. Intente con otra de menor tamaño." });
  }
  usuario.foto_perfil = foto || null;
  guardarDb();
  res.json({ foto_perfil: usuario.foto_perfil });
});

app.post("/api/portal/apostar", requiereSesion, requiereRoles("Usuario"), (req, res) => {
  const usuario = db.usuarios.find((item) => item.id === req.usuario.id);
  const monto = Number(req.body.monto);
  const juego = String(req.body.juego || "").trim();
  const juegosValidos = ["Ruleta VIP", "Blackjack Express", "Tragamonedas Dorada"];
  if (!juegosValidos.includes(juego)) return res.status(400).json({ error: "Juego no válido." });
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: "Ingrese una apuesta válida mayor a cero." });
  if (monto > Number(usuario.saldo || 0)) return res.status(400).json({ error: "Saldo insuficiente para esta apuesta." });

  const gano = Math.random() < 0.42;
  const cambio = gano ? monto : -monto;
  usuario.saldo = Number(usuario.saldo || 0) + cambio;
  usuario.gasto_acumulado = Number(usuario.gasto_acumulado || 0) + monto;
  usuario.rango = rangoPorGasto(usuario.gasto_acumulado);
  const movimiento = {
    id: (usuario.movimientos || []).reduce((maximo, item) => Math.max(maximo, Number(item.id) || 0), 0) + 1,
    fecha: new Date().toISOString(),
    tipo: "Apuesta",
    detalle: `${juego}: ${gano ? "ganancia" : "partida perdida"}`,
    monto: cambio,
    estado: gano ? "Ganado" : "Perdido"
  };
  usuario.movimientos = [...(usuario.movimientos || []), movimiento];
  guardarDb();
  res.json({ saldo: usuario.saldo, rango: usuario.rango, movimiento, gano });
});

/* CRUD de clientes. El DNI es único en altas y cambios. */
app.get("/api/clientes", requiereSesion, (req, res) => {
  sincronizarUsuariosClientes();
  res.json(db.clientes);
});

app.post("/api/clientes", requiereSesion, (req, res) => {
  const errores = validarCliente(req.body);
  if (errores.length) return enviarErrores(res, errores);
  if (db.clientes.some((item) => item.dni === String(req.body.dni).trim())) {
    return res.status(409).json({ error: "Ya existe un cliente con ese DNI." });
  }
  const cliente = {
    id: siguienteId("clientes"),
    dni: String(req.body.dni).trim(),
    nombres: String(req.body.nombres).trim(),
    apellidos: String(req.body.apellidos).trim(),
    telefono: req.body.telefono ? String(req.body.telefono).trim() : "",
    correo: req.body.correo ? String(req.body.correo).trim() : "",
    creado_en: new Date().toISOString()
  };
  db.clientes.push(cliente);
  guardarDb();
  res.status(201).json(cliente);
});

app.put("/api/clientes/:id", requiereSesion, (req, res) => {
  const index = db.clientes.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Cliente no encontrado." });
  if (!String(req.body.nombres || "").trim() || !String(req.body.apellidos || "").trim()) {
    return res.status(400).json({ error: "Los nombres y apellidos son obligatorios." });
  }
  if (req.body.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(req.body.correo).trim())) {
    return res.status(400).json({ error: "El correo no tiene un formato válido." });
  }
  if (req.body.fecha_nacimiento) {
    const nacimiento = new Date(`${req.body.fecha_nacimiento}T00:00:00`);
    const hoy = new Date();
    let edad = hoy.getFullYear() - nacimiento.getFullYear();
    if (hoy.getMonth() < nacimiento.getMonth() ||
        (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() < nacimiento.getDate())) edad--;
    if (Number.isNaN(nacimiento.getTime()) || edad < 18) {
      return res.status(400).json({ error: "El socio debe tener al menos 18 años." });
    }
  }
  db.clientes[index] = {
    ...db.clientes[index],
    nombres: String(req.body.nombres).trim(),
    apellidos: String(req.body.apellidos).trim(),
    correo: req.body.correo ? String(req.body.correo).trim() : db.clientes[index].correo,
    fecha_nacimiento: req.body.fecha_nacimiento || db.clientes[index].fecha_nacimiento || ""
  };
  if (db.clientes[index].usuario_id) {
    const usuario = db.usuarios.find((item) => item.id === db.clientes[index].usuario_id);
    if (usuario) {
      usuario.nombres = db.clientes[index].nombres;
      usuario.apellidos = db.clientes[index].apellidos;
      usuario.correo = db.clientes[index].correo;
      usuario.fecha_nacimiento = db.clientes[index].fecha_nacimiento;
    }
  }
  guardarDb();
  res.json(db.clientes[index]);
});

app.delete("/api/clientes/:id", requiereSesion, (req, res) => {
  const cliente = db.clientes.find((item) => item.id === Number(req.params.id));
  if (!cliente) return res.status(404).json({ error: "Socio no encontrado." });
  if (cliente.usuario_id) {
    const usuario = db.usuarios.find((item) => item.id === cliente.usuario_id);
    if (usuario) {
      const cuentasBase = [
        "admin@atlanticcity.pe",
        "gerente@atlanticcity.pe",
        "atencion@atlanticcity.pe",
        "usuario@atlanticcity.pe"
      ];
      if (cuentasBase.includes(usuario.correo.toLowerCase())) {
        return res.status(409).json({ error: "Las cuentas base no pueden eliminarse desde Clientes." });
      }
      if (usuario.id === req.usuario.id) {
        return res.status(409).json({ error: "No puede eliminar su propia cuenta activa." });
      }
      db.usuarios = db.usuarios.filter((item) => item.id !== usuario.id);
    }
  }
  db.clientes = db.clientes.filter((item) => item.id !== Number(req.params.id));
  db.visitas = db.visitas.filter((item) => item.cliente_id !== Number(req.params.id));
  db.membresias = db.membresias.filter((item) => item.cliente_id !== Number(req.params.id));
  db.cliente_promocion = db.cliente_promocion.filter((item) => item.cliente_id !== Number(req.params.id));
  guardarDb();
  res.json({ mensaje: "Registro de socio eliminado." });
});

/* CRUD de visitas. */
app.get("/api/visitas", requiereSesion, (req, res) => res.json(db.visitas));

app.post("/api/visitas", requiereSesion, (req, res) => {
  const clienteId = Number(req.body.cliente_id);
  if (!clienteExiste(clienteId)) return res.status(400).json({ error: "Seleccione un cliente válido." });
  if (!String(req.body.observacion || "").trim()) {
    return res.status(400).json({ error: "La observación es obligatoria." });
  }
  const visita = {
    id: siguienteId("visitas"),
    cliente_id: clienteId,
    observacion: String(req.body.observacion).trim(),
    fecha_hora: new Date().toISOString()
  };
  db.visitas.push(visita);
  guardarDb();
  res.status(201).json(visita);
});

app.put("/api/visitas/:id", requiereSesion, (req, res) => {
  const index = db.visitas.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Visita no encontrada." });
  if (!clienteExiste(req.body.cliente_id)) return res.status(400).json({ error: "Cliente no válido." });
  if (!String(req.body.observacion || "").trim()) return res.status(400).json({ error: "La observación es obligatoria." });
  db.visitas[index] = {
    ...db.visitas[index],
    cliente_id: Number(req.body.cliente_id),
    observacion: String(req.body.observacion).trim()
  };
  guardarDb();
  res.json(db.visitas[index]);
});

app.delete("/api/visitas/:id", requiereSesion, (req, res) => {
  const index = db.visitas.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Visita no encontrada." });
  db.visitas.splice(index, 1);
  guardarDb();
  res.json({ mensaje: "Visita eliminada." });
});

/* CRUD de membresías con cálculo de estado al responder. */
app.get("/api/membresias", requiereSesion, (req, res) => {
  res.json(db.membresias.map((item) => ({ ...item, estado: estadoMembresia(item) })));
});

app.post("/api/membresias", requiereSesion, (req, res) => {
  if (!clienteExiste(req.body.cliente_id)) return res.status(400).json({ error: "Seleccione un cliente válido." });
  const errores = validarMembresia(req.body);
  if (errores.length) return enviarErrores(res, errores);
  const membresia = {
    id: siguienteId("membresias"),
    cliente_id: Number(req.body.cliente_id),
    tipo: req.body.tipo,
    fecha_inicio: req.body.fecha_inicio,
    fecha_fin: req.body.fecha_fin
  };
  db.membresias.push(membresia);
  guardarDb();
  res.status(201).json({ ...membresia, estado: estadoMembresia(membresia) });
});

app.put("/api/membresias/:id", requiereSesion, (req, res) => {
  const index = db.membresias.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Membresía no encontrada." });
  if (!clienteExiste(req.body.cliente_id)) return res.status(400).json({ error: "Seleccione un cliente válido." });
  const errores = validarMembresia(req.body);
  if (errores.length) return enviarErrores(res, errores);
  db.membresias[index] = {
    ...db.membresias[index],
    cliente_id: Number(req.body.cliente_id),
    tipo: req.body.tipo,
    fecha_inicio: req.body.fecha_inicio,
    fecha_fin: req.body.fecha_fin
  };
  guardarDb();
  res.json({ ...db.membresias[index], estado: estadoMembresia(db.membresias[index]) });
});

app.delete("/api/membresias/:id", requiereSesion, (req, res) => {
  const index = db.membresias.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Membresía no encontrada." });
  db.membresias.splice(index, 1);
  guardarDb();
  res.json({ mensaje: "Membresía eliminada." });
});

/* CRUD de promociones: restringido a Administrador y Gerente. */
app.get("/api/promociones", requiereSesion, (req, res) => res.json(db.promociones));

app.post("/api/promociones", requiereSesion,
  requiereRoles("Administrador", "Gerente"), (req, res) => {
  if (!String(req.body.nombre || "").trim()) return res.status(400).json({ error: "El nombre es obligatorio." });
  const promocion = {
    id: siguienteId("promociones"),
    nombre: String(req.body.nombre).trim(),
    descripcion: String(req.body.descripcion || "").trim(),
    descuento: Math.max(0, Math.min(100, Number(req.body.descuento) || 0)),
    fecha_inicio: req.body.fecha_inicio || "",
    fecha_fin: req.body.fecha_fin || "",
    activa: Boolean(req.body.activa)
  };
  db.promociones.push(promocion);
  guardarDb();
  res.status(201).json(promocion);
});

app.put("/api/promociones/:id", requiereSesion,
  requiereRoles("Administrador", "Gerente"), (req, res) => {
  const index = db.promociones.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Promoción no encontrada." });
  if (!String(req.body.nombre || "").trim()) return res.status(400).json({ error: "El nombre es obligatorio." });
  db.promociones[index] = {
    ...db.promociones[index],
    nombre: String(req.body.nombre).trim(),
    descripcion: String(req.body.descripcion || "").trim(),
    descuento: Math.max(0, Math.min(100, Number(req.body.descuento) || 0)),
    fecha_inicio: req.body.fecha_inicio || "",
    fecha_fin: req.body.fecha_fin || "",
    activa: Boolean(req.body.activa)
  };
  guardarDb();
  res.json(db.promociones[index]);
});

app.delete("/api/promociones/:id", requiereSesion,
  requiereRoles("Administrador", "Gerente"), (req, res) => {
  const promocionId = Number(req.params.id);
  if (db.cliente_promocion.some((item) => item.promocion_id === promocionId)) {
    return res.status(409).json({ error: "No se puede eliminar: la promoción está asignada a uno o más clientes." });
  }
  const index = db.promociones.findIndex((item) => item.id === promocionId);
  if (index === -1) return res.status(404).json({ error: "Promoción no encontrada." });
  db.promociones.splice(index, 1);
  guardarDb();
  res.json({ mensaje: "Promoción eliminada." });
});

/* Asignación cliente-promoción disponible para los tres roles. */
app.get("/api/asignaciones", requiereSesion, (req, res) => res.json(db.cliente_promocion));

app.post("/api/asignaciones", requiereSesion, (req, res) => {
  const clienteId = Number(req.body.cliente_id);
  const promocionId = Number(req.body.promocion_id);
  if (!clienteExiste(clienteId)) return res.status(400).json({ error: "Cliente no válido." });
  if (!db.promociones.some((item) => item.id === promocionId)) {
    return res.status(400).json({ error: "Promoción no válida." });
  }
  if (db.cliente_promocion.some((item) =>
    item.cliente_id === clienteId && item.promocion_id === promocionId)) {
    return res.status(409).json({ error: "Esta promoción ya está asignada al cliente." });
  }
  const asignacion = {
    id: siguienteId("cliente_promocion"),
    cliente_id: clienteId,
    promocion_id: promocionId,
    fecha_asignacion: new Date().toISOString().slice(0, 10)
  };
  db.cliente_promocion.push(asignacion);
  guardarDb();
  res.status(201).json(asignacion);
});

app.delete("/api/asignaciones/:id", requiereSesion, (req, res) => {
  const index = db.cliente_promocion.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Asignación no encontrada." });
  db.cliente_promocion.splice(index, 1);
  guardarDb();
  res.json({ mensaje: "Asignación eliminada." });
});

/* Reportes, reservados a Administrador y Gerente. */
app.get("/api/reportes", requiereSesion, requiereRoles("Administrador", "Gerente"), (req, res) => {
  const hoy = new Date();
  const visitasPorCliente = db.clientes.map((cliente) => ({
    nombre: `${cliente.nombres} ${cliente.apellidos}`,
    total: db.visitas.filter((visita) => visita.cliente_id === cliente.id).length
  })).sort((a, b) => b.total - a.total);

  const asignacionesPorPromocion = db.promociones.map((promocion) => ({
    nombre: promocion.nombre,
    total: db.cliente_promocion.filter((asignacion) => asignacion.promocion_id === promocion.id).length
  })).sort((a, b) => b.total - a.total);

  res.json({
    totales: {
      clientes: db.clientes.length,
      visitas: db.visitas.length,
      membresiasActivas: db.membresias.filter((item) => estadoMembresia(item, hoy) === "Activa").length,
      promocionesActivas: db.promociones.filter((item) => item.activa).length
    },
    visitasPorCliente,
    asignacionesPorPromocion
  });
});

/* Gestión de usuarios exclusiva del Administrador. */
app.get("/api/usuarios", requiereSesion, requiereRoles("Administrador"), (req, res) => {
  res.json(db.usuarios.map(({ password, ...usuario }) => usuario));
});

app.post("/api/usuarios", requiereSesion, requiereRoles("Administrador"), (req, res) => {
  if (!esPasswordValido(req.body.password)) {
    return enviarErrores(res, ["La contraseña debe tener al menos 6 caracteres."]);
  }
  const errores = validarUsuario(req.body);
  if (errores.length) return enviarErrores(res, errores);
  const correo = String(req.body.correo).trim().toLowerCase();
  if (db.usuarios.some((item) => item.correo.toLowerCase() === correo)) {
    return res.status(409).json({ error: "Ya existe un usuario con ese correo." });
  }
  const usuario = {
    id: siguienteId("usuarios"),
    nombres: String(req.body.nombres).trim(),
    apellidos: String(req.body.apellidos).trim(),
    correo,
    password: req.body.password,
    rol: req.body.rol,
    activo: req.body.activo !== false
  };
  db.usuarios.push(usuario);
  asegurarClienteUsuario(usuario);
  guardarDb();
  const { password, ...publico } = usuario;
  res.status(201).json(publico);
});

app.put("/api/usuarios/:id", requiereSesion, requiereRoles("Administrador"), (req, res) => {
  const index = db.usuarios.findIndex((item) => item.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Usuario no encontrado." });
  if (req.body.password && !esPasswordValido(req.body.password)) {
    return enviarErrores(res, ["La contraseña debe tener al menos 6 caracteres."]);
  }
  const datosValidar = { ...req.body, password: req.body.password || "temporal" };
  const errores = validarUsuario(datosValidar);
  if (errores.length) return enviarErrores(res, errores);
  const correo = String(req.body.correo).trim().toLowerCase();
  if (db.usuarios.some((item) =>
    item.id !== Number(req.params.id) && item.correo.toLowerCase() === correo)) {
    return res.status(409).json({ error: "Ya existe un usuario con ese correo." });
  }
  db.usuarios[index] = {
    ...db.usuarios[index],
    nombres: String(req.body.nombres).trim(),
    apellidos: String(req.body.apellidos).trim(),
    correo,
    rol: req.body.rol,
    activo: req.body.activo !== false,
    password: req.body.password ? req.body.password : db.usuarios[index].password
  };
  asegurarClienteUsuario(db.usuarios[index]);
  guardarDb();
  const { password, ...publico } = db.usuarios[index];
  res.json(publico);
});

app.listen(PORT, () => {
  console.log(`Atlantic City funcionando en http://localhost:${PORT}`);
});
