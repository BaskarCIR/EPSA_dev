import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { useReportStore } from '../../../stores/reportStore';
import {
  BESS_SAFETY_REQUIREMENTS_TEXT,
  BESS_SAFETY_REQUIREMENTS_TITLE,
  BESS_TECHNOLOGY_OVERVIEW_TEXT,
} from '@/constants/bessTechnologyOverview';

export const TechnologyOverview: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const overview = sections['bess_technology_overview']?.data as { title?: string; content?: string } | undefined;
  const safety = sections['bess_safety_requirements']?.data as { title?: string; content?: string } | undefined;
  const hasAny = !!overview || !!safety;
  if (!hasAny) return <ShimmerEffect />;

  const overviewContent = overview?.content || BESS_TECHNOLOGY_OVERVIEW_TEXT;
  const safetyContent = safety?.content || BESS_SAFETY_REQUIREMENTS_TEXT;
  const safetyTitle = safety?.title || BESS_SAFETY_REQUIREMENTS_TITLE;


  const renderOverviewContent = (text?: string) => {
    if (!text) return null;
    const normalized = text.replace(/\s*\n\s*/g, ' ');
    const splitMarker = 'These are classified';
    const idx = normalized.indexOf(splitMarker);
    if (idx > -1) {
      const first = normalized.substring(0, idx).trim();
      const second = normalized.substring(idx).trim();
      return (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-foreground">{first}</p>
          <p className="text-sm leading-relaxed text-foreground">{second}</p>
        </div>
      );
    }
    return <p className="text-sm leading-relaxed text-foreground">{normalized}</p>;
  };

  const renderSafetyContent = (text?: string) => {
    if (!text) return null;
    const t = text.replace(/\s*\n\s*/g, ' ').trim();

    const aKey = 'A. System Certification';
    const bKey = 'B. Site Access';
    const cKey = 'C. NFPA 70';

    const aIdx = t.indexOf(aKey);
    const bIdx = t.indexOf(bKey);
    const cIdx = t.indexOf(cKey);

    const chunks: Array<{ title: string; body: string }> = [];

    const pushChunk = (startKey: string, startIdx: number, endIdx: number | null) => {
      if (startIdx < 0) return;
      const start = startIdx + startKey.length;
      const segment = (endIdx && endIdx > start ? t.substring(start, endIdx) : t.substring(start)).trim();
      // Remove leading hyphen and extra spaces if present
      const body = segment.replace(/^\s*-\s*/, '');
      chunks.push({ title: startKey, body });
    };

    // Determine order and boundaries safely
    const indices = [
      { key: aKey, idx: aIdx },
      { key: bKey, idx: bIdx },
      { key: cKey, idx: cIdx },
    ]
      .filter(x => x.idx >= 0)
      .sort((x, y) => x.idx - y.idx);

    for (let i = 0; i < indices.length; i++) {
      const cur = indices[i];
      const next = indices[i + 1];
      pushChunk(cur.key, cur.idx, next ? next.idx : null);
    }

    if (!chunks.length) {
      // Fallback: just render as a single paragraph
      return <p className="text-sm leading-relaxed text-foreground">{t}</p>;
    }

    return (
      <div className="space-y-3">
        {chunks.map((c, i) => {
          // Special handling for A. System Certification: split internal 'o ' items to new lines
          if (c.title.startsWith('A. System Certification')) {
            const parts = c.body.split(/\s+o\s+/).map(s => s.trim()).filter(Boolean);
            const firstLine = parts.length ? parts[0] : '';
            const items = parts.slice(1);
            return (
              <div key={i} className="space-y-2">
                <p className="text-sm leading-relaxed text-foreground">
                  <strong>{c.title}</strong>
                  {firstLine ? ` ${firstLine}` : ''}
                </p>
                {items.map((it, idx) => (
                  <p key={idx} className="text-sm leading-relaxed text-foreground">• {it}</p>
                ))}
              </div>
            );
          }
          return (
            <p key={i} className="text-sm leading-relaxed text-foreground">
              <strong>{c.title}</strong>
              {': '}
              {c.body}
            </p>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg space-y-3">
        <h3 className="text-lg font-semibold text-foreground">
          {overview?.title || 'BESS Technology Overview'}
        </h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          {renderOverviewContent(overviewContent)}
        </div>

        <div className="relative w-full">
          <img
            src="/img/Battery Technology.png"
            alt="Battery Technology Overview"
            className="w-full h-auto rounded-lg border"
          />
          <p className="text-xs text-center text-muted-foreground mt-2">
            Battery Technology
          </p>
        </div>
        <div className="bg-muted p-4 rounded-lg space-y-3">
          <h4 className="font-semibold">Services offered by Utility - Scale Battery Energy Storage Systems</h4>
          <div className="relative w-full">
            <img
              src="/img/Battery Uses.png"
              alt="Battery Uses Overview"
              className="w-full h-auto rounded-lg border"
            />
            <p className="text-xs text-center text-muted-foreground mt-2">
              Battery Uses
            </p>
          </div>
        </div>
      </div>

      <div className="bg-muted p-4 rounded-lg space-y-3">
        <h3 className="text-lg font-semibold text-foreground">
          {safetyTitle}
        </h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          {renderSafetyContent(safetyContent)}
        </div>
      </div>
    </div>
  );
};


