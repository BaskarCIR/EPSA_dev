import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bell,
  Download,
  Eye,
  Loader2,
  Plus,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  entitlementsApi,
  type PlanNoticeConfig,
  type PlanNoticeOmission,
} from '@/lib/entitlements';
import { NOTICE_COMPONENT_CATALOG, resolveNoticeComponent } from '@/components/notices/registry';
import type { NoticeViewModel } from '@/components/notices/types';
import RichTextEditor from '@/components/RichTextEditor';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const PLAN_OPTIONS = ['basic', 'pro', 'premium', 'enterprise', 'trial'];

const INCLUSION_TEMPLATE_CSV = `email
tester@example.com
`;

const emptyForm = {
  name: '',
  title: 'Update to EPSA access',
  body: '<p>Upgrade to <strong>Pro</strong> and save <mark><strong>25%</strong></mark> on annual billing.</p>',
  ctaLabel: 'Upgrade to Pro',
  ctaPath: '/upgrade?plan=pro',
  targetPlanTypes: ['basic'] as string[],
  targetOrgNamesText: '',
  enabled: true,
  uiComponent: 'launchProOffer',
  notifyNewUsers: false,
  offerEndsAt: '2026-10-24T00:00:00Z',
  effectiveAt: '2026-10-19T00:00:00Z',
};

type EditorMode = 'list' | 'edit';

/**
 * These two dates are stored as UTC instants and compared against UTC in the
 * backend gate, so the editor shows and accepts UTC rather than the admin's local
 * time. A date entered as local would land hours off the instant it controls.
 */
function toUtcInput(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms).toISOString().slice(0, 16); // YYYY-MM-DDTHH:mm
}

function fromUtcInput(value: string): string {
  if (!value) return '';
  const ms = Date.parse(`${value}:00Z`);
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString().replace('.000', '');
}

export type InclusionSortKey = 'value' | 'kind' | 'addedAt';

function SortButton({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: InclusionSortKey;
  sort: { key: InclusionSortKey; dir: 'asc' | 'desc' };
  onSort: (key: InclusionSortKey) => void;
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-foreground ${
        active ? 'text-foreground' : 'text-muted-foreground'
      }`}
    >
      {label}
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}


export function sortInclusions(
  rows: PlanNoticeOmission[],
  sort: { key: InclusionSortKey; dir: 'asc' | 'desc' }
): PlanNoticeOmission[] {
  const factor = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort.key === 'addedAt') {
      // Rows added before this column existed have no date; keep them last.
      const at = Date.parse(a.addedAt || '');
      const bt = Date.parse(b.addedAt || '');
      if (Number.isNaN(at) && Number.isNaN(bt)) return 0;
      if (Number.isNaN(at)) return 1;
      if (Number.isNaN(bt)) return -1;
      return (at - bt) * factor;
    }
    const av = String(a[sort.key] ?? '');
    const bv = String(b[sort.key] ?? '');
    return av.localeCompare(bv, undefined, { sensitivity: 'base' }) * factor;
  });
}

function formatAddedAt(iso?: string | null): string {
  const ms = Date.parse(iso || '');
  if (Number.isNaN(ms)) return '-';
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function downloadInclusionTemplate() {
  const blob = new Blob([INCLUSION_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'in-app-notice-inclusion-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function audienceSummary(notice: PlanNoticeConfig) {
  const plans = (notice.targetPlanTypes || []).join(', ') || 'no plans';
  if (notice.notifyNewUsers) return `All ${plans} users, including new signups`;
  const count = notice.inclusionCount ?? notice.omissionCount ?? 0;
  return `${count} named ${count === 1 ? 'person' : 'people'} on ${plans}`;
}

function NoticePreview({
  form,
  selectedId,
  onClose,
}: {
  form: typeof emptyForm;
  selectedId: string | null;
  onClose: () => void;
}) {
  const PreviewComponent = resolveNoticeComponent(form.uiComponent);
  const previewNotice: NoticeViewModel = {
    id: selectedId || 'preview',
    title: form.title,
    body: form.body,
    ctaUrl: form.ctaPath,
    ctaLabel: form.ctaLabel,
    offerEndsAt: form.offerEndsAt || undefined,
    effectiveAt: form.effectiveAt || undefined,
    uiComponent: form.uiComponent,
  };
  return (
    <PreviewComponent
      notice={previewNotice}
      onDismiss={onClose}
      onCta={onClose}
      ctaBusy={false}
    />
  );
}

export default function AdminInAppNoticesPage() {
  const [view, setView] = useState<EditorMode>('list');
  const [notices, setNotices] = useState<PlanNoticeConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [inclusions, setInclusions] = useState<PlanNoticeOmission[]>([]);
  const [listSort, setListSort] = useState<{ key: InclusionSortKey; dir: 'asc' | 'desc' }>({
    key: 'value',
    dir: 'asc',
  });
  const [inclusionTotal, setInclusionTotal] = useState(0);
  const [email, setEmail] = useState('');
  const [listQuery, setListQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addingEmail, setAddingEmail] = useState(false);
  const [importing, setImporting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PlanNoticeConfig | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const saveLock = useRef(false);
  const addLock = useRef(false);
  const importLock = useRef(false);
  const openLock = useRef(false);
  const deleteLock = useRef(false);
  const toggleLocks = useRef(new Set<string>());

  const loadNotices = useCallback(async () => {
    const items = await entitlementsApi.listNotices();
    setNotices(items);
    return items;
  }, []);

  const goToList = useCallback(async () => {
    setView('list');
    setSelectedId(null);
    setForm(emptyForm);
    setInclusions([]);
    setInclusionTotal(0);
    setEmail('');
    setListQuery('');
    await loadNotices();
  }, [loadNotices]);

  const applyNotice = (
    id: string,
    cfg: PlanNoticeConfig,
    list: { items: PlanNoticeOmission[]; total: number }
  ) => {
    setSelectedId(id);
    setForm({
      name: cfg.name,
      title: cfg.title,
      body: cfg.body,
      ctaLabel: cfg.ctaLabel,
      ctaPath: cfg.ctaPath,
      targetPlanTypes: cfg.targetPlanTypes?.length ? cfg.targetPlanTypes : ['basic'],
      targetOrgNamesText: (cfg.targetOrgNames || []).join('\n'),
      enabled: cfg.enabled,
      uiComponent: cfg.uiComponent || 'html',
      notifyNewUsers: Boolean(cfg.notifyNewUsers),
      offerEndsAt: cfg.offerEndsAt || '',
      effectiveAt: cfg.effectiveAt || '',
    });
    setInclusions(list.items);
    setInclusionTotal(list.total);
  };

  const loadSelected = useCallback(async (id: string) => {
    try {
      const [cfg, list] = await Promise.all([
        entitlementsApi.getAdminConfig(id),
        entitlementsApi.listOmissions({ limit: 100, offset: 0 }, id),
      ]);
      applyNotice(id, cfg, list);
      setView('edit');
    } catch (error) {
      console.error(error);
      toast.error('Failed to open notice');
    }
  }, []);

  const openNotice = async (id: string) => {
    if (openLock.current) return;
    openLock.current = true;
    setOpeningId(id);
    try {
      await loadSelected(id);
    } finally {
      openLock.current = false;
      setOpeningId(null);
    }
  };

  const startNewNotice = () => {
    setSelectedId(null);
    setForm(emptyForm);
    setInclusions([]);
    setInclusionTotal(0);
    setEmail('');
    setListQuery('');
    setDetailLoading(false);
    setView('edit');
  };

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        await loadNotices();
      } catch (error) {
        console.error(error);
        toast.error('Failed to load in-app notices');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadNotices]);

  const payloadFromForm = () => ({
    name: form.name,
    title: form.title,
    body: form.body,
    ctaLabel: form.ctaLabel,
    ctaPath: form.ctaPath,
    enabled: form.enabled,
    targetPlanTypes: form.targetPlanTypes,
    uiComponent: form.uiComponent,
    notifyNewUsers: form.notifyNewUsers,
    offerEndsAt: form.offerEndsAt || undefined,
    effectiveAt: form.effectiveAt || undefined,
    targetOrgNames: form.targetOrgNamesText
      .split(/[\n,]/)
      .map((n) => n.trim())
      .filter(Boolean),
  });

  const handleSave = async () => {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      if (selectedId) {
        await entitlementsApi.patchAdminConfig(payloadFromForm(), selectedId);
        toast.success('Notice saved');
        const list = await entitlementsApi.listOmissions({ limit: 100, offset: 0 }, selectedId);
        setInclusions(list.items);
        setInclusionTotal(list.total);
      } else {
        const created = await entitlementsApi.createNotice({
          ...payloadFromForm(),
          name: form.name || 'New notice',
        });
        toast.success('Notice created. Add the people who should see it.');
        setSelectedId(created.id);
        setInclusions([]);
        setInclusionTotal(0);
      }
      await loadNotices();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.detail || 'Failed to save notice');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const handleToggle = async (notice: PlanNoticeConfig, enabled: boolean) => {
    if (toggleLocks.current.has(notice.id)) return;
    toggleLocks.current.add(notice.id);
    setTogglingId(notice.id);
    try {
      const updated = await entitlementsApi.patchAdminConfig({ enabled }, notice.id);
      setNotices((current) =>
        current.map((item) => (item.id === notice.id ? { ...item, enabled: updated.enabled } : item))
      );
      if (selectedId === notice.id) {
        setForm((current) => ({ ...current, enabled: updated.enabled }));
      }
      toast.success(enabled ? 'Notice is live' : 'Notice paused');
    } catch (error) {
      console.error(error);
      toast.error('Could not change live state');
    } finally {
      toggleLocks.current.delete(notice.id);
      setTogglingId(null);
    }
  };

  const refreshInclusions = async (id: string) => {
    const list = await entitlementsApi.listOmissions({ limit: 100, offset: 0, q: listQuery || undefined }, id);
    setInclusions(list.items);
    setInclusionTotal(list.total);
  };

  const handleAddEmail = async () => {
    if (!selectedId || !email.trim() || addLock.current) return;
    addLock.current = true;
    setAddingEmail(true);
    try {
      const result = await entitlementsApi.addOmission({ email: email.trim() }, selectedId);
      toast.success(result.created === false ? 'Already on this list' : 'Added to the offer list');
      setEmail('');
      await refreshInclusions(selectedId);
    } catch (error: any) {
      toast.error(error?.response?.data?.detail || 'Failed to add email');
    } finally {
      addLock.current = false;
      setAddingEmail(false);
    }
  };

  const handleImport = async (file: File) => {
    if (!selectedId || importLock.current) return;
    importLock.current = true;
    setImporting(true);
    try {
      const result = await entitlementsApi.importOmissions(file, selectedId);
      toast.success(`Imported ${result.created} new, skipped ${result.skipped} existing`);
      await refreshInclusions(selectedId);
    } catch (error: any) {
      toast.error(error?.response?.data?.detail || 'Failed to import file');
    } finally {
      importLock.current = false;
      setImporting(false);
    }
  };

  const handleRemove = async (memberId: string) => {
    if (!selectedId || removingId) return;
    setRemovingId(memberId);
    try {
      await entitlementsApi.removeOmission(memberId, selectedId);
      await refreshInclusions(selectedId);
    } catch {
      toast.error('Failed to remove from list');
    } finally {
      setRemovingId(null);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete || deleteLock.current) return;
    deleteLock.current = true;
    setDeleting(true);
    try {
      await entitlementsApi.deleteNotice(pendingDelete.id);
      toast.success('Notice deleted');
      setPendingDelete(null);
      await goToList();
    } catch (error: any) {
      toast.error(error?.response?.data?.detail || 'Failed to delete notice');
    } finally {
      deleteLock.current = false;
      setDeleting(false);
    }
  };

  const togglePlan = (plan: string) => {
    setForm((current) => {
      const on = current.targetPlanTypes.includes(plan);
      return {
        ...current,
        targetPlanTypes: on
          ? current.targetPlanTypes.filter((item) => item !== plan)
          : [...current.targetPlanTypes, plan],
      };
    });
  };

  const editorBusy = saving || addingEmail || importing || deleting || detailLoading;
  const filteredInclusions = sortInclusions(
    listQuery
      ? inclusions.filter((item) => {
          const q = listQuery.toLowerCase();
          return (
            item.value.toLowerCase().includes(q) ||
            (item.note || '').toLowerCase().includes(q) ||
            (item.addedBy || '').toLowerCase().includes(q)
          );
        })
      : inclusions,
    listSort
  );

  const toggleListSort = (key: InclusionSortKey) =>
    setListSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
    );

  const rowBusy = (id: string) =>
    openingId === id || togglingId === id || (deleting && pendingDelete?.id === id);

  return (
    <div className="space-y-6">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            {view === 'list' ? (
              <BreadcrumbPage>In-app notices</BreadcrumbPage>
            ) : (
              <BreadcrumbLink
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  if (!editorBusy) void goToList();
                }}
              >
                In-app notices
              </BreadcrumbLink>
            )}
          </BreadcrumbItem>
          {view === 'edit' && (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{selectedId ? form.name || 'Edit notice' : 'New notice'}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>

      {view === 'list' && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5" />
                In-app notices
              </CardTitle>
              <CardDescription>
                Only people you include see the popup and the 25% checkout coupon. New Basic signups stay off
                the offer unless you turn that on for a notice.
              </CardDescription>
            </div>
            <Button type="button" onClick={startNewNotice}>
              <Plus className="mr-2 h-4 w-4" />
              New notice
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading notices…
              </div>
            ) : notices.length === 0 ? (
              <p className="py-8 text-sm text-muted-foreground">
                No notices yet. Create one, pick plans, then add emails who should get the offer.
              </p>
            ) : (
              notices.map((notice) => {
                const busyRow = rowBusy(notice.id);
                const opening = openingId === notice.id;
                return (
                  <div
                    key={notice.id}
                    className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <button
                      type="button"
                      className="min-w-0 text-left disabled:opacity-60"
                      onClick={() => void openNotice(notice.id)}
                      disabled={busyRow || openingId !== null}
                    >
                      <p className="font-medium">{notice.name}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{audienceSummary(notice)}</p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {(notice.targetPlanTypes || []).map((plan) => (
                          <Badge key={plan} variant="secondary" className="capitalize">
                            {plan}
                          </Badge>
                        ))}
                        {notice.notifyNewUsers ? (
                          <Badge>Includes new users</Badge>
                        ) : (
                          <Badge variant="outline">List only</Badge>
                        )}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Live</span>
                        <Switch
                          checked={notice.enabled}
                          disabled={busyRow}
                          onCheckedChange={(checked) => void handleToggle(notice, checked)}
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyRow || openingId !== null}
                        onClick={() => void openNotice(notice.id)}
                      >
                        {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Edit'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busyRow}
                        onClick={() => setPendingDelete(notice)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {view === 'edit' && (
        <div className="relative space-y-4">
          {detailLoading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-background/70">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Opening notice…
              </div>
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-2">
                <CardTitle className="text-lg">{selectedId ? 'Edit notice' : 'Create notice'}</CardTitle>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Internal name, e.g. Launch 25% for testers"
                  disabled={editorBusy}
                />
              </div>
              <div className="flex items-center gap-3 rounded-lg border px-3 py-2">
                <div>
                  <p className="text-sm font-medium">Live</p>
                  <p className="text-xs text-muted-foreground">Show to eligible people</p>
                </div>
                <Switch
                  checked={form.enabled}
                  disabled={editorBusy}
                  onCheckedChange={(checked) => setForm({ ...form, enabled: checked })}
                />
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <fieldset disabled={editorBusy} className="space-y-6">
                <section className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">Popup style</label>
                    <Select
                      value={form.uiComponent}
                      onValueChange={(value) => setForm({ ...form, uiComponent: value })}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {NOTICE_COMPONENT_CATALOG.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Launch Pro 25% also unlocks the Upgrade-page discount and Stripe coupon for listed people.
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium">Title</label>
                    <Input
                      className="mt-1"
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Button label</label>
                    <Input
                      className="mt-1"
                      value={form.ctaLabel}
                      onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Button link</label>
                    <Input
                      className="mt-1"
                      value={form.ctaPath}
                      onChange={(e) => setForm({ ...form, ctaPath: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Offer ends (UTC)</label>
                    <Input
                      type="datetime-local"
                      className="mt-1"
                      value={toUtcInput(form.offerEndsAt)}
                      onChange={(e) =>
                        setForm({ ...form, offerEndsAt: fromUtcInput(e.target.value) })
                      }
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Drives the countdown. A date in the past is ignored and the notice
                      falls back to its built-in end date.
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium">Takes effect (UTC)</label>
                    <Input
                      type="datetime-local"
                      className="mt-1"
                      value={toUtcInput(form.effectiveAt)}
                      onChange={(e) =>
                        setForm({ ...form, effectiveAt: fromUtcInput(e.target.value) })
                      }
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Documents when the change lands. It does not gate the notice, which
                      shows as soon as it is enabled.
                    </p>
                  </div>
                  {form.uiComponent === 'html' && (
                    <div className="sm:col-span-2">
                      <label className="text-sm font-medium">Message</label>
                      <div className="mt-1">
                        <RichTextEditor
                          content={form.body}
                          onChange={(html) => setForm({ ...form, body: html })}
                          placeholder="Short message for this notice"
                        />
                      </div>
                    </div>
                  )}
                </section>

                <section className="space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold">Who gets this</h3>
                    <p className="text-sm text-muted-foreground">
                      Plans first, then either a named list or everyone on those plans.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PLAN_OPTIONS.map((plan) => {
                      const on = form.targetPlanTypes.includes(plan);
                      return (
                        <button
                          key={plan}
                          type="button"
                          className={cn(
                            'rounded-full px-3 py-1 text-sm capitalize transition-colors',
                            on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                          )}
                          onClick={() => togglePlan(plan)}
                        >
                          {plan}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      className={cn(
                        'rounded-xl border p-4 text-left transition-colors',
                        !form.notifyNewUsers ? 'border-primary bg-primary/5' : 'hover:bg-muted/40'
                      )}
                      onClick={() => setForm({ ...form, notifyNewUsers: false })}
                    >
                      <p className="font-medium">People I add</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Only the inclusion list sees the popup, 25% prices, and coupon. New Basic accounts stay out
                        until you add them.
                      </p>
                    </button>
                    <button
                      type="button"
                      className={cn(
                        'rounded-xl border p-4 text-left transition-colors',
                        form.notifyNewUsers ? 'border-primary bg-primary/5' : 'hover:bg-muted/40'
                      )}
                      onClick={() => setForm({ ...form, notifyNewUsers: true })}
                    >
                      <p className="font-medium">Everyone on these plans</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Current and new matching users get the notice and offer. Use this only when you want the
                        campaign to auto-include signups.
                      </p>
                    </button>
                  </div>
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">Optional: limit to organizations</summary>
                    <Textarea
                      className="mt-2"
                      value={form.targetOrgNamesText}
                      onChange={(e) => setForm({ ...form, targetOrgNamesText: e.target.value })}
                      placeholder="One organization name per line. Leave empty for all orgs."
                    />
                  </details>
                </section>
              </fieldset>

              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void handleSave()} disabled={editorBusy}>
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : selectedId ? (
                    'Save notice'
                  ) : (
                    'Create notice'
                  )}
                </Button>
                <Button type="button" variant="outline" onClick={() => setPreviewOpen(true)}>
                  <Eye className="mr-2 h-4 w-4" />
                  Preview
                </Button>
                <Button type="button" variant="outline" disabled={editorBusy} onClick={() => void goToList()}>
                  Back
                </Button>
                {selectedId && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive"
                    disabled={editorBusy}
                    onClick={() =>
                      setPendingDelete({
                        id: selectedId,
                        name: form.name,
                        enabled: form.enabled,
                        title: form.title,
                        body: form.body,
                        ctaLabel: form.ctaLabel,
                        ctaPath: form.ctaPath,
                        targetPlanTypes: form.targetPlanTypes,
                        targetOrgNames: [],
                        omissionCount: inclusionTotal,
                        inclusionCount: inclusionTotal,
                        listRevision: 0,
                      })
                    }
                  >
                    Delete
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Users className="h-5 w-5" />
                Offer list
              </CardTitle>
              <CardDescription>
                {form.notifyNewUsers
                  ? 'Optional extras. Matching plan users already qualify because “Everyone on these plans” is on.'
                  : 'These emails get the popup and, for Launch Pro 25%, the Upgrade-page discount plus a coupon on their checkout only.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!selectedId ? (
                <p className="text-sm text-muted-foreground">Create the notice first, then add people here.</p>
              ) : (
                <>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      placeholder="name@company.com"
                      value={email}
                      disabled={editorBusy}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleAddEmail()}
                    />
                    <Button
                      type="button"
                      onClick={() => void handleAddEmail()}
                      disabled={editorBusy || !email.trim()}
                    >
                      {addingEmail ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                      Add
                    </Button>
                    <Button type="button" variant="outline" disabled={editorBusy} onClick={downloadInclusionTemplate}>
                      <Download className="mr-2 h-4 w-4" />
                      Template
                    </Button>
                    <label className="inline-flex">
                      <input
                        type="file"
                        accept=".csv,.txt,.xlsx,.xls"
                        className="hidden"
                        disabled={editorBusy}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImport(file);
                          e.target.value = '';
                        }}
                      />
                      <Button type="button" variant="outline" disabled={editorBusy} asChild>
                        <span>
                          {importing ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <Upload className="mr-2 h-4 w-4" />
                          )}
                          Import
                        </span>
                      </Button>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {listQuery
                        ? `${filteredInclusions.length} of ${inclusionTotal} on the list`
                        : `${inclusionTotal} on the list`}
                    </p>
                    <Input
                      className="max-w-xs"
                      placeholder="Filter by email, note or who added"
                      value={listQuery}
                      onChange={(e) => setListQuery(e.target.value)}
                    />
                  </div>
                  {inclusions.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                      Nobody is on this list yet. Add an email so they can see the notice and offer.
                    </p>
                  ) : filteredInclusions.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                      No one matches &ldquo;{listQuery}&rdquo;.
                    </p>
                  ) : (
                    <div className="rounded-lg border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>
                              <SortButton
                                label="Email"
                                sortKey="value"
                                sort={listSort}
                                onSort={toggleListSort}
                              />
                            </TableHead>
                            <TableHead className="w-[7rem]">
                              <SortButton
                                label="Type"
                                sortKey="kind"
                                sort={listSort}
                                onSort={toggleListSort}
                              />
                            </TableHead>
                            <TableHead className="hidden md:table-cell">Note</TableHead>
                            <TableHead className="hidden lg:table-cell w-[10rem]">
                              <SortButton
                                label="Added"
                                sortKey="addedAt"
                                sort={listSort}
                                onSort={toggleListSort}
                              />
                            </TableHead>
                            <TableHead className="w-[4rem] text-right">
                              <span className="sr-only">Remove</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredInclusions.map((item) => (
                            <TableRow key={item.id}>
                              <TableCell className="font-medium break-all">{item.value}</TableCell>
                              <TableCell>
                                <Badge variant="secondary" className="text-xs">
                                  {item.kind === 'uid' ? 'User ID' : 'Email'}
                                </Badge>
                              </TableCell>
                              <TableCell className="hidden md:table-cell text-muted-foreground">
                                {item.note || '-'}
                              </TableCell>
                              <TableCell className="hidden lg:table-cell text-muted-foreground">
                                {formatAddedAt(item.addedAt)}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  disabled={editorBusy}
                                  onClick={() => void handleRemove(item.id)}
                                  aria-label={`Remove ${item.value}`}
                                >
                                  {removingId === item.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-4 w-4" />
                                  )}
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {previewOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[20000] flex items-center justify-center p-4">
            <button
              type="button"
              className="absolute inset-0 bg-black/40 dark:bg-black/70"
              aria-label="Close preview"
              onClick={() => setPreviewOpen(false)}
            />
            <div className="relative z-10 flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto">
              <p className="text-center text-xs font-medium text-white/90">
                Preview only — this is not shown to users
              </p>
              <NoticePreview form={form} selectedId={selectedId} onClose={() => setPreviewOpen(false)} />
            </div>
          </div>,
          document.body
        )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && !deleting && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this notice?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.name} will stop showing immediately. People on its offer list are removed too.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
            >
              {deleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                'Delete'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
