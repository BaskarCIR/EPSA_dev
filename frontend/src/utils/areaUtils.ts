import { area as turfArea } from '@turf/turf'
import { Feature } from 'geojson'

const SQM_TO_ACRES = 0.000247105

export function areaInSquareMeters(feature: Feature): number {
  return turfArea(feature)
}

export function areaInAcres(feature: Feature): number {
  const acres = areaInSquareMeters(feature) * SQM_TO_ACRES
  return parseFloat(acres.toFixed(2))
}

export function exceedsMaxAcres(
  feature: Feature,
  maxAcres = 5000
): boolean {
  const acres = areaInAcres(feature)
  return Math.floor(acres) >= maxAcres
}
