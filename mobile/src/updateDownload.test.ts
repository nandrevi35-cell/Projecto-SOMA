import { beforeEach, describe, expect, it, vi } from "vitest";
import { downloadUpdate, installUpdate, canInstall, allowInstall, cancelDownload } from "./updateDownload.native";
const bridge = vi.hoisted(() => ({ download: vi.fn(), install: vi.fn(), canInstall: vi.fn(), allowInstall: vi.fn(), cancel: vi.fn(), addListener: vi.fn(), remove: vi.fn() }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => bridge }));
const release = { version: "0.2.3", versionCode: 6, size: 1000, sha256: "a".repeat(64), publishedAt: "2026-10-01T00:00:00Z" };
beforeEach(() => { vi.clearAllMocks(); bridge.addListener.mockReturnValue({ remove: bridge.remove }); });
describe("integrated Android updates", () => {
  it("passes verified metadata, reports matching progress and removes the listener", async () => {
    bridge.download.mockResolvedValue(true);
    const progress = vi.fn();
    await downloadUpdate(release, progress);
    const listener = bridge.addListener.mock.calls[0][1];
    listener({ hash: "b".repeat(64), bytes: 500, total: 1000 });
    expect(progress).not.toHaveBeenCalled();
    listener({ hash: release.sha256, bytes: 500, total: 1000 });
    expect(progress).toHaveBeenCalledWith(50);
    expect(bridge.download).toHaveBeenCalledWith(release.sha256, 1000, 6);
    expect(bridge.remove).toHaveBeenCalledOnce();
  });
  it("cleans listeners when download verification fails", async () => {
    bridge.download.mockRejectedValue(new Error("Invalid hash"));
    await expect(downloadUpdate(release, vi.fn())).rejects.toThrow("Invalid hash");
    expect(bridge.remove).toHaveBeenCalledOnce();
    expect(bridge.install).not.toHaveBeenCalled();
  });
  it("rejects untrusted metadata before calling native code", async () => {
    await expect(downloadUpdate({ ...release, sha256: "../bad" }, vi.fn())).rejects.toThrow();
    expect(bridge.download).not.toHaveBeenCalled();
  });
  it("opens permission settings and installation only through native methods", async () => {
    bridge.canInstall.mockResolvedValue(false);
    expect(await canInstall()).toBe(false);
    await allowInstall();
    await installUpdate(release);
    cancelDownload();
    expect(bridge.allowInstall).toHaveBeenCalledOnce();
    expect(bridge.install).toHaveBeenCalledWith(release.sha256, 1000, 6);
    expect(bridge.cancel).toHaveBeenCalledOnce();
  });
});
