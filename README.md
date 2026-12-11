# Atlantic City - Sistema Integrado de Gestión de Clientes

Sistema web piloto desarrollado para la EFSRT de IDAT con arquitectura de 3 capas:
presentación (HTML/CSS/JavaScript), aplicación (API REST en Node.js/Express) y datos
(persistencia automática en `data/db.json`).

## Requisitos

- Node.js 18 o superior
- npm

## Instalación y ejecución

```bash
npm install
npm start
```

Abra `http://localhost:3001`. El puerto puede cambiarse con `PORT`:

```bash
PORT=4000 npm start
```

## Usuarios de demostración

| Rol | Usuario | Contraseña |
|---|---|---|
| Administrador | `admin@atlanticcity.pe` | `admin123` |
| Gerente | `gerente@atlanticcity.pe` | `gerente123` |
| Atención al Cliente | `atencion@atlanticcity.pe` | `atencion123` |
| Usuario / Portal | `usuario@atlanticcity.pe` | `usuario123` |

## Pruebas

```bash
npm test
```

Las pruebas usan el ejecutor nativo `node --test` y validan las reglas centralizadas
de `validaciones.js`.
