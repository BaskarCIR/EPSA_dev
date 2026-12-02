import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { useReportStore } from '../../../stores/reportStore';

interface PermitRecord {
  record_id?: number | null;
  jurisdiction_level?: string;
  state_code: string | null;
  permit_approval: string | null;
  regulatory_authority: string | null;
  description: string | null;
  when_required: string | null;
  estimated_cost: string | null;
  timeline: string | null;
  comments: string | null;
  remarks: string | null;
  bucket_type?: string | null;
  county_name?: string | null;
  ahj_name?: string | null;
}

interface PermittingData {
  federal_permits: PermitRecord[];
  state_permits: PermitRecord[];
  county_permits?: PermitRecord[];
  ahj_permits?: PermitRecord[];
  intersects_ahj_geometry?: boolean;
  state_code: string | null;
  /** Project county from report / permitting request (matches backend `county`). */
  county?: string | null;
  total_federal: number;
  total_state: number;
  total_county?: number;
  total_ahj?: number;
}

function stripTrailingPunct(s: string): string {
  let t = s.trim();
  while (t && /[.,;)\]}]$/.test(t)) {
    t = t.slice(0, -1);
  }
  return t;
}

/** Returns a usable href, or null if the fragment is not a web address we should link. */
function normalizeWebHref(fragment: string): string | null {
  const s = stripTrailingPunct(fragment.trim());
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^www\./i.test(s)) return `https://${s}`;
  if (
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(s)
  ) {
    return `https://${s}`;
  }
  return null;
}

// Hostname / www URL without scheme; (?<![@/]) avoids turning email domains into links.
const SCHEMELESS_URL_IN_TEXT = new RegExp(
  String.raw`(?<![@/])\b(www\.[^\s\)\]<]+|(?=[a-z0-9])(?:[a-z0-9-]{1,63}\.)+[a-z]{2,}(?:/[^\s\)\]<]*)?)`,
  'i',
);

const PermitSummaryCard: React.FC<{
  title: string;
  count: number;
  metricLabel: string;
}> = ({ title, count, metricLabel }) => (
  <div className="w-full min-w-0 bg-primary/10 p-4 rounded-lg border border-primary/20">
    <div className="text-sm font-medium text-foreground mb-3">{title}</div>
    <div className="space-y-3">
      <div>
        <div className="text-xs text-muted-foreground mb-1">{metricLabel}</div>
        <div className="text-2xl font-bold text-primary">{count}</div>
      </div>
    </div>
  </div>
);

const RegulatoryAuthority: React.FC<{ value: string | null }> = ({ value }) => {
  if (!value) return <>-</>;

  const namedMatch = value.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (namedMatch) {
    const href = normalizeWebHref(namedMatch[2]);
    if (href) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline break-all"
        >
          {namedMatch[1].trim()}
        </a>
      );
    }
    return <span className="text-xs">{value}</span>;
  }

  const httpMatch = value.match(/(https?:\/\/[^\s)\]<]+)/i);
  if (httpMatch) {
    const rawUrl = stripTrailingPunct(httpMatch[1]);
    const textWithoutUrl = (value.slice(0, httpMatch.index) + value.slice(httpMatch.index! + httpMatch[1].length)).trim();
    let label: string;
    try {
      label = textWithoutUrl || new URL(rawUrl).hostname;
    } catch {
      label = textWithoutUrl || rawUrl;
    }
    return (
      <a
        href={rawUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline break-all"
      >
        {label}
      </a>
    );
  }

  const sm = SCHEMELESS_URL_IN_TEXT.exec(value);
  if (sm) {
    const matched = stripTrailingPunct(sm[1]);
    const href = normalizeWebHref(matched);
    if (href) {
      const before = value.slice(0, sm.index).trimEnd();
      const after = value.slice(sm.index! + sm[0].length).trimStart();
      const textWithoutUrl = `${before} ${after}`.trim();
      let label: string;
      try {
        label = textWithoutUrl || new URL(href).hostname;
      } catch {
        label = textWithoutUrl || matched;
      }
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline break-all"
        >
          {label}
        </a>
      );
    }
  }

  return <span className="text-xs">{value}</span>;
};

const PermitTable: React.FC<{ permits: PermitRecord[] }> = ({ permits }) => {
  if (permits.length === 0) {
    return (
      <div className="text-center py-8">
        <p className="text-sm text-muted-foreground">No permits found.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="text-left p-2 font-semibold">Permit / Approval</th>
            <th className="text-left p-2 font-semibold">Regulatory Authority</th>
            <th className="text-left p-2 font-semibold">Description</th>
            <th className="text-left p-2 font-semibold">When Required</th>
            <th className="text-left p-2 font-semibold">Est. Cost</th>
            <th className="text-left p-2 font-semibold">Timeline</th>
          </tr>
        </thead>
        <tbody>
          {permits.map((permit) => (
            <tr key={`${permit.record_id ?? 'x'}-${permit.jurisdiction_level}-${permit.bucket_type ?? ''}-${permit.permit_approval ?? ''}`} className="border-b hover:bg-muted/50 transition-colors">
              <td className="p-2 font-medium">{permit.permit_approval || '-'}</td>
              <td className="p-2"><RegulatoryAuthority value={permit.regulatory_authority} /></td>
              <td className="p-2">{permit.description || '-'}</td>
              <td className="p-2">{permit.when_required || '-'}</td>
              <td className="p-2">{permit.estimated_cost || '-'}</td>
              <td className="p-2">{permit.timeline || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const Permitting: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);

  const sectionData = sections['permitting'];
  const permittingData = sectionData?.data as PermittingData;

  if (!permittingData) {
    return <ShimmerEffect />;
  }

  const {
    federal_permits = [],
    state_permits = [],
    county_permits = [],
    ahj_permits = [],
    intersects_ahj_geometry = false,
    state_code,
    county,
    total_federal,
    total_state,
    total_county,
    total_ahj,
  } = permittingData;

  const countyTitleSuffix =
    (county && county.trim()) ||
    county_permits.find((p) => p.county_name?.trim())?.county_name?.trim() ||
    '';

  const ahjTitleNames = [...new Set(
    ahj_permits
      .map((p) => p.ahj_name?.trim() || '')
      .filter(Boolean),
  )];
  const ahjTitleSuffix = ahjTitleNames.length > 0 ? ahjTitleNames.join(', ') : '';

  const federalCount = total_federal ?? federal_permits.length;
  const stateCount = total_state ?? state_permits.length;
  const countyCount = total_county ?? county_permits.length;
  const ahjCount = total_ahj ?? ahj_permits.length;
  const totalPermitsRequired = federalCount + stateCount + countyCount + ahjCount;

  const summaryText = `The proposed project will be developed in ${state_code || 'the project state'} and will be subject to applicable federal, state, and local permitting requirements. During the development phase, the project will follow the standard zoning and land use approval processes as defined by the relevant authorities. The specific classification and permitting pathway will depend on the final project configuration and applicable regulations at the time of application. An indicative permit matrix outlining key approvals and regulatory considerations is provided below.`;

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Permitting</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {summaryText}
          </p>
        </div>
      </div>

      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 p-4 rounded-lg">
        <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-100 mb-2">
          Disclaimer
        </h4>
        <p className="text-sm text-blue-800 dark:text-blue-200 leading-relaxed">
          EPSA currently covers federal and state-level permits. Authority Having
          Jurisdiction (AHJ) level permits will be integrated soon.
        </p>
      </div>

      <div className="flex flex-col gap-4 w-full min-w-0">
        <PermitSummaryCard
          title="Total permits required"
          metricLabel="Total count"
          count={totalPermitsRequired}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full min-w-0">
          <PermitSummaryCard
            title="Federal level permits required"
            metricLabel="Count"
            count={federalCount}
          />
          <PermitSummaryCard
            title="State level permits required"
            metricLabel="Count"
            count={stateCount}
          />
          <PermitSummaryCard
            title="County level permits required"
            metricLabel="Count"
            count={countyCount}
          />
          <PermitSummaryCard
            title="AHJ level permits required"
            metricLabel="Count"
            count={ahjCount}
          />
        </div>
      </div>

      {/* Federal Permits */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Federal Level Permits</h4>
        <PermitTable permits={federal_permits} />
      </div>

      {/* State Permits */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">
          State Level Permits{state_code ? ` — ${state_code}` : ''}
        </h4>
        <PermitTable permits={state_permits} />
      </div>

      {/* County Permits */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">
          County Level Permits{countyTitleSuffix ? ` — ${countyTitleSuffix}` : ''}
        </h4>
        <PermitTable permits={county_permits} />
      </div>

      {/* AHJ Permits */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">
          AHJ Level Permits{ahjTitleSuffix ? ` — ${ahjTitleSuffix}` : ''}
          {intersects_ahj_geometry ? '' : ' (No intersecting AHJ geometry)'}
        </h4>
        <PermitTable permits={ahj_permits} />
      </div>
    </div>
  );
};
