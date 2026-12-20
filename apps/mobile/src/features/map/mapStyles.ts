import { OfflineRegionPackage } from '../../types/domain';

/**
 * OpenFreeMap vibrant OpenStreetMap vector styles (no Google Maps or Mapbox key required).
 * Using 'liberty' for rich, warm, lively cartography (blue water, parks, readable roads)
 * instead of flat monochrome greyscale tiles.
 */
export const MAPLIBRE_STYLE_URLS = {
  dark: 'https://tiles.openfreemap.org/styles/liberty',
  light: 'https://tiles.openfreemap.org/styles/bright',
} as const;

export function buildOfflineCoverageGeoJson(packages: OfflineRegionPackage[]) {
  return {
    type: 'FeatureCollection' as const,
    features: packages
      .filter((pkg) => pkg.status === 'downloaded')
      .map((pkg) => {
        const { sw, ne } = pkg.bounds;
        return {
          type: 'Feature' as const,
          properties: {
            id: pkg.id,
            name: pkg.name,
          },
          geometry: {
            type: 'Polygon' as const,
            coordinates: [
              [
                [sw.longitude, sw.latitude],
                [ne.longitude, sw.latitude],
                [ne.longitude, ne.latitude],
                [sw.longitude, ne.latitude],
                [sw.longitude, sw.latitude],
              ],
            ],
          },
        };
      }),
  };
}
