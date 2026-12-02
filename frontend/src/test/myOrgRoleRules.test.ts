import { describe, expect, it } from "vitest";

import { UserRole, canChangeRoleOf, rolesAssignableBy } from "@/lib/roles";

describe("rolesAssignableBy", () => {
  it("never lets an org admin grant org admin", () => {
    expect(rolesAssignableBy(UserRole.ORG_ADMIN)).toEqual([UserRole.MEMBER]);
  });

  it("lets a superadmin assign any role", () => {
    expect(rolesAssignableBy(UserRole.SUPER_ADMIN)).toContain(UserRole.ORG_ADMIN);
  });
});

describe("canChangeRoleOf", () => {
  it("lets an org admin change plain members only", () => {
    expect(canChangeRoleOf(UserRole.ORG_ADMIN, UserRole.MEMBER)).toBe(true);
    expect(canChangeRoleOf(UserRole.ORG_ADMIN, UserRole.DEFAULT)).toBe(true);
    expect(canChangeRoleOf(UserRole.ORG_ADMIN, UserRole.ORG_ADMIN)).toBe(false);
    expect(canChangeRoleOf(UserRole.ORG_ADMIN, UserRole.SUPER_ADMIN)).toBe(false);
  });

  it("lets a superadmin change anyone and nobody else change roles", () => {
    expect(canChangeRoleOf(UserRole.SUPER_ADMIN, UserRole.ORG_ADMIN)).toBe(true);
    expect(canChangeRoleOf(UserRole.MEMBER, UserRole.MEMBER)).toBe(false);
  });
});
