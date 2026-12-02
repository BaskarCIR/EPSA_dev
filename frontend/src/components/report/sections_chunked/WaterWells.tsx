import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { datasetTabById } from '../utils/datasetTabs';
import { DatasetTab } from './DatasetTab';

const renderSummary = (value: string | undefined, fallback: string) =>
  (value || fallback).split(/(<b>.*?<\/b>)/gi).map((part, index) => {
    const match = part.match(/^<b>(.*?)<\/b>$/i);
    return match ? <strong key={index}>{match[1]}</strong> : part;
  });

interface Props {
  data: Record<string, any>;
  screenshots?: Record<string, string>;
}

const WATER_WELLS_TAB = datasetTabById('water-wells');

/** Groundwater wells near the site (data center water availability), its own section. */
export const WaterWells: React.FC<Props> = ({ data, screenshots }) => {
  if (!data) return <ShimmerEffect />;
  const wells = data.water_wells_analysis;
  if (!wells || !WATER_WELLS_TAB) return null;

  return (
    <DatasetTab
      tab={WATER_WELLS_TAB}
      analysis={wells}
      screenshot={screenshots?.['water-wells']}
      renderSummary={renderSummary}
    />
  );
};
