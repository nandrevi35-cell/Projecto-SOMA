import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type Session } from "./api";
const session: Session = {
  token: "native-token",
  role: "user",
  sessionId: "sid",
  expiresAt: Date.now() + 60000,
  user: { id: "member", name: "Vera - Ana" },
};
afterEach(() => vi.unstubAllGlobals());
describe("native API client", () => {
  it("sends the secure session token and never puts it in a URL", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    expect(await api("groups", session)).toEqual([]);
    expect(fetch.mock.calls[0][0]).toBe(
      "https://bancasoma.online/api/mobile/groups",
    );
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer native-token",
    );
  });
  it("preserves single-session replacement codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { message: "Replaced", code: "SESSION_REPLACED" },
            { status: 401 },
          ),
        ),
    );
    await expect(api("auth/session", session)).rejects.toMatchObject({
      status: 401,
      code: "SESSION_REPLACED",
    });
  });
  it("distinguishes connectivity problems from invalid credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(api("groups", session)).rejects.toMatchObject({ status: 0 });
  });
  it("does not silently convert service failures to empty financial records", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ message: "Unavailable" }, { status: 503 }),
        ),
    );
    await expect(api("groups/group", session)).rejects.toBeInstanceOf(ApiError);
  });
  it("submits credentials only in the login body", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(session));
    vi.stubGlobal("fetch", fetch);
    await api("auth/login", null, { identifier: "123", password: "password" });
    expect(fetch.mock.calls[0][1].method).toBe("POST");
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      identifier: "123",
      password: "password",
    });
  });
});
