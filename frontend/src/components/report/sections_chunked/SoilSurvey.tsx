import React, { useState } from 'react';
import { ScrollableTabs } from './ScrollableTabs';
import { Legend } from '../components/Legend';
import { SoilSurveyApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

interface SoilSurveyProps {
  data: SoilSurveyApiData;
  screenshots?: Record<string, string>;
}

export const SoilSurvey: React.FC<SoilSurveyProps> = ({ data, screenshots = {} }) => {
  const { setCurrentTab } = useTabContext();
  const [activeTab, setActiveTab] = useState('soil-analysis');

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setCurrentTab(tab);
  };

  const hasHydrologicGroup = !!(data?.summary as any)?.hydrologic_group;

  const tabs: { id: string; label: string }[] = [
    { id: 'soil-analysis', label: 'Soil Analysis' },
    { id: 'corrosivity', label: 'Corrosivity' },
    { id: 'ph', label: 'PH' },
    { id: 'hydric', label: 'Hydric' },
    ...(hasHydrologicGroup ? [{ id: 'hydrologic_group', label: 'Hydrologic Soil Group' }] : []),
    { id: 'kfactor', label: 'K-Factor' },
    { id: 'flooding', label: 'Flooding Frequency' },
    ...(data?.summary?.water_table ? [{ id: 'water_table', label: 'Depth to Water Table' }] : []),
    ...(data?.summary?.bedrock_depth ? [{ id: 'bedrock_depth', label: 'Depth to Bedrock' }] : []),
    ...(data?.summary?.farmland_classification ? [{ id: 'farmland_classification', label: 'Farmland Classification' }] : []),
  ];

  const renderTabContent = (tabId: string) => {
    const aiSummary = data?.summary[tabId as keyof SoilSurveyApiData['summary']];
    if (!aiSummary) {
      return (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg">
            <div className="text-sm text-muted-foreground"><strong>No</strong> summary available for this section.</div>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="bg-muted p-4 rounded-lg">
          <div className="prose max-w-none space-y-4">
            {aiSummary.data_analysis && (
              <div className="text-sm">{aiSummary.data_analysis}</div>
            )}
            {aiSummary.recommendations && aiSummary.recommendations.length > 0 && (
              <div className="mt-4">
                <h5 className="font-medium text-sm mb-2">Recommendations:</h5>
                <ul className="space-y-2">
                  {aiSummary.recommendations.map((recommendation: string, index: number) => (
                    <li key={index} className="text-sm flex items-start gap-2">
                      <span className="text-primary font-medium">{index + 1}.</span>
                      <span>{recommendation}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {(screenshots[tabId] || (Array.isArray(data?.geojson?.features) && data.geojson.features.length > 0)) && (
        <div className="bg-muted p-4 rounded-lg space-y-6">
          {screenshots[tabId] && (
            <>
              <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                  <img
                    src={screenshots[tabId]}
                    alt={`${tabId.charAt(0).toUpperCase() + tabId.slice(1)} Distribution Map`}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>

              <Legend tabId={`soil-survey-${tabId}`} />
            </>
          )}

          {Array.isArray(data?.geojson?.features) && data.geojson.features.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold">Map Unit Symbol</th>
                    <th className="text-left p-2 font-semibold">Map Unit Name</th>
                    {tabId === 'corrosivity' && <th className="text-left p-2 font-semibold">Rating</th>}
                    {tabId === 'ph' && <th className="text-left p-2 font-semibold">pH Value</th>}
                    {tabId === 'hydric' && <th className="text-left p-2 font-semibold">Hydric Value</th>}
                    {tabId === 'hydrologic_group' && <th className="text-left p-2 font-semibold">Hydrologic Soil Group</th>}
                    {tabId === 'kfactor' && <th className="text-left p-2 font-semibold">K Factor</th>}
                    {tabId === 'flooding' && <th className="text-left p-2 font-semibold">Flooding Class</th>}
                    {tabId === 'water_table' && <th className="text-left p-2 font-semibold">Water Table Depth (cm)</th>}
                    {tabId === 'bedrock_depth' && <th className="text-left p-2 font-semibold">Bedrock Depth (cm)</th>}
                    {tabId === 'farmland_classification' && <th className="text-left p-2 font-semibold">Farmland Class</th>}
                    <th className="text-right p-2 font-semibold">Acres in AOI</th>
                    <th className="text-right p-2 font-semibold">% of AOI</th>
                  </tr>
                </thead>
                <tbody>
                  {data.geojson.features.map((feature: any, index: number) => (
                    <tr key={index} className="border-b hover:bg-muted/50 transition-colors">
                      <td className="p-2 font-medium">{feature.properties.musym || feature.properties.map_unit_symbol}</td>
                      <td className="p-2">{feature.properties.muname || feature.properties.map_unit_name}</td>
                      {tabId === 'corrosivity' && (
                        <td className="p-2">{feature.properties.corsteel_rating || feature.properties.corrosivity || 'N/A'}</td>
                      )}
                      {tabId === 'ph' && (
                        <td className="p-2">
                          {feature.properties.ph1to1h2o_r || feature.properties.ph
                            ? (feature.properties.ph1to1h2o_r || feature.properties.ph).toFixed(1)
                            : 'N/A'}
                        </td>
                      )}
                      {tabId === 'hydric' && (
                        <td className="p-2">{feature.properties.hydric_value ?? 'Not Rated'}</td>
                      )}
                      {tabId === 'hydrologic_group' && (
                        <td className="p-2">
                          {feature.properties.hydgrpdcd ??
                           feature.properties.HYDGRPDCD ??
                           feature.properties.hydgrp ??
                           'Not rated or not available'}
                        </td>
                      )}
                      {tabId === 'kfactor' && (
                        <td className="p-2">{feature.properties.kwfact || feature.properties.k_factor || 'N/A'}</td>
                      )}
                      {tabId === 'flooding' && (
                        <td className="p-2">
                          {feature.properties.flood_class || feature.properties.flooding
                            ? (feature.properties.flood_class || feature.properties.flooding).charAt(0).toUpperCase() +
                              (feature.properties.flood_class || feature.properties.flooding).slice(1).toLowerCase()
                            : 'Not Rated'}
                        </td>
                      )}
                      {tabId === 'water_table' && (
                        <td className="p-2">{feature.properties.wtdepannmin ?? 'N/A'}</td>
                      )}
                      {tabId === 'bedrock_depth' && (
                        <td className="p-2">{feature.properties.brockdepmin ?? 'N/A'}</td>
                      )}
                      {tabId === 'farmland_classification' && (
                        <td className="p-2">{feature.properties.farmlndcl ?? 'N/A'}</td>
                      )}
                      <td className="p-2 text-right">{feature.properties.Acres_in_AOI || feature.properties.acres_in_aoi || 0}</td>
                      <td className="p-2 text-right">{feature.properties.Percent_of_AOI || feature.properties.percent_of_aoi || 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <ScrollableTabs tabs={tabs} activeTab={activeTab} onTabChange={handleTabChange} />
      {renderTabContent(activeTab)}
    </div>
  );
};
