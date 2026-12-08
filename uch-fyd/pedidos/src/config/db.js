
const mysql = require("mysql2/promise");
const fs = require("node:fs");

// El cert de la CA de Aiven no es secreto (es público), pero en Render un servicio
// Docker no puede leer archivos fuera de su rootDir (no hay volumen ./certs como en
// docker-compose). Por eso se admite pasarlo directo como texto por env var.
// Local (docker-compose): se sigue usando DB_CA_PATH -> /run/certs/... (sin cambios).
// Render: se setea DB_CA_PEM con el contenido del .pem.
function leerCA() {
  if (process.env.DB_CA_PEM) return process.env.DB_CA_PEM;
  return fs.readFileSync(process.env.DB_CA_PATH, "utf8");
}

function crearPool() {
  const port = Number(process.env.DB_PORT);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("DB_PORT debe contener un puerto válido");
  }

  return mysql.createPool({
    host: process.env.DB_HOST,
    port,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
    ssl: {
      ca: leerCA(),
      rejectUnauthorized: true,
      verifyIdentity: true,
    },
  });
}

module.exports = { crearPool };
