import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell, ChevronRight, Lock, Plus } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { StatusPill } from '../../src/components/StatusPill';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { PlaceIllustration } from '../../src/components/PlaceIllustration';
import {
  fontForLang,
  getTranslations,
  translatePlaceCategory,
} from '../../src/i18n/translations';

export default function PlacesScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const partner = useAppStore((s) => s.partner);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
              },
            ]}
          >
            {t.places.title}
          </Text>
          <Text
            style={[
              styles.subtitle,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'regular'),
              },
            ]}
          >
            {t.places.subtitle}
          </Text>
        </View>
        <SnappyPressable
          onPress={() => router.push('/place/new')}
          style={[
            styles.addBtn,
            {
              backgroundColor: theme.colors.primaryAccent,
              borderRadius: theme.radii.pill,
            },
          ]}
        >
          <Plus size={16} color="#121016" />
          <Text style={styles.addBtnText}>{t.places.add}</Text>
        </SnappyPressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <SurfaceCard elevated>
          <View style={styles.privacyRow}>
            <Lock size={15} color={theme.colors.champagne} />
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12,
                flex: 1,
                textAlign: language === 'fa' ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {t.places.privacyNote}
            </Text>
          </View>
        </SurfaceCard>

        {savedPlaces.map((place) => (
          <Pressable
            key={place.id}
            onPress={() => router.push(`/place/${place.id}`)}
          >
            <SurfaceCard>
              <View style={styles.placeRow}>
                <View
                  style={[
                    styles.placeIcon,
                    {
                      backgroundColor: theme.colors.elevatedSurface,
                      borderWidth: 1.5,
                      borderColor: place.color,
                    },
                  ]}
                >
                  <PlaceIllustration category={place.category} size={26} />
                </View>
                <View style={styles.placeCol}>
                  <Text
                    style={[
                      styles.placeName,
                      {
                        color: theme.colors.primaryText,
                        fontFamily: theme.typography.fontFamily.semibold,
                      },
                    ]}
                  >
                    {place.name}
                  </Text>
                  <Text
                    style={[
                      styles.placeMeta,
                      { color: theme.colors.secondaryText },
                    ]}
                  >
                    {language === 'fa'
                      ? `شعاع ${place.radiusMeters} متر • ${translatePlaceCategory(place.category, language)}`
                      : `Radius ${place.radiusMeters}m • ${place.category}`}
                  </Text>
                </View>
                <StatusPill
                  label={
                    place.notifyArrival || place.notifyDeparture
                      ? t.places.alertsOn
                      : t.places.silent
                  }
                  tone={
                    place.notifyArrival || place.notifyDeparture
                      ? 'accent'
                      : 'neutral'
                  }
                />
                <ChevronRight size={16} color={theme.colors.secondaryText} />
              </View>

              <View style={styles.notifRow}>
                <Bell size={13} color={theme.colors.secondaryText} />
                <Text
                  style={[
                    styles.notifText,
                    { color: theme.colors.secondaryText },
                  ]}
                >
                  {t.places.arrives}: {place.notifyArrival ? t.places.yes : t.places.no} • {t.places.leaves}:{' '}
                  {place.notifyDeparture ? t.places.yes : t.places.no} • {t.places.tapToEdit}
                </Text>
              </View>
            </SurfaceCard>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: { fontSize: 22, lineHeight: 28 },
  subtitle: { fontSize: 12, lineHeight: 16 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addBtnText: { color: '#121016', fontWeight: '700', fontSize: 13 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 110 },
  privacyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  placeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeCol: { flex: 1, gap: 2 },
  placeName: { fontSize: 16 },
  placeMeta: { fontSize: 13 },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(146,159,165,0.2)',
  },
  notifText: { fontSize: 12 },
});
