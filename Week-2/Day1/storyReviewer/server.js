const http = require("http");
const fs = require("fs");
const path = require("path");

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8000);
const n8nUrl = new URL(process.env.N8N_URL || "http://127.0.0.1:5678");
const root = __dirname;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function proxyWebhook(request, response) {
  const target = new URL(request.url, n8nUrl);
  const proxyRequest = http.request(
    target,
    {
      method: request.method,
      headers: {
        ...request.headers,
        host: target.host,
      },
    },
    (proxyResponse) => {
      response.writeHead(
        proxyResponse.statusCode || 502,
        proxyResponse.headers,
      );
      proxyResponse.pipe(response);
    },
  );

  proxyRequest.on("error", (error) => {
    console.error("n8n proxy error:", error.message);
    response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("The n8n service is unavailable.");
  });

  request.pipe(proxyRequest);
}

function proxyN8nHealth(response) {
  const target = new URL("/healthz", n8nUrl);
  const healthRequest = http.get(target, (healthResponse) => {
    response.writeHead(healthResponse.statusCode || 502, {
      "Content-Type": "application/json; charset=utf-8",
    });
    healthResponse.pipe(response);
  });

  healthRequest.on("error", () => {
    response.writeHead(502, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ status: "unavailable" }));
  });
}

function serveStatic(request, response) {
  const requestedPath = request.url.split("?")[0];
  const relativePath = requestedPath === "/" ? "index.html" : requestedPath.slice(1);
  const filePath = path.resolve(root, relativePath);

  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    response.end(data);
  });
}

http
  .createServer((request, response) => {
    if (request.url === "/n8n-health") {
      proxyN8nHealth(response);
      return;
    }

    if (request.url.startsWith("/webhook/")) {
      proxyWebhook(request, response);
      return;
    }

    serveStatic(request, response);
  })
  .listen(port, host, () => {
    console.log(`App running at http://${host}:${port}`);
    console.log(`Proxying webhooks to ${n8nUrl.origin}`);
  });
