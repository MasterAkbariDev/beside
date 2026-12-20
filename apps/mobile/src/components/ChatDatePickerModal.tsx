import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeProvider';
import { SnappyPressable } from './SnappyPressable';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function ChatDatePickerModal({
  visible,
  selectedDateKey,
  availableDateKeys,
  onSelectDate,
  onClose,
}: {
  visible: boolean;
  selectedDateKey: string | null;
  availableDateKeys: Set<string>;
  onSelectDate: (dateKey: string | null) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const initial = selectedDateKey ? new Date(selectedDateKey) : new Date();
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth());

  const cells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<{ day: number; key: string } | null> = [];
    for (let i = 0; i < firstDayOfWeek; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(viewYear, viewMonth, d);
      out.push({ day: d, key: toDateKey(dt) });
    }
    return out;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const todayKey = toDateKey(new Date());
  const yestDate = new Date();
  yestDate.setDate(yestDate.getDate() - 1);
  const yestKey = toDateKey(yestDate);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.sheet,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.titleRow}>
              <Calendar size={17} color={theme.colors.primaryAccent} />
              <Text style={[styles.title, { color: theme.colors.primaryText }]}>
                Jump to Date
              </Text>
            </View>
            <SnappyPressable onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={theme.colors.secondaryText} />
            </SnappyPressable>
          </View>

          <View style={styles.presetRow}>
            {[
              { label: 'All Dates', key: null },
              { label: 'Today', key: todayKey },
              { label: 'Yesterday', key: yestKey },
            ].map((p) => {
              const active = selectedDateKey === p.key;
              return (
                <SnappyPressable
                  key={p.label}
                  onPress={() => {
                    onSelectDate(p.key);
                    onClose();
                  }}
                  style={[
                    styles.presetPill,
                    {
                      backgroundColor: active
                        ? theme.colors.partnerWarmthSubtle
                        : theme.colors.elevatedSurface,
                      borderColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.colors.primaryAccent
                        : theme.colors.secondaryText,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {p.label}
                  </Text>
                </SnappyPressable>
              );
            })}
          </View>

          <View style={styles.monthBar}>
            <SnappyPressable
              onPress={() => shiftMonth(-1)}
              style={[styles.navBtn, { backgroundColor: theme.colors.elevatedSurface }]}
            >
              <ChevronLeft size={16} color={theme.colors.primaryText} />
            </SnappyPressable>
            <Text style={[styles.monthLabel, { color: theme.colors.primaryText }]}>
              {MONTHS[viewMonth]} {viewYear}
            </Text>
            <SnappyPressable
              onPress={() => shiftMonth(1)}
              style={[styles.navBtn, { backgroundColor: theme.colors.elevatedSurface }]}
            >
              <ChevronRight size={16} color={theme.colors.primaryText} />
            </SnappyPressable>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((w) => (
              <Text
                key={w}
                style={[styles.weekText, { color: theme.colors.secondaryText }]}
              >
                {w}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((cell, idx) => {
              if (!cell) {
                return <View key={`empty-${idx}`} style={styles.dayCell} />;
              }
              const isSelected = selectedDateKey === cell.key;
              const isToday = todayKey === cell.key;
              const hasMsgs = availableDateKeys.has(cell.key);
              return (
                <SnappyPressable
                  key={cell.key}
                  onPress={() => {
                    onSelectDate(cell.key);
                    onClose();
                  }}
                  style={[
                    styles.dayCell,
                    {
                      backgroundColor: isSelected
                        ? theme.colors.primaryAccent
                        : isToday
                          ? theme.colors.elevatedSurface
                          : 'transparent',
                      borderColor: isToday && !isSelected
                        ? theme.colors.primaryAccent
                        : 'transparent',
                      borderWidth: isToday && !isSelected ? 1 : 0,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isSelected
                        ? '#121016'
                        : hasMsgs
                          ? theme.colors.primaryText
                          : theme.colors.secondaryText,
                      fontSize: 13,
                      fontWeight: isSelected || hasMsgs ? '700' : '500',
                    }}
                  >
                    {cell.day}
                  </Text>
                  {hasMsgs ? (
                    <View
                      style={[
                        styles.msgDot,
                        {
                          backgroundColor: isSelected
                            ? '#121016'
                            : theme.colors.champagne,
                        },
                      ]}
                    />
                  ) : null}
                </SnappyPressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 7, 13, 0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  closeBtn: { padding: 4 },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: { fontSize: 14, fontWeight: '700' },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between' },
  weekText: { width: '14.2%', textAlign: 'center', fontSize: 11, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.2%',
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 2,
  },
});
