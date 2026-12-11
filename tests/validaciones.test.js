/* Pruebas unitarias: cubren los formatos críticos y las reglas de fecha.
   Ejecutables mediante el runner nativo de Node.js. */

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  esDniValido,
  esTelefonoValido,
  esCorreoValido,
  esPasswordValido,
  fechasCoherentes,
  validarCliente,
  validarMembresia,
  estadoMembresia
} = require("../validaciones");

test("DNI acepta exactamente ocho dígitos", () => {
  assert.equal(esDniValido("45891234"), true);
  assert.equal(esDniValido("4589123"), false);
  assert.equal(esDniValido("4589123A"), false);
});

test("Teléfono acepta nueve dígitos o vacío", () => {
  assert.equal(esTelefonoValido("987654321"), true);
  assert.equal(esTelefonoValido(""), true);
  assert.equal(esTelefonoValido("98765432"), false);
});

test("Correo y contraseña cumplen formatos mínimos", () => {
  assert.equal(esCorreoValido("cliente@correo.pe"), true);
  assert.equal(esCorreoValido("correo-malo"), false);
  assert.equal(esPasswordValido("123456"), true);
  assert.equal(esPasswordValido("123"), false);
});

test("Fechas coherentes impide fin anterior al inicio", () => {
  assert.equal(fechasCoherentes("2026-01-01", "2026-12-31"), true);
  assert.equal(fechasCoherentes("2026-12-31", "2026-01-01"), false);
});

test("Cliente valida campos obligatorios y formatos", () => {
  const errores = validarCliente({
    dni: "12345678",
    nombres: "Ana",
    apellidos: "Salas",
    telefono: "912345678",
    correo: "ana@correo.pe"
  });
  assert.deepEqual(errores, []);
});

test("Membresía valida tipo y rango de fechas", () => {
  assert.deepEqual(validarMembresia({
    tipo: "VIP",
    fecha_inicio: "2026-01-01",
    fecha_fin: "2026-12-31"
  }), []);
  assert.notEqual(validarMembresia({
    tipo: "Inexistente",
    fecha_inicio: "2026-12-31",
    fecha_fin: "2026-01-01"
  }).length, 0);
});

test("Estado de membresía es Activa o Vencida", () => {
  const hoy = new Date("2026-12-11T12:00:00");
  assert.equal(estadoMembresia({ fecha_fin: "2026-12-31" }, hoy), "Activa");
  assert.equal(estadoMembresia({ fecha_fin: "2026-12-01" }, hoy), "Vencida");
});
