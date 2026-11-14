Two small changes. Use search/replace edits.

A. Create spike/device-checks/App-round2.tsx as a copy of spike/device-checks/App-cache.tsx (same imports, same `HOST`/`H1`/`AUTH`, same `run` helper, same render and styles), with these differences only:
- Header comment: `// Second redirect matrix (host change, A-B-A, same-origin path, cookies) for StationBreak's Vega port. Synthetic data only.`
- Add below H1: `const B1 = \`http://${HOST}:18732\`;`
- Replace the five `all.push(await run(...))` lines with exactly these, in this order:
  all.push(await run("host GET", H1 + "/start?case=host"));
  all.push(await run("host307 POST", H1 + "/start?case=host307", "POST"));
  all.push(await run("aba GET", H1 + "/start?case=aba"));
  all.push(await run("path GET", H1 + "/start?case=path"));
  all.push(await run("cookie GET", H1 + "/start?case=cookie"));
  all.push(await run("cookie later same port", H1 + "/later?case=cookie-later"));
  all.push(await run("cookie later other port", B1 + "/later?case=cookie-port"));
Everything else stays as in App-cache.tsx.

B. In spike/device-checks/redirect-server2.js replace the block

// With SB_LISTEN=0.0.0.0 port A already answers on every address (H2 included), and a second bind would fail.
if (LISTEN !== "0.0.0.0") {

with

// Only the virtual-device setup (loopback) needs a separate listener for H2. On a stick, H2 is another name for the
// address the servers already listen on, and a second bind to it would fail.
if (LISTEN === "127.0.0.1") {
