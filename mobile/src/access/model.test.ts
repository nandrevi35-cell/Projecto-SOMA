import { describe, expect, it } from "vitest";
import { countdown, greetingName, initials, onlyDigits, parseAccounts, pinProblem, removeAccount, upsertAccount, withMethod, type LinkedAccount } from "./model";

const ana: LinkedAccount = { linkId: "l1", subject: "u1", role: "user", identifier: "1712345678", name: "Vera Mora - Ana Lucía", firstName: "Ana", method: "password", linkedAt: 1 };
const luis: LinkedAccount = { ...ana, linkId: "l2", subject: "u2", name: "Paz - Luis", firstName: "Luis", linkedAt: 2 };

describe("cuentas vinculadas", () => {
  it("una cuenta por persona: volver a vincular reemplaza", () => {
    const list = upsertAccount(upsertAccount([], ana), luis);
    expect(list.map((a) => a.linkId)).toEqual(["l1", "l2"]);
    const again = upsertAccount(list, { ...ana, linkId: "l3", linkedAt: 3 });
    expect(again.map((a) => a.linkId)).toEqual(["l2", "l3"]);
    expect(removeAccount(again, "l2").map((a) => a.linkId)).toEqual(["l3"]);
    expect(withMethod(again, "l3", "pin").find((a) => a.linkId === "l3")?.method).toBe("pin");
  });
  it("ignora lo guardado que no tiene la forma esperada", () => {
    expect(parseAccounts(JSON.stringify([ana, { linkId: 1 }, null]))).toEqual([ana]);
    expect(parseAccounts("{")).toEqual([]);
    expect(parseAccounts(null)).toEqual([]);
  });
  it("iniciales, saludo, cuenta regresiva y PIN", () => {
    expect(initials(ana.name)).toBe("AV");
    expect(initials("Administración SOMA")).toBe("AS");
    expect(greetingName(ana)).toBe("Ana");
    expect(greetingName({ ...ana, firstName: "" })).toBe("Ana");
    expect(greetingName({ ...ana, firstName: "NIXON josué" })).toBe("Nixon");
    expect(greetingName({ ...ana, role: "admin" })).toBe("Administración");
    expect(countdown(45)).toBe("0:45");
    expect(countdown(61)).toBe("1:01");
    expect(onlyDigits("12a 34-567")).toBe("123456");
    expect(pinProblem("482915")).toBeNull();
    expect(pinProblem("000000")).toMatch(/repetir/);
    expect(pinProblem("123456")).toMatch(/escalera/);
    expect(pinProblem("4829")).toMatch(/6 números/);
  });
});
