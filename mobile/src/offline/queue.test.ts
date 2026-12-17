import { describe, expect, it } from "vitest";
import { flushQueue, parseQueue, type QueuedMovement } from "./queue";

const item = (id: string, error?: string): QueuedMovement => ({
  id,
  createdAt: 1,
  body: { kind: "expense", amount: 5, occurredOn: "2026-12-16", description: id, requestId: id },
  ...(error ? { error } : {}),
});

describe("cola de movimientos sin internet", () => {
  it("descarta lo que no tiene la forma esperada", () => {
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue("no json")).toEqual([]);
    expect(parseQueue(JSON.stringify([item("a"), { id: "b" }, { ...item("c"), body: { ...item("c").body, kind: "otro" } }])).map((i) => i.id)).toEqual(["a"]);
  });

  it("manda en orden y se detiene sin conexión, dejando lo que falta", async () => {
    const sent: string[] = [];
    const result = await flushQueue([item("a"), item("b"), item("c")], async (q) => {
      sent.push(q.id);
      return q.id === "b" ? { ok: false, retry: true, message: "sin conexión" } : { ok: true };
    });
    expect(sent).toEqual(["a", "b"]);
    expect(result).toMatchObject({ sent: 1, stopped: true });
    expect(result.left.map((i) => i.id)).toEqual(["b", "c"]);
  });

  it("un rechazo del servidor queda marcado y no frena a los demás; los marcados no se reenvían", async () => {
    const sent: string[] = [];
    const result = await flushQueue([item("a", "viejo"), item("b"), item("c")], async (q) => {
      sent.push(q.id);
      return q.id === "b" ? { ok: false, retry: false, message: "La fecha no puede ser futura" } : { ok: true };
    });
    expect(sent).toEqual(["b", "c"]);
    expect(result.sent).toBe(1);
    expect(result.left.map((i) => [i.id, i.error])).toEqual([["a", "viejo"], ["b", "La fecha no puede ser futura"]]);
  });
});
