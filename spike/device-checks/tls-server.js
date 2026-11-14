// Measures whether the device refuses an untrusted certificate: directly over
// https, and when an http request is redirected to https.
// SB_LISTEN = bind address (default 127.0.0.1), SB_REDIRECT_HOST = the address
// the device uses to reach this host (default 10.0.2.2).
// Synthetic data only. The certificate is self-signed on purpose: the expected
// result is that the device refuses it.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const http = require("http");
const https = require("https");

const LISTEN = process.env.SB_LISTEN || "127.0.0.1";
const HOST = process.env.SB_REDIRECT_HOST || "10.0.2.2";
const HTTP_PORT = 18751;
const HTTPS_PORT = 18752;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-tls-"));
const key = path.join(dir, "key.pem");
const cert = path.join(dir, "cert.pem");
execFileSync("openssl", [
  "req",
  "-x509",
  "-newkey",
  "rsa:2048",
  "-nodes",
  "-keyout",
  key,
  "-out",
  cert,
  "-days",
  "1",
  "-subj",
  "/CN=sb-untrusted.invalid",
]);

const has = (req, h) => (req.headers[h] ? "YES" : "no");
const body = (req, done) => {
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", () => done(b));
};
const log = (name, req, b) => {
  console.log(
    `${name} ${req.method} ${req.url} auth=${has(req, "authorization")} body=${b.includes("synthetic-secret") ? "SECRET" : b.length}`,
  );
};

http
  .createServer((req, res) => {
    if (req.url === "/report") {
      body(req, (b) => {
        console.log("REPORT\n" + b);
        res.end("ok");
      });
      return;
    }
    const url = new URL(req.url, "http://x");
    body(req, (b) => {
      log("HTTP", req, b);
      if (
        url.pathname === "/start" &&
        url.searchParams.get("case") === "upgrade"
      ) {
        res.writeHead(302, {
          Location: `https://${HOST}:${HTTPS_PORT}/target?case=upgrade`,
        });
        res.end();
        return;
      }
      if (
        url.pathname === "/start" &&
        url.searchParams.get("case") === "upgrade307"
      ) {
        res.writeHead(307, {
          Location: `https://${HOST}:${HTTPS_PORT}/target?case=upgrade307`,
        });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("target");
    });
  })
  .listen(HTTP_PORT, LISTEN);

https
  .createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (req, res) => {
      body(req, (b) => {
        log("HTTPS", req, b);
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("target");
      });
    },
  )
  .listen(HTTPS_PORT, LISTEN);

console.log("listening", HTTP_PORT, HTTPS_PORT);

process.on("SIGINT", () => {
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
});
