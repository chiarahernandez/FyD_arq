
// Test manual de la lógica de idempotencia de crearPedido (sin framework:
// este repo no tiene jest/mocha instalado). No necesita la base de datos
// ni los otros microservicios: repo/http/resolverInstancia se mockean, así
// que corre en cualquier lado, incluso sin la stack levantada.
//
// Uso: node src/services/pedidos.service.idempotencia.test.js
//
// Sirve también como documentación viva de los 3 escenarios que cubre la
// solución de idempotencia (útil para defenderla en la expo):
//   1) Un pedido normal, sin clave, sigue funcionando igual que antes.
//   2) Un reintento con la MISMA clave (timeout + reintento del usuario)
//      no crea un segundo pedido ni reserva stock de nuevo.
//   3) Una carrera real (dos requests con la misma clave llegando casi al
//      mismo tiempo) no rompe: la UNIQUE de la DB frena la segunda
//      inserción, se libera el stock que esa instancia reservó de más, y
//      se devuelve el pedido que sí ganó la inserción.

const assert = require("node:assert/strict");
const { crearPedidosService } = require("./pedidos.service");

function crearMocks() {
  const pedidosGuardados = [];
  let siguienteId = 1000;
  const contadores = { pool: 0, reservar: 0, liberar: 0 };

  const repo = {
    async crear(datos) {
      const id = siguienteId++;
      pedidosGuardados.push({ id, ...datos });
      return id;
    },
    async buscarPorIdempotencyKey(key) {
      if (!key) return null;
      const encontrado = pedidosGuardados.find((p) => p.idempotencyKey === key);
      if (!encontrado) return null;
      return {
        id: encontrado.id,
        precio_historico: encontrado.precioUnitario,
        importe_total: encontrado.importeTotal
      };
    }
  };

  const http = {
    async post(url) {
      if (url.endsWith("/pool/ejecutar")) {
        contadores.pool++;
        return { data: { estado: "aceptada" } };
      }
      if (url.endsWith("/stock/reservar")) {
        contadores.reservar++;
        return { status: 200, data: {} };
      }
      if (url.includes("/stock/") && url.endsWith("/liberar")) {
        contadores.liberar++;
        return { data: {} };
      }
      throw new Error(`POST no esperado en el mock: ${url}`);
    },
    async get(url) {
      if (url.includes("/precio")) return { data: { precio: 100 } };
      throw new Error(`GET no esperado en el mock: ${url}`);
    }
  };

  const resolverInstancia = async (nombre) => `http://${nombre}`;

  return { repo, http, resolverInstancia, contadores, pedidosGuardados };
}

async function testPedidoNormalSinClave() {
  const { repo, http, resolverInstancia, contadores } = crearMocks();
  const service = crearPedidosService({ repo, resolverInstancia, http });

  const resultado = await service.crearPedido({
    usuarioId: "u1",
    nombreCliente: "Lautaro",
    articuloId: 1,
    cantidad: 2
  });

  assert.equal(resultado.status, 201);
  assert.equal(contadores.reservar, 1);
  console.log("OK  1) pedido normal sin clave: crea 1 pedido, reserva stock 1 vez");
}

async function testMismaClaveNoDuplica() {
  const { repo, http, resolverInstancia, contadores } = crearMocks();
  const service = crearPedidosService({ repo, resolverInstancia, http });
  const clave = "intento-abc-123";

  const primera = await service.crearPedido({
    usuarioId: "u1", nombreCliente: "Lautaro", articuloId: 1, cantidad: 2, idempotencyKey: clave
  });

  // Reintento: timeout del lado del cliente, el usuario vuelve a apretar
  // "Pedir" y ProductCard reusa la MISMA clave porque el intento anterior
  // nunca se confirmó como exitoso.
  const segunda = await service.crearPedido({
    usuarioId: "u1", nombreCliente: "Lautaro", articuloId: 1, cantidad: 2, idempotencyKey: clave
  });

  assert.equal(primera.body.pedidoId, segunda.body.pedidoId, "debe devolver el mismo pedidoId");
  assert.equal(contadores.reservar, 1, "no debe reservar stock una segunda vez");
  assert.equal(contadores.pool, 1, "no debe pedirle al Pool una segunda vez");
  console.log("OK  2) reintento con la misma clave: no duplica el pedido ni la reserva de stock");
}

async function testCarreraDeInsercionSimultanea() {
  const { http, resolverInstancia, contadores } = crearMocks();

  // repo "especial": simula que, al momento del chequeo del paso 0, la otra
  // instancia TODAVÍA no había insertado (ambas ven null ahí, como pasaría
  // de verdad en una carrera real) -> esta instancia sigue de largo, reserva
  // stock, y recién al INSERT se entera de que perdió la carrera (la otra
  // ya insertó, la restricción UNIQUE rechaza esta). Ahí sí,
  // buscarPorIdempotencyKey ya encuentra al ganador.
  let vecesConsultada = 0;
  const repo = {
    async crear() {
      const err = new Error("Duplicate entry for key 'uq_pedidos_idempotency_key'");
      err.code = "ER_DUP_ENTRY";
      throw err;
    },
    async buscarPorIdempotencyKey(key) {
      vecesConsultada++;
      if (key !== "clave-carrera") return null;
      if (vecesConsultada === 1) return null; // chequeo del paso 0: todavía no existía
      return { id: 2024, precio_historico: 100, importe_total: 200 }; // tras el INSERT fallido
    }
  };

  const service = crearPedidosService({ repo, resolverInstancia, http });

  const resultado = await service.crearPedido({
    usuarioId: "u1", nombreCliente: "Lautaro", articuloId: 1, cantidad: 2, idempotencyKey: "clave-carrera"
  });

  assert.equal(resultado.status, 201);
  assert.equal(resultado.body.pedidoId, 2024, "debe devolver el pedido que ganó la carrera, no tirar error");
  assert.equal(contadores.liberar, 1, "debe liberar el stock reservado de más por la instancia que perdió la carrera");
  console.log("OK  3) carrera entre dos inserciones simultáneas: libera el stock de más y devuelve el pedido ganador");
}

async function main() {
  await testPedidoNormalSinClave();
  await testMismaClaveNoDuplica();
  await testCarreraDeInsercionSimultanea();
  console.log("\nTodos los tests de idempotencia pasaron.");
}

main().catch((err) => {
  console.error("\nFALLÓ un test:", err.message);
  process.exit(1);
});
