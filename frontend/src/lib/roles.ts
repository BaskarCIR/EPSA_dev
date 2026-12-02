export enum UserRole {
  SUPER_ADMIN = "superadmin",
  ORG_ADMIN = "orgAdmin",
  MEMBER = "member",
  DEFAULT = "default"
}

export const RoleLabels: Record<UserRole, string> = {
  [UserRole.SUPER_ADMIN]: "Super Admin",
  [UserRole.ORG_ADMIN]: "Organization Admin",
  [UserRole.MEMBER]: "Member",
  [UserRole.DEFAULT]: "Default"
};

// Role hierarchy for permission checks
export const RoleHierarchy: Record<UserRole, number> = {
  [UserRole.SUPER_ADMIN]: 4,
  [UserRole.ORG_ADMIN]: 3,
  [UserRole.MEMBER]: 2,
  [UserRole.DEFAULT]: 1
};

export function hasPermission(userRole: UserRole, requiredRole: UserRole): boolean {
  return RoleHierarchy[userRole] >= RoleHierarchy[requiredRole];
}

export function isValidRole(role: string): role is UserRole {
  return Object.values(UserRole).includes(role as UserRole);
} 
/**
 * True while a user's org-admin request waits for a superadmin. Approval is the
 * role itself (set to orgAdmin), so the request field alone never grants anything.
 */
export function hasPendingOrgAdminRequest(user: {
  role?: string;
  orgAdminRequest?: { status?: string } | null;
}): boolean {
  return (
    user.orgAdminRequest?.status === "pending" &&
    user.role !== UserRole.ORG_ADMIN &&
    user.role !== UserRole.SUPER_ADMIN
  );
}

/** Roles a user may assign in MyOrg. Only a superadmin grants org admin. */
export function rolesAssignableBy(actorRole?: string): UserRole[] {
  return actorRole === UserRole.ORG_ADMIN ? [UserRole.MEMBER] : Object.values(UserRole);
}

/**
 * Whether an org admin may change this user's role in MyOrg: plain members
 * only, never another org admin or a superadmin (the Firestore rules agree).
 */
export function canChangeRoleOf(actorRole: string | undefined, targetRole: string | undefined): boolean {
  if (actorRole === UserRole.SUPER_ADMIN) return true;
  if (actorRole === UserRole.ORG_ADMIN) {
    return targetRole === UserRole.MEMBER || targetRole === UserRole.DEFAULT || !targetRole;
  }
  return false;
}
