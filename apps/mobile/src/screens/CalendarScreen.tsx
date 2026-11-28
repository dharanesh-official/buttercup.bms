import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  FlatList
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { EventRecord, Artist, formatCurrencyINR } from '@buttercup/shared';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  MapPin,
  Phone,
  Mic2,
  Clock,
  CheckCircle,
  AlertCircle
} from 'lucide-react-native';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const CalendarScreen: React.FC = () => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDayStr, setSelectedDayStr] = useState(new Date().toISOString().split('T')[0]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const { data: events = [] } = useQuery({
    queryKey: ['mobile-calendar-events'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getEvents();
      const { data, error } = await supabase.from('events').select('*');
      if (error) throw error;
      return (data || []) as EventRecord[];
    }
  });

  const { data: artists = [] } = useQuery({
    queryKey: ['mobile-calendar-artists'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getArtists();
      const { data, error } = await supabase.from('artists').select('*');
      if (error) throw error;
      return (data || []) as Artist[];
    }
  });

  // Calculate days in month
  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  // Build calendar matrix
  const daysArray = [];
  for (let i = 0; i < firstDayIndex; i++) {
    daysArray.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    daysArray.push({ day: d, dateStr: dStr });
  }

  // Items for selected date
  const dayEvents = events.filter((e) => {
    const start = e.event_start_date || e.event_date;
    const end = e.event_end_date || start;
    return selectedDayStr >= start && selectedDayStr <= end;
  });

  const dayArtists = artists.filter((a) => a.booking_date === selectedDayStr);

  return (
    <View style={styles.container}>
      {/* Month Navigation Header */}
      <View style={styles.navHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.monthTitle}>
            {MONTH_NAMES[month]} {year}
          </Text>
          <Text style={styles.navSubtitle}>Production schedule & artist bookings</Text>
        </View>

        <View style={styles.monthArrows}>
          <TouchableOpacity style={styles.arrowBtn} onPress={prevMonth}>
            <ChevronLeft size={18} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.arrowBtn} onPress={nextMonth}>
            <ChevronRight size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Calendar Grid Box */}
        <View style={styles.calendarCard}>
          {/* Weekday headers */}
          <View style={styles.weekHeaderRow}>
            {DAYS_OF_WEEK.map((dw) => (
              <Text key={dw} style={styles.weekHeaderText}>
                {dw}
              </Text>
            ))}
          </View>

          {/* Days Grid */}
          <View style={styles.daysGrid}>
            {daysArray.map((item, index) => {
              if (!item) {
                return <View key={`empty_${index}`} style={styles.emptyDayCell} />;
              }

              const isSelected = item.dateStr === selectedDayStr;
              const isToday = item.dateStr === new Date().toISOString().split('T')[0];

              const hasEvents = events.some((e) => {
                const s = e.event_start_date || e.event_date;
                const en = e.event_end_date || s;
                return item.dateStr >= s && item.dateStr <= en;
              });

              const hasArtist = artists.some((a) => a.booking_date === item.dateStr);

              return (
                <TouchableOpacity
                  key={item.dateStr}
                  style={[
                    styles.dayCell,
                    isSelected && styles.dayCellSelected,
                    isToday && !isSelected && styles.dayCellToday
                  ]}
                  onPress={() => setSelectedDayStr(item.dateStr)}
                >
                  <Text
                    style={[
                      styles.dayText,
                      isSelected && styles.dayTextSelected,
                      isToday && !isSelected && styles.dayTextToday
                    ]}
                  >
                    {item.day}
                  </Text>

                  {/* Indicator Dots */}
                  <View style={styles.dotsRow}>
                    {hasEvents && (
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: isSelected ? '#FFFFFF' : colors.primary }
                        ]}
                      />
                    )}
                    {hasArtist && (
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: isSelected ? '#FFFFFF' : '#2563EB' }
                        ]}
                      />
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Selected Date Header */}
        <View style={styles.selectedDateHeader}>
          <CalendarIcon size={16} color={colors.primary} />
          <Text style={styles.selectedDateText}>
            Schedule for {selectedDayStr}
          </Text>
        </View>

        {/* Scheduled Events Section */}
        <Text style={styles.sectionHeading}>ACTIVE PRODUCTIONS ({dayEvents.length})</Text>
        {dayEvents.length === 0 ? (
          <View style={styles.emptyDayBox}>
            <Text style={styles.emptyDayText}>No events scheduled on this date.</Text>
          </View>
        ) : (
          dayEvents.map((ev) => (
            <View key={ev.id} style={styles.eventItemCard}>
              <View style={styles.eventHeaderRow}>
                <Text style={styles.eventItemName}>{ev.name}</Text>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor:
                        ev.status === 'Completed' ? colors.successLight : colors.primaryLight
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      {
                        color:
                          ev.status === 'Completed' ? colors.success : colors.primary
                      }
                    ]}
                  >
                    {ev.status || 'Not Completed'}
                  </Text>
                </View>
              </View>

              <View style={styles.eventMetaRow}>
                <MapPin size={12} color={colors.textSecondary} />
                <Text style={styles.eventMetaText}>{ev.location}</Text>
              </View>

              <View style={styles.eventMetaRow}>
                <Text style={styles.eventMetaText}>
                  Client: {ev.customer_name} • {ev.customer_phone}
                </Text>
              </View>

              <View style={styles.budgetRow}>
                <Text style={styles.budgetLabel}>Budget:</Text>
                <Text style={styles.budgetValue}>{formatCurrencyINR(ev.budget)}</Text>
              </View>
            </View>
          ))
        )}

        {/* Scheduled Artists Section */}
        <Text style={[styles.sectionHeading, { marginTop: 14 }]}>
          ARTIST BOOKINGS ({dayArtists.length})
        </Text>
        {dayArtists.length === 0 ? (
          <View style={styles.emptyDayBox}>
            <Text style={styles.emptyDayText}>No artist bookings scheduled on this date.</Text>
          </View>
        ) : (
          dayArtists.map((art) => (
            <View key={art.id} style={styles.artistItemCard}>
              <View style={styles.artistHeaderRow}>
                <View style={styles.artistTitleRow}>
                  <Mic2 size={14} color="#2563EB" />
                  <Text style={styles.artistItemName}>{art.name}</Text>
                </View>
                <Text style={styles.artistCategoryPill}>{art.category}</Text>
              </View>

              <View style={styles.eventMetaRow}>
                <Phone size={12} color={colors.textSecondary} />
                <Text style={styles.eventMetaText}>{art.phone}</Text>
                {art.city ? <Text style={styles.eventMetaText}>• {art.city}</Text> : null}
              </View>

              <View style={styles.budgetRow}>
                <Text style={styles.budgetLabel}>Fee:</Text>
                <Text style={[styles.budgetValue, { color: '#2563EB' }]}>
                  {formatCurrencyINR(art.cost)}
                </Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle
  },
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  monthTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary
  },
  navSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1
  },
  monthArrows: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  arrowBtn: {
    padding: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 30
  },
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    marginBottom: 14
  },
  weekHeaderRow: {
    flexDirection: 'row',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  weekHeaderText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6
  },
  emptyDayCell: {
    width: '14.28%',
    height: 38
  },
  dayCell: {
    width: '14.28%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    marginVertical: 1
  },
  dayCellSelected: {
    backgroundColor: colors.primary
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.primary
  },
  dayText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800'
  },
  dayTextToday: {
    color: colors.primary,
    fontWeight: '800'
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 2
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2
  },
  selectedDateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10
  },
  selectedDateText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 6
  },
  emptyDayBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    alignItems: 'center'
  },
  emptyDayText: {
    fontSize: 12,
    color: colors.textSecondary
  },
  eventItemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 8
  },
  eventHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4
  },
  eventItemName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 3,
    marginLeft: 6
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700'
  },
  eventMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3
  },
  eventMetaText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  budgetLabel: {
    fontSize: 11,
    color: colors.textSecondary
  },
  budgetValue: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary
  },
  artistItemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 8
  },
  artistHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4
  },
  artistTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  artistItemName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary
  },
  artistCategoryPill: {
    backgroundColor: '#EFF6FF',
    color: '#2563EB',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 3
  }
});
