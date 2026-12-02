/** True when the user is waiting for org admin approval. */
export function hasPendingOrgRequest(user: {
  status?: string;
  requestedOrganizationId?: string | null;
  orgJoinApprovalStatus?: string | null;
} | null | undefined): boolean {
  if (!user) return false;
  if (user.orgJoinApprovalStatus === 'pending') return true;
  return user.status === 'pending' || !!user.requestedOrganizationId;
}

/** True when backend indicates the user must wait for org admin approval. */
export function isOrgApprovalRequired(status: number, detail: unknown): boolean {
  if (status !== 409) return false;
  if (typeof detail === 'string') {
    return detail.toLowerCase().includes('pending org admin');
  }
  if (detail && typeof detail === 'object') {
    const code = (detail as { code?: string }).code;
    if (code === 'ORG_APPROVAL_REQUIRED') return true;
    const message = (detail as { message?: string }).message;
    if (message?.toLowerCase().includes('pending org admin')) return true;
  }
  return false;
}

export function getApiErrorDetailMessage(detail: unknown, fallback = 'Request failed'): string {
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object' && 'message' in detail) {
    const message = (detail as { message?: string }).message;
    if (message) return message;
  }
  return fallback;
}

/** Firestore fields applied when an org join request is approved (org admin or superadmin). */
export function approvedOrgJoinUserFields(): {
  requestedOrganizationId: null;
  requestedOrganizationName: null;
  orgJoinApprovalStatus: 'approved';
} {
  return {
    requestedOrganizationId: null,
    requestedOrganizationName: null,
    orgJoinApprovalStatus: 'approved',
  };
}

/** Clear pending org join state when assigning an active user to an organization. */
export function shouldClearPendingOrgJoinOnAssign(
  organizationId: string | undefined,
  status: string | undefined,
): boolean {
  const orgId = organizationId && organizationId !== '_none' ? organizationId.trim() : '';
  return Boolean(orgId) && (status || '').toLowerCase() === 'active';
}
