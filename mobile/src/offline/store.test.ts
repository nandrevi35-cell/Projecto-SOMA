import { beforeEach, describe, expect, it, vi } from "vitest";

// El celular se reemplaza por un mapa y el servidor por respuestas controladas.
const disk = new Map<string, string>();
const responses: { resolve: (value: unknown) => void; reject: (error: unknown) => void; path: string }[] = [];

vi.mock("./files", () => ({
  readText: async (userId: string, name: string) => disk.get(`${userId}/${name}`) ?? null,
  writeText: async (userId: string, name: string, value: string | null) => {
    if (value === null) disk.delete(`${userId}/${name}`);
    else disk.set(`${userId}/${name}`, value);
  },
  clearUser: async (userId: string) => {
    for (const key of [...disk.keys()]) if (key.startsWith(`${userId}/`)) disk.delete(key);
  },
}));

vi.mock("../api", () => {
  class ApiError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    ApiError,
    api: (path: string) => new Promise((resolve, reject) => responses.push({ resolve, reject, path })),
  };
});

const { ApiError } = await import("../api");
const { forgetOfflineData, loadWithCopy, peekCopy, prefetch } = await import("./store");

const session = (id: string) => ({ token: "t", role: "user" as const, sessionId: "s", expiresAt: 0, user: { id, name: "Ana" } });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("datos al instante", () => {
  beforeEach(() => {
    responses.length = 0;
  });

  it("dibuja la copia guardada mientras llega la respuesta, y la respuesta la reemplaza", async () => {
    disk.set("u1/group-a", JSON.stringify({ savedAt: 5, data: { total: 1 } }));
    const seen: unknown[] = [];
    const loading = loadWithCopy<{ total: number }>("member/groups/a", session("u1"), "group-a", (copy) => seen.push(copy.data));
    await tick();
    expect(seen).toEqual([{ total: 1 }]);
    responses[0].resolve({ total: 2 });
    await expect(loading).resolves.toEqual({ data: { total: 2 }, savedAt: null });
    expect(peekCopy("u1", "group-a")?.data).toEqual({ total: 2 });
  });

  it("una copia que llega tarde nunca tapa la respuesta nueva", async () => {
    disk.set("u2/groups", JSON.stringify({ savedAt: 5, data: ["viejo"] }));
    // Como las pantallas: la copia solo llena lo que todavía está vacío.
    let shown: unknown = null;
    const loading = loadWithCopy("groups", session("u2"), "groups", (copy) => (shown = shown ?? copy.data));
    responses[0].resolve(["nuevo"]);
    shown = (await loading).data;
    await tick();
    await tick();
    expect(shown).toEqual(["nuevo"]);
  });

  it("la pantalla usa la misma petición que la precarga, sin pedir dos veces", async () => {
    prefetch("member/groups/b", session("u3"), "group-b");
    const loading = loadWithCopy("member/groups/b", session("u3"), "group-b");
    expect(responses).toHaveLength(1);
    responses[0].resolve({ ok: true });
    await expect(loading).resolves.toEqual({ data: { ok: true }, savedAt: null });
  });

  it("sin internet se queda la copia, con la hora en que se guardó", async () => {
    disk.set("u4/personal-2026-12", JSON.stringify({ savedAt: 7, data: { saldo: 3 } }));
    const loading = loadWithCopy("personal?month=2026-12", session("u4"), "personal-2026-12");
    responses[0].reject(new ApiError("sin conexión", 0));
    await expect(loading).resolves.toEqual({ savedAt: 7, data: { saldo: 3 } });
  });

  it("al desvincular la cuenta se borra también la copia en memoria", async () => {
    const loading = loadWithCopy("profile", session("u5"), "profile");
    responses[0].resolve({ view: 1 });
    await loading;
    expect(peekCopy("u5", "profile")).not.toBeNull();
    await forgetOfflineData("u5");
    expect(peekCopy("u5", "profile")).toBeNull();
    expect(disk.has("u5/profile")).toBe(false);
  });
});
