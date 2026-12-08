const express = require("express");
const { crearPool } = require("./config/db");
const { registrarServicio } = require("./config/consul");
const { crearArticuloRepository } = require("./repositories/articulo.repository");
const { crearArticulosService } = require("./services/articulos.service");
const { crearArticulosController } = require("./controllers/articulos.controller");
const { crearArticulosRoutes } = require("./routes/articulos.routes");
const { suscribirseAEventosDeStock } = require("./services/stockEvents.service");
const errorHandler = require("./middlewares/errorHandler");

const app = express();
app.use(express.json());

async function iniciar() {
  const pool = crearPool();
  await pool.query("SELECT 1");
  console.log("Conexión a MySQL (TiDB Cloud) verificada");

  const repo = crearArticuloRepository(pool);
  const service = crearArticulosService(repo);
  const controller = crearArticulosController(service);

  app.use(crearArticulosRoutes(controller));
  app.get("/health", (_, res) => res.sendStatus(200));
  app.use(errorHandler);

  await suscribirseAEventosDeStock(repo); // Fase 4

  // En Render (Web Service gratis) el puerto real lo asigna la plataforma vía PORT.
  // En local (docker-compose) no hay PORT seteada y se usa el 3002 de siempre.
  const PORT = process.env.PORT || 3002;
  app.listen(PORT, () => {
    console.log(`Catálogo escuchando en el puerto ${PORT}`);
    registrarServicio({ nombre: "catalogo", puerto: PORT });
  });
}

iniciar().catch((error) => {
  console.error("No se pudo iniciar Catálogo:", error.message);
  process.exit(1);
});