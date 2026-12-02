import React from 'react';

/**
 * Joins only the non-zero (count, singular, plural) parts into a natural-language,
 * Oxford-comma list with each count bolded, e.g. "2 TV stations and 1 ASR tower".
 * Zero-value categories are omitted entirely rather than rendered as "0 X".
 */

/** Miles from site edge; treat ~0 as absent for display (avoid "0.00" in tables). */
export const formatReportEdgeDistanceMiles = (
  distance: number | string | null | undefined,
): string => {
  if (distance === undefined || distance === null || distance === '') return '-';
  const miles = typeof distance === 'number' ? distance : Number(distance);
  if (!Number.isFinite(miles) || Math.abs(miles) < 0.005) return '-';
  return miles.toFixed(2);
};

export const describeCounts = (parts: Array<[number, string, string]>): React.ReactNode[] => {
  const phrases = parts
    .filter(([count]) => count > 0)
    .map(([count, singular, plural], i) => (
      <React.Fragment key={i}>
        <strong className="font-semibold">{count}</strong> {count === 1 ? singular : plural}
      </React.Fragment>
    ));

  if (phrases.length === 0) return [];
  if (phrases.length === 1) return phrases;

  const joined: React.ReactNode[] = [];
  phrases.forEach((phrase, i) => {
    joined.push(phrase);
    if (i < phrases.length - 2) joined.push(', ');
    else if (i === phrases.length - 2) joined.push(phrases.length > 2 ? ', and ' : ' and ');
  });
  return joined;
};
