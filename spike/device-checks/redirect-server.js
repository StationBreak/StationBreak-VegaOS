// Port A answers the requested redirect code to port B (another origin); port B records what reaches it.
const http = require("http");
// SB_LISTEN=0.0.0.0 exposes the servers on the LAN for a stick; synthetic data only. SB_REDIRECT_HOST is the address the device uses.
const LISTEN = process.env.SB_LISTEN || "127.0.0.1";
const HOST = process.env.SB_REDIRECT_HOST || "10.0.2.2";
const A = 18731,
  B = 18732;
const has = (req, h) => (req.headers[h] ? "YES" : "no");
const body = (req, done) => {
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", () => done(b));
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
    const code = Number(
      new URL(req.url, "http://x").searchParams.get("code") || 302,
    );
    body(req, (b) => {
      console.log(
        `A    ${req.method} ${req.url} auth=${has(req, "authorization")} body=${b.length}`,
      );
      res.writeHead(code, {
        Location: `http://${HOST}:${B}/target${req.url.slice(6)}`,
      });
      res.end();
    });
  })
  .listen(A, LISTEN);
http
  .createServer((req, res) => {
    body(req, (b) => {
      const leak = b.includes("synthetic-secret")
        ? "BODY-LEAKED"
        : `body=${b.length}`;
      console.log(
        `B    ${req.method} ${req.url} auth=${has(req, "authorization")} ${leak}`,
      );
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("target");
    });
  })
  .listen(B, LISTEN);
console.log("listening", A, B);
