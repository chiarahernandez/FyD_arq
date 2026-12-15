-- Esquema de la base relacional (MySQL / TiDB Cloud). Se puede correr más de una vez:
-- no borra nada y no duplica los artículos de ejemplo.
CREATE DATABASE IF NOT EXISTS uchfyd;
USE uchfyd;

CREATE TABLE IF NOT EXISTS articulos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(150) NOT NULL,
  precio DECIMAL(10,2) NOT NULL,      -- columna de dominio Catálogo
  stock INT NOT NULL DEFAULT 0        -- columna de dominio Stock
);

-- Los ids de pedidos arrancan en 1000: los pedidos 1..999 pueden estar ya registrados en
-- el contrato de Sepolia (base anterior en Aiven). Reusar uno de esos ids haría que el
-- pedido nuevo aparezca como "Alterado" al compararlo con el hash viejo.
CREATE TABLE IF NOT EXISTS pedidos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id VARCHAR(100) NOT NULL,
  nombre_cliente VARCHAR(150) NOT NULL DEFAULT '',
  articulo_id INT NOT NULL,
  cantidad INT NOT NULL,
  precio_historico DECIMAL(10,2) NOT NULL,
  importe_total DECIMAL(10,2) NOT NULL DEFAULT 0,
  fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
  -- Clave de idempotencia (la genera el frontend por cada intento de compra):
  -- si llega un POST /pedidos repetido con la misma clave (doble click que
  -- se coló, timeout y reintento, reintento de red), esta restricción UNIQUE
  -- impide crear un segundo pedido para el mismo intento.
  idempotency_key VARCHAR(100) NULL,
  FOREIGN KEY (articulo_id) REFERENCES articulos(id),
  UNIQUE KEY uq_pedidos_idempotency_key (idempotency_key)
) AUTO_INCREMENT = 1000;

-- (La tabla registros_blockchain la crea el servicio blockchain al arrancar.)

INSERT IGNORE INTO articulos (id, nombre, precio, stock) VALUES
  (1, 'Producto A', 1500.00, 50),
  (2, 'Producto B', 890.50, 120),
  (3, 'Cuaderno', 2500.00, 30),
  (4, 'Lapicera', 1000.00, 40),
  (5, 'Lapicera Bic', 1500.00, 25);
