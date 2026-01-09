// --- Smart HTTPS Live Server (Auto Retry + Fallback + Reload) ---
// Antony’s secure dev setup with mkcert + auto browser launch

import express from "express";
import https from "https";
import http from "http";
import fs from "fs";
import path from "path";
import livereload from "livereload";
import connectLivereload from "connect-livereload";
import open from "open";

const app = express();
const PORT = 5501;
const certPath = "/Users/antonywilsons/localhost-cert.pem";
const keyPath = "/Users/antonywilsons/localhost-key.pem";

const startServer = (server, protocol) => {
  server.listen(PORT, async () => {
    const url = `${protocol}://localhost:${PORT}/scanner.html`;
    console.log(`✅ ${protocol.toUpperCase()} Server running at ${url}`);
    console.log("🔁 Auto-reload active — edit your files to see updates!");
    try {
      await open(url);
    } catch (err) {
      console.warn("⚠️ Could not auto-open browser:", err.message);
    }
  });
};

// --- Live Reload Setup ---
const liveReloadServer = livereload.createServer();
liveReloadServer.watch(path.resolve("."));
app.use(connectLivereload());
liveReloadServer.server.once("connection", () => {
  setTimeout(() => liveReloadServer.refresh("/"), 100);
});

// --- Serve static files ---
app.use(express.static(path.resolve(".")));

// --- Try HTTPS first ---
try {
  console.log("🔐 Trying to start HTTPS server...");
  const options = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
  const httpsServer = https.createServer(options, app);
  startServer(httpsServer, "https");
} catch (err) {
  console.error("❌ HTTPS failed:", err.message);
  console.log("🔁 Falling back to HTTP (for now)...");

  const httpServer = http.createServer(app);
  startServer(httpServer, "http");
}