const GATEWAY_URL = process.env.GATEWAY_URL || "http://localhost:3000";

async function consultar(ruta, token) {
  const respuesta = await fetch(`${GATEWAY_URL}${ruta}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000)
  });

  if (respuesta.status === 401 || respuesta.status === 403) {
    const error = new Error("Acceso no autorizado");
    error.status = respuesta.status;
    throw error;
  }
  
  if (!respuesta.ok) throw new Error(`Error consultando ${ruta}`);
  
  return respuesta.json();
}

function numero(valor) {
  if (valor === null || valor === undefined || valor === "") {
    throw new Error("Dato numérico faltante");
  }
  const resultado = Number(valor);
  if (!Number.isFinite(resultado)) throw new Error("Dato numérico inválido");
  return resultado;
}

async function obtenerResumen(token) {
  // Primero valida el permiso administrativo consultando pedidos; luego obtiene artículos.
  const pedidos = await consultar("/pedidos", token);
  const articulos = await consultar("/catalogo/articulos", token);

  if (!Array.isArray(pedidos) || !Array.isArray(articulos)) {
    throw new Error("Formato de datos inesperado");
  }

  const UMBRAL_STOCK = 10;
  const cantidadesVendidas = {};

  for (const pedido of pedidos) {
    const id = String(pedido.articulo_id);
    cantidadesVendidas[id] = (cantidadesVendidas[id] || 0) + numero(pedido.cantidad);
  }

  const productos = articulos.map(articulo => ({
    id: articulo.id,
    nombre: articulo.nombre,
    precio: numero(articulo.precio),
    stock: numero(articulo.stock),
    unidadesVendidas: cantidadesVendidas[String(articulo.id)] || 0
  }));

  const productosStockBajo = productos
    .filter(p => p.stock < UMBRAL_STOCK)
    .sort((a, b) => a.stock - b.stock);

  const productosMasVendidos = [...productos]
    .filter(p => p.unidadesVendidas > 0)
    .sort((a, b) => b.unidadesVendidas - a.unidadesVendidas)
    .slice(0, 5);

  const importeTotal = pedidos.reduce(
    (total, pedido) => total + numero(pedido.importe_total), 0
  );

  const unidadesVendidas = pedidos.reduce(
    (total, pedido) => total + numero(pedido.cantidad), 0
  );

  return {
    fechaConsulta: new Date().toISOString(),
    periodo: "Todos los pedidos registrados",
    umbralStockBajo: UMBRAL_STOCK,
    totalPedidos: pedidos.length,
    totalArticulos: productos.length,
    totalUnidadesVendidas: unidadesVendidas,
    importeTotalRegistrado: Number(importeTotal.toFixed(2)),
    cantidadProductosStockBajo: productosStockBajo.length,
    productosStockBajo,
    productosMasVendidos,
    productos
  };
}

module.exports = { obtenerResumen };