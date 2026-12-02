import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { FiberOpticsInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

export const FiberOptics: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['fiber_optics'];
  const data = sectionData?.data as FiberOpticsInfraApiData;
  const screenshot = screenshots['fiber-optics'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('fiber-optics');
  }, [setCurrentTab]);

  // Map technology codes to human-readable names (FCC National Broadband Map)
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

  // Map business/residential codes to human-readable names
  const getServiceTypeName = (code: string | undefined): string => {
    if (!code) return '-';
    const typeMap: Record<string, string> = {
      'B': 'Business Only',
      'R': 'Residential Only',
      'X': 'Business & Residential',
    };
    return typeMap[code] || code;
  };

  // Format speed values
  const formatSpeed = (speed: string | number | undefined): string => {
    if (!speed) return '-';
    const numSpeed = typeof speed === 'string' ? parseFloat(speed) : speed;
    if (isNaN(numSpeed)) return String(speed);
    if (numSpeed >= 1000) {
      return `${(numSpeed / 1000).toFixed(1)} Gbps`;
    }
    return `${numSpeed} Mbps`;
  };

  // Format latency value
  const formatLatency = (latency: string | number | undefined): string => {
    if (!latency) return '-';
    const numLatency = typeof latency === 'string' ? parseFloat(latency) : latency;
    if (isNaN(numLatency)) return String(latency);
    return numLatency === 1 ? 'Yes' : 'No';
  };

  if (!data) return <ShimmerEffect />;

  return (
    <div className="space-y-4">
      {/* 1) Summary */}
      <div className="bg-muted p-4 rounded-lg">
        {data.total_fiber_locations > 0 ? (
          <p className="text-sm leading-relaxed text-foreground">
            This analysis identifies <strong className="font-semibold">{data.total_fiber_locations}</strong> fiber optics service locations that intersect with the proposed datacenter site boundary, based on data from the <strong className="font-semibold">FCC National Broadband Map</strong>. High-speed fiber connectivity is essential for datacenter operations, and the presence of these service locations within the site boundary presents direct opportunities for connectivity. However, connecting to these fiber networks will require coordination with service providers to assess actual availability, capacity, latency requirements, and service level agreements. Site surveys and engineering assessments will be necessary to determine the feasibility of connecting to these networks. The presence of fiber infrastructure within the site boundary will influence network architecture design, redundancy planning, and connectivity options. The table below provides detailed information on each fiber optics service location, including provider, technology type, advertised speeds, and service classification.
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-foreground">
            Based on data from the <strong className="font-semibold">FCC National Broadband Map</strong>, <strong className="font-semibold">no fiber optics service locations</strong> intersect with the proposed datacenter site boundary. This finding is important for datacenter due diligence, as high-speed fiber connectivity is essential for datacenter operations. The absence of fiber service locations within the site boundary means that alternative connectivity options will need to be evaluated, such as extending existing fiber networks, building new fiber infrastructure, or utilizing alternative connectivity technologies. A comprehensive feasibility study should be conducted to assess available connectivity options, including fiber extension costs, installation timelines, and the feasibility of alternative technologies. Site design considerations should account for the need to bring fiber infrastructure to the site, including network architecture planning, redundancy requirements, and connectivity costs.
          </p>
        )}
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Fiber Optics Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="Fiber Optics Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="fiber-optics" />
      </div>

      {/* 3) List of Fiber Optics Locations */}
      {(data?.fiber_optics?.features?.length ?? 0) > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Fiber Optics Locations List</h4>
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
                {(data?.fiber_optics?.features ?? [])
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[150px]">{p.brand_name || p.provider_id || '-'}</td>
                        <td className="p-2">{getTechnologyName(p.technology)}</td>
                        <td className="p-2">{formatSpeed(p.max_advertised_download_speed)}</td>
                        <td className="p-2">{formatSpeed(p.max_advertised_upload_speed)}</td>
                        <td className="p-2">{formatLatency(p.low_latency)}</td>
                        <td className="p-2">{getServiceTypeName(p.business_residential_code)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

