import React, { useState } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Button } from '../../ui/button';
import { useReportStore } from '../../../stores/reportStore';
import { SolarResourceApiData } from '../types/reportSectionTypes';

export const SolarResource: React.FC = () => {
  const [isLoadingSolarResource, setIsLoadingSolarResource] = useState(false);
  const sections = useReportStore((state) => state.reportData.sections);
  
  // Get solar resource data from store
  const sectionData = sections['solar_resource'];
  const solarResourceData = sectionData?.data as SolarResourceApiData;

  const fetchSolarResourceData = async () => {
    setIsLoadingSolarResource(true);
    try {
      // Implement your fetch logic here
    } catch (error) {
      console.error('Error fetching solar resource data:', error);
    } finally {
      setIsLoadingSolarResource(false);
    }
  };

  if (!solarResourceData) {
    return <ShimmerEffect />;
  }

  console.log('Received SolarResource data:', solarResourceData);

  return (
    <div className="space-y-4">
    {isLoadingSolarResource ? (
      <ShimmerEffect />
    ) : solarResourceData ? (
      <>
        {/* Solar Resource Assessment */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Solar Resource Assessment</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed text-foreground mb-4">
              The annual Global Horizontal Irradiance (GHI) of the location is a key factor in selecting the appropriate land. 
              It directly gives the annual expected energy yield based on the selected technology and the type of structure used. 
              As per the NREL National Solar Radiation Database (NSRDB), the land falls under moderate radiation zone in the US and receives an annual 
              GHI of <strong>{solarResourceData.annual_ghi} kWh/m²</strong>.
            </p>
          </div>
          
          {/* Static Solar Resource Map */}
          <div className="relative w-full">
            <img 
              src="/img/SRA.png" 
              alt="Solar Resource Assessment Map" 
              className="w-full h-auto rounded-lg border"
            />
          </div>
        </div>

        {/* Annual GHI Chart */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Global Horizontal Irradiance kWh/m²</h4>
          <div className="relative w-full bg-white border rounded p-4">
            <div className="flex items-end justify-between gap-1 h-64 px-2">
              {(solarResourceData?.monthly_ghi ?? []).map((value: number, index: number) => {
                const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 
                              'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const ghiArr = solarResourceData?.monthly_ghi ?? [];
                const maxValue = Math.max(...ghiArr);
                const minValue = Math.min(...ghiArr);
                // Calculate height as pixels, ensuring minimum visibility and proper scaling
                const heightPercentage = ((value - minValue) / (maxValue - minValue)) * 100;
                const minHeight = 20; // minimum height in pixels
                const maxHeight = 220; // maximum height in pixels (h-64 = 256px minus margins)
                const actualHeight = minHeight + (heightPercentage / 100) * (maxHeight - minHeight);
                
                return (
                  <div key={index} className="flex flex-col items-center flex-1">
                    <div className="text-xs mb-2 font-semibold text-black">{value}</div>
                    <div 
                      className="w-full bg-cyan-500 rounded-t-sm"
                      style={{ height: `${actualHeight}px` }}
                    />
                    <div className="text-xs mt-2 text-center text-black font-medium">
                      {months[index]}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-center text-muted-foreground">
            Figure 2: Solar Radiation Map and GHI of Location
          </p>
        </div>

        {/* Location and Data Source Information */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Location & Data Source Information</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-muted/50 p-4 rounded-lg">
              <h5 className="font-semibold mb-2">Location Details</h5>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Latitude:</span>
                  <span>{solarResourceData?.location_info?.latitude != null ? Number(solarResourceData.location_info.latitude).toFixed(4) + '°' : '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Longitude:</span>
                  <span>{solarResourceData?.location_info?.longitude != null ? Number(solarResourceData.location_info.longitude).toFixed(4) + '°' : '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Elevation:</span>
                  <span>{solarResourceData?.location_info?.elevation ?? '-'} m</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Timezone:</span>
                  <span>{solarResourceData?.location_info?.timezone != null ? `GMT${Number(solarResourceData.location_info.timezone) > 0 ? '+' : ''}${solarResourceData.location_info.timezone}` : '-'}</span>
                </div>
                {solarResourceData?.location_info?.state && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">State:</span>
                    <span>{solarResourceData.location_info.state}</span>
                  </div>
                )}
              </div>
            </div>
            
            <div className="bg-muted/50 p-4 rounded-lg">
              <h5 className="font-semibold mb-2">Data Source</h5>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Source:</span>
                  <span className="text-right">{solarResourceData.data_source}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Dataset:</span>
                  <span className="text-right">NREL NSRDB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Station Distance:</span>
                  <span>{solarResourceData?.solar_data?.station_distance_km ?? '-'} km</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Annual GHI:</span>
                  <span className="font-semibold">{solarResourceData.annual_ghi} kWh/m²</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-xs text-muted-foreground">
              <strong>Note:</strong> This assessment provides solar irradiance data only and does not constitute an energy yield analysis. 
              The data is sourced from NREL's National Solar Radiation Database (NSRDB) and represents typical meteorological year conditions. 
              Global Horizontal Irradiance (GHI) represents the total solar radiation received on a horizontal surface and is a key metric 
              for preliminary solar resource assessment.
            </p>
          </div>
        </div>
      </>
    ) : (
      <div className="flex items-center justify-center p-8 text-muted-foreground">
        <div className="text-center">
          <p className="mb-2">No solar resource data available</p>
          <Button 
            variant="outline" 
            onClick={fetchSolarResourceData}
            className="text-xs"
          >
            Retry
          </Button>
        </div>
      </div>
    )}
  </div>
  );
}; 