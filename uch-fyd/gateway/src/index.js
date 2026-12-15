
const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const { createProxyMiddleware } = require("http-proxy-middleware");
const Consul = require("consul");

const app = express();

// En local (docker-compose) no seteamos ALLOWED_ORIGINS y queda el default de Vite.
// En Render seteamos ALLOWED_ORIGINS con la URL pública del Static Site del front
// (una o varias, separadas por coma).
const origenesPermitidos = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: origenesPermitidos,
  methods: ["GET", "POST", "PATCH"],
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
}));

const consul = new Consul({ host: process.env.CONSUL_HOST });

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

  const servicios = await consul.health.service({ service: nombreServicio, passing: true });
  if (!servicios || servicios.length === 0) {
    throw new Error(`No hay instancias disponibles de ${nombreServicio}`);
  }
  const s = servicios[0].Service;
  return `http://${s.Address}:${s.Port}`;
}

function validarJWT(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.sendStatus(401);
  try {
    req.usuario = jwt.verify(auth.replace("Bearer ", ""), process.env.JWT_SECRET);
    next();
  } catch {
    res.sendStatus(401);
  }
}

function requireAdmin(req, res, next) {
  if (req.usuario?.rol !== "admin") {
    return res.status(403).json({ error: "esta acción requiere rol de administrador" });
  }
  next();
}

// --- Rutas de administración: JWT + rol admin. Van ANTES de los proxies genéricos,
// si no Express nunca llega a estas rutas más específicas (Fase 1.11). ---
app.patch("/auth/usuarios/:id/activar", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    const target = await resolverInstancia("auth");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: { "^/auth": "" },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo auth (activar):", error.message);
    res.status(503).json({ error: "servicio auth no disponible" });
  }
});

app.patch("/auth/usuarios/:id/rol", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    const target = await resolverInstancia("auth");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: { "^/auth": "" },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo auth (rol):", error.message);
    res.status(503).json({ error: "servicio auth no disponible" });
  }
});

app.post("/catalogo/articulos", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    const target = await resolverInstancia("catalogo");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: { "^/catalogo": "" },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo catalogo (POST /articulos):", error.message);
    res.status(503).json({ error: "servicio catalogo no disponible" });
  }
});

app.patch("/catalogo/articulos/:id/precio", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    const target = await resolverInstancia("catalogo");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: { "^/catalogo": "" },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo catalogo (PATCH precio):", error.message);
    res.status(503).json({ error: "servicio catalogo no disponible" });
  }
});

app.use("/auth", async (req, res, next) => {
  try {
    const target = await resolverInstancia("auth");
    createProxyMiddleware({ target, changeOrigin: true })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo auth (proxy genérico):", error.message);
    res.status(503).json({ error: "servicio auth no disponible" });
  }
});

// Listado de todos los pedidos (con nombre del cliente) — solo admin.
// Ruta exacta registrada ANTES del proxy genérico de /pedidos para que gane precedencia.
app.get("/pedidos", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    const target = await resolverInstancia("pedidos");
    createProxyMiddleware({ target, changeOrigin: true })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo pedidos (GET lista):", error.message);
    res.status(503).json({ error: "servicio pedidos no disponible" });
  }
});

// Historial real de pedidos del usuario logueado (no el listado completo de
// arriba, que es solo admin). Ruta exacta ANTES del proxy genérico de
// /pedidos para que gane precedencia (mismo motivo que el comentario de
// arriba en GET /pedidos).
app.get("/pedidos/mios", validarJWT, async (req, res, next) => {
  try {
    const target = await resolverInstancia("pedidos");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      on: {
        proxyReq: (proxyReq) => {
          proxyReq.setHeader("X-Usuario-Id", req.usuario.sub);
        },
      },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo pedidos (mios):", error.message);
    res.status(503).json({ error: "servicio pedidos no disponible" });
  }
});

app.use("/pedidos", validarJWT, async (req, res, next) => {
  try {
    const target = await resolverInstancia("pedidos");
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: { "^/": "/pedidos" },
      on: {
        proxyReq: (proxyReq) => {
          proxyReq.setHeader("X-Usuario-Id", req.usuario.sub);
          proxyReq.setHeader("X-Usuario-Nombre", req.usuario.nombre ?? "");
        },
      },
    })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo pedidos:", error.message);
    res.status(503).json({ error: "servicio pedidos no disponible" });
  }
});

// --- Blockchain: estado/verificación de un pedido y reintento manual (admin). ---
// Se pasan id y rol del usuario: el servicio deja ver solo pedidos propios, salvo admin.
function proxyBlockchain(req, res, next, target) {
  createProxyMiddleware({
    target,
    changeOrigin: true,
    on: {
      proxyReq: (proxyReq) => {
        proxyReq.setHeader("X-Usuario-Id", req.usuario.sub);
        proxyReq.setHeader("X-Usuario-Rol", req.usuario.rol ?? "");
      },
    },
  })(req, res, next);
}

app.get("/blockchain/pedidos/:id", validarJWT, async (req, res, next) => {
  try {
    proxyBlockchain(req, res, next, await resolverInstancia("blockchain"));
  } catch (error) {
    console.error("Error resolviendo blockchain:", error.message);
    res.status(503).json({ error: "servicio blockchain no disponible" });
  }
});

app.post("/blockchain/pedidos/:id/reintentar", validarJWT, requireAdmin, async (req, res, next) => {
  try {
    proxyBlockchain(req, res, next, await resolverInstancia("blockchain"));
  } catch (error) {
    console.error("Error resolviendo blockchain (reintentar):", error.message);
    res.status(503).json({ error: "servicio blockchain no disponible" });
  }
});

app.use("/catalogo", validarJWT, async (req, res, next) => {
  try {
    const target = await resolverInstancia("catalogo");
    createProxyMiddleware({ target, changeOrigin: true })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo catalogo (proxy genérico):", error.message);
    res.status(503).json({ error: "servicio catalogo no disponible" });
  }
});

app.use("/stock", validarJWT, async (req, res, next) => {
  try {
    const target = await resolverInstancia("stock");
    createProxyMiddleware({ target, changeOrigin: true })(req, res, next);
  } catch (error) {
    console.error("Error resolviendo stock:", error.message);
    res.status(503).json({ error: "servicio stock no disponible" });
  }
});

// En Render el puerto real lo asigna la plataforma vía PORT.
// En local (docker-compose) no hay PORT seteada y se usa el 3000 de siempre.
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`gateway en ${PORT}`));
