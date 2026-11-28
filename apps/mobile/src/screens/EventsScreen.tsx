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
  FlatList,
  Linking,
  ActivityIndicator
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  EventRecord,
  EventSchema,
  EventStatus,
  normalizeCity,
  formatCurrencyINR,
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials
} from '@buttercup/shared';
import {
  Plus,
  Trash2,
  Search,
  X,
  Calendar,
  MapPin,
  ChevronRight,
  Layers,
  CreditCard,
  FileText,
  Download,
  Phone
} from 'lucide-react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';

export const EventsScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'services' | 'expenses' | 'reports'>('overview');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Fetch Events live from Supabase
  const { data: events = [], isLoading } = useQuery({
    queryKey: ['mobile-events'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getEvents();
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: true });
      if (error) throw error;
      return (data || []) as EventRecord[];
    }
  });

  const selectedEvent = events.find(e => e.id === selectedEventId) || null;

  // Fetch Services live for selected event
  const { data: services = [] } = useQuery({
    queryKey: ['mobile-event-services', selectedEventId],
    queryFn: async () => {
      if (!selectedEventId) return [];
      if (!isLiveSupabase) return mobileStore.getServices(selectedEventId);
      const { data, error } = await supabase
        .from('event_services')
        .select('*')
        .eq('event_id', selectedEventId);
      if (error) throw error;
      return (data || []) as any[];
    },
    enabled: !!selectedEventId
  });

  // Fetch Expenses live for selected event
  const { data: expenses = [] } = useQuery({
    queryKey: ['mobile-event-expenses', selectedEventId],
    queryFn: async () => {
      if (!selectedEventId) return [];
      if (!isLiveSupabase) return mobileStore.getExpenses(selectedEventId);
      const { data, error } = await supabase
        .from('event_expenses')
        .select('*')
        .eq('event_id', selectedEventId);
      if (error) throw error;
      return (data || []) as any[];
    },
    enabled: !!selectedEventId
  });

  // Add Event Modal
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [eventStartDate, setEventStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [eventEndDate, setEventEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [location, setLocation] = useState('');
  const [budget, setBudget] = useState('');
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Service Modal inside Event Details
  const [serviceModalVisible, setServiceModalVisible] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [quantity, setQuantity] = useState('1');

  // Expense Modal inside Event Details
  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [expenseName, setExpenseName] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);

  const saveEventMutation = useMutation({
    mutationFn: async (validated: any) => {
      if (!isLiveSupabase) {
        mobileStore.saveEvent(validated);
        return;
      }
      const { error } = await supabase.from('events').insert([validated]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setModalVisible(false);
      setName('');
      setCustomerName('');
      setCustomerPhone('');
      setLocation('');
      setBudget('');
      setFormError(null);
    },
    onError: (err: any) => {
      setFormError(err.errors?.[0]?.message || err.message || 'Error saving event');
    }
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteEvent(id);
        return;
      }
      const { error } = await supabase.from('events').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setSelectedEventId(null);
    }
  });

  const addServiceMutation = useMutation({
    mutationFn: async (svc: any) => {
      if (!isLiveSupabase) {
        mobileStore.saveService(svc);
        return;
      }
      const { error } = await supabase.from('event_services').insert([svc]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setServiceName('');
      setCostPrice('');
      setSellingPrice('');
      setServiceModalVisible(false);
    }
  });

  const addExpenseMutation = useMutation({
    mutationFn: async (exp: any) => {
      if (!isLiveSupabase) {
        mobileStore.saveExpense(exp);
        return;
      }
      const { error } = await supabase.from('event_expenses').insert([exp]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setExpenseName('');
      setExpenseAmount('');
      setSelectedServiceId(null);
      setExpenseModalVisible(false);
    }
  });

  const deleteServiceMutation = useMutation({
    mutationFn: async (serviceId: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteService(serviceId);
        return;
      }
      const { error } = await supabase.from('event_services').delete().eq('id', serviceId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    }
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteExpense(expenseId);
        return;
      }
      const { error } = await supabase.from('event_expenses').delete().eq('id', expenseId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    }
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, newStatus }: { id: string; newStatus: string }) => {
      if (!isLiveSupabase) {
        mobileStore.saveEvent({ id, status: newStatus as any });
        return;
      }
      const { error } = await supabase.from('events').update({ status: newStatus }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    }
  });

  const handleSaveEvent = () => {
    try {
      const validated = EventSchema.parse({
        name,
        customer_name: customerName,
        customer_phone: customerPhone,
        event_start_date: eventStartDate,
        event_end_date: eventEndDate,
        event_date: eventStartDate,
        location,
        budget: Number(budget),
        status: isCompleted ? 'Completed' : 'Not Completed'
      });
      saveEventMutation.mutate(validated);
    } catch (err: any) {
      setFormError(err.errors?.[0]?.message || err.message || 'Error saving event');
    }
  };

  const handleDeleteEvent = (id: string, eventName: string) => {
    Alert.alert('Delete Event', `Permanently delete "${eventName}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteEventMutation.mutate(id);
        }
      }
    ]);
  };

  const handleAddService = () => {
    if (!serviceName || !costPrice || !sellingPrice || !selectedEvent) return;
    addServiceMutation.mutate({
      event_id: selectedEvent.id,
      service_name: serviceName,
      cost_price: Number(costPrice),
      selling_price: Number(sellingPrice),
      quantity: Number(quantity) || 1
    });
  };

  const handleAddExpense = () => {
    if (!expenseName || !expenseAmount || !selectedEvent) return;
    addExpenseMutation.mutate({
      event_id: selectedEvent.id,
      expense_name: expenseName,
      expense_amount: Number(expenseAmount),
      expense_date: new Date().toISOString().split('T')[0],
      expense_type: selectedServiceId ? 'SERVICE_LINKED' : 'CUSTOM',
      service_id: selectedServiceId
    });
  };

  // Detailed Event Calculations
  const servicesSummary = calculateServicesSummary(services);
  const expensesSummary = calculateExpensesSummary(expenses);
  const financials = selectedEvent
    ? calculateEventFinancials(selectedEvent.budget, services, expenses)
    : null;

  const filteredEvents = events.filter(e =>
    e.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    e.customer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    e.location.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleDownloadPdf = async () => {
    if (!selectedEvent || !financials) return;
    try {
      setIsGeneratingPdf(true);

      const servicesHtml = services.length > 0
        ? services.map(s => `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; font-weight: bold;">${s.service_name}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: center;">${s.quantity}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right;">${formatCurrencyINR(s.cost_price * s.quantity)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right;">${formatCurrencyINR(s.selling_price * s.quantity)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right; color: #059669; font-weight: bold;">
              ${formatCurrencyINR((s.selling_price - s.cost_price) * s.quantity)}
            </td>
          </tr>
        `).join('')
        : `<tr><td colspan="5" style="padding: 12px; text-align: center; color: #6B7280;">No services added</td></tr>`;

      const expensesHtml = expenses.length > 0
        ? expenses.map(x => `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; font-weight: bold;">${x.expense_name}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: center;">
              <span style="background: #FEF3C7; color: #D97706; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold;">
                ${x.expense_type}
              </span>
            </td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right; color: #DC2626; font-weight: bold;">
              ${formatCurrencyINR(x.expense_amount)}
            </td>
          </tr>
        `).join('')
        : `<tr><td colspan="3" style="padding: 12px; text-align: center; color: #6B7280;">No actual expenses recorded</td></tr>`;

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no" />
          <style>
            body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 24px; color: #222222; margin: 0; }
            .header-bar { background-color: #C62828; color: #FFFFFF; padding: 14px 18px; border-radius: 4px; display: flex; justify-content: space-between; align-items: center; }
            .brand-title { font-size: 18px; font-weight: bold; letter-spacing: 0.5px; }
            .doc-type { font-size: 11px; text-transform: uppercase; font-weight: 600; opacity: 0.9; }
            .info-grid { display: flex; justify-content: space-between; margin-top: 18px; padding-bottom: 14px; border-bottom: 2px solid #E5E7EB; font-size: 12px; line-height: 1.6; }
            .section-title { font-size: 13px; font-weight: bold; color: #C62828; margin-top: 20px; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 14px; }
            th { background-color: #F8F9FA; padding: 8px; border-bottom: 2px solid #E5E7EB; text-align: left; font-weight: bold; color: #4B5563; }
            .highlight-row { background-color: #FEF2F2; font-weight: bold; color: #991B1B; }
            .profit-row { background-color: ${financials.finalEventProfit >= 0 ? '#F0FDF4' : '#FEF2F2'}; font-weight: bold; color: ${financials.finalEventProfit >= 0 ? '#166534' : '#991B1B'}; }
            .footer-note { margin-top: 28px; text-align: center; font-size: 10px; color: #9CA3AF; border-top: 1px solid #E5E7EB; padding-top: 12px; }
          </style>
        </head>
        <body>
          <div class="header-bar">
            <span class="brand-title">BUTTERCUP EVENTS</span>
            <span class="doc-type">EVENT FINANCIAL STATEMENT</span>
          </div>

          <div class="info-grid">
            <div>
              <strong>Event:</strong> ${selectedEvent.name}<br/>
              <strong>Date:</strong> ${selectedEvent.event_start_date || selectedEvent.event_date}<br/>
              <strong>Location:</strong> ${selectedEvent.location}<br/>
              <strong>Status:</strong> ${selectedEvent.status}
            </div>
            <div style="text-align: right;">
              <strong>Client Name:</strong> ${selectedEvent.customer_name || 'N/A'}<br/>
              <strong>Phone:</strong> ${selectedEvent.customer_phone || 'N/A'}<br/>
              <strong>Generated:</strong> ${new Date().toLocaleDateString('en-IN')}<br/>
              <strong>Agreed Budget:</strong> ${formatCurrencyINR(financials.eventBudget)}
            </div>
          </div>

          <div class="section-title">1. Services & Quotations</div>
          <table>
            <thead>
              <tr>
                <th>Service Name</th>
                <th style="text-align: center;">Qty</th>
                <th style="text-align: right;">Total Cost</th>
                <th style="text-align: right;">Total Selling</th>
                <th style="text-align: right;">Estimated Margin</th>
              </tr>
            </thead>
            <tbody>
              ${servicesHtml}
            </tbody>
          </table>

          <div class="section-title">2. Actual Expenses</div>
          <table>
            <thead>
              <tr>
                <th>Expense Name</th>
                <th style="text-align: center;">Type</th>
                <th style="text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${expensesHtml}
            </tbody>
          </table>

          <div class="section-title">3. Profit & Loss Summary</div>
          <table>
            <tbody>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Agreed Budget (Customer Payment):</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold;">${formatCurrencyINR(financials.eventBudget)}</td>
              </tr>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Estimated Cost for Services:</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold;">${formatCurrencyINR(financials.totalServiceCost)}</td>
              </tr>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Estimated Selling for Services:</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold;">${formatCurrencyINR(financials.totalServiceSelling)}</td>
              </tr>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Estimated Service Margin:</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold; color: #059669;">${formatCurrencyINR(financials.totalServiceMargin)}</td>
              </tr>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Service-Linked Actual Expenses:</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold;">${formatCurrencyINR(financials.totalServiceLinkedExpenses)}</td>
              </tr>
              <tr>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB;">Total Other / Custom Expenses:</td>
                <td style="padding: 7px; border-bottom: 1px solid #E5E7EB; text-align: right; font-weight: bold;">${formatCurrencyINR(financials.totalCustomExpenses)}</td>
              </tr>
              <tr class="highlight-row">
                <td style="padding: 9px;">TOTAL ACTUAL MONEY SPENT:</td>
                <td style="padding: 9px; text-align: right; font-size: 13px;">${formatCurrencyINR(financials.totalActualExpenses)}</td>
              </tr>
              <tr class="profit-row">
                <td style="padding: 9px;">FINAL REALIZED PROFIT:</td>
                <td style="padding: 9px; text-align: right; font-size: 14px;">${formatCurrencyINR(financials.finalEventProfit)}</td>
              </tr>
            </tbody>
          </table>

          <div class="footer-note">
            Buttercup Events Business Management System · Statement Generated on ${new Date().toLocaleString('en-IN')}
          </div>
        </body>
        </html>
      `;

      const { uri: tempUri } = await Print.printToFileAsync({ html });

      // Naming requirement: filename must be the event name _report
      const safeEventName = (selectedEvent.name || 'event')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .replace(/_+/g, '_');
      const filename = `${safeEventName}_report.pdf`;
      const targetUri = `${FileSystem.cacheDirectory}${filename}`;

      await FileSystem.copyAsync({
        from: tempUri,
        to: targetUri
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(targetUri, {
          UTI: '.pdf',
          mimeType: 'application/pdf',
          dialogTitle: `${safeEventName}_report`
        });
      } else {
        Alert.alert('PDF Created', `Report generated: ${filename}`);
      }
    } catch (err: any) {
      Alert.alert('PDF Export Error', err.message || 'Could not export PDF statement.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.searchBar}>
          <Search size={16} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search events, clients..."
            value={searchTerm}
            onChangeText={setSearchTerm}
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <TouchableOpacity style={styles.addButton} onPress={() => setModalVisible(true)}>
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addButtonText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Events List */}
      <FlatList
        data={filteredEvents}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.eventCard}
            onPress={() => setSelectedEventId(item.id)}
          >
            <View style={styles.cardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.eventName}>{item.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={styles.customerText}>{item.customer_name}</Text>
                  {item.customer_phone ? (
                    <TouchableOpacity
                      onPress={() => Linking.openURL(`tel:${item.customer_phone}`)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.customerText, { color: colors.primary, fontWeight: '700' }]}>
                        ({item.customer_phone})
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
              <View style={styles.statusBadge}>
                <Text style={styles.statusText}>{item.status}</Text>
              </View>
            </View>

            <View style={styles.cardFooter}>
              <View style={styles.footerRow}>
                <Calendar size={13} color={colors.primary} />
                <Text style={styles.metaText}>{item.event_date}</Text>
                <MapPin size={13} color={colors.textSecondary} style={{ marginLeft: 8 }} />
                <Text style={styles.metaText}>{item.location}</Text>
              </View>
              <Text style={styles.budgetText}>{formatCurrencyINR(item.budget)}</Text>
            </View>
          </TouchableOpacity>
        )}
      />

      {/* Event Details Sheet */}
      {selectedEvent && financials && (
        <Modal visible={!!selectedEvent} animationType="slide">
          <View style={styles.detailContainer}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailTitle}>{selectedEvent.name}</Text>
                <Text style={styles.detailSubtitle}>
                  {selectedEvent.event_date} · {selectedEvent.location}
                </Text>
                {selectedEvent.customer_name && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>Customer: {selectedEvent.customer_name}</Text>
                    {selectedEvent.customer_phone ? (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`tel:${selectedEvent.customer_phone}`)}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
                          📞 {selectedEvent.customer_phone}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                )}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  style={styles.headerPdfButton}
                  onPress={handleDownloadPdf}
                  disabled={isGeneratingPdf}
                  activeOpacity={0.7}
                >
                  {isGeneratingPdf ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <>
                      <Download size={14} color={colors.primary} />
                      <Text style={styles.headerPdfText}>PDF</Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity onPress={() => setSelectedEventId(null)}>
                  <X size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
            </View>

            {/* 4 Navigation Tabs */}
            <View style={styles.detailTabBar}>
              {[
                { key: 'overview', label: 'Overview', icon: FileText },
                { key: 'services', label: `Services (${services.length})`, icon: Layers },
                { key: 'expenses', label: `Expenses (${expenses.length})`, icon: CreditCard },
                { key: 'reports', label: 'Reports & PDF', icon: Download }
              ].map((tab) => {
                const isActive = detailTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.detailTabItem, isActive && styles.detailTabItemActive]}
                    onPress={() => setDetailTab(tab.key as any)}
                    activeOpacity={0.7}
                  >
                    <tab.icon size={14} color={isActive ? colors.primary : '#64748B'} />
                    <Text style={[styles.detailTabLabel, isActive && styles.detailTabLabelActive]}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* TAB 1: OVERVIEW */}
            {detailTab === 'overview' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
                {/* 4 Financial KPI Cards (2x2 Grid) */}
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiTile}>
                    <Text style={styles.kpiSub}>AGREED BUDGET</Text>
                    <Text style={styles.kpiValue}>{formatCurrencyINR(financials.eventBudget)}</Text>
                  </View>

                  <View style={styles.kpiTile}>
                    <Text style={styles.kpiSub}>EST. SERVICE SELLING</Text>
                    <Text style={styles.kpiValue}>{formatCurrencyINR(financials.totalServiceSelling)}</Text>
                  </View>

                  <View style={styles.kpiTile}>
                    <Text style={styles.kpiSub}>ACTUAL EXPENSES</Text>
                    <Text style={[styles.kpiValue, { color: colors.primary }]}>
                      {formatCurrencyINR(financials.totalActualExpenses)}
                    </Text>
                  </View>

                  <View style={styles.kpiTile}>
                    <Text style={styles.kpiSub}>REALIZED PROFIT</Text>
                    <Text style={[
                      styles.kpiValue,
                      { color: financials.finalEventProfit >= 0 ? colors.success : colors.primary }
                    ]}>
                      {formatCurrencyINR(financials.finalEventProfit)}
                    </Text>
                  </View>
                </View>

                {/* Event Brief & Logistics Card */}
                <View style={styles.detailCard}>
                  <Text style={styles.sectionHeaderTitle}>EVENT BRIEF & LOGISTICS</Text>
                  <Text style={styles.briefText}>
                    {selectedEvent.description || 'No additional notes provided for this event.'}
                  </Text>
                </View>

                {/* Client & Venue Information Card */}
                <View style={styles.detailCard}>
                  <Text style={styles.sectionHeaderTitle}>CLIENT & VENUE INFORMATION</Text>
                  <View style={{ gap: 8, marginTop: 10 }}>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Customer Name:</Text>
                      <Text style={styles.infoVal}>{selectedEvent.customer_name || 'N/A'}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Phone Number:</Text>
                      {selectedEvent.customer_phone ? (
                        <TouchableOpacity onPress={() => Linking.openURL(`tel:${selectedEvent.customer_phone}`)}>
                          <Text style={[styles.infoVal, { color: colors.primary, fontWeight: '700' }]}>
                            📞 {selectedEvent.customer_phone}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <Text style={styles.infoVal}>N/A</Text>
                      )}
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Location / Venue:</Text>
                      <Text style={styles.infoVal}>{selectedEvent.location}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Event Date:</Text>
                      <Text style={styles.infoVal}>{selectedEvent.event_date}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Current Status:</Text>
                      <Text style={[styles.infoVal, { color: selectedEvent.status === 'Completed' ? colors.success : colors.primary, fontWeight: '800' }]}>
                        {selectedEvent.status}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Actions Row */}
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#F3F4F6', flex: 1 }]}
                    onPress={() => toggleStatusMutation.mutate({
                      id: selectedEvent.id,
                      newStatus: selectedEvent.status === 'Completed' ? 'Not Completed' : 'Completed'
                    })}
                  >
                    <Text style={[styles.actionBtnText, { color: colors.textPrimary }]}>
                      Mark as {selectedEvent.status === 'Completed' ? 'Pending' : 'Completed'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#FEF2F2', flex: 1, borderColor: colors.primary, borderWidth: 1 }]}
                    onPress={() => handleDeleteEvent(selectedEvent.id, selectedEvent.name)}
                  >
                    <Trash2 size={14} color={colors.primary} />
                    <Text style={[styles.actionBtnText, { color: colors.primary }]}>Delete Event</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}

            {/* TAB 2: SERVICES */}
            {detailTab === 'services' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
                {/* Services KPI Summary Bar */}
                <View style={styles.serviceSummaryStrip}>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Total Est. Cost</Text>
                    <Text style={styles.stripVal}>{formatCurrencyINR(servicesSummary.totalServiceCost)}</Text>
                  </View>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Total Est. Selling</Text>
                    <Text style={styles.stripVal}>{formatCurrencyINR(servicesSummary.totalServiceSelling)}</Text>
                  </View>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Est. Margin</Text>
                    <Text style={[styles.stripVal, { color: colors.success }]}>
                      {formatCurrencyINR(servicesSummary.totalServiceMargin)}
                    </Text>
                  </View>
                </View>

                {/* Header with Add Button */}
                <View style={styles.sectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.sectionTitle}>Services List</Text>
                    <View style={styles.countBadge}>
                      <Text style={styles.countBadgeText}>{services.length}</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.smallAddButton}
                    onPress={() => setServiceModalVisible(true)}
                  >
                    <Plus size={13} color="#FFFFFF" />
                    <Text style={styles.smallAddText}>Add Service</Text>
                  </TouchableOpacity>
                </View>

                {services.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Layers size={24} color={colors.textMuted} />
                    <Text style={styles.emptyCardText}>No services added to this event yet.</Text>
                    <Text style={styles.emptyCardSub}>Tap "+ Add Service" to record itemized quotes.</Text>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {services.map(s => {
                      const totalCost = s.cost_price * s.quantity;
                      const totalSelling = s.selling_price * s.quantity;
                      const margin = totalSelling - totalCost;

                      return (
                        <View key={s.id} style={styles.itemCard}>
                          <View style={styles.itemCardTop}>
                            <View style={[styles.itemIconBox, { backgroundColor: '#FEE2E2' }]}>
                              <Layers size={18} color="#C62828" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <View style={styles.itemTitleRow}>
                                <Text style={styles.itemCardTitle}>{s.service_name}</Text>
                                <View style={styles.qtyBadge}>
                                  <Text style={styles.qtyBadgeText}>Qty: {s.quantity}</Text>
                                </View>
                              </View>
                              <Text style={styles.itemMetaText}>
                                Cost: {formatCurrencyINR(totalCost)} · Selling: {formatCurrencyINR(totalSelling)}
                              </Text>
                            </View>
                            <TouchableOpacity
                              style={styles.deleteIconButton}
                              onPress={() => deleteServiceMutation.mutate(s.id)}
                            >
                              <Trash2 size={15} color={colors.primary} />
                            </TouchableOpacity>
                          </View>

                          <View style={styles.itemCardFooter}>
                            <Text style={styles.marginLabel}>Estimated Margin:</Text>
                            <Text style={[
                              styles.marginValue,
                              { color: margin >= 0 ? colors.success : colors.primary }
                            ]}>
                              {margin >= 0 ? '+' : ''}{formatCurrencyINR(margin)}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </ScrollView>
            )}

            {/* TAB 3: EXPENSES */}
            {detailTab === 'expenses' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
                {/* Expenses KPI Summary Bar */}
                <View style={styles.serviceSummaryStrip}>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Total Spent</Text>
                    <Text style={[styles.stripVal, { color: colors.primary }]}>
                      {formatCurrencyINR(expensesSummary.totalActualExpenses)}
                    </Text>
                  </View>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Service-Linked</Text>
                    <Text style={styles.stripVal}>{formatCurrencyINR(expensesSummary.totalServiceLinkedExpenses)}</Text>
                  </View>
                  <View style={styles.summaryStripCol}>
                    <Text style={styles.stripLabel}>Custom/Other</Text>
                    <Text style={styles.stripVal}>{formatCurrencyINR(expensesSummary.totalCustomExpenses)}</Text>
                  </View>
                </View>

                {/* Header with Add Button */}
                <View style={styles.sectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.sectionTitle}>Actual Expenses List</Text>
                    <View style={styles.countBadge}>
                      <Text style={styles.countBadgeText}>{expenses.length}</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.smallAddButton}
                    onPress={() => setExpenseModalVisible(true)}
                  >
                    <Plus size={13} color="#FFFFFF" />
                    <Text style={styles.smallAddText}>Add Expense</Text>
                  </TouchableOpacity>
                </View>

                {expenses.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <CreditCard size={24} color={colors.textMuted} />
                    <Text style={styles.emptyCardText}>No actual expenses recorded yet.</Text>
                    <Text style={styles.emptyCardSub}>Tap "+ Add Expense" to log operational expenses.</Text>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {expenses.map(x => (
                      <View key={x.id} style={styles.itemCard}>
                        <View style={styles.itemCardTop}>
                          <View style={[styles.itemIconBox, { backgroundColor: '#FEF3C7' }]}>
                            <CreditCard size={18} color="#D97706" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <View style={styles.itemTitleRow}>
                              <Text style={styles.itemCardTitle}>{x.expense_name}</Text>
                              <View style={styles.typeBadge}>
                                <Text style={styles.typeBadgeText}>{x.expense_type}</Text>
                              </View>
                            </View>
                            <Text style={[styles.expenseAmountText, { color: colors.primary }]}>
                              {formatCurrencyINR(x.expense_amount)}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={styles.deleteIconButton}
                            onPress={() => deleteExpenseMutation.mutate(x.id)}
                          >
                            <Trash2 size={15} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            )}

            {/* TAB 4: REPORTS & PDF */}
            {detailTab === 'reports' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
                {/* Financial Statement Breakdown Table Card */}
                <View style={styles.detailCard}>
                  <View style={styles.statementHeader}>
                    <Text style={styles.statementTitle}>PROFIT & LOSS STATEMENT</Text>
                  </View>

                  <View style={styles.statementTable}>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Customer Budget:</Text>
                      <Text style={styles.statementRowVal}>{formatCurrencyINR(financials.eventBudget)}</Text>
                    </View>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Est. Service Cost:</Text>
                      <Text style={styles.statementRowVal}>{formatCurrencyINR(financials.totalServiceCost)}</Text>
                    </View>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Est. Service Selling:</Text>
                      <Text style={styles.statementRowVal}>{formatCurrencyINR(financials.totalServiceSelling)}</Text>
                    </View>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Est. Service Margin:</Text>
                      <Text style={[styles.statementRowVal, { color: colors.success }]}>
                        {formatCurrencyINR(financials.totalServiceMargin)}
                      </Text>
                    </View>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Service Expenses:</Text>
                      <Text style={styles.statementRowVal}>{formatCurrencyINR(financials.totalServiceLinkedExpenses)}</Text>
                    </View>
                    <View style={styles.statementRow}>
                      <Text style={styles.statementRowLabel}>Custom Expenses:</Text>
                      <Text style={styles.statementRowVal}>{formatCurrencyINR(financials.totalCustomExpenses)}</Text>
                    </View>
                    <View style={[styles.statementRow, styles.statementHighlightRed]}>
                      <Text style={styles.statementBoldLabel}>Total Spent:</Text>
                      <Text style={styles.statementBoldValRed}>{formatCurrencyINR(financials.totalActualExpenses)}</Text>
                    </View>
                    <View style={[styles.statementRow, financials.finalEventProfit >= 0 ? styles.statementHighlightGreen : styles.statementHighlightRed]}>
                      <Text style={styles.statementBoldLabel}>Realized Profit:</Text>
                      <Text style={[styles.statementBoldVal, { color: financials.finalEventProfit >= 0 ? colors.success : colors.primary }]}>
                        {formatCurrencyINR(financials.finalEventProfit)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Download PDF Action Button */}
                <TouchableOpacity
                  style={[styles.downloadPdfBtn, isGeneratingPdf && { opacity: 0.7 }]}
                  onPress={handleDownloadPdf}
                  disabled={isGeneratingPdf}
                  activeOpacity={0.8}
                >
                  {isGeneratingPdf ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Download size={18} color="#FFFFFF" />
                      <Text style={styles.downloadPdfBtnText}>Download & Share PDF</Text>
                    </>
                  )}
                </TouchableOpacity>

                {/* PDF Statement Notice Card */}
                <View style={styles.pdfCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={styles.pdfIconCircle}>
                      <Download size={20} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pdfCardTitle}>PDF Statement Ready</Text>
                      <Text style={styles.pdfCardSub}>
                        File: {(selectedEvent.name || 'event').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}_report.pdf
                      </Text>
                    </View>
                  </View>
                </View>
              </ScrollView>
            )}
          </View>
        </Modal>
      )}

      {/* Add Event Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New Event</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <ScrollView>
              <Text style={styles.inputLabel}>Event Name *</Text>
              <TextInput style={styles.input} placeholder="e.g. Deshmukh Wedding" value={name} onChangeText={setName} />

              <Text style={styles.inputLabel}>Customer Name *</Text>
              <TextInput style={styles.input} placeholder="e.g. Ananya" value={customerName} onChangeText={setCustomerName} />

              <Text style={styles.inputLabel}>Customer Phone *</Text>
              <TextInput style={styles.input} placeholder="9871122334" keyboardType="phone-pad" value={customerPhone} onChangeText={setCustomerPhone} />

              <Text style={styles.inputLabel}>Event Start Date (YYYY-MM-DD) *</Text>
              <TextInput style={styles.input} value={eventStartDate} onChangeText={setEventStartDate} />

              <Text style={styles.inputLabel}>Event End Date (YYYY-MM-DD) *</Text>
              <TextInput style={styles.input} value={eventEndDate} onChangeText={setEventEndDate} />

              <Text style={styles.inputLabel}>Location / Venue * (Alphabets only, uppercase)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. MUMBAI"
                autoCapitalize="characters"
                value={location}
                onChangeText={(text) => setLocation(normalizeCity(text))}
              />

              <Text style={styles.inputLabel}>Agreed Budget (₹) *</Text>
              <TextInput style={styles.input} placeholder="150000" keyboardType="numeric" value={budget} onChangeText={setBudget} />

              {/* Completion Toggle */}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: colors.surfaceSubtle,
                  padding: 10,
                  borderRadius: 4,
                  marginTop: 10,
                  borderWidth: 1,
                  borderColor: colors.border
                }}
                onPress={() => setIsCompleted(!isCompleted)}
              >
                <View>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textPrimary }}>
                    {isCompleted ? 'Status: Completed' : 'Status: Not Completed'}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.textSecondary }}>
                    {isCompleted ? 'Event is marked as completed' : 'Tap to mark as completed'}
                  </Text>
                </View>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: isCompleted ? colors.success : colors.border,
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                    {isCompleted ? '✓' : ''}
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity style={styles.saveButton} onPress={handleSaveEvent}>
                <Text style={styles.saveButtonText}>Create Event</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add Service Modal */}
      <Modal visible={serviceModalVisible} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Add Service to Event</Text>
            <TextInput style={styles.input} placeholder="Service Name (e.g. DJ)" value={serviceName} onChangeText={setServiceName} />
            <TextInput style={styles.input} placeholder="Cost Price (₹)" keyboardType="numeric" value={costPrice} onChangeText={setCostPrice} />
            <TextInput style={styles.input} placeholder="Selling Price (₹)" keyboardType="numeric" value={sellingPrice} onChangeText={setSellingPrice} />
            <TextInput style={styles.input} placeholder="Quantity" keyboardType="numeric" value={quantity} onChangeText={setQuantity} />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity style={[styles.saveButton, { flex: 1, backgroundColor: colors.border }]} onPress={() => setServiceModalVisible(false)}>
                <Text style={[styles.saveButtonText, { color: colors.textPrimary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveButton, { flex: 1 }]} onPress={handleAddService}>
                <Text style={styles.saveButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Expense Modal */}
      <Modal visible={expenseModalVisible} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Log Actual Event Expense</Text>
            <TextInput style={styles.input} placeholder="Expense Name (e.g. Artist Fee)" value={expenseName} onChangeText={setExpenseName} />
            <TextInput style={styles.input} placeholder="Actual Amount (₹)" keyboardType="numeric" value={expenseAmount} onChangeText={setExpenseAmount} />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity style={[styles.saveButton, { flex: 1, backgroundColor: colors.border }]} onPress={() => setExpenseModalVisible(false)}>
                <Text style={[styles.saveButtonText, { color: colors.textPrimary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveButton, { flex: 1 }]} onPress={handleAddExpense}>
                <Text style={styles.saveButtonText}>Save Expense</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceSubtle },
  header: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: 'center',
    gap: 8
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
    paddingHorizontal: 8,
    height: 38,
    gap: 6
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.textPrimary },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 4,
    gap: 4
  },
  addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  listContent: { padding: 12, gap: 10 },
  eventCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    padding: 12
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  eventName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  customerText: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  statusBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2
  },
  statusText: { fontSize: 10, color: colors.primary, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle
  },
  footerRow: { flexDirection: 'row', alignItems: 'center' },
  metaText: { fontSize: 11, color: colors.textSecondary, marginLeft: 4 },
  budgetText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  detailContainer: { flex: 1, backgroundColor: colors.surfaceSubtle },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 14,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: 'center'
  },
  detailTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  detailSubtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  detailTabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    justifyContent: 'space-around',
    paddingHorizontal: 4
  },
  detailTabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent'
  },
  detailTabItemActive: {
    borderBottomColor: colors.primary
  },
  detailTabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B'
  },
  detailTabLabelActive: {
    color: colors.primary,
    fontWeight: '800'
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  kpiTile: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    borderRadius: 12,
    padding: 12,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1
  },
  kpiSub: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.3
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 4
  },
  kpiFoot: {
    fontSize: 9,
    color: colors.textMuted,
    marginTop: 2
  },
  sectionHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.5,
    marginBottom: 4
  },
  briefText: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
    marginTop: 4
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2
  },
  infoLabel: {
    fontSize: 12,
    color: colors.textSecondary
  },
  infoVal: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 6,
    gap: 6
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700'
  },
  serviceSummaryStrip: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    justifyContent: 'space-between'
  },
  summaryStripCol: {
    alignItems: 'center',
    flex: 1
  },
  stripLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '600'
  },
  stripVal: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 3
  },
  emptyCardSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2
  },
  statementHeader: {
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle,
    paddingBottom: 8
  },
  statementTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5
  },
  statementSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2
  },
  statementTable: {
    gap: 8
  },
  statementRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle
  },
  statementRowLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1
  },
  statementRowVal: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  statementHighlightRed: {
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 4
  },
  statementHighlightGreen: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 4
  },
  statementBoldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    flex: 1
  },
  statementBoldValRed: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.primary
  },
  statementBoldVal: {
    fontSize: 13,
    fontWeight: '900'
  },
  headerPdfButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2'
  },
  headerPdfText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary
  },
  downloadPdfBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2
  },
  downloadPdfBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800'
  },
  pdfCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 14
  },
  pdfIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center'
  },
  pdfCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  pdfCardSub: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
    marginTop: 2
  },
  detailCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2
  },
  detailCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  detailCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800'
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10
  },
  summaryTile: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 6,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border
  },
  summaryTileLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '600'
  },
  summaryTileValue: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 4
  },
  profitBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 6
  },
  profitBannerLabel: {
    fontSize: 12,
    fontWeight: '700'
  },
  profitBannerValue: {
    fontSize: 14,
    fontWeight: '900'
  },
  sectionBlock: {
    gap: 8
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary
  },
  countBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textSecondary
  },
  smallAddButton: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    gap: 4
  },
  smallAddText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700'
  },
  emptyCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  emptyCardText: {
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic'
  },
  itemCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  itemCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  itemIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center'
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2
  },
  itemCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  qtyBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  qtyBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary
  },
  typeBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  typeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#D97706'
  },
  itemMetaText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  expenseAmountText: {
    fontSize: 13,
    fontWeight: '800'
  },
  deleteIconButton: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#FEF2F2'
  },
  itemCardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle
  },
  marginLabel: {
    fontSize: 10,
    color: colors.textSecondary
  },
  marginValue: {
    fontSize: 11,
    fontWeight: '800'
  },
  deleteEventButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: '#FEF2F2',
    paddingVertical: 12,
    borderRadius: 6,
    gap: 6,
    marginTop: 8
  },
  deleteEventText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 16
  },
  modalContent: {
    backgroundColor: colors.background,
    borderRadius: 4,
    padding: 16,
    maxHeight: '90%'
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 8
  },
  modalTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginBottom: 8 },
  inputLabel: { fontSize: 11, fontWeight: '600', color: colors.textPrimary, marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    height: 38,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 6
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: 4,
    alignItems: 'center',
    marginTop: 16
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  errorBox: {
    backgroundColor: colors.primaryLight,
    padding: 8,
    borderRadius: 4,
    marginBottom: 8
  },
  errorText: { color: colors.primary, fontSize: 11 }
});
