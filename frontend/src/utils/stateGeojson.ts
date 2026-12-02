import { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import statesData from './states.json'

interface StateProperties {
  name: string;
  id?: string;
}

interface RawStateProperties {
  NAME: string;
  STATE: string;
  [key: string]: any;
}

type StateFeatureCollection = FeatureCollection<Polygon | MultiPolygon, StateProperties>;
type RawStateFeatureCollection = FeatureCollection<Polygon | MultiPolygon, RawStateProperties>;

// Convert the raw GeoJSON data to our typed format
const statesGeojson: StateFeatureCollection = {
  type: "FeatureCollection",
  features: (statesData as RawStateFeatureCollection).features.map(feature => ({
    type: "Feature",
    properties: {
      name: feature.properties.NAME,
      id: feature.properties.STATE
    },
    geometry: feature.geometry
  }))
}

export { statesGeojson } 