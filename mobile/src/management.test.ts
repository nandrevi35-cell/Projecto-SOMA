import { describe, expect, it } from "vitest";
import { managementLocation, validManagementPath } from "./management";
const origin = "https://bancasoma.online";
describe("management navigation", () => {
  it("keeps the correct section when a group member profile opens", () => {
    expect(
      managementLocation(
        `${origin}/admin/groups/soma-2026?tab=overview&profile=member-1`,
        origin,
      ),
    ).toEqual({
      path: "/admin/groups/soma-2026?tab=overview&profile=member-1",
      group: "soma-2026",
      tab: "overview",
      panel: "groups",
    });
  });
  it("detects group tabs and personal account details", () => {
    expect(
      managementLocation(`${origin}/admin/groups/soma-2026?tab=pagos`, origin)
        ?.tab,
    ).toBe("pagos");
    expect(
      managementLocation(`${origin}/admin/personal/member-1`, origin)?.panel,
    ).toBe("personal");
    expect(
      managementLocation(`${origin}/admin/receipt-review`, origin)?.panel,
    ).toBe("receipts");
  });
  it("distinguishes the native group directory from group administration", () => {
    expect(validManagementPath("/admin/groups?view=manage")).toBe(true);
    expect(validManagementPath("/admin/groups?view=https://other.example")).toBe(false);
    expect(managementLocation(`${origin}/admin/groups?view=manage`, origin)?.panel).toBe("groups");
  });
  it("rejects other hosts, login screens and arbitrary API paths", () => {
    expect(
      managementLocation("https://other.example/admin", origin),
    ).toBeNull();
    expect(managementLocation(`${origin}/login`, origin)).toBeNull();
    expect(validManagementPath("/api/admin/users")).toBe(false);
    expect(validManagementPath("//other.example")).toBe(false);
  });
});
