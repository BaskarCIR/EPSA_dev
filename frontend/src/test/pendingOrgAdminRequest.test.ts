import { describe, expect, it } from "vitest";

import { hasPendingOrgAdminRequest } from "@/lib/roles";

describe("hasPendingOrgAdminRequest", () => {
  it("is pending for a member with a pending request", () => {
    expect(hasPendingOrgAdminRequest({ role: "member", orgAdminRequest: { status: "pending" } })).toBe(true);
  });

  it("is not pending once a superadmin has set the role", () => {
    expect(hasPendingOrgAdminRequest({ role: "orgAdmin", orgAdminRequest: { status: "pending" } })).toBe(false);
    expect(hasPendingOrgAdminRequest({ role: "superadmin", orgAdminRequest: { status: "pending" } })).toBe(false);
  });

  it("is not pending without a request or with another status", () => {
    expect(hasPendingOrgAdminRequest({ role: "member" })).toBe(false);
    expect(hasPendingOrgAdminRequest({ role: "member", orgAdminRequest: null })).toBe(false);
    expect(hasPendingOrgAdminRequest({ role: "member", orgAdminRequest: { status: "approved" } })).toBe(false);
  });
});
