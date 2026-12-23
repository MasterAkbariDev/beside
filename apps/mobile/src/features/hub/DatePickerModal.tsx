import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeProvider';

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_FA = [
  'ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن',
  'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر',
];
const DOW_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DOW_FA = ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش'];

import { formatIsoDate, formatReadableDate, parseIsoDate } from './dateUtils';
export { formatIsoDate, formatReadableDate, parseIsoDate };

export function DatePickerModal({
  visible,
  value,
  onSelect,
  onClose,
  isFa = false,
  title,
}: {
  visible: boolean;
  value: string;
  onSelect: (isoDate: string) => void;
  onClose: () => void;
  isFa?: boolean;
  title?: string;
}) {
  const { theme } = useTheme();
  const initial = parseIsoDate(value);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.monthIdx);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);

  const selected = parseIsoDate(value);
  const now = new Date();
  const todayIso = formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());

  const cells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<number | null> = [];
    for (let i = 0; i < firstDow; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) out.push(d);
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [viewYear, viewMonth]);

  const years = useMemo(() => {
    const base = new Date().getFullYear();
    const arr: number[] = [];
    for (let y = base - 80; y <= base + 20; y++) arr.push(y);
    return arr.reverse();
  }, []);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const monthNames = isFa ? MONTHS_FA : MONTHS_EN;
  const dowLabels = isFa ? DOW_FA : DOW_EN;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <View style={styles.head}>
            <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontWeight: '700' }}>
              {title ?? (isFa ? 'انتخاب تاریخ' : 'Pick a date')}
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={18} color={theme.colors.secondaryText} />
            </Pressable>
          </View>

          {/* Month / Year Switcher */}
          <View style={styles.monthBar}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              style={[styles.navBtn, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
            >
              <ChevronLeft size={16} color={theme.colors.primaryText} />
            </Pressable>

            <Pressable
              onPress={() => setYearPickerOpen((v) => !v)}
              style={[styles.monthTitleBtn, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
            >
              <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: '700' }}>
                {monthNames[viewMonth]} {viewYear}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => shiftMonth(1)}
              style={[styles.navBtn, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
            >
              <ChevronRight size={16} color={theme.colors.primaryText} />
            </Pressable>
          </View>

          {yearPickerOpen ? (
            <ScrollView style={styles.yearGridWrap} contentContainerStyle={styles.yearGrid}>
              {years.map((y) => {
                const active = y === viewYear;
                return (
                  <Pressable
                    key={y}
                    onPress={() => {
                      setViewYear(y);
                      setYearPickerOpen(false);
                    }}
                    style={[
                      styles.yearPill,
                      {
                        backgroundColor: active
                          ? theme.colors.primaryAccent
                          : theme.colors.elevatedSurface,
                        borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? '#13111C' : theme.colors.primaryText,
                        fontSize: 13,
                        fontWeight: '700',
                      }}
                    >
                      {y}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <>
              <View style={styles.dowRow}>
                {dowLabels.map((lbl) => (
                  <Text
                    key={lbl}
                    style={[styles.dowCell, { color: theme.colors.muted }]}
                  >
                    {lbl}
                  </Text>
                ))}
              </View>

              <View style={styles.daysGrid}>
                {cells.map((day, idx) => {
                  if (day === null) {
                    return <View key={`empty-${idx}`} style={styles.dayCell} />;
                  }
                  const iso = formatIsoDate(viewYear, viewMonth, day);
                  const isSelected =
                    selected.year === viewYear &&
                    selected.monthIdx === viewMonth &&
                    selected.day === day;
                  const isToday = iso === todayIso;
                  return (
                    <Pressable
                      key={iso}
                      onPress={() => {
                        onSelect(iso);
                        onClose();
                      }}
                      style={[
                        styles.dayCell,
                        {
                          backgroundColor: isSelected
                            ? theme.colors.primaryAccent
                            : isToday
                              ? theme.colors.accentSubtle
                              : 'transparent',
                          borderColor: isToday && !isSelected ? theme.colors.primaryAccent : 'transparent',
                          borderWidth: isToday && !isSelected ? 1 : 0,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: isSelected ? '#13111C' : theme.colors.primaryText,
                          fontSize: 13.5,
                          fontWeight: isSelected || isToday ? '800' : '500',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {day}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {/* Footer quick button */}
          <Pressable
            onPress={() => {
              onSelect(todayIso);
              setViewYear(now.getFullYear());
              setViewMonth(now.getMonth());
              onClose();
            }}
            style={[styles.todayBtn, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
          >
            <Text style={{ color: theme.colors.primaryAccent, fontSize: 13, fontWeight: '700' }}>
              {isFa ? 'انتخاب امروز' : 'Jump to Today'}
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 16, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitleBtn: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dowCell: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '700',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearGridWrap: {
    maxHeight: 240,
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  yearPill: {
    width: '22%',
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  todayBtn: {
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
});
