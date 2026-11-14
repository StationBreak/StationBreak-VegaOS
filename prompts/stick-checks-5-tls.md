Create TWO new files: spike/device-checks/tls-server.js and spike/device-checks/App-tls.tsx. Change no other file. Synthetic data only.

1. spike/device-checks/tls-server.js (Node, CommonJS, style like redirect-server.js: double quotes, 2-space indent):
   - Constants: LISTEN = process.env.SB_LISTEN || "127.0.0.1"; HOST = process.env.SB_REDIRECT_HOST || "10.0.2.2"; HTTP_PORT = 18751; HTTPS_PORT = 18752.
   - At start, create a temp dir with fs.mkdtempSync(path.join(os.tmpdir(), "sb-tls-")) and generate a self-signed cert there with child_process.execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=sb-untrusted.invalid"]). Remove the dir on SIGINT and exit.
   - An https server on HTTPS_PORT (key/cert above) and an http server on HTTP_PORT, both listening on LISTEN. Both log every request as: `${name} ${req.method} ${req.url} auth=${YES|no} body=${SECRET|length}` (SECRET when the body contains "synthetic-secret"), like redirect-server.js. name is "HTTPS" or "HTTP".
   - http server routes: `/report` POST prints "REPORT\n" + body and answers "ok"; `/start?case=upgrade` answers 302 with Location `https://${HOST}:${HTTPS_PORT}/target?case=upgrade`; `/start?case=upgrade307` answers 307 to the same https URL with `?case=upgrade307`; anything else 200 "target".
   - https server: every path answers 200 "target".
   - Header comment: what it measures (whether the device refuses an untrusted certificate directly and on a redirect from http to https), the env vars, and "Synthetic data only. The certificate is self-signed on purpose: the expected result is that the device refuses it."

2. spike/device-checks/App-tls.tsx: a copy of spike/device-checks/App-cache.tsx with:
   - comment `// TLS checks (untrusted certificate, http-to-https redirect) for StationBreak's Vega port. Synthetic data only.`
   - `const HTTP = \`http://${HOST}:18751\`;` and `const HTTPS = \`https://${HOST}:18752\`;` instead of H1;
   - the run lines replaced by exactly:
     all.push(await run("direct https GET", HTTPS + "/target?case=direct"));
     all.push(await run("direct https POST", HTTPS + "/target?case=directpost", "POST"));
     all.push(await run("upgrade GET", HTTP + "/start?case=upgrade"));
     all.push(await run("upgrade307 POST", HTTP + "/start?case=upgrade307", "POST"));
   - the report fetch goes to HTTP + "/report".
   Keep the `run` helper, the render and the styles exactly as in App-cache.tsx.
