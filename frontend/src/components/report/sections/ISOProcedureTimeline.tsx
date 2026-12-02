import React from 'react';
import { useReportStore } from '@/stores/reportStore';
import { ShimmerEffect } from '../components/shimmer';

interface ISOItem {
  iso_name: string;
  image_url?: string | null;
}

interface ISOProcedureTimelineData {
  summary?: string;
  items: ISOItem[];
}

export const ISOProcedureTimeline: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const sectionData = sections['iso_procedure_timeline'];
  const data = (sectionData?.data || {}) as ISOProcedureTimelineData;
  const items = Array.isArray(data.items) ? data.items : [];
  const summary = typeof data.summary === 'string' ? data.summary : '';

  // Derive numbered steps (1) ... 2) ... style) from summary, similar to how Soil Survey renders numbered recommendations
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

  if (!sectionData) {
    return <ShimmerEffect />;
  }

  if (!items.length) {
    return (
      <div className="text-sm text-muted-foreground">
        No ISO regions intersect the selected AOI.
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
        {items.map((item, idx) => (
          <div key={`${item.iso_name}-${idx}`} className="border rounded-lg overflow-hidden bg-card">
            <div className="p-3 border-b">
              <div className="font-medium">{item.iso_name || 'Unknown ISO'}</div>
            </div>
            {item.image_url ? (
              <div className="p-3">
                <div className="bg-muted/50 rounded-lg border overflow-hidden">
                  <img
                    src={item.image_url}
                    alt={`${item.iso_name} procedure timeline`}
                    className="w-full h-auto block"
                  />
                </div>
              </div>
            ) : (
              <div className="p-3 text-sm text-muted-foreground">
                No procedure timeline image available for this ISO.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};


