// Second redirect matrix: host change, A->B->A, same-origin path change, cookies.
// Hosts as seen from the device: H1 = SB_REDIRECT_HOST (default 10.0.2.2, the virtual device's host), H2 = SB_HOST2, a second address of this workstation the device can reach (default 172.18.0.1, a local bridge). SB_LISTEN=0.0.0.0 for a stick. Synthetic data only.
const http = require("http");
const H1 = process.env.SB_REDIRECT_HOST || "10.0.2.2",
  H2 = process.env.SB_HOST2 || "172.18.0.1",
  A = 18731,
  B = 18732;
const LISTEN = process.env.SB_LISTEN || "127.0.0.1";
const has = (req, h) => (req.headers[h] ? "YES" : "no");
const read = (req, done) => {
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", () => done(b));
};
function handler(name) {
  return (req, res) =>
    read(req, (body) => {
      const u = new URL(req.url, "http://x");
      if (u.pathname === "/report") {
        console.log("REPORT\n" + body);
        return res.end("ok");
      }
      console.log(
        `${name} ${req.method} ${req.url} auth=${has(req, "authorization")} cookie=${has(req, "cookie")} body=${body.includes("synthetic-secret") ? "SECRET" : body.length}`,
      );
      const c = u.searchParams.get("case");
      const go = (code, loc, extra = {}) => {
        res.writeHead(code, { Location: loc, ...extra });
        res.end();
      };
      if (u.pathname === "/start" && c === "host")
        return go(302, `http://${H2}:${A}/target?case=host`);
      if (u.pathname === "/start" && c === "host307")
        return go(307, `http://${H2}:${A}/target?case=host307`);
      if (u.pathname === "/start" && c === "aba")
        return go(302, `http://${H1}:${B}/bounce?case=aba`);
      if (u.pathname === "/bounce" && c === "aba")
        return go(302, `http://${H1}:${A}/final?case=aba`);
      if (u.pathname === "/start" && c === "path")
        return go(302, `/elsewhere?case=path`);
      if (u.pathname === "/start" && c === "cookie")
        return go(302, `/after?case=cookie`, {
          "Set-Cookie": "sid=synthetic; Path=/",
        });
      if (u.pathname === "/start" && c === "perm")
        return go(301, `http://${H1}:${B}/moved?case=perm`);
      if (c === "cacheable") {
        res.writeHead(200, {
          "Content-Type": "text/plain",
          "Cache-Control": "public, max-age=600",
          ETag: '"v1"',
        });
        return res.end("cacheable");
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("target");
    });
}
http.createServer(handler(`A@1`)).listen(A, LISTEN);
http.createServer(handler(`B@1`)).listen(B, LISTEN);
// Only the virtual-device setup (loopback) needs a separate listener for H2. On a stick, H2 is another name for the
// address the servers already listen on, and a second bind to it would fail.
if (LISTEN === "127.0.0.1") {
  http.createServer(handler(`A@2`)).listen(A, H2);
}
console.log("listening");
