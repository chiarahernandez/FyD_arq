
// Migración puntual: agrega la columna idempotency_key a la tabla pedidos
// en una base ya existente (init.sql solo corre CREATE TABLE IF NOT EXISTS,
// así que no toca tablas que ya están creadas).
//
// Es idempotente a propósito (je): si la columna ya existe, no hace nada.
// Se puede correr las veces que haga falta sin romper nada.
//
// Uso (con el contenedor de pedidos levantado, reutiliza su mismo .env):
//   docker compose exec pedidos node src/scripts/migrar-idempotencia.js

const { crearPool } = require("../config/db");

async function main() {
  const pool = crearPool();

  try {
    const [columnas] = await pool.query(
      `SELECT COUNT(*) AS existe
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'pedidos'
         AND column_name = 'idempotency_key'`
    );

    if (columnas[0].existe > 0) {
      console.log("La columna idempotency_key ya existe. No hay nada para migrar.");
      return;
    }

    await pool.query(
      `ALTER TABLE pedidos
       ADD COLUMN idempotency_key VARCHAR(100) NULL,
       ADD UNIQUE KEY uq_pedidos_idempotency_key (idempotency_key)`
    );

    console.log("Listo: columna idempotency_key agregada a pedidos.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Error al migrar:", err.message);
  process.exit(1);
});
