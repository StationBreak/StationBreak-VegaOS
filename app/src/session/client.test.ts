import { createAppTransport, createMediaServer } from "./client";
import { SessionHolder } from "./sessionHolder";
import { SessionService } from "./sessionService";

describe("the app's transport wiring", () => {
  it("says what the Vega spike showed: redirects are not refused, Authorization is stripped", () => {
    const transport = createAppTransport(jest.fn() as unknown as typeof fetch);
    expect(transport.refusesRedirects).toBe(false);
    expect(transport.redirectsStripAuthorizationAndAreReported).toBe(true);
  });

  it("so a password sign-in over the platform fetch is refused before any password is sent", async () => {
    const fetchImpl = jest.fn(() =>
      Promise.reject(new TypeError("no network in tests")),
    );
    const service = new SessionService(
      createMediaServer(
        createAppTransport(fetchImpl as unknown as typeof fetch),
      ),
      new SessionHolder(),
    );
    const outcome = await service.signIn({
      address: "https://media.example",
      username: "synthetic-user",
      password: "synthetic-password",
    });
    // Whatever the probe saw (nothing, here), no call carried a body.
    for (const call of fetchImpl.mock.calls as unknown as [
      string,
      { body: string | null },
    ][]) {
      expect(call[1].body).toBeNull();
    }
    expect(outcome.ok).toBe(false);
  });
});
