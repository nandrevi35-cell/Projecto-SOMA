import { describe, expect, it } from "vitest";
import { passwordChecks, passwordReady } from "./passwordRules";

describe("contraseña nueva", () => {
  const cedula = "0102030405";
  it("pide 8 caracteres, que no contenga la cédula y que las dos coincidan", () => {
    expect(passwordReady("corta", "corta", cedula)).toBe(false);
    expect(passwordReady(`x${cedula}`, `x${cedula}`, cedula)).toBe(false);
    expect(passwordReady("ahorro2027", "ahorro2028", cedula)).toBe(false);
    expect(passwordReady("ahorro2027", "ahorro2027", cedula)).toBe(true);
  });
  it("no marca nada como cumplido con el campo vacío", () => {
    expect(passwordChecks("", "", cedula).every((c) => !c.ok)).toBe(true);
  });
});
