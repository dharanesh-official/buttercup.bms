import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  CalendarTask,
  EventRecord,
  getContactList,
  formatCurrencyINR,
  getHolidayForDate,
  getMuhurthamForDate,
  getHolidaysInMonth,
  getMuhurthamsInMonth
} from '@buttercup/shared';
import { ThaliIcon } from '../components/ThaliIcon';
import {
  createMobileCalendarTask,
  deleteMobileCalendarTask,
  fetchMobileCalendarTasks
} from '../lib/calendarTasks';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  MapPin,
  CheckSquare,
  Plus,
  Trash2,
  X,
  FolderPlus,
  ListTodo,
  ArrowRight
} from 'lucide-react-native';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

interface CalendarScreenProps {
  onCreateEventForDate?: (dateStr: string) => void;
}

export const CalendarScreen: React.FC<CalendarScreenProps> = ({
  onCreateEventForDate
}) => {
  const queryClient = useQueryClient();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDayStr, setSelectedDayStr] = useState(
    new Date().toISOString().split('T')[0]
  );

  // Date Action Modal State (Option 1: Event | Option 2: Task)
  const [actionDateStr, setActionDateStr] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'choose' | 'task'>('choose');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskError, setTaskError] = useState<string | null>(null);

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

  const { data: tasks = [] } = useQuery<CalendarTask[]>({
    queryKey: ['mobile-calendar-tasks'],
    queryFn: fetchMobileCalendarTasks
  });

  const createTaskMutation = useMutation({
    mutationFn: async () => {
      if (!actionDateStr) throw new Error('No date selected');
      return createMobileCalendarTask({
        task_date: actionDateStr,
        description: taskDescription
      });
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['mobile-calendar-tasks'] });
      setSelectedDayStr(created.task_date);
      setActionDateStr(null);
      setActionMode('choose');
      setTaskDescription('');
      setTaskError(null);
    },
    onError: (err: any) => {
      setTaskError(err?.errors?.[0]?.message || err?.message || 'Could not save task');
    }
  });

  const deleteTaskMutation = useMutation({
    mutationFn: deleteMobileCalendarTask,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-calendar-tasks'] });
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

  const openDateActionModal = (dateStr: string, mode: 'choose' | 'task' = 'choose') => {
    setSelectedDayStr(dateStr);
    setActionDateStr(dateStr);
    setActionMode(mode);
    setTaskDescription('');
    setTaskError(null);
  };

  const handleDeleteTask = (task: CalendarTask) => {
    Alert.alert('Delete Task', 'Remove this task from the calendar?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteTaskMutation.mutate(task.id)
      }
    ]);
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

  // Items for selected date (Events & Tasks only; Artist/Venue enquiry dates are excluded)
  const dayEvents = events.filter((e) => {
    const start = e.event_start_date || e.event_date;
    const end = e.event_end_date || start;
    return selectedDayStr >= start && selectedDayStr <= end;
  });

  const dayTasks = tasks.filter((t) => t.task_date === selectedDayStr);
  const selectedHoliday = getHolidayForDate(selectedDayStr);
  const selectedMuhurtham = getMuhurthamForDate(selectedDayStr);
  const monthHolidays = getHolidaysInMonth(year, month);
  const monthMuhurthams = getMuhurthamsInMonth(year, month);

  return (
    <View style={styles.container}>
      {/* Month Navigation Header */}
      <View style={styles.navHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.monthTitle}>
            {MONTH_NAMES[month]} {year}
          </Text>
          <Text style={styles.navSubtitle}>
            Tap any date to create an Event or Task
          </Text>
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

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Legend */}
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.primary }]} />
            <Text style={styles.legendText}>Events</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#2563EB' }]} />
            <Text style={styles.legendText}>Tasks</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.holidayLegendBadge}>
              <Text style={styles.holidayLegendBadgeText}>Holiday</Text>
            </View>
            <Text style={styles.legendText}>TN Govt Holiday</Text>
          </View>
          <View style={styles.legendItem}>
            <ThaliIcon size={13} />
            <Text style={styles.legendText}>Muhurtham</Text>
          </View>
        </View>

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

              const hasTasks = tasks.some((t) => t.task_date === item.dateStr);
              const holiday = getHolidayForDate(item.dateStr);
              const muhurtham = getMuhurthamForDate(item.dateStr);

              return (
                <TouchableOpacity
                  key={item.dateStr}
                  style={[
                    styles.dayCell,
                    holiday && !isSelected && styles.dayCellHoliday,
                    !holiday && muhurtham && !isSelected && styles.dayCellMuhurtham,
                    isSelected && styles.dayCellSelected,
                    isToday && !isSelected && styles.dayCellToday
                  ]}
                  onPress={() => openDateActionModal(item.dateStr, 'choose')}
                >
                  <View style={styles.dayTopRow}>
                    <Text
                      style={[
                        styles.dayText,
                        isSelected && styles.dayTextSelected,
                        isToday && !isSelected && styles.dayTextToday
                      ]}
                    >
                      {item.day}
                    </Text>
                    {muhurtham && <ThaliIcon size={11} />}
                  </View>

                  {holiday ? (
                    <View
                      style={[
                        styles.dayHolidayPill,
                        isSelected && { backgroundColor: 'rgba(255,255,255,0.22)' }
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.dayHolidayText,
                          isSelected && { color: '#FFFFFF' }
                        ]}
                      >
                        Holiday
                      </Text>
                    </View>
                  ) : null}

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
                    {hasTasks && (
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
        <View style={styles.selectedDateRow}>
          <View style={styles.selectedDateHeader}>
            <CalendarIcon size={16} color={colors.primary} />
            <Text style={styles.selectedDateText}>
              Schedule for {selectedDayStr}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.quickAddBtn}
            onPress={() => openDateActionModal(selectedDayStr, 'choose')}
          >
            <Plus size={13} color={colors.primary} />
            <Text style={styles.quickAddBtnText}>Add Event / Task</Text>
          </TouchableOpacity>
        </View>

        {/* Selected Day Holiday & Muhurtham Banners */}
        {selectedHoliday ? (
          <View style={styles.selectedHolidayCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={styles.selectedHolidayBadge}>
                <Text style={styles.selectedHolidayBadgeText}>HOLIDAY</Text>
              </View>
              <Text style={styles.selectedHolidayTitle}>{selectedHoliday.name}</Text>
            </View>
            <Text style={styles.selectedHolidaySub}>
              Tamil Nadu Government Public Holiday
              {selectedHoliday.note ? ` (${selectedHoliday.note})` : ''} • {selectedDayStr}
            </Text>
          </View>
        ) : null}

        {selectedMuhurtham ? (
          <View style={styles.selectedMuhurthamCard}>
            <ThaliIcon size={20} />
            <View style={{ flex: 1 }}>
              <Text style={styles.selectedMuhurthamTitle}>Subha Muhurtham Date</Text>
              <Text style={styles.selectedMuhurthamSub}>
                {selectedMuhurtham.tamilMonth} Month • {selectedMuhurtham.paksha} • {selectedDayStr}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Scheduled Events Section */}
        <Text style={styles.sectionHeading}>EVENTS ({dayEvents.length})</Text>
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

              {ev.location || ev.area || ev.city ? (
                <View style={styles.eventMetaRow}>
                  <MapPin size={12} color={colors.textSecondary} />
                  <Text style={styles.eventMetaText}>
                    {ev.event_type === 'TICKETED'
                      ? [ev.location, ev.area, ev.city].filter(Boolean).join(', ')
                      : [ev.area, ev.city || ev.location].filter(Boolean).join(', ')}
                  </Text>
                </View>
              ) : null}

              {ev.customer_name ? (
                <View style={styles.eventMetaRow}>
                  <Text style={styles.eventMetaText}>
                    Client: {ev.customer_name}
                    {getContactList(ev.customer_contacts, 'Primary', ev.customer_phone).length > 0
                      ? ` • ${getContactList(ev.customer_contacts, 'Primary', ev.customer_phone)
                          .map((c) => `${c.name}: ${c.phone}`)
                          .join(', ')}`
                      : ''}
                  </Text>
                </View>
              ) : null}

              <View style={styles.budgetRow}>
                <Text style={styles.budgetLabel}>Budget:</Text>
                <Text style={styles.budgetValue}>{formatCurrencyINR(ev.budget)}</Text>
              </View>
            </View>
          ))
        )}

        {/* Scheduled Tasks Section */}
        <View style={styles.taskSectionHeader}>
          <Text style={[styles.sectionHeading, { marginBottom: 0 }]}>
            TASKS ({dayTasks.length})
          </Text>
          <TouchableOpacity onPress={() => openDateActionModal(selectedDayStr, 'task')}>
            <Text style={styles.addTaskLink}>+ Add Task</Text>
          </TouchableOpacity>
        </View>

        {dayTasks.length === 0 ? (
          <View style={styles.emptyDayBox}>
            <Text style={styles.emptyDayText}>No tasks saved for this date.</Text>
          </View>
        ) : (
          dayTasks.map((t) => (
            <View key={t.id} style={styles.taskItemCard}>
              <View style={styles.taskHeaderRow}>
                <View style={styles.taskTitleRow}>
                  <CheckSquare size={15} color="#2563EB" />
                  <Text style={styles.taskDateTag}>{t.task_date}</Text>
                </View>
                <TouchableOpacity onPress={() => handleDeleteTask(t)} style={{ padding: 4 }}>
                  <Trash2 size={14} color={colors.primary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.taskDescText}>{t.description}</Text>
            </View>
          ))
        )}

        {/* Visible Month Holidays & Muhurthams Quick Reference */}
        {(monthHolidays.length > 0 || monthMuhurthams.length > 0) && (
          <View style={styles.monthMarkingsCard}>
            <Text style={styles.monthMarkingsTitle}>
              {MONTH_NAMES[month].toUpperCase()} {year} MARKINGS
            </Text>

            {monthHolidays.length > 0 && (
              <View style={{ marginTop: 8, gap: 5 }}>
                <Text style={styles.monthGroupHeadingPurple}>
                  TN GOVT HOLIDAYS ({monthHolidays.length})
                </Text>
                {monthHolidays.map((h) => (
                  <TouchableOpacity
                    key={h.date}
                    onPress={() => setSelectedDayStr(h.date)}
                    style={[
                      styles.monthHolidayChip,
                      selectedDayStr === h.date && styles.monthHolidayChipActive
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <View style={styles.holidayLegendBadge}>
                        <Text style={styles.holidayLegendBadgeText}>Holiday</Text>
                      </View>
                      <Text style={styles.monthHolidayName} numberOfLines={1}>
                        {h.name}
                      </Text>
                    </View>
                    <Text style={styles.monthHolidayDate}>{h.date.slice(5)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {monthMuhurthams.length > 0 && (
              <View style={{ marginTop: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                  <ThaliIcon size={12} />
                  <Text style={styles.monthGroupHeadingAmber}>
                    MUHURTHAM DATES ({monthMuhurthams.length})
                  </Text>
                </View>
                <View style={styles.monthMuhurthamWrap}>
                  {monthMuhurthams.map((m) => (
                    <TouchableOpacity
                      key={m.date}
                      onPress={() => setSelectedDayStr(m.date)}
                      style={[
                        styles.monthMuhurthamChip,
                        selectedDayStr === m.date && styles.monthMuhurthamChipActive
                      ]}
                    >
                      <ThaliIcon size={11} />
                      <Text style={styles.monthMuhurthamChipText}>{m.date.slice(5)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Date Cell Action Modal (Option 1: Event | Option 2: Task) */}
      <Modal
        visible={Boolean(actionDateStr)}
        transparent
        animationType="fade"
        onRequestClose={() => setActionDateStr(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {actionMode === 'choose' ? 'Add to Calendar' : 'Add Calendar Task'}
                </Text>
                <Text style={styles.modalSubtitle}>Date: {actionDateStr}</Text>
              </View>
              <TouchableOpacity onPress={() => setActionDateStr(null)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {actionMode === 'choose' ? (
              <View style={styles.optionsWrap}>
                <Text style={styles.optionsHint}>
                  Select what you want to create on this date:
                </Text>

                <TouchableOpacity
                  style={styles.optionCard}
                  onPress={() => {
                    const targetDate = actionDateStr!;
                    setActionDateStr(null);
                    onCreateEventForDate?.(targetDate);
                  }}
                >
                  <View style={[styles.optionIconBox, { backgroundColor: colors.primaryLight }]}>
                    <FolderPlus size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.optionTitle}>Event</Text>
                    <Text style={styles.optionDesc}>
                      Open Event Creation with {actionDateStr} pre-filled
                    </Text>
                  </View>
                  <ArrowRight size={16} color={colors.textSecondary} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.optionCard}
                  onPress={() => {
                    setActionMode('task');
                    setTaskError(null);
                  }}
                >
                  <View style={[styles.optionIconBox, { backgroundColor: '#EFF6FF' }]}>
                    <ListTodo size={18} color="#2563EB" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.optionTitle}>Task</Text>
                    <Text style={styles.optionDesc}>
                      Enter task details or notes for {actionDateStr}
                    </Text>
                  </View>
                  <ArrowRight size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.taskFormWrap}>
                {taskError ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{taskError}</Text>
                  </View>
                ) : null}

                <Text style={styles.fieldLabel}>Task Description / Notes *</Text>
                <TextInput
                  style={styles.taskTextArea}
                  placeholder="Enter task details, reminders, or follow-up notes..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  value={taskDescription}
                  onChangeText={setTaskDescription}
                  autoFocus
                />

                <View style={styles.modalActionsRow}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => setActionMode('choose')}
                  >
                    <Text style={styles.secondaryBtnText}>Back</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.primaryTaskBtn,
                      createTaskMutation.isPending && { opacity: 0.6 }
                    ]}
                    disabled={createTaskMutation.isPending}
                    onPress={() => createTaskMutation.mutate()}
                  >
                    <Text style={styles.primaryTaskBtnText}>
                      {createTaskMutation.isPending ? 'Saving...' : 'Save Task'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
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
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginBottom: 8
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary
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
    height: 54
  },
  dayCell: {
    width: '14.28%',
    height: 54,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderRadius: 4,
    marginVertical: 1
  },
  dayCellHoliday: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE'
  },
  dayCellMuhurtham: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A'
  },
  dayCellSelected: {
    backgroundColor: colors.primary
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.primary
  },
  dayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2
  },
  dayHolidayPill: {
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 2
  },
  dayHolidayText: {
    fontSize: 7.5,
    fontWeight: '800',
    color: '#6D28D9'
  },
  holidayLegendBadge: {
    backgroundColor: '#EDE9FE',
    borderWidth: 1,
    borderColor: '#C4B5FD',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 3
  },
  holidayLegendBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#6D28D9'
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
  selectedDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  selectedDateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  selectedDateText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary
  },
  quickAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  quickAddBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 6
  },
  taskSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 6
  },
  addTaskLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB'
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
  taskItemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    padding: 12,
    marginBottom: 8
  },
  taskHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4
  },
  taskTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  taskDateTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E40AF'
  },
  taskDescText: {
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 16
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden'
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary
  },
  modalSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  optionsWrap: {
    padding: 16,
    gap: 10
  },
  optionsHint: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 2
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF'
  },
  optionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center'
  },
  optionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  optionDesc: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  taskFormWrap: {
    padding: 16
  },
  errorBox: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 8,
    borderRadius: 6,
    marginBottom: 10
  },
  errorText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600'
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6
  },
  taskTextArea: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: 10,
    minHeight: 96,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 14
  },
  secondaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary
  },
  primaryTaskBtn: {
    flex: 1,
    backgroundColor: '#2563EB',
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryTaskBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  selectedHolidayCard: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#C4B5FD',
    borderRadius: 6,
    padding: 10,
    marginBottom: 8
  },
  selectedHolidayBadge: {
    backgroundColor: '#6D28D9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3
  },
  selectedHolidayBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4
  },
  selectedHolidayTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: '#4C1D95'
  },
  selectedHolidaySub: {
    fontSize: 10,
    color: '#6D28D9',
    marginTop: 4
  },
  selectedMuhurthamCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 6,
    padding: 10,
    marginBottom: 10
  },
  selectedMuhurthamTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E'
  },
  selectedMuhurthamSub: {
    fontSize: 10,
    color: '#B45309',
    marginTop: 2
  },
  monthMarkingsCard: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12
  },
  monthMarkingsTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5
  },
  monthGroupHeadingPurple: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6D28D9'
  },
  monthHolidayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE'
  },
  monthHolidayChipActive: {
    borderColor: '#6D28D9'
  },
  monthHolidayName: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#4C1D95'
  },
  monthHolidayDate: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6D28D9'
  },
  monthGroupHeadingAmber: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309'
  },
  monthMuhurthamWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6
  },
  monthMuhurthamChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A'
  },
  monthMuhurthamChipActive: {
    backgroundColor: '#FDE68A',
    borderColor: '#D97706'
  },
  monthMuhurthamChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E'
  }
});
