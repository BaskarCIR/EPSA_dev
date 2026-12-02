import { useEffect, useRef, useState } from "react";
import { ImageUp, Loader2, Palette } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  describeReportBuilderError,
  fetchTemplate,
  fetchTemplateFile,
  fetchTemplates,
  uploadScopedFile,
  type FileScope,
  type TemplateSummary,
  type Theme,
} from "@/services/reportBuilder";
import { ThemeLogo } from "./FigurePage";

const LOGO_TYPES = "image/png,image/jpeg";

function ColorField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5" aria-label={label} />
        <Input
          value={text}
          maxLength={7}
          className="h-8 font-mono text-xs"
          aria-label={`${label} hex`}
          onChange={(e) => {
            setText(e.target.value);
            if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value.toUpperCase());
          }}
        />
      </div>
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

/** Sample of the page header and title block in the theme. */
function ThemeSample({ theme, scope }: { theme: Theme; scope: FileScope }) {
  return (
    <div className="overflow-hidden rounded border bg-white text-[11px]" style={{ borderColor: theme.primary, borderWidth: 2 }}>
      <div className="flex items-center justify-between gap-3 px-3 py-2" style={{ borderBottom: `1px solid ${theme.accent}` }}>
        <div>
          <div className="font-bold" style={{ color: theme.primary, fontSize: 14 }}>Figure A1: Regional Location Map</div>
          <div className="font-bold uppercase text-[#404040]">Appendix A – Regional Location</div>
        </div>
        <div className="flex h-12 w-28 items-center justify-center">
          <ThemeLogo theme={theme} scope={scope} fontSize="12px" />
        </div>
      </div>
      <div className="grid grid-cols-4 text-[10px]">
        {["Project", "Client", "Date", "Prepared by"].map((label) => (
          <div key={label} className="px-2 py-1 font-bold" style={{ background: theme.label_fill, color: theme.primary, borderTop: `1px solid ${theme.accent}` }}>
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: Theme;
  scope: FileScope;
  readOnly?: boolean;
  onChange: (theme: Theme) => void;
}

export function ThemeDialog({ open, onOpenChange, theme, scope, readOnly, onChange }: Props) {
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Theme>) => onChange({ ...theme, ...patch });

  useEffect(() => {
    if (!open || templates) return;
    fetchTemplates().then(setTemplates, () => setTemplates([]));
  }, [open, templates]);

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await uploadScopedFile(scope, file, file.name);
      set({ logo_file_id: uploaded.file_id, logo_builtin: null });
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  /** Copy another template's theme; an uploaded logo is copied into this report/template. */
  const copyFrom = async (templateId: string) => {
    setBusy(true);
    try {
      const source = await fetchTemplate(templateId);
      const next: Theme = { ...source.body.theme };
      if (next.logo_file_id) {
        const blob = await fetchTemplateFile(templateId, next.logo_file_id);
        const uploaded = await uploadScopedFile(scope, blob, next.logo_file_id);
        next.logo_file_id = uploaded.file_id;
      }
      onChange(next);
      toast.success(`Theme copied from “${source.name}”`);
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Palette className="h-5 w-5" /> Theme
          </DialogTitle>
          <DialogDescription>
            Company name, colours and logo on every page. Use this to white-label a report for another company.
          </DialogDescription>
        </DialogHeader>

        <ThemeSample theme={theme} scope={scope} />

        <fieldset disabled={readOnly || busy} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Company name</Label>
              <Input value={theme.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Wordmark (shown when there is no logo)</Label>
              <Input value={theme.wordmark} maxLength={60} onChange={(e) => set({ wordmark: e.target.value })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <ColorField label="Main colour" value={theme.primary} onChange={(v) => set({ primary: v })} hint="Headings, frame, box titles" />
            <ColorField label="Accent colour" value={theme.accent} onChange={(v) => set({ accent: v })} hint="Rules, grid lines, page number" />
            <ColorField label="Label fill" value={theme.label_fill} onChange={(v) => set({ label_fill: v })} hint="Title-block label cells" />
          </div>
          <div className="space-y-2">
            <Label className="text-xs">Logo</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImageUp className="mr-1 h-4 w-4" />} Upload logo (PNG/JPEG)
              </Button>
              <Button type="button" variant={theme.logo_builtin === "cir" && !theme.logo_file_id ? "secondary" : "ghost"} size="sm"
                onClick={() => set({ logo_builtin: "cir", logo_file_id: null })}>
                CIR logo
              </Button>
              <Button type="button" variant={!theme.logo_builtin && !theme.logo_file_id ? "secondary" : "ghost"} size="sm"
                onClick={() => set({ logo_builtin: null, logo_file_id: null })}>
                No logo (wordmark)
              </Button>
              <input ref={fileRef} type="file" accept={LOGO_TYPES} className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
            </div>
            <p className="text-[11px] text-muted-foreground">A wide logo with a transparent background fits the logo box best (about 2:1).</p>
          </div>
          <div className="space-y-1 border-t pt-3">
            <Label className="text-xs">Copy the theme from a template</Label>
            {/* An action, not a setting: it always shows the placeholder again after copying. */}
            <Select value="" onValueChange={(id) => id && void copyFrom(id)} disabled={!templates || readOnly || busy}>
              <SelectTrigger className="w-full" aria-label="Copy theme from template">
                <SelectValue placeholder={templates === null ? "Loading templates…" : "Choose a template…"} />
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={4}>
                {(templates ?? []).map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: t.theme.primary }} />
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: t.theme.accent }} />
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </fieldset>
        {readOnly ? <p className="text-xs text-muted-foreground">Built-in templates can't be changed. Clone it to make your own.</p> : null}
      </DialogContent>
    </Dialog>
  );
}

export default ThemeDialog;
