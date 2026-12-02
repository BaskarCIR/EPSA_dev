import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

import { LaunchProOfferNotice } from '@/components/notices/LaunchProOfferNotice';
import type { NoticeViewModel } from '@/components/notices/types';

// The animation is incidental here and pulls in a real timeline.
const gsapSet = vi.fn();

vi.mock('gsap', () => {
  const ctx = { revert: vi.fn() };
  const tl = { from: vi.fn(() => tl), fromTo: vi.fn(() => tl) };
  return {
    default: {
      context: (fn: () => void) => {
        fn();
        return ctx;
      },
      set: (...args: unknown[]) => gsapSet(...args),
      to: vi.fn(),
      from: vi.fn(),
      fromTo: vi.fn(),
      timeline: () => tl,
    },
  };
});

/** 12 October 2026, comfortably before the 24 October offer end. */
const TODAY = Date.parse('2026-10-12T09:00:00Z');

function renderNotice(offerEndsAt?: string, effectiveAt?: string) {
  const notice = {
    id: 'plan_change_2026_09_28',
    title: 'Update to EPSA access',
    body: '<p>hi</p>',
    ctaUrl: '/upgrade?plan=pro',
    ctaLabel: 'Upgrade to Pro',
    offerEndsAt,
    effectiveAt,
    uiComponent: 'launchProOffer',
  } as NoticeViewModel;

  return render(
    <LaunchProOfferNotice
      notice={notice}
      onDismiss={() => {}}
      onCta={() => {}}
      ctaBusy={false}
    />
  );
}

function countdownCells(): string[] {
  return ['Days', 'Hours', 'Min', 'Sec'].map(
    (label) => screen.getByText(label).previousElementSibling?.textContent ?? ''
  );
}

describe('LaunchProOfferNotice countdown', () => {
  // Restore only this spy: restoreAllMocks would also tear down the shared
  // window.matchMedia stub that componentMocks installs for every test.
  let nowSpy: ReturnType<typeof vi.spyOn>;

  function freezeClock(at: number) {
    nowSpy.mockReturnValue(at);
  }

  beforeEach(() => {
    nowSpy = vi.spyOn(Date, 'now').mockReturnValue(TODAY);
  });

  afterEach(() => {
    nowSpy.mockRestore();
    cleanup();
  });

  it('ignores an end date carried over from a finished campaign', () => {
    // The live Firestore notice still held 2026-09-28 after being reused for the
    // October campaign, which rendered a dead 00:00:00:00 counter.
    renderNotice('2026-09-28T23:59:59Z');

    expect(screen.getByText('25% OFF')).toBeInTheDocument();
    expect(countdownCells()).not.toEqual(['00', '00', '00', '00']);
    expect(screen.getByText(/Ends .*Oct.*2026/)).toBeInTheDocument();
  });

  it('counts down to a stored date that is still ahead', () => {
    renderNotice('2026-10-15T09:00:00Z');

    const [days] = countdownCells();
    expect(days).toBe('03');
  });

  it('falls back when the stored date is unparseable', () => {
    renderNotice('not-a-date');

    expect(screen.getByText('25% OFF')).toBeInTheDocument();
    expect(countdownCells()).not.toEqual(['00', '00', '00', '00']);
  });

  it('hides the offer once it has genuinely ended', () => {
    // Past the built-in 24 October fallback, so there is no live offer at all.
    freezeClock(Date.parse('2026-11-01T00:00:00Z'));
    renderNotice('2026-09-28T23:59:59Z');

    expect(screen.queryByText('25% OFF')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Ends /)).not.toBeInTheDocument();
    // The rest of the notice still shows.
    expect(screen.getByRole('button', { name: /Upgrade to Pro/ })).toBeInTheDocument();
  });
});

/** Same formatting the component uses, so these assert plumbing, not locale. */
function utcDayLabel(iso: string): string {
  return new Date(Date.parse(iso)).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

describe('LaunchProOfferNotice effective date', () => {
  let nowSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    nowSpy = vi.spyOn(Date, 'now').mockReturnValue(TODAY);
  });

  afterEach(() => {
    nowSpy.mockRestore();
    cleanup();
  });

  it('names the day the notice says layers move into packs', () => {
    // This sentence used to be hardcoded, so the admin "Takes effect" field
    // changed nothing on screen.
    renderNotice(undefined, '2026-11-02T00:00:00Z');

    expect(screen.getByText(utcDayLabel('2026-11-02T00:00:00Z'))).toBeInTheDocument();
  });

  it('reads the date in UTC, not the viewer timezone', () => {
    // 19 Oct 00:00Z is still 18 October west of Greenwich; naming the wrong day
    // would be worse than naming a day in a timezone the reader is not in.
    renderNotice(undefined, '2026-10-19T00:00:00Z');

    expect(screen.getByText(utcDayLabel('2026-10-19T00:00:00Z'))).toBeInTheDocument();
  });

  it('falls back when the notice carries no effective date', () => {
    renderNotice();

    expect(screen.getByText(utcDayLabel('2026-10-19T00:00:00Z'))).toBeInTheDocument();
  });
});

describe('LaunchProOfferNotice entrance', () => {
  it('stays hidden until gsap takes over, instead of painting twice', async () => {
    // gsap is imported on a later tick. The card used to paint fully, then snap
    // back to the timeline's start and animate in - visibly loading twice.
    gsapSet.mockClear();
    const { container } = renderNotice();

    const card = container.querySelector('article');
    expect(card).toHaveStyle({ opacity: '0' });

    // Opacity is handed to gsap in the same frame the entrance starts.
    await waitFor(() =>
      expect(gsapSet).toHaveBeenCalledWith(card, expect.objectContaining({ opacity: 1 }))
    );
  });
});
