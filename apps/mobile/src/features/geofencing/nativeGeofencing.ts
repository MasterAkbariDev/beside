import { NativeModules, Platform } from 'react-native';
import { SavedPlace } from '../../types/domain';

interface GeofenceBridge {
  registerGeofences?: (
    places: {
      id: string;
      latitude: number;
      longitude: number;
      radiusMeters: number;
    }[],
  ) => Promise<boolean>;
  removeGeofences?: (ids: string[]) => Promise<boolean>;
}

const bridge: GeofenceBridge | undefined = NativeModules?.BesideTrackingModule;

export async function syncNativeGeofences(places: SavedPlace[]): Promise<boolean> {
  if (Platform.OS !== 'android' || !bridge?.registerGeofences) {
    return false;
  }
  return bridge.registerGeofences(
    places.map((p) => ({
      id: p.id,
      latitude: p.coordinates.latitude,
      longitude: p.coordinates.longitude,
      radiusMeters: p.radiusMeters,
    })),
  );
}
