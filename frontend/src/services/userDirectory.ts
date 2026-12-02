import { apiClient } from '@/lib/api';

/**
 * Role-scoped user directory, served by the backend (/admin/users).
 *
 * Firestore rules only let a client read its OWN users document, so any view
 * of other users (admin console, MyOrgPage, member search) must come from here.
 * The server decides scope: superadmin sees everyone, an org admin sees their
 * org plus pending join requests, everyone else gets 403.
 * Timestamps arrive as ISO strings; password-hash fields are never returned.
 */
export interface DirectoryUser {
  /** Firestore document id (normally the Firebase Auth uid). */
  docId: string;
  userId: string;
  [field: string]: any;
}

export interface ListUsersParams {
  organizationId?: string;
  email?: string;
  emailPrefix?: string;
  ids?: string[];
}

export async function listUsers(params: ListUsersParams = {}): Promise<DirectoryUser[]> {
  const query: Record<string, string> = {};
  if (params.organizationId) query.organizationId = params.organizationId;
  if (params.email) query.email = params.email;
  if (params.emailPrefix) query.emailPrefix = params.emailPrefix;
  if (params.ids?.length) query.ids = params.ids.join(',');
  const res = await apiClient.get<DirectoryUser[]>('/admin/users', { params: query });
  return res.data ?? [];
}

/** Fetch one user by doc id / userId. Rejects with a 404 response when missing or out of scope. */
export async function getUserById(userId: string): Promise<DirectoryUser> {
  const res = await apiClient.get<DirectoryUser>(`/admin/users/${encodeURIComponent(userId)}`);
  return res.data;
}

/** Parse a timestamp from the API (ISO string) or a Firestore Timestamp-like value. */
export function toDateOrNull(value: any): Date | null {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
