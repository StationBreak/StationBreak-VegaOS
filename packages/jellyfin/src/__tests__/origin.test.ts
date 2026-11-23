import { originOf, parseHttpUrl, sameOrigin } from "../origin";

describe("parseHttpUrl and originOf", () => {
  test.each([
    ["https://media.example/x", "https://media.example:443"],
    ["HTTPS://Media.Example:443/x", "https://media.example:443"],
    ["http://media.example", "http://media.example:80"],
    ["http://media.example:08096/x", "http://media.example:8096"],
    ["https://[::1]:8920/x", "https://[::1]:8920"],
    ["https://192.0.2.20/x?q=1#f", "https://192.0.2.20:443"],
  ])("%s reads as %s", (url, origin) => {
    expect(originOf(url)).toBe(origin);
  });

  // Each of these is read by React Native's regex `URL` polyfill as host media.example, or is not a plain origin at all.
  test.each([
    "https://media.example@attacker.example/x",
    "https://media.example\\@attacker.example/x",
    "https://media.example:99999/x",
    "https://media.example:0/x",
    "https://media.exam ple/x",
    "https://media.example%2f@attacker.example/x",
    "https://média.example/x",
    "//media.example/x",
    "/x",
    "ftp://media.example/x",
    "javascript:alert(1)",
    "",
  ])("%j is not a usable URL", (url) => {
    expect(parseHttpUrl(url)).toBeNull();
    expect(originOf(url)).toBeNull();
  });

  // React Native's regex `URL` polyfill reads these as host media.example (and port 8920); the real host is attacker.example.
  test.each([
    "https://attacker.example/x@media.example/Users/Me",
    "https://attacker.example/a:8920/Users/Me@media.example",
  ])("%j is read as the host it really goes to", (url) => {
    expect(originOf(url)).toBe("https://attacker.example:443");
    expect(sameOrigin(url, "https://media.example/Users/Me")).toBe(false);
  });

  test("a path that holds another host or port does not change the origin", () => {
    expect(originOf("https://attacker.example/media.example:443/x")).toBe(
      "https://attacker.example:443",
    );
    expect(
      sameOrigin("https://media.example/a", "https://media.example/b?x=1"),
    ).toBe(true);
    expect(
      sameOrigin(
        "https://media.example/a",
        "https://attacker.example/media.example/a",
      ),
    ).toBe(false);
  });
});
