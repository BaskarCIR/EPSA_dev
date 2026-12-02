import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TermsAndConditionsContent } from "@/components/TermsAndConditionsContent";

export interface TermsAndConditionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAgree: () => void;
}

export function TermsAndConditionsDialog({
  open,
  onOpenChange,
  onAgree,
}: TermsAndConditionsDialogProps) {
  const handleAgree = () => {
    onAgree();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-transparent"
        className="sm:max-w-4xl max-h-[90vh] flex flex-col bg-background/95 dark:bg-card/95 backdrop-blur-md border border-border text-foreground shadow-2xl"
      >
        <DialogHeader>
          <DialogTitle className="text-2xl text-foreground">
            Terms and Conditions
          </DialogTitle>
          <p className="text-muted-foreground text-sm">Last updated: January 20, 2026</p>
        </DialogHeader>
        <div className="overflow-y-auto pr-2 flex-1 min-h-0 -mx-1 px-1">
          <TermsAndConditionsContent />
        </div>
        <DialogFooter className="gap-4 border-t border-border pt-4 mt-4 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Decline
          </Button>
          <Button type="button" onClick={handleAgree}>
            I agree
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
