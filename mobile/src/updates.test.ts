import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadUrl, fetchRelease, isPlayBuild, parseRelease, playStoreUrls, shouldRecommend, updateFailureMessage } from "./updates";
const release = { version: "0.1.2", versionCode: 3, sha256: "a".repeat(64), size: 123, publishedAt: "2026-09-30T22:00:00Z", releaseNotes: ["Mejoras de SOMA"] };
afterEach(() => vi.unstubAllGlobals());
describe("Android release recommendations", () => {
  it("compares native build numbers and never recommends a downgrade", () => {
    expect(shouldRecommend(release, 2, null, 100)).toBe(true);
    expect(shouldRecommend(release, 3, null, 100)).toBe(false);
    expect(shouldRecommend(release, 4, null, 100)).toBe(false);
    expect(shouldRecommend(release, NaN, null, 100)).toBe(false);
  });
  it("defers only the dismissed release, expires, and allows newer releases", () => {
    expect(shouldRecommend(release, 2, { versionCode: 3, until: 200 }, 100)).toBe(false);
    expect(shouldRecommend(release, 2, { versionCode: 3, until: 200 }, 200)).toBe(true);
    expect(shouldRecommend(release, 2, { versionCode: 2, until: 200 }, 100)).toBe(true);
  });
  it.each([{ sha256: "../../bad" }, { versionCode: 2.1 }, { size: -1 }, { publishedAt: "invalid" }, { releaseNotes: ["x".repeat(161)] }, { releaseNotes: [5] }])("rejects invalid metadata %j", patch => {
    expect(() => parseRelease({ ...release, ...patch })).toThrow();
  });
  it("keeps downloads on the official host, ignoring supplied links", () => {
    const parsed = parseRelease({ ...release, url: "https://bad.example/app.apk" });
    expect(downloadUrl(parsed)).toBe(`https://bancasoma.online/api/mobile-release/${release.sha256}`);
    expect(parseRelease({ ...release, releaseNotes: undefined }).releaseNotes).toBeUndefined();
  });
  it("checks publicly without sending a session token", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => release });
    vi.stubGlobal("fetch", fetch);
    expect(await fetchRelease("https://bancasoma.online")).toEqual(release);
    expect(fetch.mock.calls[0][0]).toBe("https://bancasoma.online/api/mobile-release");
    expect(fetch.mock.calls[0][1].headers).toBeUndefined();
  });
  it("does not accept an error response as a release", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(fetchRelease("https://bancasoma.online")).rejects.toThrow();
  });
});

describe("update failure presentation", () => {
  it("hides native exception details and identifies storage failures", () => {
    expect(updateFailureMessage(new Error("Call to function SomaUpdater.download rejected: No hay espacio suficiente"))).toBe("No hay espacio suficiente para descargar la actualización.");
    expect(updateFailureMessage(new Error("java.net.SSLHandshakeException"))).not.toContain("java.");
    expect(updateFailureMessage(new Error("La firma de la actualización no corresponde a SOMA."))).toBe("La actualización no pudo verificarse. Descárgala de nuevo.");
  });
});

describe("Google Play", () => {
  it("reconoce solo la variante de Play", () => {
    expect(isPlayBuild({ store: "play" })).toBe(true);
    expect(isPlayBuild({ store: "apk" })).toBe(false);
    expect(isPlayBuild(undefined)).toBe(false);
    expect(isPlayBuild(null)).toBe(false);
  });
  it("abre la ficha de SOMA en Play", () => {
    expect(playStoreUrls("site.bancasoma.app")).toEqual({
      app: "market://details?id=site.bancasoma.app",
      web: "https://play.google.com/store/apps/details?id=site.bancasoma.app",
    });
  });
});
