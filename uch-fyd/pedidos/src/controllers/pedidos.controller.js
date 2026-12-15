
function crearPedidosController(service) {
  return {
    async crear(req, res, next) {
      try {
        // 1. Obtener los datos: el usuarioId viene del Gateway (header,
        // ya validado contra el JWT), el resto del body del cliente.
        const usuarioId = req.headers["x-usuario-id"];
        const nombreCliente = req.headers["x-usuario-nombre"] || "";
        // Clave de idempotencia (opcional): la manda el frontend por header
        // para que un reintento del mismo pedido no cree uno duplicado.
        const idempotencyKey = req.headers["idempotency-key"] || null;
        const { articuloId, cantidad } = req.body;

        // 2. Validar los datos recibidos
        if (
          !usuarioId ||
          !Number.isInteger(articuloId) ||
          articuloId <= 0 ||
          !Number.isInteger(cantidad) ||
          cantidad <= 0
        ) {
          return res.status(400).json({
            error: "Datos del pedido inválidos"
          });
        }

        // 3. Llamar al Service para crear el pedido
        const resultado = await service.crearPedido({
          usuarioId,
          nombreCliente,
          articuloId,
          cantidad,
          idempotencyKey
        });

        // 4. Devolver la respuesta HTTP
        return res.status(resultado.status).json(resultado.body);

      } catch (error) {
        // 5. Enviar errores inesperados al middleware
        next(error);
      }
    },

    async obtener(req, res, next) {
      try {
        const pedidoId = Number(req.params.id);
        if (!Number.isInteger(pedidoId) || pedidoId <= 0) {
          return res.status(400).json({ error: "id de pedido inválido" });
        }
        const resultado = await service.obtenerPedido(pedidoId);
        return res.status(resultado.status).json(resultado.body);
      } catch (error) {
        next(error);
      }
    },

    async listar(req, res, next) {
      try {
        const resultado = await service.listarPedidos();
        return res.status(resultado.status).json(resultado.body);
      } catch (error) {
        next(error);
      }
    },

    // Historial real del usuario logueado (no confundir con el "listar" de
    // arriba, que es el listado completo solo para admin). El Gateway valida
    // el JWT y manda el id del usuario en el header X-Usuario-Id.
    async listarPropios(req, res, next) {
      try {
        const usuarioId = req.headers["x-usuario-id"];
        if (!usuarioId) {
          return res.status(401).json({ error: "No autenticado" });
        }
        const resultado = await service.listarPedidosDeUsuario(usuarioId);
        return res.status(resultado.status).json(resultado.body);
      } catch (error) {
        next(error);
      }
    }
  };
}

module.exports = { crearPedidosController };
