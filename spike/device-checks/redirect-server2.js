// Second redirect matrix: host change, A->B->A, same-origin path change, cookies.
// Hosts as seen from the virtual device: H1 = 10.0.2.2 (desktop loopback), H2 = 172.18.0.1 (a local bridge, not the LAN).
const http = require("http");
const H1 = "10.0.2.2",
  H2 = "172.18.0.1",
  A = 18731,
  B = 18732;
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
http.createServer(handler(`A@1`)).listen(A, "127.0.0.1");
http.createServer(handler(`B@1`)).listen(B, "127.0.0.1");
http.createServer(handler(`A@2`)).listen(A, H2);
console.log("listening");
