import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  Linking
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  EventRecord,
  EventService,
  EventExpense,
  formatCurrencyINR
} from '@buttercup/shared';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Phone,
  Plus,
  Trash2,
  DollarSign,
  Briefcase,
  X,
  CheckCircle2,
  Clock
} from 'lucide-react-native';

interface EventDetailsScreenProps {
  eventId: string;
  onBack: () => void;
}

export const EventDetailsScreen: React.FC<EventDetailsScreenProps> = ({ eventId, onBack }) => {
  const queryClient = useQueryClient();

  // Add Service Modal State
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [serviceDesc, setServiceDesc] = useState('');

  // Add Expense Modal State
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseName, setExpenseName] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [expenseDesc, setExpenseDesc] = useState('');

  // 1. Fetch Event
  const { data: event } = useQuery({
    queryKey: ['mobile-event-detail', eventId],
    queryFn: async () => {
      if (!isLiveSupabase) {
        const list = mobileStore.getEvents();
        return list.find((e) => e.id === eventId) || null;
      }
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .eq('id', eventId)
        .single();
      if (error) throw error;
      return data as EventRecord;
    }
  });

  // 2. Fetch Services
  const { data: services = [] } = useQuery({
    queryKey: ['mobile-event-services', eventId],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getServices(eventId);
      const { data, error } = await supabase
        .from('event_services')
        .select('*')
        .eq('event_id', eventId);
      if (error) throw error;
      return (data || []) as EventService[];
    }
  });

  // 3. Fetch Expenses
  const { data: expenses = [] } = useQuery({
    queryKey: ['mobile-event-expenses', eventId],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getExpenses(eventId);
      const { data, error } = await supabase
        .from('event_expenses')
        .select('*')
        .eq('event_id', eventId);
      if (error) throw error;
      return (data || []) as EventExpense[];
    }
  });

  // Toggle Event Status Mutation
  const toggleStatusMutation = useMutation({
    mutationFn: async () => {
      if (!event) return;
      const nextStatus = event.status === 'Completed' ? 'Not Completed' : 'Completed';
      if (!isLiveSupabase) {
        mobileStore.saveEvent({ id: event.id, status: nextStatus });
        return;
      }
      const { error } = await supabase
        .from('events')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', event.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-event-detail', eventId] });
      queryClient.invalidateQueries({ queryKey: ['mobile-events'] });
    }
  });

  // Add Service Mutation
  const addServiceMutation = useMutation({
    mutationFn: async () => {
      const payload: Partial<EventService> = {
        event_id: eventId,
        service_name: serviceName,
        cost_price: Number(costPrice) || 0,
        selling_price: Number(sellingPrice) || 0,
        quantity: 1,
        description: serviceDesc || null
      };

      if (!isLiveSupabase) {
        mobileStore.saveService(payload);
        return;
      }
      const { error } = await supabase.from('event_services').insert([payload]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-event-services', eventId] });
      setIsServiceModalOpen(false);
      setServiceName('');
      setCostPrice('');
      setSellingPrice('');
      setServiceDesc('');
    }
  });

  // Add Expense Mutation
  const addExpenseMutation = useMutation({
    mutationFn: async () => {
      const payload: Partial<EventExpense> = {
        event_id: eventId,
        expense_name: expenseName,
        expense_amount: Number(expenseAmount) || 0,
        expense_date: expenseDate,
        description: expenseDesc || null,
        expense_type: 'CUSTOM',
        service_id: null
      };

      if (!isLiveSupabase) {
        mobileStore.saveExpense(payload);
        return;
      }
      const { error } = await supabase.from('event_expenses').insert([payload]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-event-expenses', eventId] });
      queryClient.invalidateQueries({ queryKey: ['mobile-expenses-finance'] });
      setIsExpenseModalOpen(false);
      setExpenseName('');
      setExpenseAmount('');
      setExpenseDesc('');
    }
  });

  const handleCall = (phone: string) => {
    if (!phone) return;
    const cleanNumber = phone.replace(/[^0-9+]/g, '');
    Linking.openURL(`tel:${cleanNumber}`).catch(() => {
      Alert.alert('Phone Call', `Could not initiate call to ${phone}`);
    });
  };

  if (!event) {
    return (
      <View style={styles.loadingBox}>
        <Text style={styles.loadingText}>Loading event details...</Text>
      </View>
    );
  }

  // Financial calculations
  const totalSellingPrice = services.reduce(
    (acc, s) => acc + Number(s.selling_price) * (s.quantity || 1),
    0
  );
  const totalActualExpenses = expenses.reduce((acc, x) => acc + Number(x.expense_amount), 0);
  const netMargin = totalSellingPrice - totalActualExpenses;

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <ArrowLeft size={18} color={colors.textPrimary} />
          <Text style={styles.backBtnText}>Back to Events</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.statusToggleBtn,
            {
              backgroundColor:
                event.status === 'Completed' ? colors.successLight : colors.primaryLight
            }
          ]}
          onPress={() => toggleStatusMutation.mutate()}
        >
          {event.status === 'Completed' ? (
            <CheckCircle2 size={13} color={colors.success} />
          ) : (
            <Clock size={13} color={colors.primary} />
          )}
          <Text
            style={[
              styles.statusToggleText,
              { color: event.status === 'Completed' ? colors.success : colors.primary }
            ]}
          >
            {event.status || 'Not Completed'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Event Main Banner Card */}
        <View style={styles.eventBannerCard}>
          <Text style={styles.eventName}>{event.name}</Text>
          <View style={styles.bannerRow}>
            <MapPin size={13} color={colors.textSecondary} />
            <Text style={styles.bannerText}>{event.location}</Text>
          </View>
          <View style={styles.bannerRow}>
            <Calendar size={13} color={colors.textSecondary} />
            <Text style={styles.bannerText}>
              {event.event_start_date || event.event_date} &rarr;{' '}
              {event.event_end_date || event.event_date}
            </Text>
          </View>

          {/* Customer Call Pill */}
          {event.customer_name && event.customer_phone ? (
            <TouchableOpacity
              style={styles.customerCallPill}
              onPress={() => handleCall(event.customer_phone || '')}
            >
              <Phone size={13} color={colors.primary} />
              <Text style={styles.customerCallText}>
                Client: {event.customer_name} •{' '}
                <Text style={{ fontWeight: '800' }}>{event.customer_phone}</Text>
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Financial KPI Summary Cards */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Agreed Budget</Text>
            <Text style={styles.kpiVal}>{formatCurrencyINR(event.budget)}</Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Invoiced Value</Text>
            <Text style={[styles.kpiVal, { color: '#2563EB' }]}>
              {formatCurrencyINR(totalSellingPrice)}
            </Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Expenses</Text>
            <Text style={[styles.kpiVal, { color: colors.primary }]}>
              {formatCurrencyINR(totalActualExpenses)}
            </Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Net Event Margin</Text>
            <Text
              style={[
                styles.kpiVal,
                { color: netMargin >= 0 ? colors.success : colors.primary }
              ]}
            >
              {formatCurrencyINR(netMargin)}
            </Text>
          </View>
        </View>

        {/* Services Section */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionTitle}>EVENT SERVICES ({services.length})</Text>
              <Text style={styles.sectionSubtitle}>Booked vendors, decor & artists</Text>
            </View>
            <TouchableOpacity
              style={styles.addMiniBtn}
              onPress={() => setIsServiceModalOpen(true)}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text style={styles.addMiniBtnText}>Add Service</Text>
            </TouchableOpacity>
          </View>

          {services.length === 0 ? (
            <Text style={styles.emptyText}>No services added to this event yet.</Text>
          ) : (
            services.map((svc) => (
              <View key={svc.id} style={styles.serviceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.serviceTitle}>{svc.service_name}</Text>
                  {svc.description ? (
                    <Text style={styles.serviceDesc}>{svc.description}</Text>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                  <Text style={styles.servicePrice}>
                    {formatCurrencyINR(svc.selling_price)}
                  </Text>
                  <Text style={styles.serviceCost}>
                    Cost: {formatCurrencyINR(svc.cost_price)}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Expenses Section */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionTitle}>EVENT EXPENSES ({expenses.length})</Text>
              <Text style={styles.sectionSubtitle}>Disbursements, equipment & logistics</Text>
            </View>
            <TouchableOpacity
              style={[styles.addMiniBtn, { backgroundColor: colors.primary }]}
              onPress={() => setIsExpenseModalOpen(true)}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text style={styles.addMiniBtnText}>Add Expense</Text>
            </TouchableOpacity>
          </View>

          {expenses.length === 0 ? (
            <Text style={styles.emptyText}>No expenses logged for this event yet.</Text>
          ) : (
            expenses.map((exp) => (
              <View key={exp.id} style={styles.serviceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.serviceTitle}>{exp.expense_name}</Text>
                  <Text style={styles.serviceDesc}>
                    {exp.expense_date} {exp.description ? `• ${exp.description}` : ''}
                  </Text>
                </View>
                <Text style={[styles.servicePrice, { color: colors.primary }]}>
                  {formatCurrencyINR(exp.expense_amount)}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Add Service Modal */}
      <Modal visible={isServiceModalOpen} transparent animationType="slide" onRequestClose={() => setIsServiceModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Event Service</Text>
              <TouchableOpacity onPress={() => setIsServiceModalOpen(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginVertical: 10 }}>
              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Service Name *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Live Singer Performance, Drone Video"
                  value={serviceName}
                  onChangeText={setServiceName}
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Estimated Cost Price (₹) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., 15000"
                  value={costPrice}
                  onChangeText={setCostPrice}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Client Invoiced Price (₹) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., 22000"
                  value={sellingPrice}
                  onChangeText={setSellingPrice}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Description (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Service scope, equipment or vendor notes"
                  value={serviceDesc}
                  onChangeText={setServiceDesc}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setIsServiceModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={() => addServiceMutation.mutate()}>
                <Text style={styles.saveBtnText}>Save Service</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Expense Modal */}
      <Modal visible={isExpenseModalOpen} transparent animationType="slide" onRequestClose={() => setIsExpenseModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Event Expense</Text>
              <TouchableOpacity onPress={() => setIsExpenseModalOpen(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginVertical: 10 }}>
              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Expense Name / Item *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Generator Fuel, Sound Equipment Advance"
                  value={expenseName}
                  onChangeText={setExpenseName}
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Expense Amount (₹) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., 3500"
                  value={expenseAmount}
                  onChangeText={setExpenseAmount}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Date (YYYY-MM-DD) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="YYYY-MM-DD"
                  value={expenseDate}
                  onChangeText={setExpenseDate}
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Description (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Receipt number, payee or notes"
                  value={expenseDesc}
                  onChangeText={setExpenseDesc}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setIsExpenseModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                onPress={() => addExpenseMutation.mutate()}
              >
                <Text style={styles.saveBtnText}>Save Expense</Text>
              </TouchableOpacity>
            </View>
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
  topHeader: {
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
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  statusToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4
  },
  statusToggleText: {
    fontSize: 11,
    fontWeight: '700'
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32
  },
  eventBannerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12
  },
  eventName: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4
  },
  bannerText: {
    fontSize: 12,
    color: colors.textSecondary
  },
  customerCallPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginTop: 8
  },
  customerCallText: {
    fontSize: 12,
    color: colors.textPrimary
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10
  },
  kpiLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '600'
  },
  kpiVal: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 12
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 8
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.5
  },
  sectionSubtitle: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1
  },
  addMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 3
  },
  addMiniBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  emptyText: {
    fontSize: 12,
    color: colors.textSecondary,
    paddingVertical: 10,
    textAlign: 'center'
  },
  serviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle
  },
  serviceTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  serviceDesc: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  servicePrice: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary
  },
  serviceCost: {
    fontSize: 10,
    color: colors.textMuted
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  loadingText: {
    fontSize: 13,
    color: colors.textSecondary
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end'
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    maxHeight: '85%',
    padding: 16
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary
  },
  formField: {
    marginBottom: 10
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4
  },
  textInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  cancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border
  },
  cancelBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary
  },
  saveBtn: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: 4,
    backgroundColor: '#2563EB'
  },
  saveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF'
  }
});
