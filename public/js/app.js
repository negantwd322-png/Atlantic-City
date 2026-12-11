/*
 * Bloque de presentación funcional:
 * sesión, navegación por roles, consumo REST y operaciones CRUD en pantalla.
 */

const state = {
  token: localStorage.getItem("atlanticToken") || "",
  usuario: null,
  clientes: [],
  visitas: [],
  membresias: [],
  promociones: [],
  asignaciones: [],
  usuarios: [],
  portal: null
};

/* API: todas las solicitudes incluyen el token y manejan 401/403. */
async function api(ruta, opciones = {}) {
  const headers = { "Content-Type": "application/json", ...(opciones.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const respuesta = await fetch(ruta, { ...opciones, headers });
  let datos = {};
  try { datos = await respuesta.json(); } catch (_) {}
  if (!respuesta.ok) {
    if (respuesta.status === 401) cerrarSesion();
    throw new Error(datos.error || (datos.errores && datos.errores.join(" ")) || "Ocurrió un error.");
  }
  return datos;
}

function escapar(valor) {
  return String(valor == null ? "" : valor)
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function toast(mensaje, esError = false) {
  const elemento = document.getElementById("toast");
  elemento.textContent = mensaje;
  elemento.classList.remove("d-none");
  elemento.style.borderColor = esError ? "#9b4a4a" : "rgba(201,166,74,.18)";
  setTimeout(() => elemento.classList.add("d-none"), 3000);
}

function cerrarSesion() {
  state.token = "";
  state.usuario = null;
  localStorage.removeItem("atlanticToken");
  document.getElementById("appShell").classList.add("d-none");
  document.getElementById("loginScreen").classList.remove("d-none");
}

/* Inicio de sesión, incluidos los accesos rápidos por rol. */
async function iniciarSesion(correo, password) {
  const error = document.getElementById("loginError");
  error.classList.add("d-none");
  try {
    const datos = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ correo, password })
    });
    state.token = datos.token;
    state.usuario = datos.usuario;
    localStorage.setItem("atlanticToken", datos.token);
    await mostrarAplicacion();
  } catch (e) {
    error.textContent = e.message;
    error.classList.remove("d-none");
  }
}

/* Configura navegación visible según la matriz de permisos del informe. */
function configurarPermisos() {
  const rol = state.usuario.rol;
  const administrador = rol === "Administrador";
  const gerente = rol === "Gerente";
  const atencion = rol === "Atención al Cliente" || rol === "Atencion";
  const moduloItems = administrador || gerente
    ? [
        ["clientes", "◆", "Clientes"],
        ["visitas", "●", "Visitas"],
        ["membresias", "◈", "Membresías"],
        ["promociones", "✦", "Promociones"],
        ...(gerente ? [["reportes", "▥", "Reportes"]] : [["reportes", "▥", "Reportes"]]),
        ...(administrador ? [["usuarios", "♟", "Usuarios"]] : [])
      ]
    : atencion
      ? [
          ["clientes", "◆", "Clientes"],
          ["visitas", "●", "Visitas"],
          ["membresias", "◈", "Membresías"],
          ["promociones", "✦", "Promociones"]
        ]
      : [
          ["perfil", "●", "Mi Perfil"],
          ["juegos", "◆", "Apuestas y Juegos"],
          ["transferencias", "⇄", "Transferencias y Pagos"],
          ["historial", "▤", "Historial"]
        ];

  document.getElementById("moduleTabs").innerHTML = moduloItems.map(([tab, icon, label], index) =>
    `<button class="sidebar-link ${index === 0 ? "active" : ""}" data-tab="${tab}"><span class="sidebar-icon">${icon}</span><span>${label}</span></button>`
  ).join("");
  vincularSidebar();

  document.querySelectorAll(".role-reports").forEach((elemento) => {
    elemento.classList.toggle("d-none", !["Administrador", "Gerente"].includes(rol));
  });
  document.querySelectorAll(".role-users").forEach((elemento) => {
    elemento.classList.toggle("d-none", rol !== "Administrador");
  });
  document.querySelectorAll(".role-promotion-manager").forEach((elemento) => {
    elemento.classList.toggle("d-none", !["Administrador", "Gerente"].includes(rol));
  });
  document.querySelectorAll(".promotion-actions").forEach((elemento) => {
    elemento.classList.toggle("d-none", !["Administrador", "Gerente"].includes(rol));
  });
  document.getElementById("promocionesTableColumn").className =
    ["Administrador", "Gerente"].includes(rol) ? "col-xl-8" : "col-12";
}

async function mostrarAplicacion() {
  document.getElementById("loginScreen").classList.add("d-none");
  document.getElementById("appShell").classList.remove("d-none");
  const nombre = state.usuario.nombre_completo ||
    `${state.usuario.nombres || ""} ${state.usuario.apellidos || ""}`.trim();
  document.getElementById("userName").textContent =
    nombre;
  document.getElementById("userRole").textContent = state.usuario.rol;
  document.getElementById("sidebarAvatar").textContent =
    nombre.split(/\s+/).slice(0, 2).map((parte) => parte[0] || "").join("").toUpperCase();
  configurarPermisos();
  await cargarTodo();
}

/* Carga coordinada de los seis recursos relacionales usados por el sistema. */
async function cargarTodo() {
  try {
    if (state.usuario.rol === "Usuario") {
      await cargarPortal();
      return;
    }
    const peticiones = [
      api("/api/clientes"),
      api("/api/visitas"),
      api("/api/membresias"),
      api("/api/promociones"),
      api("/api/asignaciones")
    ];
    if (state.usuario.rol === "Administrador") peticiones.push(api("/api/usuarios"));
    const resultados = await Promise.all(peticiones);
    state.clientes = resultados[0];
    state.visitas = resultados[1];
    state.membresias = resultados[2];
    state.promociones = resultados[3];
    state.asignaciones = resultados[4];
    if (state.usuario.rol === "Administrador") state.usuarios = resultados[5];
    renderClientes();
    renderVisitas();
    renderMembresias();
    renderPromociones();
    renderAsignaciones();
    if (state.usuario.rol === "Administrador") renderUsuarios();
    cargarCombos();
  } catch (e) {
    toast(e.message, true);
  }
}

/* Navegación lateral dinámica por rol. */
function vincularSidebar() {
  document.querySelectorAll("#moduleTabs [data-tab]").forEach((boton) => {
    boton.addEventListener("click", () => {
      document.querySelectorAll("#moduleTabs [data-tab]").forEach((item) => item.classList.remove("active"));
      boton.classList.add("active");
      document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.add("d-none"));
      document.getElementById(`tab-${boton.dataset.tab}`).classList.remove("d-none");
      if (boton.dataset.tab === "reportes") cargarReportes();
      if (boton.dataset.tab === "perfil" || boton.dataset.tab === "historial") cargarPortal();
    });
  });
}

/* Portal de usuario: resumen, movimientos y juegos. */
async function cargarPortal() {
  try {
    state.portal = await api("/api/portal/resumen");
    renderPortal();
  } catch (e) {
    toast(e.message, true);
  }
}

function formatoMonto(monto) {
  return `S/ ${Number(monto).toFixed(2)}`;
}

function claseRango(rango) {
  return `rank-${String(rango || "Bronce").toLowerCase()}`;
}

function aplicarAvatar(elemento, nombre, rango, foto) {
  elemento.classList.remove("rank-bronce", "rank-plata", "rank-oro", "rank-platino");
  elemento.classList.add(claseRango(rango));
  elemento.innerHTML = "";
  if (foto) {
    const imagen = document.createElement("img");
    imagen.src = foto;
    imagen.alt = `Foto de ${nombre}`;
    elemento.appendChild(imagen);
  } else {
    elemento.textContent = nombre.split(/\s+/).slice(0, 2).map((parte) => parte[0] || "").join("").toUpperCase();
  }
}

function renderPortal() {
  const { usuario, siguiente, movimientos, membresia, promociones } = state.portal;
  document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.add("d-none"));
  document.getElementById("tab-perfil").classList.remove("d-none");
  const nombre = usuario.nombre_completo || "Usuario Atlantic";
  const iniciales = nombre.split(/\s+/).slice(0, 2).map((parte) => parte[0] || "").join("").toUpperCase();
  aplicarAvatar(document.getElementById("profileAvatar"), nombre, usuario.rango, usuario.foto_perfil);
  aplicarAvatar(document.getElementById("sidebarAvatar"), nombre, usuario.rango, usuario.foto_perfil);
  document.getElementById("profileName").textContent = nombre;
  document.getElementById("profileRank").textContent = usuario.rango;
  document.getElementById("profileRank").className = `badge-status badge-rank-${usuario.rango.toLowerCase()}`;
  document.getElementById("profileSaldo").textContent = formatoMonto(usuario.saldo);
  document.getElementById("movementSaldo").textContent = formatoMonto(usuario.saldo);
  const gasto = Number(usuario.gasto_acumulado || 0);
  const metaBase = usuario.rango === "Bronce" ? 0 : usuario.rango === "Plata" ? 500 : usuario.rango === "Oro" ? 1000 : 2000;
  let progreso = siguiente.nombre === "Máximo Platino"
    ? 100
    : Math.max(0, Math.min(100, ((gasto - metaBase) / (siguiente.objetivo - metaBase)) * 100));
  if (siguiente.nombre === "Máximo Platino") progreso = 100;
  document.getElementById("profileProgress").style.width = `${progreso}%`;
  document.getElementById("profileProgressText").textContent =
    siguiente.nombre === "Máximo Platino" ? "Rango máximo alcanzado" : `${formatoMonto(gasto)} de ${formatoMonto(siguiente.objetivo)} · ${siguiente.nombre}`;
  document.getElementById("profileMembership").innerHTML = membresia
    ? `<div class="membership-profile"><span>Membresía activa</span><strong>${escapar(membresia.tipo)}</strong><small>Vigencia: ${membresia.fecha_inicio} al ${membresia.fecha_fin}</small></div>
       <div class="profile-promo-list">${promociones.length ? promociones.map((item) => `<span class="relation-stat active">${escapar(item.nombre)} · ${item.descuento}%</span>`).join("") : `<span class="text-secondary small">Sin promociones asignadas</span>`}</div>`
    : `<div class="membership-profile"><span>Membresía</span><strong>Sin membresía activa</strong><small>Vigencia disponible al asignarla por gestión</small></div>`;

  const recientes = movimientos.slice(0, 5);
  document.getElementById("latestMovements").innerHTML = recientes.length ? recientes.map((movimiento) => `
    <div class="recent-item"><div><strong>${escapar(movimiento.tipo)}</strong><small>${new Date(movimiento.fecha).toLocaleDateString("es-PE")}</small></div><span class="${movimiento.monto >= 0 ? "positive" : "negative"}">${movimiento.monto >= 0 ? "+" : ""}${formatoMonto(movimiento.monto)}</span></div>`
  ).join("") : `<p class="text-secondary">Sin movimientos.</p>`;
  renderHistory(movimientos);
}

function renderHistory(movimientos) {
  const filtro = document.getElementById("historyFilter").value;
  const filtrados = filtro ? movimientos.filter((item) => item.tipo === filtro) : movimientos;
  document.getElementById("historyBody").innerHTML = filtrados.length ? filtrados.map((movimiento) => `
    <tr>
      <td>${new Date(movimiento.fecha).toLocaleString("es-PE")}</td>
      <td>${escapar(movimiento.tipo)}</td>
      <td>${escapar(movimiento.detalle)}</td>
      <td class="${movimiento.monto >= 0 ? "text-success" : "text-danger"}">${movimiento.monto >= 0 ? "+" : ""}${formatoMonto(movimiento.monto)}</td>
      <td><span class="badge-status ${movimiento.estado === "Perdido" ? "badge-inactive" : "badge-active"}">${escapar(movimiento.estado)}</span></td>
    </tr>`
  ).join("") : `<tr><td colspan="5" class="text-center text-secondary py-4">No hay movimientos para mostrar.</td></tr>`;
}

function nombreCliente(id) {
  const cliente = state.clientes.find((item) => item.id === Number(id));
  return cliente ? `${cliente.nombres} ${cliente.apellidos}` : "Cliente eliminado";
}

function cargarCombos() {
  const opciones = state.clientes.map((cliente) =>
    `<option value="${cliente.id}">${escapar(cliente.dni)} - ${escapar(cliente.nombres)} ${escapar(cliente.apellidos)}</option>`
  ).join("");
  ["visitaCliente", "membresiaCliente", "asignacionCliente"].forEach((id) => {
    document.getElementById(id).innerHTML = `<option value="">Seleccione...</option>${opciones}`;
  });
  document.getElementById("asignacionPromocion").innerHTML =
    `<option value="">Seleccione...</option>` +
    state.promociones.map((promocion) =>
      `<option value="${promocion.id}">${escapar(promocion.nombre)} - ${promocion.descuento}%</option>`
    ).join("");
}

/* Render de clientes con búsqueda en tiempo real. */
function renderClientes() {
  const termino = document.getElementById("clienteBuscar").value.trim().toLowerCase();
  const filtro = document.getElementById("clienteFiltro")?.value || "";
  const filtrados = state.clientes.filter((cliente) => {
    const coincideTexto = `${cliente.dni} ${cliente.nombres} ${cliente.apellidos} ${cliente.correo || ""}`.toLowerCase().includes(termino);
    if (!coincideTexto) return false;
    if (filtro === "membresia") return state.membresias.some((item) => item.cliente_id === cliente.id);
    if (filtro === "visitas") return state.visitas.some((item) => item.cliente_id === cliente.id);
    if (filtro === "promociones") return state.asignaciones.some((item) => item.cliente_id === cliente.id);
    return true;
  });
  document.getElementById("clientesBody").innerHTML = filtrados.length ? filtrados.map((cliente) => {
    const membresias = state.membresias.filter((item) => item.cliente_id === cliente.id);
    const cantidadVisitas = state.visitas.filter((item) => item.cliente_id === cliente.id).length;
    const cantidadPromociones = state.asignaciones.filter((item) => item.cliente_id === cliente.id).length;
    const fechaNacimiento = cliente.fecha_nacimiento
      ? cliente.fecha_nacimiento.split("-").reverse().join("/")
      : "-";
    return `
    <tr>
      <td>${escapar(fechaNacimiento)}</td>
      <td><strong>${escapar(cliente.nombres)} ${escapar(cliente.apellidos)}</strong></td>
      <td>${escapar(cliente.correo || "Sin correo")}</td>
      <td><span class="relation-stat">${cantidadVisitas} visitas</span><span class="relation-stat">${cantidadPromociones} promos</span><span class="relation-stat ${membresias.some((item) => item.estado === "Activa") ? "active" : ""}">${membresias.some((item) => item.estado === "Activa") ? "Membresía activa" : "Sin membresía activa"}</span></td>
      <td><button class="btn btn-outline-gold btn-sm me-1" onclick="verCliente(${cliente.id})">Ficha</button><button class="btn btn-outline-secondary btn-sm me-1" onclick="editarCliente(${cliente.id})">Editar</button><button class="btn btn-outline-danger btn-sm" onclick="eliminarCliente(${cliente.id})">Eliminar</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="5" class="text-center text-secondary py-4">No hay socios que coincidan con el filtro.</td></tr>`;
  document.getElementById("clienteResumen").innerHTML = `
    <div><span>Clientes totales</span><strong>${state.clientes.length}</strong></div>
    <div><span>Con membresía</span><strong>${new Set(state.membresias.map((item) => item.cliente_id)).size}</strong></div>
    <div><span>Con visitas</span><strong>${new Set(state.visitas.map((item) => item.cliente_id)).size}</strong></div>`;
}

function verCliente(id) {
  const cliente = state.clientes.find((item) => item.id === id);
  if (!cliente) return;
  const membresias = state.membresias.filter((item) => item.cliente_id === id);
  const visitas = state.visitas.filter((item) => item.cliente_id === id);
  const promociones = state.asignaciones
    .filter((item) => item.cliente_id === id)
    .map((item) => state.promociones.find((promocion) => promocion.id === item.promocion_id))
    .filter(Boolean);
  const membresiaActiva = membresias.find((item) => item.estado === "Activa");
  const ficha = document.getElementById("clienteFicha");
  ficha.className = "client-profile-card";
  ficha.innerHTML = `
    <div class="client-profile-head"><div class="client-avatar">${escapar(cliente.nombres[0] || "")}${escapar(cliente.apellidos[0] || "")}</div><div><small>DNI SOCIO ${escapar(cliente.dni)}</small><h3>${escapar(cliente.nombres)} ${escapar(cliente.apellidos)}</h3></div><button type="button" class="client-close" onclick="document.getElementById('clienteFicha').className='client-profile-card d-none'">×</button></div>
    <div class="client-profile-grid">
      <div><small>Contacto</small><strong>${escapar(cliente.telefono || "Sin teléfono")}</strong><span>${escapar(cliente.correo || "Sin correo")}</span></div>
      <div><small>Membresía actual</small><strong>${membresiaActiva ? escapar(membresiaActiva.tipo) : "Sin membresía activa"}</strong><span>${membresiaActiva ? `${membresiaActiva.fecha_inicio} al ${membresiaActiva.fecha_fin}` : "Sin vigencia activa"}</span></div>
      <div><small>Actividad</small><strong>${visitas.length} visita${visitas.length === 1 ? "" : "s"}</strong><span>${promociones.length} promoción${promociones.length === 1 ? "" : "es"} asignada${promociones.length === 1 ? "" : "s"}</span></div>
    </div>`;
  ficha.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function eliminarCliente(id) {
  const cliente = state.clientes.find((item) => item.id === id);
  if (!cliente) return;
  if (!confirm(`¿Eliminar el registro de ${cliente.nombres} ${cliente.apellidos}? Las cuentas base están protegidas y no se eliminarán.`)) return;
  try {
    await api(`/api/clientes/${id}`, { method: "DELETE" });
    await cargarTodo();
    toast("Registro eliminado.");
  } catch (e) {
    toast(e.message, true);
  }
}

async function editarCliente(id) {
  const cliente = state.clientes.find((item) => item.id === id);
  if (!cliente) return;
  document.getElementById("clienteId").value = cliente.id;
  document.getElementById("clienteNombres").value = cliente.nombres;
  document.getElementById("clienteApellidos").value = cliente.apellidos;
  document.getElementById("clienteCorreo").value = cliente.correo || "";
  const usuario = state.usuarios.find((item) => item.id === cliente.usuario_id);
  document.getElementById("clienteNacimiento").value =
    usuario?.fecha_nacimiento || cliente.fecha_nacimiento || "";
  document.getElementById("clienteFormTitulo").textContent = "Editar cliente";
  document.getElementById("clienteCancelar").classList.remove("d-none");
}

/* Render de visitas con edición y eliminación. */
function renderVisitas() {
  const busqueda = document.getElementById("visitaBuscar")?.value.trim().toLowerCase() || "";
  const filas = [...state.visitas].sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora)).filter((visita) =>
    `${nombreCliente(visita.cliente_id)} ${visita.observacion}`.toLowerCase().includes(busqueda)
  );
  document.getElementById("visitasBody").innerHTML = filas.length ? filas.map((visita) => {
    const fecha = new Date(visita.fecha_hora);
    return `<tr>
      <td>${fecha.toLocaleDateString("es-PE")} ${fecha.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}</td>
      <td>${escapar(nombreCliente(visita.cliente_id))}</td>
      <td>${escapar(visita.observacion)}</td>
      <td class="text-nowrap"><button class="btn btn-outline-gold btn-sm me-1" onclick="editarVisita(${visita.id})">Editar</button><button class="btn btn-outline-danger btn-sm" onclick="eliminarVisita(${visita.id})">Eliminar</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="4" class="text-center text-secondary py-4">No hay visitas registradas.</td></tr>`;
  const hoy = new Date();
  const esteMes = state.visitas.filter((item) => {
    const fecha = new Date(item.fecha_hora);
    return fecha.getMonth() === hoy.getMonth() && fecha.getFullYear() === hoy.getFullYear();
  }).length;
  document.getElementById("visitaResumen").innerHTML = `
    <div><span>Visitas totales</span><strong>${state.visitas.length}</strong></div>
    <div><span>Este mes</span><strong>${esteMes}</strong></div>
    <div><span>Clientes únicos</span><strong>${new Set(state.visitas.map((item) => item.cliente_id)).size}</strong></div>`;
}

function editarVisita(id) {
  const visita = state.visitas.find((item) => item.id === id);
  if (!visita) return;
  document.getElementById("visitaId").value = visita.id;
  document.getElementById("visitaCliente").value = visita.cliente_id;
  document.getElementById("visitaObservacion").value = visita.observacion;
  document.getElementById("visitaFormTitulo").textContent = "Editar visita";
  document.getElementById("visitaCancelar").classList.remove("d-none");
}

async function eliminarVisita(id) {
  if (!confirm("¿Eliminar esta visita?")) return;
  try { await api(`/api/visitas/${id}`, { method: "DELETE" }); await cargarTodo(); toast("Visita eliminada."); }
  catch (e) { toast(e.message, true); }
}

/* Render de membresías con estado calculado por el servidor. */
function renderMembresias() {
  const filtro = document.getElementById("membresiaFiltro")?.value || "";
  const filtradas = filtro ? state.membresias.filter((item) => item.estado === filtro) : state.membresias;
  document.getElementById("membresiasBody").innerHTML = filtradas.length ? filtradas.map((item) => `
    <tr>
      <td>${escapar(nombreCliente(item.cliente_id))}</td>
      <td><span class="badge-gold badge-status">${escapar(item.tipo)}</span></td>
      <td>${item.fecha_inicio} al ${item.fecha_fin}</td>
      <td><span class="badge-status ${item.estado === "Activa" ? "badge-active" : "badge-inactive"}">${item.estado}</span></td>
      <td class="text-nowrap"><button class="btn btn-outline-gold btn-sm me-1" onclick="editarMembresia(${item.id})">Editar</button><button class="btn btn-outline-danger btn-sm" onclick="eliminarMembresia(${item.id})">Eliminar</button></td>
    </tr>`).join("") : `<tr><td colspan="5" class="text-center text-secondary py-4">No hay membresías registradas.</td></tr>`;
  document.getElementById("membresiaResumen").innerHTML = `
    <div><span>Total membresías</span><strong>${state.membresias.length}</strong></div>
    <div><span>Activas</span><strong>${state.membresias.filter((item) => item.estado === "Activa").length}</strong></div>
    <div><span>Vencidas</span><strong>${state.membresias.filter((item) => item.estado === "Vencida").length}</strong></div>`;
}

function editarMembresia(id) {
  const item = state.membresias.find((membresia) => membresia.id === id);
  if (!item) return;
  document.getElementById("membresiaId").value = item.id;
  document.getElementById("membresiaCliente").value = item.cliente_id;
  document.getElementById("membresiaTipo").value = item.tipo;
  document.getElementById("membresiaInicio").value = item.fecha_inicio;
  document.getElementById("membresiaFin").value = item.fecha_fin;
  document.getElementById("membresiaFormTitulo").textContent = "Editar membresía";
  document.getElementById("membresiaCancelar").classList.remove("d-none");
}

async function eliminarMembresia(id) {
  if (!confirm("¿Eliminar esta membresía?")) return;
  try { await api(`/api/membresias/${id}`, { method: "DELETE" }); await cargarTodo(); toast("Membresía eliminada."); }
  catch (e) { toast(e.message, true); }
}

/* Render de promociones y asignaciones. */
function renderPromociones() {
  document.getElementById("promocionesBody").innerHTML = state.promociones.length ? state.promociones.map((item) => `
    <tr>
      <td><strong>${escapar(item.nombre)}</strong><div class="small text-secondary">${escapar(item.descripcion)}</div></td>
      <td>${item.descuento}%</td>
      <td>${item.fecha_inicio || "-"} al ${item.fecha_fin || "-"}</td>
      <td><span class="badge-status ${item.activa ? "badge-active" : "badge-inactive"}">${item.activa ? "Activa" : "Inactiva"}</span></td>
      <td class="text-nowrap promotion-actions ${["Administrador", "Gerente"].includes(state.usuario.rol) ? "" : "d-none"}"><button class="btn btn-outline-gold btn-sm me-1" onclick="editarPromocion(${item.id})">Editar</button><button class="btn btn-outline-danger btn-sm" onclick="eliminarPromocion(${item.id})">Eliminar</button></td>
    </tr>`).join("") : `<tr><td colspan="5" class="text-center text-secondary py-4">No hay promociones registradas.</td></tr>`;
}

function editarPromocion(id) {
  const item = state.promociones.find((promocion) => promocion.id === id);
  if (!item) return;
  document.getElementById("promocionId").value = item.id;
  document.getElementById("promocionNombre").value = item.nombre;
  document.getElementById("promocionDescripcion").value = item.descripcion || "";
  document.getElementById("promocionDescuento").value = item.descuento;
  document.getElementById("promocionInicio").value = item.fecha_inicio || "";
  document.getElementById("promocionFin").value = item.fecha_fin || "";
  document.getElementById("promocionActiva").checked = item.activa;
  document.getElementById("promocionFormTitulo").textContent = "Editar promoción";
  document.getElementById("promocionCancelar").classList.remove("d-none");
}

async function eliminarPromocion(id) {
  if (!confirm("¿Eliminar esta promoción?")) return;
  try { await api(`/api/promociones/${id}`, { method: "DELETE" }); await cargarTodo(); toast("Promoción eliminada."); }
  catch (e) { toast(e.message, true); }
}

function renderAsignaciones() {
  document.getElementById("asignacionesBody").innerHTML = state.asignaciones.length ? state.asignaciones.map((item) => {
    const promocion = state.promociones.find((p) => p.id === item.promocion_id);
    return `<tr><td>${escapar(nombreCliente(item.cliente_id))}</td><td>${escapar(promocion ? promocion.nombre : "Promoción eliminada")}</td><td>${item.fecha_asignacion}</td><td><button class="btn btn-outline-danger btn-sm" onclick="quitarAsignacion(${item.id})">Quitar</button></td></tr>`;
  }).join("") : `<tr><td colspan="4" class="text-center text-secondary py-4">No hay asignaciones registradas.</td></tr>`;
}

async function quitarAsignacion(id) {
  if (!confirm("¿Quitar esta asignación?")) return;
  try { await api(`/api/asignaciones/${id}`, { method: "DELETE" }); await cargarTodo(); toast("Asignación eliminada."); }
  catch (e) { toast(e.message, true); }
}

/* Render de reportes con tarjetas y barras proporcionales. */
async function cargarReportes() {
  try {
    const reporte = await api("/api/reportes");
    document.getElementById("reportCards").innerHTML = [
      ["clientes", "Clientes"],
      ["visitas", "Visitas"],
      ["membresiasActivas", "Membresías activas"],
      ["promocionesActivas", "Promociones activas"]
    ].map(([clave, etiqueta]) => `
      <div class="col-6 col-lg-3"><div class="card-dark report-card"><div class="report-number">${reporte.totales[clave]}</div><div class="report-label">${etiqueta}</div></div></div>`
    ).join("");
    renderBarras("rankingVisitas", reporte.visitasPorCliente);
    renderBarras("rankingPromociones", reporte.asignacionesPorPromocion);
  } catch (e) { toast(e.message, true); }
}

function renderBarras(id, datos) {
  const maximo = Math.max(...datos.map((item) => item.total), 1);
  document.getElementById(id).innerHTML = datos.length ? datos.map((item) => `
    <div class="bar-row"><div class="bar-meta"><span>${escapar(item.nombre)}</span><strong>${item.total}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${(item.total / maximo) * 100}%"></div></div></div>`
  ).join("") : `<p class="text-secondary">Sin datos suficientes.</p>`;
}

/* Render de usuarios exclusivo del Administrador. */
function renderUsuarios() {
  document.getElementById("usuariosBody").innerHTML = state.usuarios.length ? state.usuarios.map((usuario) => `
    <tr><td>${escapar(usuario.nombres)} ${escapar(usuario.apellidos)}</td><td>${escapar(usuario.correo)}</td><td>${escapar(usuario.rol)}</td><td><span class="badge-status ${usuario.activo ? "badge-active" : "badge-inactive"}">${usuario.activo ? "Activo" : "Inactivo"}</span></td><td><button class="btn btn-outline-gold btn-sm" onclick="editarUsuario(${usuario.id})">Editar</button></td></tr>`
  ).join("") : `<tr><td colspan="5" class="text-center text-secondary py-4">No hay usuarios registrados.</td></tr>`;
}

function editarUsuario(id) {
  const usuario = state.usuarios.find((item) => item.id === id);
  if (!usuario) return;
  document.getElementById("usuarioId").value = usuario.id;
  document.getElementById("usuarioNombres").value = usuario.nombres;
  document.getElementById("usuarioApellidos").value = usuario.apellidos;
  document.getElementById("usuarioCorreo").value = usuario.correo;
  document.getElementById("usuarioPassword").value = "";
  document.getElementById("usuarioPassword").required = false;
  document.getElementById("usuarioRol").value = usuario.rol;
  document.getElementById("usuarioActivo").checked = usuario.activo;
  document.getElementById("usuarioFormTitulo").textContent = "Editar usuario";
  document.getElementById("usuarioCancelar").classList.remove("d-none");
}

/* Eventos principales: pestañas, formularios y accesos rápidos. */
document.getElementById("loginForm").addEventListener("submit", (evento) => {
  evento.preventDefault();
  iniciarSesion(document.getElementById("loginCorreo").value, document.getElementById("loginPassword").value);
});

document.getElementById("showRegister").addEventListener("click", () => {
  document.getElementById("loginView").classList.add("d-none");
  document.getElementById("registerView").classList.remove("d-none");
});

document.getElementById("showLogin").addEventListener("click", () => {
  document.getElementById("registerView").classList.add("d-none");
  document.getElementById("loginView").classList.remove("d-none");
});

document.getElementById("registerForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const error = document.getElementById("registerError");
  error.classList.add("d-none");
  const nacimiento = document.getElementById("registerNacimiento").value;
  if (nacimiento) {
    const hoy = new Date();
    const fecha = new Date(`${nacimiento}T00:00:00`);
    let edad = hoy.getFullYear() - fecha.getFullYear();
    if (hoy.getMonth() < fecha.getMonth() ||
        (hoy.getMonth() === fecha.getMonth() && hoy.getDate() < fecha.getDate())) edad--;
    if (edad < 18) {
      error.textContent = "Debe tener al menos 18 años para registrarse.";
      error.classList.remove("d-none");
      return;
    }
  }
  try {
    const datos = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        nombre_completo: document.getElementById("registerNombre").value,
        correo: document.getElementById("registerCorreo").value,
        fecha_nacimiento: nacimiento,
        password: document.getElementById("registerPassword").value,
        confirmar_password: document.getElementById("registerConfirmar").value
      })
    });
    state.token = datos.token;
    state.usuario = datos.usuario;
    localStorage.setItem("atlanticToken", datos.token);
    await mostrarAplicacion();
  } catch (e) {
    error.textContent = e.message;
    error.classList.remove("d-none");
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch (_) {}
  cerrarSesion();
});

document.querySelectorAll("#moduleTabs [data-tab]").forEach((boton) => {
  boton.addEventListener("click", () => {
    document.querySelectorAll("#moduleTabs [data-tab]").forEach((item) => item.classList.remove("active"));
    boton.classList.add("active");
    document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.add("d-none"));
    document.getElementById(`tab-${boton.dataset.tab}`).classList.remove("d-none");
    if (boton.dataset.tab === "reportes") cargarReportes();
  });
});

document.getElementById("clienteBuscar").addEventListener("input", renderClientes);
document.getElementById("clienteFiltro").addEventListener("change", renderClientes);
const hoyNacimiento = new Date();
hoyNacimiento.setFullYear(hoyNacimiento.getFullYear() - 18);
document.getElementById("clienteNacimiento").max = hoyNacimiento.toISOString().slice(0, 10);
document.getElementById("visitaBuscar").addEventListener("input", renderVisitas);
document.getElementById("membresiaFiltro").addEventListener("change", renderMembresias);

function resetCliente() {
  document.getElementById("clienteForm").reset();
  document.getElementById("clienteId").value = "";
  document.getElementById("clienteFormTitulo").textContent = "Editar socio registrado";
  document.getElementById("clienteCancelar").classList.add("d-none");
}

document.getElementById("clienteCancelar").addEventListener("click", resetCliente);
document.getElementById("clienteForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = document.getElementById("clienteId").value;
  if (!id) {
    toast("Seleccione un usuario registrado en Ficha o Editar.", true);
    return;
  }
  const datos = {
    nombres: document.getElementById("clienteNombres").value,
    apellidos: document.getElementById("clienteApellidos").value,
    correo: document.getElementById("clienteCorreo").value,
    fecha_nacimiento: document.getElementById("clienteNacimiento").value
  };
  try {
    await api(id ? `/api/clientes/${id}` : "/api/clientes", { method: id ? "PUT" : "POST", body: JSON.stringify(datos) });
    resetCliente();
    await cargarTodo();
    toast(id ? "Cliente actualizado." : "Cliente registrado.");
  } catch (e) { toast(e.message, true); }
});

function resetVisita() {
  document.getElementById("visitaForm").reset();
  document.getElementById("visitaId").value = "";
  document.getElementById("visitaFormTitulo").textContent = "Registrar visita";
  document.getElementById("visitaCancelar").classList.add("d-none");
}
document.getElementById("visitaCancelar").addEventListener("click", resetVisita);
document.getElementById("visitaForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = document.getElementById("visitaId").value;
  const datos = { cliente_id: document.getElementById("visitaCliente").value, observacion: document.getElementById("visitaObservacion").value };
  try {
    await api(id ? `/api/visitas/${id}` : "/api/visitas", { method: id ? "PUT" : "POST", body: JSON.stringify(datos) });
    resetVisita(); await cargarTodo(); toast(id ? "Visita actualizada." : "Visita registrada.");
  } catch (e) { toast(e.message, true); }
});

function resetMembresia() {
  document.getElementById("membresiaForm").reset();
  document.getElementById("membresiaId").value = "";
  document.getElementById("membresiaFormTitulo").textContent = "Nueva membresía";
  document.getElementById("membresiaCancelar").classList.add("d-none");
}
document.getElementById("membresiaCancelar").addEventListener("click", resetMembresia);
document.getElementById("membresiaForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = document.getElementById("membresiaId").value;
  const datos = { cliente_id: document.getElementById("membresiaCliente").value, tipo: document.getElementById("membresiaTipo").value, fecha_inicio: document.getElementById("membresiaInicio").value, fecha_fin: document.getElementById("membresiaFin").value };
  try {
    await api(id ? `/api/membresias/${id}` : "/api/membresias", { method: id ? "PUT" : "POST", body: JSON.stringify(datos) });
    resetMembresia(); await cargarTodo(); toast(id ? "Membresía actualizada." : "Membresía registrada.");
  } catch (e) { toast(e.message, true); }
});

function resetPromocion() {
  document.getElementById("promocionForm").reset();
  document.getElementById("promocionId").value = "";
  document.getElementById("promocionActiva").checked = true;
  document.getElementById("promocionFormTitulo").textContent = "Nueva promoción";
  document.getElementById("promocionCancelar").classList.add("d-none");
}
document.getElementById("promocionCancelar").addEventListener("click", resetPromocion);
document.getElementById("promocionForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = document.getElementById("promocionId").value;
  const datos = { nombre: document.getElementById("promocionNombre").value, descripcion: document.getElementById("promocionDescripcion").value, descuento: document.getElementById("promocionDescuento").value, fecha_inicio: document.getElementById("promocionInicio").value, fecha_fin: document.getElementById("promocionFin").value, activa: document.getElementById("promocionActiva").checked };
  try {
    await api(id ? `/api/promociones/${id}` : "/api/promociones", { method: id ? "PUT" : "POST", body: JSON.stringify(datos) });
    resetPromocion(); await cargarTodo(); toast(id ? "Promoción actualizada." : "Promoción creada.");
  } catch (e) { toast(e.message, true); }
});

document.getElementById("asignacionForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const datos = { cliente_id: document.getElementById("asignacionCliente").value, promocion_id: document.getElementById("asignacionPromocion").value };
  try { await api("/api/asignaciones", { method: "POST", body: JSON.stringify(datos) }); await cargarTodo(); toast("Promoción asignada."); }
  catch (e) { toast(e.message, true); }
});

function resetUsuario() {
  document.getElementById("usuarioForm").reset();
  document.getElementById("usuarioId").value = "";
  document.getElementById("usuarioPassword").required = true;
  document.getElementById("usuarioActivo").checked = true;
  document.getElementById("usuarioFormTitulo").textContent = "Nuevo usuario";
  document.getElementById("usuarioCancelar").classList.add("d-none");
}
document.getElementById("usuarioCancelar").addEventListener("click", resetUsuario);
document.getElementById("usuarioForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = document.getElementById("usuarioId").value;
  const datos = {
    nombres: document.getElementById("usuarioNombres").value,
    apellidos: document.getElementById("usuarioApellidos").value,
    correo: document.getElementById("usuarioCorreo").value,
    password: document.getElementById("usuarioPassword").value,
    rol: document.getElementById("usuarioRol").value,
    activo: document.getElementById("usuarioActivo").checked
  };
  try {
    await api(id ? `/api/usuarios/${id}` : "/api/usuarios", { method: id ? "PUT" : "POST", body: JSON.stringify(datos) });
    resetUsuario(); await cargarTodo(); toast(id ? "Usuario actualizado." : "Usuario creado.");
  } catch (e) { toast(e.message, true); }
});

async function ejecutarMovimiento(tipo, monto, detalle) {
  try {
    const datos = await api("/api/portal/movimiento", {
      method: "POST",
      body: JSON.stringify({ tipo, monto, detalle })
    });
    await cargarPortal();
    toast(tipo === "Recarga" ? "Saldo recargado." : "Retiro completado.");
    return datos;
  } catch (e) {
    toast(e.message, true);
  }
}

document.getElementById("profileRecargar").addEventListener("click", async () => {
  const monto = prompt("Monto de recarga (S/)", "100");
  if (monto) await ejecutarMovimiento("Recarga", Number(monto), "Recarga desde Mi Perfil");
});

document.getElementById("profileRetirar").addEventListener("click", async () => {
  const monto = prompt("Monto de retiro (S/)", "50");
  if (monto) await ejecutarMovimiento("Retiro", Number(monto), "Retiro desde Mi Perfil");
});

document.getElementById("portalMovementForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  await ejecutarMovimiento(
    document.getElementById("movementType").value,
    Number(document.getElementById("movementAmount").value),
    document.getElementById("movementDetail").value
  );
  evento.target.reset();
});

document.querySelectorAll(".quick-bet").forEach((boton) => {
  boton.addEventListener("click", () => {
    document.getElementById("gameBet").value = boton.dataset.bet;
    document.querySelectorAll(".quick-bet").forEach((item) => item.classList.remove("active"));
    boton.classList.add("active");
  });
});

document.getElementById("profilePhotoButton").addEventListener("click", () => {
  document.getElementById("profilePhotoInput").click();
});

/* Redimensiona la imagen antes de guardarla para mantener liviano db.json. */
document.getElementById("profilePhotoInput").addEventListener("change", async (evento) => {
  const archivo = evento.target.files[0];
  if (!archivo) return;
  if (!archivo.type.startsWith("image/")) {
    toast("Seleccione una imagen válida.", true);
    return;
  }
  const lector = new FileReader();
  lector.onload = () => {
    const imagen = new Image();
    imagen.onload = async () => {
      const limite = 420;
      const escala = Math.min(1, limite / Math.max(imagen.width, imagen.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(imagen.width * escala);
      canvas.height = Math.round(imagen.height * escala);
      canvas.getContext("2d").drawImage(imagen, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
      try {
        await api("/api/portal/foto", {
          method: "PUT",
          body: JSON.stringify({ foto_perfil: dataUrl })
        });
        await cargarPortal();
        toast("Foto de perfil actualizada.");
      } catch (e) {
        toast(e.message, true);
      }
    };
    imagen.src = lector.result;
  };
  lector.readAsDataURL(archivo);
});

document.getElementById("profilePhotoRemove").addEventListener("click", async () => {
  try {
    await api("/api/portal/foto", {
      method: "PUT",
      body: JSON.stringify({ foto_perfil: "" })
    });
    await cargarPortal();
    toast("Se restauraron las iniciales.");
  } catch (e) {
    toast(e.message, true);
  }
});

let juegoActivo = "";

function abrirMesa(juego) {
  juegoActivo = juego;
  document.getElementById("gameModalTitle").textContent = juego;
  document.getElementById("gameModalResult").className = "game-modal-result d-none";
  document.getElementById("gameModal").classList.remove("d-none");
  document.body.classList.add("modal-open");
  jugarEnMesa();
}

function cerrarMesa() {
  document.getElementById("gameModal").classList.add("d-none");
  document.body.classList.remove("modal-open");
  juegoActivo = "";
}

function esperarMilisegundos(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function renderAnimacionBase(juego) {
  const stage = document.getElementById("gameStage");
  if (juego === "Ruleta VIP") {
    stage.innerHTML = `
      <div class="roulette-wrap">
        <div class="roulette-pointer"></div>
        <div class="roulette-wheel spinning"><span>ROJO</span><span>NEGRO</span><span>★</span></div>
      </div>`;
  } else if (juego === "Blackjack Express") {
    stage.innerHTML = `
      <div class="blackjack-table">
        <div><small>Banca</small><div class="hand" id="bankHand"><div class="playing-card back-card">AC</div></div></div>
        <div class="hand-divider">VS</div>
        <div><small>Jugador</small><div class="hand" id="playerHand"><div class="playing-card back-card">AC</div></div></div>
      </div>`;
  } else {
    stage.innerHTML = `
      <div class="slot-machine">
        <div class="slot-reel"><span>7</span></div><div class="slot-reel"><span>♦</span></div><div class="slot-reel"><span>★</span></div>
      </div>`;
  }
}

async function jugarEnMesa() {
  const monto = Number(document.getElementById("gameBet").value);
  const stage = document.getElementById("gameStage");
  const resultado = document.getElementById("gameModalResult");
  const playAgain = document.getElementById("gamePlayAgain");
  resultado.className = "game-modal-result d-none";
  playAgain.disabled = true;
  renderAnimacionBase(juegoActivo);

  try {
    const peticion = api("/api/portal/apostar", {
      method: "POST",
      body: JSON.stringify({ juego: juegoActivo, monto })
    });
    await esperarMilisegundos(900);
    const datos = await peticion;

    if (juegoActivo === "Ruleta VIP") {
      const sectores = [
        { texto: "Rojo", clase: "sector-red" },
        { texto: "Negro", clase: "sector-black" },
        { texto: "Dorado x5", clase: "sector-gold" }
      ];
      const sector = datos.gano ? sectores[Math.floor(Math.random() * sectores.length)] : sectores[Math.floor(Math.random() * 2)];
      stage.innerHTML = `
        <div class="roulette-wrap">
          <div class="roulette-pointer"></div>
          <div class="roulette-wheel settled ${sector.clase}"><span>${sector.texto}</span></div>
        </div>
        <div class="sector-label">${sector.texto}</div>`;
    } else if (juegoActivo === "Blackjack Express") {
      const jugador = datos.gano
        ? ["A♠", "10♥"]
        : ["9♣", "7♦"];
      const banca = datos.gano
        ? ["K♣", "8♠"]
        : ["A♥", "10♠"];
      stage.innerHTML = `
        <div class="blackjack-table">
          <div><small>Banca · ${datos.gano ? "18" : "21"}</small><div class="hand">${banca.map((carta) => `<div class="playing-card">${carta}</div>`).join("")}</div></div>
          <div class="hand-divider">VS</div>
          <div><small>Jugador · ${datos.gano ? "21" : "16"}</small><div class="hand">${jugador.map((carta) => `<div class="playing-card">${carta}</div>`).join("")}</div></div>
        </div>`;
    } else {
      const simbolos = ["7", "♦", "♛", "★"];
      const combinacion = datos.gano
        ? ["★", "★", "★"]
        : [simbolos[Math.floor(Math.random() * simbolos.length)], simbolos[Math.floor(Math.random() * simbolos.length)], simbolos[Math.floor(Math.random() * simbolos.length)]];
      stage.innerHTML = `
        <div class="slot-machine settled-slots">
          ${combinacion.map((simbolo) => `<div class="slot-reel"><span>${simbolo}</span></div>`).join("")}
        </div>
        <div class="sector-label">${datos.gano ? "Combinación premiada" : "Sin combinación"}</div>`;
    }

    await cargarPortal();
    resultado.className = `game-modal-result ${datos.gano ? "win" : "loss"}`;
    resultado.innerHTML = `
      <span class="result-kicker">${juegoActivo}</span>
      <strong>${datos.gano ? "GANASTE" : "PERDISTE"}</strong>
      <span>${datos.gano ? `Ganancia neta: +${formatoMonto(monto)}` : `Apuesta perdida: -${formatoMonto(monto)}`}</span>
      <b>Saldo actualizado: ${formatoMonto(datos.saldo)}</b>`;
    playAgain.disabled = false;
  } catch (e) {
    stage.innerHTML = `<div class="game-error">${escapar(e.message)}</div>`;
    playAgain.disabled = false;
  }
}

document.querySelectorAll(".game-play").forEach((boton) => {
  boton.addEventListener("click", () => abrirMesa(boton.closest(".game-card").dataset.game));
});

document.getElementById("gameModalClose").addEventListener("click", cerrarMesa);
document.querySelector(".game-modal-backdrop").addEventListener("click", cerrarMesa);
document.getElementById("gamePlayAgain").addEventListener("click", jugarEnMesa);
document.getElementById("gameChangeTable").addEventListener("click", cerrarMesa);

document.getElementById("historyFilter").addEventListener("change", () => {
  if (state.portal) renderHistory(state.portal.movimientos);
});

/* Validación inicial de sesión persistida al recargar. */
(async function restaurarSesion() {
  if (!state.token) return;
  try {
    const datos = await api("/api/auth/sesion");
    state.usuario = datos.usuario;
    await mostrarAplicacion();
  } catch (_) {
    cerrarSesion();
  }
})();
