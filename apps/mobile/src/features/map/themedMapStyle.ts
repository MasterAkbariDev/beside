import { useEffect, useState } from 'react';
import { ResolvedThemeMode, ThemePresetId, createTheme } from '../../theme/tokens';
import { MAPLIBRE_STYLE_URLS } from './mapStyles';
import { getDatabase } from '../../database/client';
import { getCachedMapStyle, saveCachedMapStyle } from '../../database/repository';
import { SqliteExecutor } from '../../database/migrations';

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

const STYLE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const cachedBaseStyles: Partial<Record<ResolvedThemeMode, MapLibreStyleDoc>> = {};
const cachedHarmonizedStrings: Record<string, string> = {};
const inflightBaseStyles: Partial<Record<ResolvedThemeMode, Promise<MapLibreStyleDoc | null>>> = {};

export function __getCachedHarmonizedStyle(
  mode: ResolvedThemeMode,
  enable3DBuildings = false,
  preset: ThemePresetId = 'midnight',
): string | null {
  const key = `${mode}:${enable3DBuildings ? 1 : 0}:${preset}`;
  return cachedHarmonizedStrings[key] ?? null;
}

export function __resetMapStyleCacheForTests(): void {
  delete cachedBaseStyles.dark;
  delete cachedBaseStyles.light;
  for (const k of Object.keys(cachedHarmonizedStrings)) {
    delete cachedHarmonizedStrings[k];
  }
}

async function fetchAndPersistBaseStyle(
  mode: ResolvedThemeMode,
  url: string,
): Promise<MapLibreStyleDoc | null> {
  if (!inflightBaseStyles[mode]) {
    inflightBaseStyles[mode] = fetch(url)
      .then(async (res) => {
        if (!res.ok) return null;
        const text = await res.text();
        const json = JSON.parse(text) as MapLibreStyleDoc;
        cachedBaseStyles[mode] = json;
        getDatabase()
          .then((db) => saveCachedMapStyle(db as unknown as SqliteExecutor, mode, text))
          .catch(() => {});
        return json;
      })
      .catch(() => null)
      .finally(() => {
        delete inflightBaseStyles[mode];
      });
  }
  return inflightBaseStyles[mode]!;
}

async function loadBaseStyle(mode: ResolvedThemeMode, url: string): Promise<MapLibreStyleDoc | null> {
  if (cachedBaseStyles[mode]) return cachedBaseStyles[mode]!;
  // Try persistent SQLite cache first so cold app launches render immediately with zero double-reload.
  try {
    const db = await getDatabase();
    const cached = await getCachedMapStyle(db as unknown as SqliteExecutor, mode);
    if (cached?.styleJson) {
      const parsed = JSON.parse(cached.styleJson) as MapLibreStyleDoc;
      cachedBaseStyles[mode] = parsed;
      if (Date.now() - cached.updatedAt > STYLE_CACHE_MAX_AGE_MS) {
        // Refresh in background for future opens without swapping the live map style.
        fetchAndPersistBaseStyle(mode, url).catch(() => {});
      }
      return parsed;
    }
  } catch {
    // SQLite may be unavailable in tests or early boot; fall through to network fetch.
  }
  return fetchAndPersistBaseStyle(mode, url);
}

function mixHex(a: string, b: string, t: number): string {
  const ca = a.replace('#', '');
  const cb = b.replace('#', '');
  const r1 = parseInt(ca.slice(0, 2), 16) || 0;
  const g1 = parseInt(ca.slice(2, 4), 16) || 0;
  const b1 = parseInt(ca.slice(4, 6), 16) || 0;
  const r2 = parseInt(cb.slice(0, 2), 16) || 0;
  const g2 = parseInt(cb.slice(2, 4), 16) || 0;
  const b2 = parseInt(cb.slice(4, 6), 16) || 0;
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const bl = Math.round(b1 + (b2 - b1) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

/**
 * Harmonizes an OpenFreeMap vector style JSON to match the active Beside theme preset
 * (Midnight Rose, Velvet Love, Friends Aurora, Ocean Glass, Golden Dusk, Studio Minimal).
 */
export function harmonizeMapStyle(
  base: MapLibreStyleDoc,
  mode: ResolvedThemeMode,
  enable3DBuildings = false,
  preset: ThemePresetId = 'midnight',
): MapLibreStyleDoc {
  const t = createTheme(mode, preset);
  const palette =
    mode === 'dark'
      ? {
          land: mixHex(t.colors.background, t.colors.surface, 0.55),
          water: mixHex(t.colors.background, '#1E466E', 0.58),
          park: mixHex(t.colors.background, '#245247', 0.45),
          building: mixHex(t.colors.surface, t.colors.elevatedSurface, 0.7),
          roadMajor: mixHex(t.colors.surface, t.colors.primaryAccent, 0.36),
          roadMinor: mixHex(t.colors.surface, t.colors.border, 0.65),
          roadCasing: t.colors.background,
          label: mixHex(t.colors.primaryText, t.colors.secondaryText, 0.25),
          labelHalo: t.colors.background,
        }
      : {
          land: t.colors.background,
          water: mixHex('#A9CEE8', t.colors.secondaryAccent, 0.14),
          park: mixHex('#DCECE0', t.colors.success, 0.12),
          building: mixHex(t.colors.surface, t.colors.elevatedSurface, 0.8),
          roadMajor: mixHex('#FFFFFF', t.colors.primaryAccent, 0.28),
          roadMinor: '#FFFFFF',
          roadCasing: t.colors.border,
          label: t.colors.primaryText,
          labelHalo: t.colors.surface,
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
  preset: ThemePresetId = 'midnight',
): string {
  const fallbackUrl = MAPLIBRE_STYLE_URLS[mode];
  const cacheKey = `${mode}:${enable3DBuildings ? 1 : 0}:${preset}`;
  const getInitial = (): string => {
    if (cachedHarmonizedStrings[cacheKey]) return cachedHarmonizedStrings[cacheKey];
    if (cachedBaseStyles[mode]) {
      const harmonizedStr = JSON.stringify(
        harmonizeMapStyle(cachedBaseStyles[mode]!, mode, enable3DBuildings, preset),
      );
      cachedHarmonizedStrings[cacheKey] = harmonizedStr;
      return harmonizedStr;
    }
    return '';
  };

  const [styleValue, setStyleValue] = useState<string>(getInitial);

  useEffect(() => {
    const syncCached = getInitial();
    if (syncCached) {
      setStyleValue((prev) => (prev === syncCached ? prev : syncCached));
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const base = await loadBaseStyle(mode, fallbackUrl);
        if (!base) {
          if (active) setStyleValue(fallbackUrl);
          return;
        }
        const harmonizedStr = JSON.stringify(
          harmonizeMapStyle(base, mode, enable3DBuildings, preset),
        );
        cachedHarmonizedStrings[cacheKey] = harmonizedStr;
        if (active) {
          setStyleValue((prev) => (prev === harmonizedStr ? prev : harmonizedStr));
        }
      } catch {
        if (active) setStyleValue(fallbackUrl);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [mode, fallbackUrl, enable3DBuildings, preset, cacheKey]);

  return styleValue;
}
