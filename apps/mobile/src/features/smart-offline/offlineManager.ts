import { OfflineManager } from '@maplibre/maplibre-react-native';
import { OfflineRegionPackage } from '../../types/domain';
import { MAPLIBRE_STYLE_URLS } from '../map/mapStyles';

export interface OfflinePackProgressCallback {
  (progress: number): void;
}

/**
 * Starts a MapLibre Native offline region pack download using bounding-box
 * coordinates and zoom caps to prevent tile-pyramid explosion.
 */
export async function downloadOfflineRegionPack(
  pkg: OfflineRegionPackage,
  styleMode: 'dark' | 'light',
  onProgress: OfflinePackProgressCallback,
): Promise<void> {
  const mapStyle =
    styleMode === 'dark' ? MAPLIBRE_STYLE_URLS.dark : MAPLIBRE_STYLE_URLS.light;

  await OfflineManager.createPack(
    {
      mapStyle,
      minZoom: pkg.minZoom,
      maxZoom: pkg.maxZoom,
      bounds: [
        pkg.bounds.sw.longitude,
        pkg.bounds.sw.latitude,
        pkg.bounds.ne.longitude,
        pkg.bounds.ne.latitude,
      ],
      metadata: {
        packageId: pkg.id,
        label: pkg.name,
      },
    },
    (_pack, status) => {
      if (status.requiredResourceCount > 0) {
        const pct = Math.min(
          1,
          status.completedResourceCount / status.requiredResourceCount,
        );
        onProgress(pct);
      }
    },
    (_pack, error) => {
      throw new Error(error.message || 'Offline region download failed');
    },
  );
}

export async function cancelOfflineRegionDownload(packId: string): Promise<void> {
  await OfflineManager.invalidatePack(packId);
}

export async function deleteOfflineRegionPack(packId: string): Promise<void> {
  await OfflineManager.deletePack(packId);
}
