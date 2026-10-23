import { afterEach, describe, expect, it, vi } from "vitest";
import { type Session } from "./api";
import { managementSessionStatus } from "./managementSession";
const session = { token: "native-token", role: "admin" } as Session;
afterEach(() => vi.unstubAllGlobals());
describe("management handoff failures", () => {
  it("keeps credentials when browser login redirects but the bearer session is active", async () => {
    const check = vi.fn().mockResolvedValue(Response.json({ active: true }));
    vi.stubGlobal("fetch", check);
    expect(await managementSessionStatus(session)).toBe("active");
    expect(check.mock.calls[0][0]).toBe("https://bancasoma.online/api/mobile/auth/session");
    expect(check.mock.calls[0][1].headers.Authorization).toBe("Bearer native-token");
  });
  it.each(["SESSION_EXPIRED", "SESSION_REPLACED"])("ends credentials only after confirmed %s", async (code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ code }, { status: 401 })));
    expect(await managementSessionStatus(session)).toBe("ended");
  });
  it.each([0, 403, 502])("keeps credentials on status %s", async (status) => {
    vi.stubGlobal("fetch", status === 0 ? vi.fn().mockRejectedValue(new Error("Offline")) : vi.fn().mockResolvedValue(Response.json({}, { status })));
    expect(await managementSessionStatus(session)).toBe("unavailable");
  });
});
