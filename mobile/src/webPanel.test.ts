import { describe, expect, it } from "vitest";
import { appUserAgent } from "./webPanel";

describe("user agent de la app", () => {
  it("lleva la versión instalada para que la web sepa que está dentro de la app", () => {
    expect(appUserAgent("0.5.0")).toBe("SomaApp/0.5.0");
    expect(appUserAgent("dev")).toBe("SomaApp/0.0.0");
  });
});
