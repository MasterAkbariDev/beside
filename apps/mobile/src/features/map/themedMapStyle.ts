import { useEffect, useState } from 'react';
import { ResolvedThemeMode } from '../../theme/tokens';
import { MAPLIBRE_STYLE_URLS } from './mapStyles';

interface StyleLayer {
  id: string;
  type?: string;
  paint?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MapLibreStyleDoc {
  version: number;
  layers: StyleLayer[];
  [key: string]: unknown;
}

const cachedBaseStyles: Partial<Record<ResolvedThemeMode, MapLibreStyleDoc>> = {};

/**
 * Harmonizes an OpenFreeMap vector style JSON to match Beside's
 * Midnight Twilight Rose (dark) or Ivory Rose (light) theme while keeping
 * rich cartographic contrast (sapphire water, sage parks, warm rose/champagne roads).
 */
export function harmonizeMapStyle(
  base: MapLibreStyleDoc,
  mode: ResolvedThemeMode,
  enable3DBuildings = false,
): MapLibreStyleDoc {
  const palette =
    mode === 'dark'
      ? {
          land: '#1F1B2C',
          water: '#243B55',
          park: '#233633',
          building: '#2A253B',
          roadMajor: '#6B485A',
          roadMinor: '#38314C',
          roadCasing: '#181523',
          label: '#E4DCE8',
          labelHalo: '#1B1826',
        }
      : {
          land: '#FAF7F8',
          water: '#A9CEE8',
          park: '#DCECE0',
          building: '#EFE7EB',
          roadMajor: '#F2B5C1',
          roadMinor: '#FFFFFF',
          roadCasing: '#E2D4DA',
          label: '#3A2E37',
          labelHalo: '#FAF7F8',
        };

  const layers = base.layers.map((layer) => {
    const id = layer.id.toLowerCase();
    const paint = layer.paint ? { ...layer.paint } : undefined;
    if (!paint) return layer;

    if (layer.type === 'background' && 'background-color' in paint) {
      paint['background-color'] = palette.land;
    } else if (
      (id.includes('water') || id.includes('ocean') || id.includes('river')) &&
      layer.type === 'fill'
    ) {
      paint['fill-color'] = palette.water;
    } else if (
      (id.includes('park') ||
        id.includes('grass') ||
        id.includes('wood') ||
        id.includes('forest') ||
        id.includes('green')) &&
      layer.type === 'fill'
    ) {
      paint['fill-color'] = palette.park;
    } else if (id.includes('building') && layer.type === 'fill') {
      if (enable3DBuildings) {
        return {
          ...layer,
          type: 'fill-extrusion',
          paint: {
            'fill-extrusion-color': palette.building,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 14],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.88,
          },
        };
      }
      paint['fill-color'] = palette.building;
    } else if (layer.type === 'line') {
      if (id.includes('motorway') || id.includes('trunk') || id.includes('primary')) {
        if ('line-color' in paint) {
          paint['line-color'] = id.includes('casing')
            ? palette.roadCasing
            : palette.roadMajor;
        }
      } else if (
        id.includes('road') ||
        id.includes('street') ||
        id.includes('secondary') ||
        id.includes('tertiary') ||
        id.includes('minor') ||
        id.includes('service')
      ) {
        if ('line-color' in paint) {
          paint['line-color'] = id.includes('casing')
            ? palette.roadCasing
            : palette.roadMinor;
        }
      } else if (id.includes('water')) {
        if ('line-color' in paint) paint['line-color'] = palette.water;
      }
    } else if (layer.type === 'symbol') {
      if ('text-color' in paint) paint['text-color'] = palette.label;
      if ('text-halo-color' in paint) paint['text-halo-color'] = palette.labelHalo;
    }

    return { ...layer, paint };
  });

  return { ...base, layers };
}

export function useThemedMapStyle(
  mode: ResolvedThemeMode,
  enable3DBuildings = false,
): string {
  const fallbackUrl = MAPLIBRE_STYLE_URLS[mode];
  const [styleValue, setStyleValue] = useState<string>(fallbackUrl);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let base = cachedBaseStyles[mode];
        if (!base) {
          const res = await fetch(fallbackUrl);
          if (!res.ok) return;
          base = (await res.json()) as MapLibreStyleDoc;
          cachedBaseStyles[mode] = base;
        }
        const harmonized = harmonizeMapStyle(base, mode, enable3DBuildings);
        if (active) {
          setStyleValue(JSON.stringify(harmonized));
        }
      } catch {
        if (active) setStyleValue(fallbackUrl);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [mode, fallbackUrl, enable3DBuildings]);

  return styleValue;
}
