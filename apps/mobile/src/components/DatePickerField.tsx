import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Modal
} from 'react-native';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { colors } from '../theme/colors';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

interface DatePickerFieldProps {
  label?: string;
  value: string;
  onChange: (dateStr: string) => void;
  placeholder?: string;
  minDate?: string;
  allowClear?: boolean;
}

function parseDateOrToday(val: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!isNaN(dt.getTime())) return dt;
  }
  return new Date();
}

export const DatePickerField: React.FC<DatePickerFieldProps> = ({
  label,
  value,
  onChange,
  placeholder = 'Select date',
  minDate,
  allowClear = false
}) => {
  const [visible, setVisible] = useState(false);
  const [viewDate, setViewDate] = useState<Date>(() => parseDateOrToday(value));

  useEffect(() => {
    if (visible) {
      setViewDate(parseDateOrToday(value));
    }
  }, [visible, value]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = new Date().toISOString().split('T')[0];

  const daysMatrix: Array<{ day: number; dateStr: string } | null> = [];
  for (let i = 0; i < firstDayIndex; i++) {
    daysMatrix.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    daysMatrix.push({ day: d, dateStr });
  }

  const handleSelectDay = (dateStr: string) => {
    if (minDate && dateStr < minDate) return;
    onChange(dateStr);
    setVisible(false);
  };

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TouchableOpacity
        style={styles.triggerBtn}
        onPress={() => setVisible(true)}
        activeOpacity={0.7}
      >
        <CalendarIcon size={16} color={colors.primary} />
        <Text style={[styles.triggerText, !value && styles.placeholderText]}>
          {value || placeholder}
        </Text>
      </TouchableOpacity>

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={() => setVisible(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Date</Text>
              <TouchableOpacity
                onPress={() => setVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Month Navigation */}
            <View style={styles.monthBar}>
              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => setViewDate(new Date(year, month - 1, 1))}
              >
                <ChevronLeft size={18} color="#0F172A" />
              </TouchableOpacity>

              <Text style={styles.monthTitle}>
                {MONTH_NAMES[month]} {year}
              </Text>

              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => setViewDate(new Date(year, month + 1, 1))}
              >
                <ChevronRight size={18} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Weekdays */}
            <View style={styles.weekRow}>
              {DAYS_OF_WEEK.map((dw) => (
                <Text key={dw} style={styles.weekText}>
                  {dw}
                </Text>
              ))}
            </View>

            {/* Days Grid */}
            <View style={styles.daysGrid}>
              {daysMatrix.map((item, idx) => {
                if (!item) {
                  return <View key={`empty_${idx}`} style={styles.emptyCell} />;
                }

                const isSelected = item.dateStr === value;
                const isToday = item.dateStr === todayStr;
                const isDisabled = Boolean(minDate && item.dateStr < minDate);

                return (
                  <TouchableOpacity
                    key={item.dateStr}
                    style={[
                      styles.dayCell,
                      isSelected && styles.dayCellSelected,
                      isToday && !isSelected && styles.dayCellToday,
                      isDisabled && styles.dayCellDisabled
                    ]}
                    onPress={() => handleSelectDay(item.dateStr)}
                    disabled={isDisabled}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        isSelected && styles.dayTextSelected,
                        isToday && !isSelected && styles.dayTextToday,
                        isDisabled && styles.dayTextDisabled
                      ]}
                    >
                      {item.day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Footer Shortcuts */}
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={styles.todayBtn}
                onPress={() => {
                  const target = minDate && todayStr < minDate ? minDate : todayStr;
                  onChange(target);
                  setVisible(false);
                }}
              >
                <Text style={styles.todayBtnText}>Today</Text>
              </TouchableOpacity>

              {allowClear && value ? (
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={() => {
                    onChange('');
                    setVisible(false);
                  }}
                >
                  <Text style={styles.clearBtnText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 4,
    marginTop: 8
  },
  triggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 40,
    backgroundColor: '#FFFFFF'
  },
  triggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A'
  },
  placeholderText: {
    color: colors.textMuted,
    fontWeight: '400'
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 6
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A'
  },
  monthBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 12
  },
  navBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9'
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A'
  },
  weekRow: {
    flexDirection: 'row',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  weekText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B'
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6
  },
  emptyCell: {
    width: '14.28%',
    height: 38
  },
  dayCell: {
    width: '14.28%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginVertical: 1
  },
  dayCellSelected: {
    backgroundColor: colors.primary
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.primary
  },
  dayCellDisabled: {
    opacity: 0.3
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A'
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800'
  },
  dayTextToday: {
    color: colors.primary,
    fontWeight: '800'
  },
  dayTextDisabled: {
    color: '#94A3B8'
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9'
  },
  todayBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FEF2F2'
  },
  todayBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary
  },
  clearBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9'
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B'
  }
});
