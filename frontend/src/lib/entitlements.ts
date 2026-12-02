import { api } from '@/lib/api';
import { auth } from '@/lib/firebase';

export const PLAN_CHANGE_NOTICE_ID = 'plan_change_2026_09_28';

export type PlanNoticeCopy = {
  id: string;
  title: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  offerEndsAt?: string;
  effectiveAt?: string;
  uiComponent?: string;
};

export type EntitlementsMe = {
  planType: string;
  showNotice: boolean;
  showLaunchDiscount?: boolean;
  notice: PlanNoticeCopy | null;
  notices?: PlanNoticeCopy[];
};

export type PlanNoticeConfig = {
  id: string;
  name: string;
  enabled: boolean;
  title: string;
  body: string;
  ctaLabel: string;
  ctaPath: string;
  offerEndsAt?: string;
  effectiveAt?: string;
  targetPlanTypes: string[];
  targetOrgNames: string[];
  omissionCount: number;
  inclusionCount: number;
  notifyNewUsers?: boolean;
  listRevision: number;
  updatedAt?: string;
  updatedBy?: string;
  uiComponent?: string;
};

export type PlanNoticeOmission = {
  id: string;
  kind: 'email' | 'uid';
  value: string;
  note?: string | null;
  addedBy?: string;
  addedAt?: string;
};

const adminBase = '/admin/in-app-notices';
const ME_TTL_MS = 60_000;

let meCache: { uid: string; data: EntitlementsMe; at: number } | null = null;
let meInflight: Promise<EntitlementsMe> | null = null;

export function clearEntitlementsCache() {
  meCache = null;
  meInflight = null;
}

export async function loadEntitlementsMe(): Promise<EntitlementsMe> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('No authenticated user');
  }
  if (meCache && meCache.uid === uid && Date.now() - meCache.at < ME_TTL_MS) {
    return meCache.data;
  }
  if (meInflight) {
    return meInflight;
  }
  meInflight = api
    .get<EntitlementsMe>('/entitlements/me')
    .then(({ data }) => {
      meCache = { uid, data, at: Date.now() };
      return data;
    })
    .finally(() => {
      meInflight = null;
    });
  return meInflight;
}

export function prefetchEntitlementsMe() {
  void loadEntitlementsMe().catch(() => undefined);
}

export const entitlementsApi = {
  getMe: loadEntitlementsMe,
  listNotices: async (): Promise<PlanNoticeConfig[]> => {
    const { data } = await api.get<{ items: PlanNoticeConfig[] }>(adminBase);
    return data.items;
  },
  createNotice: async (body: Partial<PlanNoticeConfig> & { name: string }) => {
    const { data } = await api.post<PlanNoticeConfig>(adminBase, body);
    return data;
  },
  deleteNotice: async (noticeId: string) => {
    await api.delete(`${adminBase}/${noticeId}`);
  },
  getAdminConfig: async (noticeId = PLAN_CHANGE_NOTICE_ID): Promise<PlanNoticeConfig> => {
    const { data } = await api.get<PlanNoticeConfig>(`${adminBase}/${noticeId}`);
    return data;
  },
  patchAdminConfig: async (
    updates: Partial<PlanNoticeConfig>,
    noticeId = PLAN_CHANGE_NOTICE_ID
  ): Promise<PlanNoticeConfig> => {
    const { data } = await api.patch<PlanNoticeConfig>(`${adminBase}/${noticeId}`, updates);
    return data;
  },
  listOmissions: async (
    params?: { q?: string; limit?: number; offset?: number },
    noticeId = PLAN_CHANGE_NOTICE_ID
  ) => {
    const { data } = await api.get<{ items: PlanNoticeOmission[]; total: number; limit: number; offset: number }>(
      `${adminBase}/${noticeId}/omissions`,
      { params }
    );
    return data;
  },
  addOmission: async (
    body: { email?: string; userId?: string; note?: string },
    noticeId = PLAN_CHANGE_NOTICE_ID
  ) => {
    const { data } = await api.post(`${adminBase}/${noticeId}/omissions`, body);
    return data;
  },
  bulkOmissions: async (emails: string[], noticeId = PLAN_CHANGE_NOTICE_ID) => {
    const { data } = await api.post<{ created: number; skipped: number; invalid: number }>(
      `${adminBase}/${noticeId}/omissions/bulk`,
      { emails }
    );
    return data;
  },
  importOmissions: async (file: File, noticeId = PLAN_CHANGE_NOTICE_ID) => {
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post<{ created: number; skipped: number; invalid: number }>(
      `${adminBase}/${noticeId}/omissions/import`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return data;
  },
  removeOmission: async (omissionId: string, noticeId = PLAN_CHANGE_NOTICE_ID) => {
    await api.delete(`${adminBase}/${noticeId}/omissions/${encodeURIComponent(omissionId)}`);
  },
  getEmailRecipients: async (noticeId = PLAN_CHANGE_NOTICE_ID) => {
    const { data } = await api.get<{
      count: number;
      recipients: { userId: string; email: string; firstName: string }[];
      subject: string;
    }>(`${adminBase}/${noticeId}/email-recipients`);
    return data;
  },
};
