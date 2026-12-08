package com.uchfyd.pool;

import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import java.net.http.*;
import java.net.URI;

@Component
public class ConsulRegistration implements CommandLineRunner {
    // Local (docker-compose): CONSUL_HOST=consul -> se registra normalmente.
    // Producción (Render): no seteamos CONSUL_HOST porque ahí no corre Consul
    // (Pedidos descubre a Pool vía POOL_URL inyectada por Render). Si antes
    // intentábamos igual, un error de red acá tiraba una excepción desde
    // run() y Spring Boot abortaba el arranque entero: por eso ahora se
    // salta directamente si no hay CONSUL_HOST, y cualquier otro error al
    // registrar se loguea y no tumba la app (igual que en los servicios Node).
    @Override
    public void run(String... args) {
        String consulHost = System.getenv("CONSUL_HOST");
        if (consulHost == null || consulHost.isBlank()) {
            System.out.println("CONSUL_HOST no está seteado: se omite el registro en Consul (esperado en Render).");
            return;
        }

        String body = """
          {
            "Name": "pool",
            "Address": "pool",
            "Port": 3005,
            "Check": {
              "HTTP": "http://pool:3005/health",
              "Interval": "10s",
              "Timeout": "5s",
              "DeregisterCriticalServiceAfter": "30s"
            }
          }
        """;
        try {
            HttpClient client = HttpClient.newHttpClient();
            HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://" + consulHost + ":8500/v1/agent/service/register"))
                .PUT(HttpRequest.BodyPublishers.ofString(body))
                .build();
            client.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (Exception e) {
            System.err.println("Error al registrar pool en Consul: " + e.getMessage());
        }
    }
}