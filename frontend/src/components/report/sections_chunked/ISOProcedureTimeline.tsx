import React from 'react';
import { ShimmerEffect } from '../components/shimmer';

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

export const ISOProcedureTimeline: React.FC<Props> = ({ data }) => {
  if (!data) return <ShimmerEffect />;

  const items = Array.isArray(data.items) ? data.items : [];
  const summary = typeof data.summary === 'string' ? data.summary : '';

  const steps = React.useMemo(() => {
    if (!summary) return [] as { num: number; text: string }[];
    const lines = summary.split('\n');
    const stepRegex = /^\s*(\d+)\)\s*(.+)$/;
    const parsed: { num: number; text: string }[] = [];
    for (const line of lines) {
      const m = line.match(stepRegex);
      if (m) {
        const n = parseInt(m[1], 10);
        const t = m[2].trim();
        if (Number.isFinite(n) && t) {
          parsed.push({ num: n, text: t });
        }
      }
    }
    return parsed;
  }, [summary]);

  if (!items.length) {
    return (
      <div className="text-sm text-muted-foreground">
        <strong>No</strong> ISO regions intersect the selected AOI.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary intro */}
      {summary ? (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <div className="text-sm leading-6">
            {summary.split('\n').slice(0, 3).join('\n')}
          </div>
          {steps.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-semibold">Interconnection Process Overview</h4>
              <div className="space-y-3">
                {steps.map((s) => (
                  <div key={s.num} className="bg-background border rounded-lg p-3 flex gap-3 items-start">
                    <span className="inline-flex items-center justify-center rounded-full bg-primary/10 text-primary min-w-[28px] h-7 px-2 text-sm font-semibold">
                      {s.num}
                    </span>
                    <p className="text-sm leading-6">{s.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* ISO flowcharts */}
      <div className="space-y-4">
        {items
          .filter((item: any) => !!item.image_url)
          .map((item: any, idx: number) => (
            <div key={`${item.iso_name}-${idx}`} className="border rounded-lg overflow-hidden bg-card">
              <div className="p-3 border-b">
                <div className="font-medium">{item.iso_name || 'Unknown ISO'}</div>
              </div>
              <div className="p-3">
                <div className="bg-muted/50 rounded-lg border overflow-hidden">
                  <img
                    src={item.image_url}
                    alt={`${item.iso_name} procedure timeline`}
                    className="w-full h-auto block"
                  />
                </div>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
};
