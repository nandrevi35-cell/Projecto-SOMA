import { describe, expect, it } from "vitest";
import {
  activationReturn,
  activationUrl,
  appUserAgent,
  isMemberLocation,
  storedUserScript,
  validMemberPath,
} from "./webPanel";

const origin = "https://bancasoma.online";

describe("panel web del socio", () => {
  it("acepta las secciones del socio", () => {
    for (const path of [
      "/dashboard",
      "/dashboard/personal",
      "/groups/soma-2027",
      "/groups/soma-2027/pagos",
      "/groups/soma-2027/prestamo",
      "/groups/soma-2027/miembros",
    ])
      expect(validMemberPath(path)).toBe(true);
  });
  it("rechaza administración y rutas desconocidas", () => {
    for (const path of ["/admin", "/groups", "/groups/a/b", "/dashboard/../admin", "/login"])
      expect(validMemberPath(path)).toBe(false);
  });
  it("solo reconoce el dominio de SOMA", () => {
    expect(isMemberLocation(`${origin}/groups/g/pagos?mes=3`, origin)).toBe(true);
    expect(isMemberLocation("https://otro.example/dashboard", origin)).toBe(false);
    expect(isMemberLocation("no es url", origin)).toBe(false);
  });
});

describe("activar cuenta", () => {
  it("lleva la cédula solo si parece una", () => {
    expect(activationUrl(origin, " 0912345678 ")).toBe(`${origin}/activar?cedula=0912345678`);
    expect(activationUrl(origin, "admin")).toBe(`${origin}/activar`);
    expect(activationUrl(origin)).toBe(`${origin}/activar`);
  });
  it("vuelve al ingreso de la app cuando la web va a /login", () => {
    expect(activationReturn(`${origin}/login?cedula=0912345678`, origin)).toEqual({ cedula: "0912345678", completed: true });
    // «Volver a iniciar sesión» sin terminar: no es un éxito.
    expect(activationReturn(`${origin}/login`, origin)).toEqual({ cedula: "", completed: false });
    expect(activationReturn(`${origin}/login?cedula=abc`, origin)).toEqual({ cedula: "", completed: false });
    expect(activationReturn(`${origin}/activar`, origin)).toBeNull();
    expect(activationReturn("https://otro.example/login", origin)).toBeNull();
  });
});

describe("datos que la web lee del navegador", () => {
  it("guarda id y primer nombre solo en el dominio de SOMA", () => {
    const script = storedUserScript({ id: "u-1", firstName: "Ana" }, origin);
    const store = new Map<string, string>();
    const run = (o: string) =>
      new Function("location", "localStorage", script)(
        { origin: o },
        { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
      );
    run("https://otro.example");
    expect(store.size).toBe(0);
    run(origin);
    expect(JSON.parse(store.get("soma_user")!)).toEqual({ id: "u-1", first_name: "Ana" });
  });
  it("escapa nombres con comillas", () => {
    const script = storedUserScript({ id: "u-1", firstName: "O'Neil \"x\"</script>" }, origin);
    const store = new Map<string, string>();
    new Function("location", "localStorage", script)(
      { origin },
      { getItem: () => null, setItem: (k: string, v: string) => store.set(k, v) },
    );
    expect(JSON.parse(store.get("soma_user")!).first_name).toBe("O'Neil \"x\"</script>");
  });
  it("identifica la app en el user agent", () => {
    expect(appUserAgent("0.4.0")).toBe("SomaApp/0.4.0");
    expect(appUserAgent("rara")).toBe("SomaApp/0.0.0");
  });
});
