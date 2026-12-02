import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  validateSubscriptionForm,
  type SubscriptionFieldErrors,
} from "@/schemas/subscription";

interface SubscriptionForm {
  planType?: string;
  billingStatus?: string;
  isAutoRenew?: boolean;
  isTrial?: boolean;
  memberLimit?: number | string;
  period?: string;
  price?: number | string;
  customPrice?: number | string;
  customCredits?: number | string;
  totalReportLimit?: number | string;
  startDate?: string;
  endDate?: string;
}

/** Firestore Timestamp, ISO string, or API payload → yyyy-MM-dd */
function normalizeDateForInput(value: unknown): string | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value === "string") {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const d = new Date(value.trim());
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString().split("T")[0];
  }
  if (typeof (value as { toDate?: () => Date }).toDate === "function") {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString().split("T")[0];
    } catch {
      return undefined;
    }
  }
  return undefined;
}

interface EditSubscriptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscription: SubscriptionForm | null;
  onSave: (form: SubscriptionForm) => Promise<void>;
  saving?: boolean;
  isEdit?: boolean;
  /** Stripe subscription id when billing is managed in Stripe (Pro/Premium). */
  stripeSubscriptionId?: string | null;
  /** Plan type when dialog opened — used to detect Pro ↔ Premium switches. */
  initialPlanType?: string | null;
}

export function EditSubscriptionDialog({
  open,
  onOpenChange,
  subscription,
  onSave,
  saving = false,
  isEdit = false,
  stripeSubscriptionId = null,
  initialPlanType = null,
}: EditSubscriptionDialogProps) {
  // Convert price from cents to dollars for display
  const getDisplayPrice = (priceInCents: number | string | undefined): string => {
    if (!priceInCents) return "0.00";
    const cents = typeof priceInCents === "string" ? parseFloat(priceInCents) : priceInCents;
    return (cents / 100).toFixed(2);
  };

  const [form, setForm] = useState<SubscriptionForm>({
    planType: subscription?.planType || "basic",
    billingStatus: subscription?.billingStatus || "active",
    isAutoRenew: subscription?.isAutoRenew ?? true,
    isTrial: subscription?.isTrial ?? false,
    memberLimit: subscription?.memberLimit || 1,
    period: subscription?.period || "yearly",
    price: subscription?.price ? getDisplayPrice(subscription.price) : "0.00",
    customPrice: subscription?.customPrice ? getDisplayPrice(subscription.customPrice) : undefined,
    customCredits: subscription?.customCredits || undefined,
    totalReportLimit: subscription?.totalReportLimit || 100,
    startDate:
      normalizeDateForInput((subscription as any)?.currentPeriodStart) ??
      normalizeDateForInput(subscription?.startDate) ??
      new Date().toISOString().split("T")[0],
    endDate:
      normalizeDateForInput((subscription as any)?.currentPeriodEnd) ??
      normalizeDateForInput(subscription?.endDate) ??
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
  });
  const [fieldErrors, setFieldErrors] = useState<SubscriptionFieldErrors>({});

  // Update form when subscription changes (prefer currentPeriod*; fallback to legacy startDate/endDate)
  useEffect(() => {
    if (subscription) {
      const sub = subscription as any;
      setForm({
        planType: subscription.planType || "basic",
        billingStatus: subscription.billingStatus || "active",
        isAutoRenew: subscription.isAutoRenew ?? true,
        isTrial: subscription.isTrial ?? false,
        memberLimit: subscription.memberLimit || 1,
        period: subscription.period || "yearly",
        price: subscription.price ? getDisplayPrice(subscription.price) : "0.00",
        customPrice: subscription.customPrice ? getDisplayPrice(subscription.customPrice) : undefined,
        customCredits: subscription.customCredits || undefined,
        totalReportLimit: subscription.totalReportLimit || 100,
        startDate:
          normalizeDateForInput(sub.currentPeriodStart) ??
          normalizeDateForInput(subscription.startDate) ??
          new Date().toISOString().split("T")[0],
        endDate:
          normalizeDateForInput(sub.currentPeriodEnd) ??
          normalizeDateForInput(subscription.endDate) ??
          new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      });
      setFieldErrors({});
    }
  }, [subscription, open]);

  const currentPlan = (form.planType || "basic").toLowerCase();
  const initialPlan = (initialPlanType || "").toLowerCase();
  const stripeManagedProPremium =
    !!stripeSubscriptionId && (currentPlan === "pro" || currentPlan === "premium");
  const switchingProPremium =
    stripeManagedProPremium &&
    (initialPlan === "pro" || initialPlan === "premium") &&
    (currentPlan === "pro" || currentPlan === "premium") &&
    initialPlan !== currentPlan;

  // Trial plan type implies trial mode; avoid conflicting toggles.
  useEffect(() => {
    if (form.planType === "trial" && !form.isTrial) {
      setForm((f) => ({ ...f, isTrial: true }));
    }
  }, [form.planType, form.isTrial]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validation = validateSubscriptionForm(form, {
      skipStripeManagedFields: stripeManagedProPremium,
    });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }
    setFieldErrors({});
    await onSave(form);
  };

  const clearFieldError = (field: keyof SubscriptionFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const primaryButtonLabel = (() => {
    if (!isEdit) return saving ? "Creating..." : "Create";
    if (switchingProPremium) return saving ? "Applying..." : "Apply plan change (Stripe proration)";
    if (stripeManagedProPremium) return saving ? "Syncing..." : "Sync from Stripe";
    return saving ? "Saving..." : "Save Changes";
  })();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Subscription" : "Create Subscription"}</DialogTitle>
          <DialogDescription>Configure subscription details</DialogDescription>
        </DialogHeader>
        {stripeManagedProPremium && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100">
            This org has a <strong>Stripe subscription</strong>. Price and period come from Stripe.
            {switchingProPremium
              ? " Changing Pro ↔ Premium updates Stripe (prorated charge)."
              : " Save syncs Firestore from Stripe. To change tier, pick the other paid plan and save."}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium">Plan Type</label>
              <Select
                value={form.planType || "basic"}
                onValueChange={(val) => setForm({ ...form, planType: val })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="basic">Basic</SelectItem>
                  <SelectItem value="pro">Pro</SelectItem>
                  <SelectItem value="premium">Premium</SelectItem>
                  <SelectItem value="enterprise">Enterprise</SelectItem>
                  <SelectItem value="trial">Trial</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium">Billing Status</label>
              <Select
                value={form.billingStatus || "active"}
                onValueChange={(val) => setForm({ ...form, billingStatus: val })}
                disabled={stripeManagedProPremium}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="trialing">Trialing</SelectItem>
                  <SelectItem value="past_due">Past Due</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                  <SelectItem value="incomplete">Incomplete</SelectItem>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium">Member Limit</label>
              <Input
                type="number"
                min="1"
                value={form.memberLimit || 1}
                onChange={(e) => {
                  setForm({ ...form, memberLimit: e.target.value });
                  clearFieldError('memberLimit');
                }}
                aria-invalid={!!fieldErrors.memberLimit}
                disabled={stripeManagedProPremium}
                required
              />
              {fieldErrors.memberLimit ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.memberLimit}</p>
              ) : null}
            </div>
            <div>
              <label className="text-sm font-medium">Report Limit</label>
              <Input
                type="number"
                min="0"
                value={form.totalReportLimit || 100}
                onChange={(e) => {
                  setForm({ ...form, totalReportLimit: e.target.value });
                  clearFieldError('totalReportLimit');
                }}
                aria-invalid={!!fieldErrors.totalReportLimit}
                disabled={stripeManagedProPremium}
                required
              />
              {fieldErrors.totalReportLimit ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.totalReportLimit}</p>
              ) : null}
            </div>
            <div>
              <label className="text-sm font-medium">Start Date</label>
              <Input
                type="date"
                value={form.startDate || new Date().toISOString().split("T")[0]}
                onChange={(e) => {
                  setForm({ ...form, startDate: e.target.value });
                  clearFieldError('startDate');
                  clearFieldError('endDate');
                }}
                aria-invalid={!!fieldErrors.startDate}
                disabled={stripeManagedProPremium}
                required
              />
              {fieldErrors.startDate ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.startDate}</p>
              ) : null}
            </div>
            <div>
              <label className="text-sm font-medium">End Date</label>
              <Input
                type="date"
                value={form.endDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]}
                onChange={(e) => {
                  setForm({ ...form, endDate: e.target.value });
                  clearFieldError('endDate');
                }}
                aria-invalid={!!fieldErrors.endDate}
                disabled={stripeManagedProPremium}
                required
              />
              {fieldErrors.endDate ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.endDate}</p>
              ) : null}
            </div>
            <div>
              <label className="text-sm font-medium">Price ($)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.price || "0.00"}
                onChange={(e) => {
                  setForm({ ...form, price: e.target.value });
                  clearFieldError('price');
                }}
                aria-invalid={!!fieldErrors.price}
                disabled={stripeManagedProPremium}
                required
              />
              {fieldErrors.price ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.price}</p>
              ) : (
                <p className="text-xs text-muted-foreground mt-1">
                  {stripeManagedProPremium
                    ? "Managed in Stripe — use Sync to refresh."
                    : "Enter price in dollars (e.g., 2.00)"}
                </p>
              )}
            </div>
            <div>
              <label className="text-sm font-medium">Period</label>
              <Select
                value={form.period || "yearly"}
                onValueChange={(val) => setForm({ ...form, period: val })}
                disabled={stripeManagedProPremium}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="quarterly">Quarterly</SelectItem>
                  <SelectItem value="yearly">Yearly</SelectItem>
                  <SelectItem value="one-time">One-time</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(form.planType === "enterprise") && (
              <>
                <div>
                  <label className="text-sm font-medium">Custom Price ($) - Enterprise</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.customPrice || ""}
                    onChange={(e) => {
                      setForm({ ...form, customPrice: e.target.value });
                      clearFieldError('customPrice');
                    }}
                    aria-invalid={!!fieldErrors.customPrice}
                  />
                  {fieldErrors.customPrice ? (
                    <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.customPrice}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1">
                      Custom price for Enterprise plan
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-sm font-medium">Custom Credits - Enterprise</label>
                  <Input
                    type="number"
                    min="0"
                    value={form.customCredits || ""}
                    onChange={(e) => {
                      setForm({ ...form, customCredits: e.target.value });
                      clearFieldError('customCredits');
                    }}
                    aria-invalid={!!fieldErrors.customCredits}
                  />
                  {fieldErrors.customCredits ? (
                    <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.customCredits}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1">
                      Custom credit allocation
                    </p>
                  )}
                </div>
              </>
            )}
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Auto Renew</label>
              <Switch
                checked={form.isAutoRenew ?? true}
                onCheckedChange={(checked) => setForm({ ...form, isAutoRenew: checked })}
              />
            </div>
            {form.planType !== "trial" && (
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Trial</label>
                <Switch
                  checked={form.isTrial ?? false}
                  onCheckedChange={(checked) => setForm({ ...form, isTrial: checked })}
                />
              </div>
            )}
            {form.planType === "trial" && (
              <p className="text-xs text-muted-foreground col-span-2">
                Plan type is <strong>Trial</strong>; trial access is controlled by this plan and billing dates.
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {primaryButtonLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

