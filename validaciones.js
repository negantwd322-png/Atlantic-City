/* Bloque de reglas: validaciones centralizadas compartidas por API y pruebas.
   Mantiene formatos consistentes y evita duplicar expresiones regulares. */

const DNI_REGEX = /^\d{8}$/;
const TELEFONO_REGEX = /^\d{9}$/;
const CORREO_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function esDniValido(dni) {
  return DNI_REGEX.test(String(dni || "").trim());
}

function esTelefonoValido(telefono) {
  return !telefono || TELEFONO_REGEX.test(String(telefono).trim());
}

function esCorreoValido(correo) {
  return !correo || CORREO_REGEX.test(String(correo).trim());
}

function esNombreValido(nombre) {
  return typeof nombre === "string" && nombre.trim().length >= 2;
}

function esPasswordValido(password) {
  return typeof password === "string" && password.length >= 6;
}

function fechasCoherentes(inicio, fin) {
  if (!inicio || !fin) return false;
  const a = new Date(`${inicio}T00:00:00`);
  const b = new Date(`${fin}T00:00:00`);
  return !Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && b >= a;
}

function validarCliente(cliente) {
  const errores = [];
  if (!esDniValido(cliente.dni)) errores.push("El DNI debe tener exactamente 8 dígitos.");
  if (!esNombreValido(cliente.nombres)) errores.push("Los nombres son obligatorios.");
  if (!esNombreValido(cliente.apellidos)) errores.push("Los apellidos son obligatorios.");
  if (!esTelefonoValido(cliente.telefono)) errores.push("El teléfono debe tener 9 dígitos.");
  if (!esCorreoValido(cliente.correo)) errores.push("El correo no tiene un formato válido.");
  return errores;
}

function validarMembresia(membresia) {
  const errores = [];
  if (!["Clásico", "Oro", "VIP", "Platino"].includes(membresia.tipo)) {
    errores.push("El tipo de membresía no es válido.");
  }
  if (!fechasCoherentes(membresia.fecha_inicio, membresia.fecha_fin)) {
    errores.push("La fecha fin debe ser igual o posterior a la fecha inicio.");
  }
  return errores;
}

function validarUsuario(usuario) {
  const errores = [];
  if (!esNombreValido(usuario.nombres)) errores.push("Los nombres son obligatorios.");
  if (!esNombreValido(usuario.apellidos)) errores.push("Los apellidos son obligatorios.");
  if (!esCorreoValido(usuario.correo) || !usuario.correo) errores.push("El correo no es válido.");
  if (usuario.password !== undefined && !esPasswordValido(usuario.password)) {
    errores.push("La contraseña debe tener al menos 6 caracteres.");
  }
  if (!["Administrador", "Gerente", "Atención al Cliente", "Atencion", "Usuario"].includes(usuario.rol)) {
    errores.push("El rol no es válido.");
  }
  return errores;
}

function estadoMembresia(membresia, ahora = new Date()) {
  const fin = new Date(`${membresia.fecha_fin}T23:59:59`);
  return fin >= ahora ? "Activa" : "Vencida";
}

module.exports = {
  esDniValido,
  esTelefonoValido,
  esCorreoValido,
  esNombreValido,
  esPasswordValido,
  fechasCoherentes,
  validarCliente,
  validarMembresia,
  validarUsuario,
  estadoMembresia
};
