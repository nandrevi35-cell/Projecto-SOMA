import { describe, expect, it } from "vitest";
import { appUserAgent } from "./webPanel";

describe("user agent de la app", () => {
  it("lleva la versión instalada para que la web sepa que está dentro de la app", () => {
    expect(appUserAgent("0.5.0")).toBe("SomaApp/0.5.0");
    expect(appUserAgent("dev")).toBe("SomaApp/0.0.0");
  });
});

describe("appFeelScript", () => {
  it("only styles SOMA's own origin and keeps fields selectable", async () => {
    const { appFeelScript } = await import("./webPanel");
    const script = appFeelScript("https://bancasoma.online");
    expect(script).toContain('location.origin !== "https://bancasoma.online"');
    expect(script).toContain("tap-highlight-color:transparent");
    expect(script).toMatch(/input,textarea[^{]*\{-webkit-user-select:text/);
  });
});
