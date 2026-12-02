import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

const getTechnologyName = (code: string | undefined): string => {
  if (!code) return '-';
  const techMap: Record<string, string> = {
    '50': 'Fiber to the Premises',
    '40': 'Cable Modem',
    '30': 'DSL',
    '20': 'Fixed Wireless',
    '10': 'Satellite',
    '60': 'Other',
  };
  return techMap[code] || `Technology ${code}`;
};

const getServiceTypeName = (code: string | undefined): string => {
  if (!code) return '-';
  const typeMap: Record<string, string> = {
    'B': 'Business Only',
    'R': 'Residential Only',
    'X': 'Business & Residential',
  };
  return typeMap[code] || code;
};

const formatSpeed = (speed: string | number | undefined): string => {
  if (!speed) return '-';
  const numSpeed = typeof speed === 'string' ? parseFloat(speed) : speed;
  if (isNaN(numSpeed)) return String(speed);
  if (numSpeed >= 1000) {
    return `${(numSpeed / 1000).toFixed(1)} Gbps`;
  }
  return `${numSpeed} Mbps`;
};

const formatLatency = (latency: string | number | undefined): string => {
  if (!latency) return '-';
  const numLatency = typeof latency === 'string' ? parseFloat(latency) : latency;
  if (isNaN(numLatency)) return String(latency);
  return numLatency === 1 ? 'Yes' : 'No';
};

/** One row per distinct service across the intersecting hexagons. */
const groupServices = (features: any[]) => {
  const services = new Map<string, string[]>();
  features.filter((f) => f?.properties).forEach((f) => {
    const p = f.properties;
    const cells = [p.brand_name || p.provider_id || '-', getTechnologyName(p.technology),
      formatSpeed(p.max_advertised_download_speed), formatSpeed(p.max_advertised_upload_speed),
      formatLatency(p.low_latency), getServiceTypeName(p.business_residential_code)];
    services.set(cells.join('|'), cells);
  });
  return [...services.values()];
};

const join = (items: string[]) =>
  items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const topSpeed = (props: any[], key: string): string | null => {
  const speeds = props.map((p) => Number(p[key])).filter((n) => Number.isFinite(n) && n > 0);
  return speeds.length ? `${Math.max(...speeds).toLocaleString()} Mbps` : null;
};

export const FiberOptics: React.FC<Props> = ({ data, screenshotUrl }) => {
  if (!data) return <ShimmerEffect />;

  const features: any[] = data.fiber_optics?.features ?? [];
  const hexagons: number = data.total_hexagons
    ?? new Set(features.map((f) => JSON.stringify(f?.geometry))).size;
  const total: number = data.total_fiber_locations ?? 0;
  // As the manual DDRs read the FCC map: who serves the site, with what, at what speed.
  const props = features.map((f) => f?.properties).filter(Boolean);
  const providers = [...new Set(props.map((p) => p.brand_name || p.provider_id).filter(Boolean))].sort() as string[];
  const technologies = [...new Set(props.filter((p) => p.technology != null && p.technology !== '')
    .map((p) => getTechnologyName(String(p.technology))))].sort()
    .map((t) => (t === 'Fiber to the Premises' ? t : t.toLowerCase()));
  const down = topSpeed(props, 'max_advertised_download_speed');
  const up = topSpeed(props, 'max_advertised_upload_speed');

  return (
    <div className="space-y-4">
      {/* 1) Summary */}
      <div className="bg-muted p-4 rounded-lg">
        {total > 0 ? (
          <p className="text-sm leading-relaxed text-foreground">
            A review of the <strong className="font-semibold">FCC National Broadband Map</strong> indicates that the project site {providers.length ? <>is served by <strong className="font-semibold">{join(providers)}</strong></> : 'has reported broadband service'}{technologies.length ? ` offering ${join(technologies)}` : ''}{down && up ? <>, with advertised speeds of up to <strong className="font-semibold">{down}</strong> download and <strong className="font-semibold">{up}</strong> upload</> : null}, based on the <strong className="font-semibold">{hexagons}</strong> broadband hexagon{hexagons === 1 ? '' : 's'} intersecting the site boundary. High-speed fiber connectivity is essential for datacenter operations; connecting to these networks will require coordination with the service providers to confirm availability, capacity, latency and service level agreements, which will inform network architecture, redundancy planning and connectivity options. The table below lists each service offered.
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-foreground">
            Based on data from the <strong className="font-semibold">FCC National Broadband Map</strong>, <strong className="font-semibold">no fiber optics service locations</strong> intersect with the proposed datacenter site boundary. This finding is important for datacenter due diligence, as high-speed fiber connectivity is essential for datacenter operations. The absence of fiber service locations within the site boundary means that alternative connectivity options will need to be evaluated, such as extending existing fiber networks, building new fiber infrastructure, or utilizing alternative connectivity technologies. A comprehensive feasibility study should be conducted to assess available connectivity options, including fiber extension costs, installation timelines, and the feasibility of alternative technologies. Site design considerations should account for the need to bring fiber infrastructure to the site, including network architecture planning, redundancy requirements, and connectivity costs.
          </p>
        )}
      </div>

      {/* 2) Map screenshot + legend */}
      {screenshotUrl && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Fiber Optics Map</h4>

          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img
                src={screenshotUrl}
                alt="Fiber Optics Map"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <Legend tabId="fiber-optics" />
        </div>
      )}

      {/* 3) Distinct services */}
      {features.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Fiber Optics Services</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[150px]">Provider/Brand</th>
                  <th className="text-left p-2">Technology</th>
                  <th className="text-left p-2">Download Speed</th>
                  <th className="text-left p-2">Upload Speed</th>
                  <th className="text-left p-2">Low Latency</th>
                  <th className="text-left p-2">Service Type</th>
                </tr>
              </thead>
              <tbody>
                {groupServices(features).map((cells, i) => (
                  <tr key={i} className="border-t">
                    {cells.map((cell, j) => (
                      <td key={j} className={`p-2${j === 0 ? ' min-w-[150px]' : ''}`}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
