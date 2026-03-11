import { watch } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const ROOT = process.cwd();
const HOST = process.env.HOST || "127.0.0.1";
const DEFAULT_PORT = Number(process.env.PORT || 3000);
const MAX_PORT_ATTEMPTS = 20;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
};

const WATCH_PATHS = [
  "account.html",
  "cart.html",
  "contact.html",
  "index.html",
  "products.html",
  path.join("css"),
  path.join("images"),
  path.join("js"),
  path.join("scripts"),
];

const liveReloadClients = new Set();
const watchers = [];
let activePort = DEFAULT_PORT;
let hasStarted = false;

const LIVE_RELOAD_SNIPPET = [
  "<script>",
  "(() => {",
  '  const source = new EventSource(`${window.location.protocol}//${window.location.host}/__dev/events`);',
  '  source.addEventListener("reload", () => {',
  "    window.location.reload();",
  "  });",
  "  source.onerror = () => {",
  "    source.close();",
  "    setTimeout(() => window.location.reload(), 500);",
  "  };",
  "})();",
  "</script>",
].join("\n");

function toFilePath(urlPath) {
  const rawPath = urlPath === "/" ? "/index.html" : urlPath;
  const decodedPath = decodeURIComponent(rawPath.split("?")[0]);
  const normalized = path
    .normalize(decodedPath)
    .replace(/^([.][.][\\/])+/, "")
    .replace(/^[\\/]+/, "");
  return path.join(ROOT, normalized);
}

async function readFileSafe(filePath) {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(ROOT))) return null;

  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      return readFileSafe(path.join(resolved, "index.html"));
    }

    const data = await fs.readFile(resolved);
    return { data, filePath: resolved };
  } catch {
    return null;
  }
}

function injectLiveReload(htmlBuffer) {
  const html = htmlBuffer.toString("utf8");
  if (html.includes("/__dev/events")) return htmlBuffer;

  if (html.includes("</body>")) {
    return Buffer.from(html.replace("</body>", `${LIVE_RELOAD_SNIPPET}\n  </body>`), "utf8");
  }

  return Buffer.from(`${html}\n${LIVE_RELOAD_SNIPPET}`, "utf8");
}

function broadcastReload(changedPath) {
  for (const res of liveReloadClients) {
    res.write("event: reload\n");
    res.write(`data: ${JSON.stringify({ path: changedPath })}\n\n`);
  }
}

async function startWatchers() {
  let timeoutId = null;
  const queueReload = (changedPath) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => {
      console.log(`Reloading clients after change: ${changedPath}`);
      broadcastReload(changedPath);
    }, 50);
  };

  for (const relPath of WATCH_PATHS) {
    const absolutePath = path.join(ROOT, relPath);
    let stat;
    try {
      stat = await fs.stat(absolutePath);
    } catch {
      continue;
    }

    const watcher = watch(absolutePath, { recursive: stat.isDirectory() }, (_eventType, fileName) => {
      const changedPath = fileName ? path.join(relPath, String(fileName)) : relPath;
      queueReload(changedPath);
    });

    watcher.on("error", (error) => {
      console.error(`Watcher error on ${relPath}: ${error?.message || error}`);
    });
    watchers.push(watcher);
  }
}

function stopWatchers() {
  while (watchers.length > 0) {
    watchers.pop()?.close();
  }
}

async function listenWithFallback(server, host, startPort) {
  let port = startPort;

  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt += 1) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off("listening", onListening);
          reject(error);
        };

        const onListening = () => {
          server.off("error", onError);
          resolve();
        };

        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
      });

      return port;
    } catch (error) {
      if (error?.code !== "EADDRINUSE") throw error;
      port += 1;
    }
  }

  throw new Error(`Could not find an open port starting from ${startPort}`);
}

const server = http.createServer(async (req, res) => {
  if ((req.url || "/").startsWith("/__dev/events")) {
    res.writeHead(200, {
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream",
    });
    res.write("retry: 300\n\n");
    liveReloadClients.add(res);
    req.on("close", () => {
      liveReloadClients.delete(res);
    });
    return;
  }

  const file = await readFileSafe(toFilePath(req.url || "/"));
  if (!file) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(file.filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-cache" });
  if (ext === ".html") {
    res.end(injectLiveReload(file.data));
    return;
  }

  res.end(file.data);
});

async function main() {
  activePort = await listenWithFallback(server, HOST, DEFAULT_PORT);
  hasStarted = true;
  if (activePort !== DEFAULT_PORT) {
    console.log(`Port ${DEFAULT_PORT} is busy, switched to ${activePort}`);
  }
  console.log(`Dev server running at http://${HOST}:${activePort}`);
  await startWatchers();
}

server.on("error", (error) => {
  if (!hasStarted && error?.code === "EADDRINUSE") return;
  console.error(error?.stack || String(error));
  stopWatchers();
  process.exit(1);
});

process.on("SIGINT", () => {
  stopWatchers();
  server.close(() => process.exit(0));
});

process.on("SIGTERM", () => {
  stopWatchers();
  server.close(() => process.exit(0));
});

main().catch((error) => {
  console.error(error?.stack || String(error));
  stopWatchers();
  process.exit(1);
});