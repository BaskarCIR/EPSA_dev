import DOMPurify from 'dompurify';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { NoticeComponentProps } from '@/components/notices/types';

// Notices are formatted text and links. An allow-list (not a regex strip) keeps
// out script, event handlers, `javascript:` URLs, and forms that could fake a login.
const NOTICE_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'mark', 'span', 'a', 'ul', 'ol', 'li', 'h3', 'h4'];
const NOTICE_ATTRS = ['href', 'target', 'rel'];

export function sanitizeNoticeHtml(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: NOTICE_TAGS, ALLOWED_ATTR: NOTICE_ATTRS });
}

/** Default notice UI: admin HTML template plus CTA. Register new UIs in `registry.ts`. */
export function HtmlNotice({ notice, onDismiss, onCta, ctaBusy }: NoticeComponentProps) {
  return (
    <article className="notice-modal relative w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl">
      <h2 className="notice-header text-xl font-bold tracking-tight">{notice.title}</h2>
      <div
        className="notice-body mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground [&_strong]:font-bold [&_strong]:text-foreground [&_em]:italic [&_mark]:rounded-sm [&_mark]:bg-amber-200 [&_mark]:px-1 [&_mark]:font-semibold [&_mark]:text-amber-950 dark:[&_mark]:bg-amber-300 [&_a]:text-primary [&_a]:underline"
        dangerouslySetInnerHTML={{ __html: sanitizeNoticeHtml(notice.body) }}
      />
      <div className="notice-actions mt-6 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDismiss} disabled={ctaBusy}>
          Not now
        </Button>
        <Button type="button" onClick={onCta} disabled={ctaBusy}>
          {ctaBusy ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Opening…
            </>
          ) : (
            notice.ctaLabel || 'Continue'
          )}
        </Button>
      </div>
    </article>
  );
}
