
const express = require("express");
const axios = require("axios");

// Configuración
const { crearPool } = require("./config/db");
const { registrarServicio } = require("./config/consul");

// Capas de la arquitectura
const { crearPedidoRepository } = require("./repositories/pedido.repository");
const { crearPedidosService } = require("./services/pedidos.service");
const { crearPedidosController } = require("./controllers/pedidos.controller");
const { crearPedidosRoutes } = require("./routes/pedidos.routes");
const { crearPublicadorEventos } = require("./services/pedidosEvents.service");

// Manejo de errores
const errorHandler = require("./middlewares/errorHandler");

const app = express();
app.use(express.json());

let consul;

// Descubre la URL de otro microservicio.
// - Local (docker-compose): no hay <NOMBRE>_URL seteada -> se resuelve vía Consul, como siempre.
// - Producción (Render): cada <NOMBRE>_URL viene seteada en render.yaml con la URL
//   pública del servicio (un Web Service free no puede recibir tráfico de red
//   privada, así que no hay forma interna que evite pasar por su URL pública).
//   Consul ni se consulta en ese caso.
async function resolverInstancia(nombreServicio) {
  const urlFija = process.env[`${nombreServicio.toUpperCase()}_URL`];
  if (urlFija) {
    return urlFija.startsWith("http") ? urlFija.replace(/\/$/, "") : `http://${urlFija}`;
  }

  const servicios = await consul.health.service({
    service: nombreServicio,
    passing: true
  });

  if (!servicios || servicios.length === 0) {
    throw new Error(
      `No hay instancias disponibles de ${nombreServicio}`
    );
  }

  const s = servicios[0].Service;
  return `http://${s.Address}:${s.Port}`;
}

// Endpoint de salud
app.get("/health", (_, res) => {
  res.sendStatus(200);
});

// Inicializar el microservicio
async function iniciar() {
  try {
    // 1. Conexión a MySQL
    const pool = crearPool();
    await pool.query("SELECT 1");

    console.log("Conexión a MySQL (TiDB Cloud) verificada");

    // Migración idempotente: agrega nombre_cliente si todavía no existe.
    const [columnas] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedidos' AND COLUMN_NAME = 'nombre_cliente'`
    );
    if (columnas.length === 0) {
      await pool.query(
        "ALTER TABLE pedidos ADD COLUMN nombre_cliente VARCHAR(150) NOT NULL DEFAULT '' AFTER usuario_id"
      );
      console.log("Migración aplicada: columna nombre_cliente agregada a pedidos");
    }

    // 2. Repository
    const repo = crearPedidoRepository(pool);

    // 3. Eventos (RabbitMQ, best effort: si falla, Pedidos sigue funcionando)
    const eventos = crearPublicadorEventos();
    await eventos.conectar();

    // 4. Service
    const service = crearPedidosService({
      repo,
      resolverInstancia,
      http: axios,
      eventos
    });

    // 5. Controller
    const controller = crearPedidosController(service);

    // 6. Routes
    app.use(crearPedidosRoutes(controller));

    // 7. Middleware de errores
    app.use(errorHandler);

    // 8. Iniciar servidor y registrar en Consul
    // En Render (Web Service gratis) el puerto real lo asigna la plataforma vía PORT.
    // En local (docker-compose) no hay PORT seteada y se usa el 3004 de siempre.
    const PORT = process.env.PORT || 3004;
    app.listen(PORT, () => {
      consul = registrarServicio({
        nombre: "pedidos",
        puerto: PORT
      });

      console.log(`Pedidos escuchando en ${PORT}`);
    });

  } catch (error) {
    console.error(
      "No se pudo iniciar Pedidos:",
      error.message
    );

    process.exit(1);
  }
}

iniciar();
