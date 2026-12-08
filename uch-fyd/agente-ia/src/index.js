const express = require("express");
const cors = require("cors");
const { obtenerResumen } = require("./datos");
const { generarRespuesta } = require("./ia");

const app = express();

const origenesPermitidos = (
  process.env.FRONTEND_ORIGINS || "http://localhost:5173,http://localhost:8080"
)
  .split(",")
  .map(origen => origen.trim());

app.use(
  cors({
    origin: origenesPermitidos,
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"]
  })
);

app.use(express.json({ limit: "10kb" }));

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.post("/agente/consultar", async (req, res) => {
  try {
    const { pregunta } = req.body || {};
    const autorizacion = req.headers.authorization || "";

    if (!autorizacion.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Debés iniciar sesión" });
    }

    const token = autorizacion.substring(7).trim();
    if (!token) {
      return res.status(401).json({ error: "Token inválido" });
    }

    if (typeof pregunta !== "string" || !pregunta.trim() || pregunta.length > 500) {
      return res.status(400).json({ error: "Ingresá hasta 500 caracteres" });
    }

    const datos = await obtenerResumen(token);

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "El servicio de IA no está configurado" });
    }

    const respuesta = await generarRespuesta(pregunta.trim(), datos);
    return res.json({ respuesta });
  } catch (error) {
    console.error("Error del asistente:", error.message);

    if (error.status === 401) {
      return res.status(401).json({ error: "Sesión inválida o vencida" });
    }
    if (error.status === 403) {
      return res.status(403).json({ error: "Se requiere rol de administrador" });
    }

    return res.status(503).json({ error: "No se pudo completar la consulta" });
  }
});

const PORT = 3010;
app.listen(PORT, () => {
  console.log(`Asistente disponible en puerto ${PORT}`);
});