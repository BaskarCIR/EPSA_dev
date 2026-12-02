import React, { useState, useEffect, useRef } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { useTabContext } from '../contexts/TabContext';
import { SoilSurveyApiData } from '../types/reportSectionTypes';
import { ArrowLeft, ArrowRight } from 'lucide-react';

export const SoilSurvey: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();
  
  // Get soil survey data from store
  const sectionData = sections['soil_survey'];
  const soilSurveyData = sectionData?.data as SoilSurveyApiData;
  const hasHydrologicGroup = !!(soilSurveyData?.summary as any)?.hydrologic_group;

  const [selectedSoilTab, setSelectedSoilTab] = useState('soil-analysis');
  const tabsScrollRef = useRef<HTMLDivElement>(null);

  const handleTabChange = (value: string) => {
    setSelectedSoilTab(value);
    setCurrentTab(value); // Update the global tab context
  };

  // Set default tab when component mounts
  useEffect(() => {
    setCurrentTab('soil-analysis');
  }, [setCurrentTab]);

  if (!soilSurveyData) {
    return <ShimmerEffect />;
  }

  // Modify the renderTabContent function to include both AI summary and original content
  const renderTabContent = (tabId: string) => {
    const aiSummary = soilSurveyData?.summary[tabId as keyof SoilSurveyApiData['summary']];
    if (!aiSummary) {
      return (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg">
            <div className="text-sm text-muted-foreground">No summary available for this section.</div>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {/* AI Summary Section */}
        <div className="bg-muted p-4 rounded-lg">
          <div className="prose max-w-none space-y-4">
            {/* Data Analysis */}
            {aiSummary.data_analysis && (
              <div className="text-sm">
                {aiSummary.data_analysis}
              </div>
            )}
            
            {/* Recommendations */}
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

        {/* Original content sections */}
        <div className="bg-muted p-4 rounded-lg space-y-6">
          {/* Map/Image Section - Update the container to maintain 16:9 aspect ratio */}
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}> {/* 16:9 aspect ratio */}
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshots[tabId] ? (
                <img 
                  src={screenshots[tabId]} 
                  alt={`${tabId.charAt(0).toUpperCase() + tabId.slice(1)} Distribution Map`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <p className="text-muted-foreground">No Map Available</p>
              )}
            </div>
          </div>

          {/* Legend Section */}
          <Legend tabId={`soil-survey-${tabId}`} />

          {/* Table Section */}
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
                {Array.isArray(soilSurveyData?.geojson.features) && 
                  soilSurveyData?.geojson.features.map((feature: any, index: number) => (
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
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Tabs value={selectedSoilTab} onValueChange={(value) => {
        setSelectedSoilTab(value);
        handleTabChange(value);
      }} className="w-full">
        <div className="relative">
          <button
            type="button"
            aria-label="Scroll left"
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-1 rounded-full bg-background/80 border shadow hidden md:inline-flex"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="w-full overflow-hidden">
            <div
              ref={tabsScrollRef}
              className="w-full overflow-x-auto whitespace-nowrap pb-3 -mb-3 px-8 md:px-10"
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
              <TabsList className="inline-flex">
                <TabsTrigger value="soil-analysis">Soil Analysis</TabsTrigger>
                <TabsTrigger value="corrosivity">Corrosivity</TabsTrigger>
                <TabsTrigger value="ph">PH</TabsTrigger>
                <TabsTrigger value="hydric">Hydric</TabsTrigger>
                {hasHydrologicGroup && (
                  <TabsTrigger value="hydrologic_group">Hydrologic Soil Group</TabsTrigger>
                )}
                <TabsTrigger value="kfactor">K-Factor</TabsTrigger>
                <TabsTrigger value="flooding">Flooding Frequency</TabsTrigger>
                {soilSurveyData.summary?.water_table && (
                  <TabsTrigger value="water_table">Depth to Water Table</TabsTrigger>
                )}
                {soilSurveyData.summary?.bedrock_depth && (
                  <TabsTrigger value="bedrock_depth">Depth to Bedrock</TabsTrigger>
                )}
                {soilSurveyData.summary?.farmland_classification && (
                  <TabsTrigger value="farmland_classification">Farmland Classification</TabsTrigger>
                )}
              </TabsList>
            </div>
          </div>
          <button
            type="button"
            aria-label="Scroll right"
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-1 rounded-full bg-background/80 border shadow hidden md:inline-flex"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <TabsContent value="soil-analysis" className="mt-4">
          {renderTabContent('soil-analysis')}
        </TabsContent>

        <TabsContent value="corrosivity" className="mt-4">
          {renderTabContent('corrosivity')}
        </TabsContent>

        <TabsContent value="ph" className="mt-4">
          {renderTabContent('ph')}
        </TabsContent>

        <TabsContent value="hydric" className="mt-4">
          {renderTabContent('hydric')}
        </TabsContent>

        <TabsContent value="kfactor" className="mt-4">
          {renderTabContent('kfactor')}
        </TabsContent>

        <TabsContent value="flooding" className="mt-4">
          {renderTabContent('flooding')}
        </TabsContent>

        {hasHydrologicGroup && (
          <TabsContent value="hydrologic_group" className="mt-4">
            {renderTabContent('hydrologic_group')}
          </TabsContent>
        )}

        {soilSurveyData.summary?.water_table && (
          <TabsContent value="water_table" className="mt-4">
            {renderTabContent('water_table')}
          </TabsContent>
        )}

        {soilSurveyData.summary?.bedrock_depth && (
          <TabsContent value="bedrock_depth" className="mt-4">
            {renderTabContent('bedrock_depth')}
          </TabsContent>
        )}

        {soilSurveyData.summary?.farmland_classification && (
          <TabsContent value="farmland_classification" className="mt-4">
            {renderTabContent('farmland_classification')}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
};