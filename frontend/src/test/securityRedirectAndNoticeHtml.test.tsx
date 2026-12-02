// @vitest-environment jsdom
// The sanitizer is checked on jsdom, not happy-dom: happy-dom mis-parses
// DOMPurify 3.4's allow-list (it lets <input> through and drops <p>), while
// jsdom matches real browsers.
import { describe, expect, it } from 'vitest';

import { safeReturnTo } from '@/lib/checkoutSession';
import { sanitizeNoticeHtml } from '@/components/notices/HtmlNotice';

// /checkout/success?redirect=... used to be assigned straight to window.location.href.
describe('safeReturnTo (checkout redirect)', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/phish',
    'https://evil.example/phish',
    '\\\\evil.example',
    '',
    null,
  ])('rejects %s', (value) => {
    expect(safeReturnTo(value)).toBeNull();
  });

  it('keeps same-origin paths', () => {
    expect(safeReturnTo('/map?projectId=abc&zoom=14')).toBe('/map?projectId=abc&zoom=14');
    expect(safeReturnTo('/report/r1')).toBe('/report/r1');
  });
});

// Admin-authored notice HTML is rendered with dangerouslySetInnerHTML for every user.
describe('sanitizeNoticeHtml', () => {
  it.each([
    ['unquoted handler', '<img src=x onerror=alert(1)>'],
    ['single-quoted handler', "<svg onload='alert(1)'></svg>"],
    ['javascript link', '<a href="javascript:alert(1)">x</a>'],
    ['encoded javascript link', '<a href="jav&#x09;ascript:alert(1)">x</a>'],
    ['script', '<script>void 0</script>'],
    ['iframe', '<iframe src="https://evil.example"></iframe>'],
  ])('removes %s', (_label, html) => {
    const out = sanitizeNoticeHtml(html).toLowerCase();
    expect(out).not.toMatch(/onerror|onload|javascript:|<script|<iframe|<img|<svg/);
  });

  it('removes forms that could fake a login', () => {
    const out = sanitizeNoticeHtml('<form action="https://evil.example"><input name="password"></form>');
    expect(out).not.toMatch(/<form|<input/);
  });

  it('keeps the formatting notices use', () => {
    const html = '<p><strong>New</strong> <em>plans</em> <mark>today</mark> <a href="/billing">See plans</a></p>';
    expect(sanitizeNoticeHtml(html)).toBe(html);
  });
});
