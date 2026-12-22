import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MapPin, Search, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeProvider';
import { AppLanguage, fontForLang } from '../i18n/translations';
import { Coordinates } from '../types/domain';
import { isValidCoordinates } from '../features/location-intelligence/quality';

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
  };
}

interface NominatimHit {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
}

export interface PlaceSearchResult {
  id: string;
  title: string;
  subtitle: string;
  coordinates: Coordinates;
}

async function searchWithPhoton(
  query: string,
  bias: Coordinates | null,
  lang: AppLanguage,
  signal: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    limit: '6',
    lang: lang === 'fa' ? 'en' : 'en', // Photon supports en/de/fr/it; query text itself works in any script (Persian/Arabic/Latin)
  });
  if (bias && isValidCoordinates(bias)) {
    params.set('lat', String(bias.latitude));
    params.set('lon', String(bias.longitude));
  }
  const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
    signal,
    headers: { 'User-Agent': 'BesideApp/1.0' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  if (!Array.isArray(data.features)) return [];
  const out: PlaceSearchResult[] = [];
  for (let i = 0; i < data.features.length; i++) {
    const f = data.features[i];
    const coords = f.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const [lon, lat] = coords;
    if (!isValidCoordinates({ latitude: lat, longitude: lon })) continue;
    const p = f.properties ?? {};
    const title = p.name || p.street || p.district || p.city || query;
    const subtitle = [p.street !== title ? p.street : '', p.district, p.city, p.state]
      .filter(Boolean)
      .join(', ');
    out.push({
      id: `ph-${p.osm_id ?? i}-${lat.toFixed(4)}`,
      title,
      subtitle,
      coordinates: { latitude: lat, longitude: lon },
    });
  }
  return out;
}

async function searchWithNominatim(
  query: string,
  bias: Coordinates | null,
  lang: AppLanguage,
  signal: AbortSignal,
): Promise<PlaceSearchResult[]> {
  let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&limit=6&accept-language=${lang}`;
  if (bias && isValidCoordinates(bias)) {
    const d = 0.35;
    url += `&viewbox=${bias.longitude - d},${bias.latitude + d},${bias.longitude + d},${bias.latitude - d}`;
  }
  const res = await fetch(url, {
    signal,
    headers: { 'User-Agent': 'BesideApp/1.0' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as NominatimHit[];
  if (!Array.isArray(data)) return [];
  const out: PlaceSearchResult[] = [];
  for (const hit of data) {
    const lat = parseFloat(hit.lat);
    const lon = parseFloat(hit.lon);
    if (!isValidCoordinates({ latitude: lat, longitude: lon })) continue;
    const parts = hit.display_name.split(',').map((s) => s.trim()).filter(Boolean);
    const title = (hit.name && hit.name.trim()) || parts[0] || hit.display_name;
    const subtitle = parts.slice(parts[0] === title ? 1 : 0, 4).join(', ');
    out.push({
      id: `nm-${hit.place_id}`,
      title,
      subtitle,
      coordinates: { latitude: lat, longitude: lon },
    });
  }
  return out;
}

export function PlaceMapSearchBar({
  language,
  biasCoords = null,
  onSelectLocation,
  onFocusChange,
}: {
  language: AppLanguage;
  biasCoords?: Coordinates | null;
  onSelectLocation: (coords: Coordinates, label?: string) => void;
  onFocusChange?: (focused: boolean) => void;
}) {
  const { theme } = useTheme();
  const isFa = language === 'fa';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextRef = useRef(false);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const runSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setErrorText('');
      setDropdownOpen(false);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorText('');
    setDropdownOpen(true);

    try {
      // Photon gives fast typo-tolerant location-biased results; fall back to Nominatim if empty.
      let hits = await searchWithPhoton(trimmed, biasCoords, language, controller.signal).catch(
        (err) => {
          if (err instanceof Error && err.name === 'AbortError') throw err;
          return [];
        },
      );
      if (hits.length === 0) {
        hits = await searchWithNominatim(trimmed, biasCoords, language, controller.signal);
      }
      if (abortRef.current !== controller) return;
      setResults(hits);
      setErrorText('');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setErrorText(isFa ? 'خطا در جستجو، دوباره تلاش کنید.' : 'Search unavailable right now.');
      setResults([]);
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const handleChangeText = (text: string) => {
    setQuery(text);
    if (suppressNextRef.current) {
      suppressNextRef.current = false;
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (text.trim().length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setErrorText('');
      setDropdownOpen(false);
      setLoading(false);
      return;
    }
    debounceRef.current = setTimeout(() => {
      runSearch(text).catch(() => {});
    }, 360);
  };

  const handleClear = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setQuery('');
    setResults([]);
    setErrorText('');
    setDropdownOpen(false);
    setLoading(false);
  };

  const handlePick = (item: PlaceSearchResult) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    suppressNextRef.current = true;
    setQuery(item.title);
    setResults([]);
    setDropdownOpen(false);
    setErrorText('');
    Keyboard.dismiss();
    onSelectLocation(item.coordinates, item.title);
  };

  const showDropdown = dropdownOpen && !loading && query.trim().length >= 2;

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.bar,
          isFa && { flexDirection: 'row-reverse' },
          {
            backgroundColor: theme.colors.surface,
            borderColor: dropdownOpen ? theme.colors.primaryAccent : theme.colors.border,
          },
        ]}
      >
        <View style={[styles.searchIconWell, { backgroundColor: theme.colors.accentSubtle }]}>
          <Search size={15} color={theme.colors.primaryAccent} />
        </View>
        <TextInput
          value={query}
          onChangeText={handleChangeText}
          onSubmitEditing={() => runSearch(query).catch(() => {})}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          returnKeyType="search"
          placeholder={isFa ? 'جستجوی خیابان، محله یا مکان…' : 'Search street, neighborhood, or place…'}
          placeholderTextColor={theme.colors.muted}
          accessibilityLabel={isFa ? 'جستجوی مکان روی نقشه' : 'Search place on map'}
          style={[
            styles.input,
            {
              color: theme.colors.primaryText,
              textAlign: isFa ? 'right' : 'left',
              fontFamily: fontForLang(language, 'regular'),
            },
          ]}
        />
        {loading ? (
          <ActivityIndicator size="small" color={theme.colors.primaryAccent} />
        ) : query.length > 0 ? (
          <Pressable
            onPress={handleClear}
            hitSlop={10}
            style={[styles.clearBtn, { backgroundColor: theme.colors.elevatedSurface }]}
            accessibilityRole="button"
            accessibilityLabel={isFa ? 'پاک کردن جستجو' : 'Clear search'}
          >
            <X size={13} color={theme.colors.secondaryText} />
          </Pressable>
        ) : null}
      </View>

      {showDropdown ? (
        <View
          style={[
            styles.dropdown,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {errorText ? (
            <Text
              style={[
                styles.emptyText,
                {
                  color: theme.colors.danger,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isFa ? 'right' : 'left',
                },
              ]}
            >
              {errorText}
            </Text>
          ) : results.length === 0 ? (
            <Text
              style={[
                styles.emptyText,
                {
                  color: theme.colors.secondaryText,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isFa ? 'right' : 'left',
                },
              ]}
            >
              {isFa ? 'نتیجه‌ای پیدا نشد. نام نزدیک‌تری امتحان کنید.' : 'No matching places found. Try a broader query.'}
            </Text>
          ) : (
            results.map((item, idx) => (
              <Pressable
                key={item.id}
                onPress={() => handlePick(item)}
                style={({ pressed }) => [
                  styles.resultRow,
                  isFa && { flexDirection: 'row-reverse' },
                  pressed && { backgroundColor: theme.colors.elevatedSurface },
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                ]}
              >
                <View style={[styles.pinWell, { backgroundColor: theme.colors.accentSubtle }]}>
                  <MapPin size={14} color={theme.colors.primaryAccent} />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 13.5,
                      fontFamily: fontForLang(language, 'semibold'),
                      textAlign: isFa ? 'right' : 'left',
                    }}
                  >
                    {item.title}
                  </Text>
                  {item.subtitle ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.secondaryText,
                        fontSize: 11.5,
                        fontFamily: fontForLang(language, 'regular'),
                        textAlign: isFa ? 'right' : 'left',
                      }}
                    >
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    zIndex: 40,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 10,
    borderRadius: 15,
    borderWidth: 1.2,
  },
  searchIconWell: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 10,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdown: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 54,
    borderRadius: 15,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    zIndex: 50,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  pinWell: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12.5,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
});
