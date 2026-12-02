import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  obtainFcmToken,
  registerFcmTokenWithBackend,
  syncFcmTokenWhenPermissionGranted,
} from '@/lib/pushNotifications';
import { setDisclaimerSnooze24h } from '@/utils/reportPushDisclaimer';

export interface ReportPushDisclaimerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Open the generated report panel (and run analytics in parent). */
  onProceedToReport: () => void;
}

export function ReportPushDisclaimerModal({
  open,
  onOpenChange,
  onProceedToReport,
}: ReportPushDisclaimerModalProps) {
  const [snooze24h, setSnooze24h] = useState(false);
  const [enabling, setEnabling] = useState(false);
  /** True while registering FCM + backend when permission was already granted (Open report path). */
  const [syncingPush, setSyncingPush] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

  useEffect(() => {
    if (open && typeof Notification !== 'undefined') {
      setPermission(Notification.permission);
      setSnooze24h(false);
    }
  }, [open]);

  const applySnoozeIfChecked = () => {
    if (snooze24h) {
      setDisclaimerSnooze24h(localStorage, Date.now());
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && (enabling || syncingPush)) {
      return;
    }
    if (!next) {
      applySnoozeIfChecked();
    }
    onOpenChange(next);
  };

  const handleOpenReportWhenGranted = async () => {
    setSyncingPush(true);
    try {
      await syncFcmTokenWhenPermissionGranted();
      onProceedToReport();
      handleOpenChange(false);
    } finally {
      setSyncingPush(false);
    }
  };

  const handleEnableNotifications = async () => {
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY ?? '';
    if (!vapidKey) {
      toast.error('Push notifications are not configured (missing VAPID key).');
      return;
    }
    setEnabling(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        toast.error('Notification permission was not granted.');
        return;
      }
      const token = await obtainFcmToken(vapidKey);
      if (!token) {
        toast.error('Could not register for push notifications in this browser.');
        return;
      }
      await registerFcmTokenWithBackend(token);
      toast.success('Notifications enabled for this browser');
      onProceedToReport();
      handleOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error('Failed to enable notifications');
    } finally {
      setEnabling(false);
    }
  };

  const showGrantedPrimary = permission === 'granted';
  const busy = enabling || syncingPush;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md" aria-busy={busy}>
        <DialogHeader>
          <DialogTitle>Report notifications</DialogTitle>
          <DialogDescription className="text-left space-y-3 pt-2">
            <span className="block">
              You can optionally receive a notification when your report has finished generating.
            </span>
            <span className="block text-muted-foreground text-xs">
              By enabling notifications, you agree we may send alerts about report status for your account on this
              device. You can turn them off anytime in your notifications or in browser settings.
            </span>
          </DialogDescription>
        </DialogHeader>
        {busy && (
          <p className="text-sm text-muted-foreground flex items-center gap-2 py-1">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
            Setting up notifications…
          </p>
        )}
        <div className="flex items-center space-x-2 py-2">
          <Checkbox
            id="report-push-snooze"
            checked={snooze24h}
            disabled={busy}
            onCheckedChange={(v) => setSnooze24h(v === true)}
          />
          <Label htmlFor="report-push-snooze" className="text-sm font-normal cursor-pointer">
            Don&apos;t show this reminder for 24 hours
          </Label>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <div className="flex flex-wrap gap-2 w-full justify-end">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={busy}>
              Close
            </Button>
            {showGrantedPrimary ? (
              <Button type="button" onClick={() => void handleOpenReportWhenGranted()} disabled={syncingPush}>
                {enabling || syncingPush ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden />
                    Connecting…
                  </>
                ) : (
                  'Open report'
                )}
              </Button>
            ) : permission === 'denied' ? (
              <Button type="button" variant="secondary" disabled>
                Notifications blocked in browser
              </Button>
            ) : (
              <Button type="button" onClick={() => void handleEnableNotifications()} disabled={enabling}>
                {enabling ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden />
                    Enabling…
                  </>
                ) : (
                  'Allow notifications'
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
