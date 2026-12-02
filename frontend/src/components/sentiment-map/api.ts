import { apiClient } from "@/lib/api";
import type { SentimentModuleId, SentimentWindow } from "./constants";

export interface SentimentCount {
  sentiment: string | null;
  count: number;
}

export interface MapStats {
  type: string;
  time_window: string;
  counts: SentimentCount[];
  total: number;
}

export interface CountySearchHit {
  state_name: string;
  county_name: string;
  label: string;
  lat: number | null;
  lng: number | null;
}

export interface CountyWindow {
  time_window: string;
  sentiment: string | null;
  overall_sentiment: string | null;
  summary: string | null;
  notice: string | null;
  articles: Array<{ title?: string; url?: string; date?: string; name?: string }> | null;
  collected_at: string | null;
}

export interface CountyDetail {
  state_name: string;
  county_name: string;
  type: string;
  overall_sentiment: string | null;
  label: string;
  windows: CountyWindow[];
  geometry?: GeoJSON.Geometry | null;
}

export interface IdentifyFeature {
  state_name: string;
  county_name: string;
  type: string;
  time_window: string;
  sentiment: string | null;
  overall_sentiment: string | null;
  notice: string | null;
  label: string;
}

export interface StateRank {
  state_name: string;
  label: string;
  positive: number;
  neutral: number;
  negative: number;
  limited: number;
  excluded: number;
  total: number;
  score: number;
  positive_share: number;
}

export interface StateRanking {
  type: string;
  time_window: string;
  results: StateRank[];
}

export async function fetchStateRankings(
  type: SentimentModuleId,
  timeWindow: SentimentWindow
): Promise<StateRanking> {
  const { data } = await apiClient.get<StateRanking>("/county-sentiment/map/state-rankings", {
    params: { type, time_window: timeWindow },
  });
  return data;
}

export async function fetchSentimentMapStats(
  type: SentimentModuleId,
  timeWindow: SentimentWindow
): Promise<MapStats> {
  const { data } = await apiClient.get<MapStats>("/county-sentiment/map/stats", {
    params: { type, time_window: timeWindow },
  });
  return data;
}

export async function searchSentimentCounties(q: string): Promise<CountySearchHit[]> {
  const { data } = await apiClient.get<{ results: CountySearchHit[] }>(
    "/county-sentiment/map/search",
    { params: { q } }
  );
  return data.results;
}

export async function fetchSentimentCounty(
  state: string,
  county: string,
  type: SentimentModuleId
): Promise<CountyDetail> {
  const { data } = await apiClient.get<CountyDetail>("/county-sentiment/map/county", {
    params: { state, county, type },
  });
  return data;
}

export async function fetchSentimentMapGeojson(
  type: SentimentModuleId
): Promise<GeoJSON.FeatureCollection> {
  const { data } = await apiClient.get<GeoJSON.FeatureCollection>(
    "/county-sentiment/map/geojson",
    { params: { type } }
  );
  return data;
}

export async function identifySentimentCounty(
  lng: number,
  lat: number,
  type: SentimentModuleId,
  timeWindow: SentimentWindow
): Promise<IdentifyFeature | null> {
  const { data } = await apiClient.get<{ feature: IdentifyFeature | null }>(
    "/county-sentiment/map/identify",
    { params: { lng, lat, type, time_window: timeWindow } }
  );
  return data.feature;
}
