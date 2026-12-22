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

interface NominatimSearchHit {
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

function formatSearchHit(hit: NominatimSearchHit): PlaceSearchResult | null {
  const lat = parseFloat(hit.lat);
  const lon = parseFloat(hit.lon);
  if (!isValidCoordinates({ latitude: lat, longitude: lon })) return null;
  const parts = hit.display_name
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const title = (hit.name && hit.name.trim()) || parts[0] || hit.display_name;
  const subtitle = parts.slice(parts[0] === title ? 1 : 0, 4).join(', ');
  return {
    id: String(hit.place_id),
    title,
    subtitle,
    coordinates: { latitude: lat, longitude: lon },
  };
}

export function PlaceMapSearchBar({
  language,
  onSelectLocation,
  onFocusChange,
  compact = false,
}: {
  language: AppLanguage;
  onSelectLocation: (coords: Coordinates, label?: string) => void;
  onFocusChange?: (focused: boolean) => void;
  compact?: boolean;
}) {
  const { theme } = useTheme();
  const isRtl = language === 'fa';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [searchedOnce, setSearchedOnce] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      setSearchedOnce(false);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorText('');
    setSearchedOnce(true);

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(trimmed)}&limit=5&accept-language=${language}`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'BesideApp/1.0' },
      });
      if (!res.ok) {
        setErrorText(isRtl ? 'جستجو انجام نشد' : 'Search failed');
        setResults([]);
        return;
      }
      const data = (await res.json()) as NominatimSearchHit[];
      const mapped = Array.isArray(data)
        ? data.map(formatSearchHit).filter((item): item is PlaceSearchResult => item !== null)
        : [];
      setResults(mapped);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setErrorText(isRtl ? 'خطا در اتصال به جستجو' : 'Unable to reach search');
      setResults([]);
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const handleChangeText = (text: string) => {
    setQuery(text);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (text.trim().length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setErrorText('');
      setSearchedOnce(false);
      setLoading(false);
      return;
    }
    debounceRef.current = setTimeout(() => {
      runSearch(text).catch(() => {});
    }, 420);
  };

  const handleClear = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setQuery('');
    setResults([]);
    setErrorText('');
    setSearchedOnce(false);
    setLoading(false);
  };

  const handlePick = (item: PlaceSearchResult) => {
    onSelectLocation(item.coordinates, item.title);
    setQuery(item.title);
    setResults([]);
    setSearchedOnce(false);
    setErrorText('');
    Keyboard.dismiss();
  };

  const showDropdown =
    results.length > 0 || Boolean(errorText) || (searchedOnce && !loading && query.trim().length >= 2);

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View
        style={[
          styles.bar,
          isRtl && { flexDirection: 'row-reverse' },
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Search size={15} color={theme.colors.secondaryText} />
        <TextInput
          value={query}
          onChangeText={handleChangeText}
          onSubmitEditing={() => runSearch(query).catch(() => {})}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          returnKeyType="search"
          placeholder={isRtl ? 'جستجوی آدرس یا مکان...' : 'Search address or place…'}
          placeholderTextColor={theme.colors.muted}
          accessibilityLabel={isRtl ? 'جستجوی مکان روی نقشه' : 'Search place on map'}
          style={[
            styles.input,
            {
              color: theme.colors.primaryText,
              textAlign: isRtl ? 'right' : 'left',
              fontFamily: fontForLang(language, 'regular'),
            },
          ]}
        />
        {loading ? (
          <ActivityIndicator size="small" color={theme.colors.primaryAccent} />
        ) : query.length > 0 ? (
          <Pressable
            onPress={handleClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isRtl ? 'پاک کردن جستجو' : 'Clear search'}
          >
            <X size={15} color={theme.colors.secondaryText} />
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
                  textAlign: isRtl ? 'right' : 'left',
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
                  textAlign: isRtl ? 'right' : 'left',
                },
              ]}
            >
              {isRtl ? 'نتیجه‌ای پیدا نشد' : 'No matching places found'}
            </Text>
          ) : (
            results.slice(0, compact ? 3 : 5).map((item, idx) => (
              <Pressable
                key={item.id}
                onPress={() => handlePick(item)}
                style={[
                  styles.resultRow,
                  isRtl && { flexDirection: 'row-reverse' },
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                ]}
              >
                <MapPin size={14} color={theme.colors.primaryAccent} />
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 12.5,
                      fontFamily: fontForLang(language, 'semibold'),
                      textAlign: isRtl ? 'right' : 'left',
                    }}
                  >
                    {item.title}
                  </Text>
                  {item.subtitle ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.secondaryText,
                        fontSize: 11,
                        fontFamily: fontForLang(language, 'regular'),
                        textAlign: isRtl ? 'right' : 'left',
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
    zIndex: 30,
  },
  wrapCompact: {
    flex: 1,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  input: {
    flex: 1,
    fontSize: 12.5,
    paddingVertical: 0,
    height: '100%',
  },
  dropdown: {
    marginTop: 4,
    borderRadius: 11,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  emptyText: {
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});
