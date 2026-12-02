import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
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
  entitlementsApi,
  type PlanNoticeConfig,
  type PlanNoticeOmission,
} from '@/lib/entitlements';

export function PlanNoticeOmissionsPanel() {
  const [config, setConfig] = useState<PlanNoticeConfig | null>(null);
  const [items, setItems] = useState<PlanNoticeOmission[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PlanNoticeOmission | null>(null);

  const load = useCallback(async (q = '') => {
    setLoading(true);
    try {
      const [cfg, list] = await Promise.all([
        entitlementsApi.getAdminConfig(),
        entitlementsApi.listOmissions({ q, limit: 100, offset: 0 }),
      ]);
      setConfig(cfg);
      setItems(list.items);
      setTotal(list.total);
    } catch (error) {
      console.error(error);
      toast.error('Failed to load plan notice omissions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggle = async (enabled: boolean) => {
    try {
      const updated = await entitlementsApi.patchAdminConfig({ enabled });
      setConfig(updated);
      toast.success(enabled ? 'Popup enabled' : 'Popup disabled for everyone');
    } catch (error) {
      console.error(error);
      toast.error('Failed to update notice');
    }
  };

  const handleAdd = async () => {
    const value = email.trim();
    if (!value) {
      toast.error('Enter an email to omit');
      return;
    }
    setSaving(true);
    try {
      await entitlementsApi.addOmission({ email: value });
      setEmail('');
      toast.success('Omission saved');
      await load(query);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.detail || 'Failed to add omission');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await entitlementsApi.removeOmission(pendingDelete.id);
      toast.success('Omission removed');
      setPendingDelete(null);
      await load(query);
    } catch (error) {
      console.error(error);
      toast.error('Failed to remove omission');
    }
  };

  return (
    <Card className="w-full">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Basic plan notice omissions</CardTitle>
            <CardDescription>
              Testers on this list skip the 10/19 access popup. Changes apply on the next login
              request. This does not grant paid map access after restrictions ship.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Popup enabled</span>
            <Switch
              checked={config?.enabled ?? true}
              onCheckedChange={(checked) => void handleToggle(checked)}
              disabled={!config}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {total} omitted {total === 1 ? 'user' : 'users'}
          {config?.updatedAt ? ` · updated ${config.updatedAt}` : ''}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            placeholder="Add tester email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleAdd();
            }}
          />
          <Button onClick={() => void handleAdd()} disabled={saving}>
            <Plus className="mr-2 h-4 w-4" />
            Add
          </Button>
        </div>
        <div className="flex gap-2">
          <Input
            placeholder="Search omissions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void load(query);
            }}
          />
          <Button variant="outline" onClick={() => void load(query)} disabled={loading}>
            Search
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kind</TableHead>
              <TableHead>Value</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  {loading ? 'Loading…' : 'No omissions yet. All Basic users will see the popup.'}
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>{item.kind}</TableCell>
                  <TableCell>{item.value}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setPendingDelete(item)}
                      aria-label={`Remove ${item.value}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove omission?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.value} will see the Basic plan popup again on next login unless they
              already dismissed it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
