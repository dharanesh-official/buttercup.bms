import React, { useState, useEffect } from 'react';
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
  ActivityIndicator,
  Dimensions
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { MobilePhoneContactsField } from '../components/MobilePhoneContactsField';
import {
  EventRecord,
  EventPaymentStatus,
  EventSchema,
  EventType,
  EventService,
  EventExpense,
  EventFeedbackEntry,
  EventFeedbackEntrySchema,
  EventTodoList,
  EventTodoItem,
  EventTodoStatus,
  EventTodoListSchema,
  EventTodoItemSchema,
  PAYMENT_CHECK_MESSAGES,
  parseEventTodoLists,
  hasPhoneDigits,
  toSafeTelUri,
  EVENT_FEEDBACK_FALLBACK_PREFIX,
  parseEventFeedbackList,
  serializeEventFeedbackList,
  formatEventFeedbackText,
  Venue,
  ContactEntry,
  getContactList,
  isMissingColumnError,
  normalizeCity,
  mergeCityNames,
  formatCurrencyINR,
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials
} from '@buttercup/shared';
import {
  Plus,
  Trash2,
  Edit2,
  Search,
  X,
  Calendar,
  MapPin,
  Layers,
  CreditCard,
  FileText,
  Download,
  MessageSquare,
  Briefcase,
  Ticket,
  CheckCircle2,
  CheckSquare,
  Square,
  ListTodo,
  Save,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ArrowLeft,
  Check
} from 'lucide-react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';
import {
  readMobilePaymentStatusMap,
  saveMobileFallbackPaymentStatus,
  resolveMobileEventPaymentStatus
} from '../lib/eventPaymentStatus';
import {
  PaymentVerificationModal,
  PaymentVerificationModalState
} from '../components/PaymentVerificationModal';
import { DatePickerField } from '../components/DatePickerField';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import { saveMobileCityName, useMobileSavedCities } from '../lib/cities';

const { width: EVENT_SCREEN_WIDTH } = Dimensions.get('window');
const MODULE_CARD_GAP = 12;
const MODULE_CARD_WIDTH = (EVENT_SCREEN_WIDTH - 28 - MODULE_CARD_GAP) / 2;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TODO_FALLBACK_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_event_todos_fallback.json`
  : null;

async function readFallbackTodosMap(): Promise<Record<string, EventTodoList[]>> {
  if (!TODO_FALLBACK_FILE) return {};
  try {
    const info = await FileSystem.getInfoAsync(TODO_FALLBACK_FILE);
    if (!info.exists) return {};
    const raw = await FileSystem.readAsStringAsync(TODO_FALLBACK_FILE);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveFallbackEventTodos(eventId: string, lists: EventTodoList[]): Promise<void> {
  if (!TODO_FALLBACK_FILE) return;
  try {
    const map = await readFallbackTodosMap();
    map[eventId] = lists;
    await FileSystem.writeAsStringAsync(TODO_FALLBACK_FILE, JSON.stringify(map));
  } catch {
    // ignore fallback storage error
  }
}

interface EventsScreenProps {
  prefilledCreateDate?: string | null;
  onConsumePrefilledDate?: () => void;
}

export const EventsScreen: React.FC<EventsScreenProps> = ({
  prefilledCreateDate,
  onConsumePrefilledDate
}) => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'services' | 'expenses' | 'feedback' | 'reports'>('overview');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Fetch Events live from Supabase
  const [fallbackTodosMap, setFallbackTodosMap] = useState<Record<string, EventTodoList[]>>({});
  const [fallbackPaymentMap, setFallbackPaymentMap] = useState<Record<string, EventPaymentStatus>>({});

  useEffect(() => {
    readFallbackTodosMap().then(setFallbackTodosMap).catch(() => {});
    readMobilePaymentStatusMap().then(setFallbackPaymentMap).catch(() => {});
  }, []);

  const { data: events = [] } = useQuery({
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

  // Fetch Venues for Ticketed Event venue quick-picks
  const { data: venues = [] } = useQuery({
    queryKey: ['mobile-venues'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getVenues();
      const { data, error } = await supabase
        .from('venues')
        .select('*')
        .order('name', { ascending: true });
      if (error) return [];
      return (data || []) as Venue[];
    }
  });

  const { data: savedCities = [] } = useMobileSavedCities();
  const citySuggestionsList = mergeCityNames(
    savedCities,
    events.map(e => e.city || (e.event_type !== 'TICKETED' ? (e.location?.includes(',') ? e.location.split(',').pop() : e.location) : '')),
    venues.map(v => v.city)
  );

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
      return (data || []) as EventService[];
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
      return (data || []) as EventExpense[];
    },
    enabled: !!selectedEventId
  });

  // Multi Self-Feedback state synced when opening/switching an event
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(null);
  const [feedbackTitle, setFeedbackTitle] = useState('');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSavedBanner, setFeedbackSavedBanner] = useState<string | null>(null);

  const feedbackEntries = parseEventFeedbackList(selectedEvent);

  // Event To-Do Lists state
  const [newTodoListTitle, setNewTodoListTitle] = useState('');
  const [taskInputByListId, setTaskInputByListId] = useState<Record<string, string>>({});
  const [todoError, setTodoError] = useState<string | null>(null);
  const [todoSavedBanner, setTodoSavedBanner] = useState<string | null>(null);

  const todoLists: EventTodoList[] = selectedEvent
    ? selectedEvent.todo_lists !== undefined
      ? parseEventTodoLists(selectedEvent)
      : fallbackTodosMap[selectedEvent.id] || []
    : [];

  useEffect(() => {
    setEditingFeedbackId(null);
    setFeedbackTitle('');
    setFeedbackNote('');
    setFeedbackError(null);
    setFeedbackSavedBanner(null);
    setNewTodoListTitle('');
    setTaskInputByListId({});
    setTodoError(null);
    setTodoSavedBanner(null);
  }, [selectedEventId]);

  const persistTodoListsMutation = useMutation({
    mutationFn: async ({ nextLists, successLabel }: { nextLists: EventTodoList[]; successLabel: string }) => {
      if (!selectedEvent) throw new Error('No event selected');

      if (!isLiveSupabase) {
        mobileStore.saveEvent({ id: selectedEvent.id, todo_lists: nextLists });
        return { successLabel, nextLists, eventId: selectedEvent.id };
      }

      const { data, error } = await supabase
        .from('events')
        .update({ todo_lists: nextLists, updated_at: new Date().toISOString() } as any)
        .eq('id', selectedEvent.id)
        .select('id')
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          await saveFallbackEventTodos(selectedEvent.id, nextLists);
          mobileStore.saveEvent({ id: selectedEvent.id, todo_lists: nextLists });
        } else {
          throw error;
        }
      } else {
        await saveFallbackEventTodos(selectedEvent.id, nextLists);
        if (!data) {
          throw new Error('Could not update event record. Please refresh and verify permissions.');
        }
      }

      return { successLabel, nextLists, eventId: selectedEvent.id };
    },
    onSuccess: ({ successLabel, nextLists, eventId }) => {
      setFallbackTodosMap((prev) => ({ ...prev, [eventId]: nextLists }));
      queryClient.invalidateQueries({ queryKey: ['mobile-events'] });
      setTodoError(null);
      setTodoSavedBanner(successLabel);
      setTimeout(() => setTodoSavedBanner(null), 2200);
    },
    onError: (err: any) => {
      const msg = err?.errors?.[0]?.message || err?.message || 'Failed to update to-do list';
      setTodoError(msg);
      Alert.alert('Error', msg);
    }
  });

  const handleCreateTodoList = () => {
    setTodoError(null);
    const parsed = EventTodoListSchema.safeParse({ title: newTodoListTitle.trim() });
    if (!parsed.success) {
      setTodoError(parsed.error.errors[0]?.message || 'Enter a To-Do list title');
      return;
    }
    const now = new Date().toISOString();
    const newList: EventTodoList = {
      id: 'tdl_' + Date.now(),
      title: parsed.data.title,
      items: [],
      created_at: now,
      updated_at: now
    };
    setNewTodoListTitle('');
    persistTodoListsMutation.mutate({
      nextLists: [...todoLists, newList],
      successLabel: 'To-Do list created'
    });
  };

  const handleDeleteTodoList = (listId: string) => {
    setTodoError(null);
    const nextLists = todoLists.filter((l) => l.id !== listId);
    persistTodoListsMutation.mutate({
      nextLists,
      successLabel: 'To-Do list deleted'
    });
  };

  const handleAddTodoTask = (listId: string) => {
    setTodoError(null);
    const rawDesc = (taskInputByListId[listId] || '').trim();
    const parsed = EventTodoItemSchema.safeParse({ description: rawDesc, status: 'Pending' });
    if (!parsed.success) {
      setTodoError(parsed.error.errors[0]?.message || 'Enter a task description');
      return;
    }
    const now = new Date().toISOString();
    const newItem: EventTodoItem = {
      id: 'tdi_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      description: parsed.data.description,
      status: 'Pending',
      created_at: now,
      updated_at: now
    };
    const nextLists = todoLists.map((list) =>
      list.id === listId
        ? { ...list, items: [...list.items, newItem], updated_at: now }
        : list
    );
    setTaskInputByListId((prev) => ({ ...prev, [listId]: '' }));
    persistTodoListsMutation.mutate({
      nextLists,
      successLabel: 'Task added (Pending)'
    });
  };

  const handleToggleTodoItem = (listId: string, itemId: string) => {
    setTodoError(null);
    const now = new Date().toISOString();
    let newStatusLabel: EventTodoStatus = 'Completed';
    const nextLists: EventTodoList[] = todoLists.map((list) => {
      if (list.id !== listId) return list;
      return {
        ...list,
        updated_at: now,
        items: list.items.map((item) => {
          if (item.id !== itemId) return item;
          const nextStatus: EventTodoStatus = item.status === 'Completed' ? 'Pending' : 'Completed';
          newStatusLabel = nextStatus;
          return { ...item, status: nextStatus, updated_at: now };
        })
      };
    });
    persistTodoListsMutation.mutate({
      nextLists,
      successLabel: `Marked ${newStatusLabel}`
    });
  };

  const handleDeleteTodoItem = (listId: string, itemId: string) => {
    setTodoError(null);
    const now = new Date().toISOString();
    const nextLists = todoLists.map((list) =>
      list.id === listId
        ? { ...list, updated_at: now, items: list.items.filter((it) => it.id !== itemId) }
        : list
    );
    persistTodoListsMutation.mutate({
      nextLists,
      successLabel: 'Task removed'
    });
  };

  // Add / Edit Event Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [eventType, setEventType] = useState<EventType>('CORPORATE');
  const [name, setName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContacts, setCustomerContacts] = useState<ContactEntry[]>([{ name: 'Primary', phone: '' }]);
  const [eventStartDate, setEventStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [eventEndDate, setEventEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [venueNameInput, setVenueNameInput] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [budget, setBudget] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<EventPaymentStatus>('Pending');
  const [showModalPaymentDropdown, setShowModalPaymentDropdown] = useState(false);
  const [showDetailPaymentDropdown, setShowDetailPaymentDropdown] = useState(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [verificationState, setVerificationState] = useState<PaymentVerificationModalState | null>(null);

  // Add / Edit Service Modal State (No Qty field)
  const [serviceModalVisible, setServiceModalVisible] = useState(false);
  const [editingService, setEditingService] = useState<EventService | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [serviceError, setServiceError] = useState<string | null>(null);

  // Add / Edit Expense Modal State (Select Service vs Custom)
  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [editingExpense, setEditingExpense] = useState<EventExpense | null>(null);
  const [expenseOption, setExpenseOption] = useState<'SERVICE_LINKED' | 'CUSTOM'>('SERVICE_LINKED');
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [expenseName, setExpenseName] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [showServiceDropdown, setShowServiceDropdown] = useState(false);

  // Open Create Event Modal
  const openAddEventModalForDate = (targetDate?: string) => {
    const effectiveDate = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
      ? targetDate
      : new Date().toISOString().split('T')[0];
    setEditingEvent(null);
    setEventType('CORPORATE');
    setName('');
    setCustomerName('');
    setCustomerContacts([{ name: 'Primary', phone: '' }]);
    setEventStartDate(effectiveDate);
    setEventEndDate(effectiveDate);
    setVenueNameInput('');
    setArea('');
    setCity('');
    setBudget('');
    setPaymentStatus('Pending');
    setShowModalPaymentDropdown(false);
    setIsCompleted(false);
    setFormError(null);
    setModalVisible(true);
  };

  const openAddEventModal = () => openAddEventModalForDate();

  useEffect(() => {
    if (prefilledCreateDate && /^\d{4}-\d{2}-\d{2}$/.test(prefilledCreateDate)) {
      setSelectedEventId(null);
      openAddEventModalForDate(prefilledCreateDate);
      onConsumePrefilledDate?.();
    }
  }, [prefilledCreateDate]);

  // Open Edit Event Modal (enables editing all area/city/venue, contacts, dates, type, etc.)
  const openEditEventModal = (ev: EventRecord) => {
    const evType = ev.event_type || 'CORPORATE';
    setEditingEvent(ev);
    setEventType(evType);
    setName(ev.name);
    setCustomerName(ev.customer_name || '');
    const existingContacts = getContactList(ev.customer_contacts, 'Primary', ev.customer_phone);
    setCustomerContacts(existingContacts.length > 0 ? existingContacts : [{ name: 'Primary', phone: '' }]);
    setEventStartDate(ev.event_start_date || ev.event_date);
    setEventEndDate(ev.event_end_date || ev.event_start_date || ev.event_date);
    setVenueNameInput(evType === 'TICKETED' ? (ev.location || '') : '');
    setArea(ev.area || '');
    setCity(normalizeCity(ev.city || (evType !== 'TICKETED' ? (ev.location || '') : '')));
    setBudget(ev.budget ? String(ev.budget) : '');
    setPaymentStatus(resolveMobileEventPaymentStatus(ev, fallbackPaymentMap));
    setShowModalPaymentDropdown(false);
    setIsCompleted(ev.status === 'Completed');
    setFormError(null);
    setModalVisible(true);
  };

  // Open Add Service Modal
  const openAddServiceModal = () => {
    setEditingService(null);
    setServiceName('');
    setCostPrice('');
    setSellingPrice('');
    setServiceError(null);
    setServiceModalVisible(true);
  };

  // Open Edit Service Modal
  const openEditServiceModal = (svc: EventService) => {
    setEditingService(svc);
    setServiceName(svc.service_name);
    setCostPrice(String(svc.cost_price));
    setSellingPrice(String(svc.selling_price));
    setServiceError(null);
    setServiceModalVisible(true);
  };

  // Open Add Expense Modal
  const openAddExpenseModal = () => {
    setEditingExpense(null);
    const hasServices = services.length > 0;
    setExpenseOption(hasServices ? 'SERVICE_LINKED' : 'CUSTOM');
    if (hasServices) {
      const first = services[0];
      setSelectedServiceId(first.id);
      setExpenseName(first.service_name);
      setExpenseAmount(String(first.cost_price));
    } else {
      setSelectedServiceId(null);
      setExpenseName('');
      setExpenseAmount('');
    }
    setExpenseDate(new Date().toISOString().split('T')[0]);
    setExpenseError(null);
    setShowServiceDropdown(false);
    setExpenseModalVisible(true);
  };

  // Open Edit Expense Modal
  const openEditExpenseModal = (exp: EventExpense) => {
    setEditingExpense(exp);
    setExpenseOption(exp.expense_type);
    setSelectedServiceId(exp.service_id || null);
    setExpenseName(exp.expense_name);
    setExpenseAmount(String(exp.expense_amount));
    setExpenseDate(exp.expense_date || new Date().toISOString().split('T')[0]);
    setExpenseError(null);
    setShowServiceDropdown(false);
    setExpenseModalVisible(true);
  };

  const handleSelectExpenseService = (svc: EventService) => {
    setSelectedServiceId(svc.id);
    setExpenseName(svc.service_name);
    setExpenseAmount(String(svc.cost_price));
    setShowServiceDropdown(false);
  };

  const saveEventMutation = useMutation({
    mutationFn: async (validated: any) => {
      await saveMobileCityName(validated.city);
      if (!isLiveSupabase) {
        mobileStore.saveEvent({
          id: editingEvent?.id,
          ...validated
        });
        return { eventId: editingEvent?.id, paymentStatus: validated.payment_status as EventPaymentStatus };
      }
      if (editingEvent?.id) {
        await saveMobileFallbackPaymentStatus(editingEvent.id, validated.payment_status);
        const { error } = await supabase
          .from('events')
          .update({ ...validated, updated_at: new Date().toISOString() })
          .eq('id', editingEvent.id);
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.customer_contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to store multiple customer phone numbers.');
            }
            const { event_type: _et, self_feedback: _sf, area: _ar, city: _ct, customer_contacts: _cc, payment_status: _ps, ...legacyPayload } = validated;
            const retry = await supabase
              .from('events')
              .update({ ...legacyPayload, updated_at: new Date().toISOString() })
              .eq('id', editingEvent.id);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
        return { eventId: editingEvent.id, paymentStatus: validated.payment_status as EventPaymentStatus };
      } else {
        const { data, error } = await supabase.from('events').insert([validated]).select('id').single();
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.customer_contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to store multiple customer phone numbers.');
            }
            const { event_type: _et, self_feedback: _sf, area: _ar, city: _ct, customer_contacts: _cc, payment_status: _ps, ...legacyPayload } = validated;
            const retry = await supabase.from('events').insert([legacyPayload]).select('id').single();
            if (retry.error) throw retry.error;
            if (retry.data?.id) {
              await saveMobileFallbackPaymentStatus(retry.data.id, validated.payment_status);
            }
            return { eventId: retry.data?.id, paymentStatus: validated.payment_status as EventPaymentStatus };
          } else {
            throw error;
          }
        }
        if (data?.id) {
          await saveMobileFallbackPaymentStatus(data.id, validated.payment_status);
        }
        return { eventId: data?.id, paymentStatus: validated.payment_status as EventPaymentStatus };
      }
    },
    onSuccess: (res) => {
      if (res?.eventId && res.paymentStatus) {
        setFallbackPaymentMap((prev) => ({ ...prev, [res.eventId]: res.paymentStatus }));
      }
      queryClient.invalidateQueries();
      setModalVisible(false);
      setEditingEvent(null);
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

  const saveServiceMutation = useMutation({
    mutationFn: async (svc: any) => {
      if (!isLiveSupabase) {
        mobileStore.saveService({
          id: editingService?.id,
          ...svc
        });
        return;
      }
      if (editingService?.id) {
        const { error } = await supabase
          .from('event_services')
          .update({
            service_name: svc.service_name,
            cost_price: svc.cost_price,
            selling_price: svc.selling_price,
            updated_at: new Date().toISOString()
          })
          .eq('id', editingService.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('event_services').insert([svc]);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setEditingService(null);
      setServiceName('');
      setCostPrice('');
      setSellingPrice('');
      setServiceError(null);
      setServiceModalVisible(false);
    },
    onError: (err: any) => {
      setServiceError(err.message || 'Failed to save service');
    }
  });

  const saveExpenseMutation = useMutation({
    mutationFn: async (exp: any) => {
      if (!isLiveSupabase) {
        mobileStore.saveExpense({
          id: editingExpense?.id,
          ...exp
        });
        return;
      }
      if (editingExpense?.id) {
        const { error } = await supabase
          .from('event_expenses')
          .update({
            expense_name: exp.expense_name,
            expense_amount: exp.expense_amount,
            expense_date: exp.expense_date,
            expense_type: exp.expense_type,
            service_id: exp.service_id,
            is_edited: true,
            updated_at: new Date().toISOString()
          })
          .eq('id', editingExpense.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('event_expenses').insert([exp]);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setEditingExpense(null);
      setExpenseName('');
      setExpenseAmount('');
      setSelectedServiceId(null);
      setExpenseError(null);
      setExpenseModalVisible(false);
    },
    onError: (err: any) => {
      setExpenseError(err.message || 'Failed to save expense');
    }
  });

  const persistFeedbackListMutation = useMutation({
    mutationFn: async ({ nextList, successLabel }: { nextList: EventFeedbackEntry[]; successLabel: string }) => {
      if (!selectedEvent) throw new Error('No event selected');
      const serialized = serializeEventFeedbackList(nextList);
      if (!isLiveSupabase) {
        mobileStore.saveEvent({ id: selectedEvent.id, self_feedback: serialized });
        return successLabel;
      }

      const { data, error } = await supabase
        .from('events')
        .update({ self_feedback: serialized, updated_at: new Date().toISOString() })
        .eq('id', selectedEvent.id)
        .select('id')
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          const fallbackVal = serialized ? `${EVENT_FEEDBACK_FALLBACK_PREFIX}${serialized}` : null;
          const retry = await supabase
            .from('events')
            .update({ description: fallbackVal, updated_at: new Date().toISOString() })
            .eq('id', selectedEvent.id)
            .select('id')
            .maybeSingle();
          if (retry.error) throw retry.error;
          if (!retry.data) {
            throw new Error('Could not update event record. Please refresh and verify permissions.');
          }
        } else {
          throw error;
        }
      } else if (!data) {
        throw new Error('Could not update event record. Please refresh and verify permissions.');
      }

      return successLabel;
    },
    onSuccess: (successLabel) => {
      queryClient.invalidateQueries();
      setEditingFeedbackId(null);
      setFeedbackTitle('');
      setFeedbackNote('');
      setFeedbackError(null);
      setFeedbackSavedBanner(successLabel);
      setTimeout(() => setFeedbackSavedBanner(null), 2500);
    },
    onError: (err: any) => {
      const msg = err?.errors?.[0]?.message || err?.message || 'Failed to save self-feedback';
      setFeedbackError(msg);
      Alert.alert('Error', msg);
    }
  });

  const handleSaveFeedbackEntry = () => {
    setFeedbackError(null);
    try {
      const validated = EventFeedbackEntrySchema.parse({
        title: feedbackTitle,
        note: feedbackNote
      });
      const now = new Date().toISOString();
      let nextList: EventFeedbackEntry[];
      let successLabel: string;

      if (editingFeedbackId) {
        nextList = feedbackEntries.map((item) =>
          item.id === editingFeedbackId
            ? { ...item, title: validated.title, note: validated.note, updated_at: now }
            : item
        );
        successLabel = 'Feedback updated';
      } else {
        const newEntry: EventFeedbackEntry = {
          id: 'fb_' + Date.now(),
          title: validated.title,
          note: validated.note,
          created_at: now,
          updated_at: now
        };
        nextList = [...feedbackEntries, newEntry];
        successLabel = 'Feedback added';
      }

      persistFeedbackListMutation.mutate({ nextList, successLabel });
    } catch (err: any) {
      setFeedbackError(err?.errors?.[0]?.message || err?.message || 'Please enter feedback details');
    }
  };

  const handleEditFeedbackItem = (item: EventFeedbackEntry) => {
    setEditingFeedbackId(item.id);
    setFeedbackTitle(item.title || '');
    setFeedbackNote(item.note);
    setFeedbackError(null);
  };

  const handleDeleteFeedbackItem = (feedbackId: string) => {
    Alert.alert('Delete Feedback', 'Remove this feedback entry?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const nextList = feedbackEntries.filter((item) => item.id !== feedbackId);
          if (editingFeedbackId === feedbackId) {
            setEditingFeedbackId(null);
            setFeedbackTitle('');
            setFeedbackNote('');
          }
          persistFeedbackListMutation.mutate({ nextList, successLabel: 'Feedback deleted' });
        }
      }
    ]);
  };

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

  const updatePaymentStatusMutation = useMutation({
    mutationFn: async ({ ev, nextPaymentStatus }: { ev: EventRecord; nextPaymentStatus: EventPaymentStatus }) => {
      await saveMobileFallbackPaymentStatus(ev.id, nextPaymentStatus);
      const nextEventStatus =
        nextPaymentStatus === 'Pending' && ev.status === 'Completed'
          ? 'Not Completed'
          : ev.status;

      if (!isLiveSupabase) {
        mobileStore.saveEvent({
          id: ev.id,
          payment_status: nextPaymentStatus,
          status: nextEventStatus
        });
        return { eventId: ev.id, nextPaymentStatus };
      }

      const { error } = await supabase
        .from('events')
        .update({ payment_status: nextPaymentStatus, status: nextEventStatus } as any)
        .eq('id', ev.id);

      if (error) {
        if (isMissingColumnError(error)) {
          if (nextEventStatus !== ev.status) {
            const retry = await supabase.from('events').update({ status: nextEventStatus }).eq('id', ev.id);
            if (retry.error) throw retry.error;
          }
        } else {
          throw error;
        }
      }
      return { eventId: ev.id, nextPaymentStatus };
    },
    onSuccess: ({ eventId, nextPaymentStatus }) => {
      setFallbackPaymentMap((prev) => ({ ...prev, [eventId]: nextPaymentStatus }));
      setShowDetailPaymentDropdown(false);
      queryClient.invalidateQueries();
    }
  });

  const handleMarkAsComplete = async (ev: EventRecord) => {
    setVerificationState({
      phase: 'checking',
      eventName: ev.name,
      message: PAYMENT_CHECK_MESSAGES.checking
    });

    try {
      const checkPaymentPromise = (async (): Promise<EventPaymentStatus> => {
        if (!isLiveSupabase) {
          const latest = mobileStore.getEvents().find((item) => item.id === ev.id) || ev;
          return resolveMobileEventPaymentStatus(latest, fallbackPaymentMap);
        }
        const { data, error } = await supabase
          .from('events')
          .select('*')
          .eq('id', ev.id)
          .maybeSingle();
        if (error || !data) {
          return resolveMobileEventPaymentStatus(ev, fallbackPaymentMap);
        }
        return resolveMobileEventPaymentStatus(data as EventRecord, fallbackPaymentMap);
      })();

      const [resolvedPayment] = await Promise.all([
        checkPaymentPromise,
        new Promise((resolve) => setTimeout(resolve, 650))
      ]);

      if (resolvedPayment !== 'Completed') {
        setVerificationState({
          phase: 'error',
          eventName: ev.name,
          message: PAYMENT_CHECK_MESSAGES.pendingError
        });
        return;
      }

      if (!isLiveSupabase) {
        mobileStore.saveEvent({ id: ev.id, status: 'Completed', payment_status: 'Completed' });
      } else {
        const { error } = await supabase
          .from('events')
          .update({ status: 'Completed' })
          .eq('id', ev.id);
        if (error) throw error;
      }

      queryClient.invalidateQueries();
      setVerificationState({
        phase: 'success',
        eventName: ev.name,
        message: PAYMENT_CHECK_MESSAGES.success
      });
    } catch (err: any) {
      setVerificationState({
        phase: 'error',
        eventName: ev.name,
        message: err?.message || 'Failed to verify payment status.'
      });
    }
  };

  const handleSaveEvent = () => {
    try {
      const effectiveEndDate = eventType === 'TICKETED' ? eventStartDate : eventEndDate;
      const cleanedContacts = customerContacts
        .map(c => ({ name: c.name.trim() || 'Primary', phone: c.phone.trim() }))
        .filter(c => hasPhoneDigits(c.phone));

      const validated = EventSchema.parse({
        event_type: eventType,
        name,
        customer_name: eventType === 'CORPORATE' ? customerName : '',
        customer_phone: eventType === 'CORPORATE' ? (cleanedContacts[0]?.phone || '') : '',
        customer_contacts: eventType === 'CORPORATE' ? cleanedContacts : [],
        event_start_date: eventStartDate,
        event_end_date: effectiveEndDate,
        event_date: eventStartDate,
        area: area.trim(),
        city: city.trim(),
        location: eventType === 'TICKETED' ? venueNameInput.trim() : '',
        budget: budget.trim() === '' ? 0 : Number(budget),
        payment_status: paymentStatus,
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

  const handleSaveService = () => {
    if (!selectedEvent) return;
    if (!serviceName.trim() || costPrice === '' || sellingPrice === '') {
      setServiceError('Please enter service name, cost price, and selling price.');
      return;
    }
    saveServiceMutation.mutate({
      event_id: selectedEvent.id,
      service_name: serviceName.trim(),
      cost_price: Number(costPrice),
      selling_price: Number(sellingPrice),
      quantity: 1
    });
  };

  const handleSaveExpense = () => {
    if (!selectedEvent) return;
    if (!expenseName.trim() || expenseAmount === '') {
      setExpenseError('Please enter expense name and actual amount.');
      return;
    }
    if (expenseOption === 'SERVICE_LINKED' && !selectedServiceId) {
      setExpenseError('Please select a service or switch to Custom Expense.');
      return;
    }
    saveExpenseMutation.mutate({
      event_id: selectedEvent.id,
      expense_name: expenseName.trim(),
      expense_amount: Number(expenseAmount),
      expense_date: expenseDate || new Date().toISOString().split('T')[0],
      expense_type: expenseOption,
      service_id: expenseOption === 'SERVICE_LINKED' ? selectedServiceId : null
    });
  };

  // Detailed Event Calculations
  const servicesSummary = calculateServicesSummary(services);
  const expensesSummary = calculateExpensesSummary(expenses);
  const financials = selectedEvent
    ? calculateEventFinancials(selectedEvent.budget, services, expenses)
    : null;

  const filteredEvents = events.filter(e => {
    const q = searchTerm.toLowerCase();
    const contacts = getContactList(e.customer_contacts, 'Primary', e.customer_phone);
    return (
      e.name.toLowerCase().includes(q) ||
      (e.customer_name || '').toLowerCase().includes(q) ||
      contacts.some(c => c.name.toLowerCase().includes(q) || c.phone.includes(searchTerm)) ||
      (e.area || '').toLowerCase().includes(q) ||
      (e.city || '').toLowerCase().includes(q) ||
      (e.location || '').toLowerCase().includes(q)
    );
  });

  const handleDownloadPdf = async () => {
    if (!selectedEvent || !financials) return;
    try {
      setIsGeneratingPdf(true);

      const servicesHtml = services.length > 0
        ? services.map(s => {
          const margin = (s.selling_price - s.cost_price) * (s.quantity || 1);
          return `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; font-weight: bold;">${escapeHtml(s.service_name)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right;">${formatCurrencyINR(s.cost_price * (s.quantity || 1))}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right;">${formatCurrencyINR(s.selling_price * (s.quantity || 1))}</td>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; text-align: right; color: #059669; font-weight: bold;">
              ${formatCurrencyINR(margin)}
            </td>
          </tr>
        `;
        }).join('')
        : `<tr><td colspan="4" style="padding: 12px; text-align: center; color: #6B7280;">No services added</td></tr>`;

      const expensesHtml = expenses.length > 0
        ? expenses.map(x => `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #E5E7EB; font-weight: bold;">${escapeHtml(x.expense_name)}</td>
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

      const savedFeedback = formatEventFeedbackText(selectedEvent);
      const customerContactsList = getContactList(
        selectedEvent.customer_contacts,
        'Primary',
        selectedEvent.customer_phone
      );
      const customerPhonesHtml = customerContactsList.length > 0
        ? `<strong>Phones:</strong> ${customerContactsList.map(c => `${escapeHtml(c.name)}: ${escapeHtml(c.phone)}`).join(', ')}<br/>`
        : '';
      const eventCityDisplay = selectedEvent.city || (selectedEvent.event_type !== 'TICKETED' ? selectedEvent.location : '') || '—';
      const eventAreaDisplay = selectedEvent.area || '';
      const eventDateLabel =
        selectedEvent.event_start_date &&
        selectedEvent.event_end_date &&
        selectedEvent.event_start_date !== selectedEvent.event_end_date
          ? `${selectedEvent.event_start_date} to ${selectedEvent.event_end_date}`
          : selectedEvent.event_start_date || selectedEvent.event_date;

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
            .feedback-box { border: 1px solid #E5E7EB; background-color: #F8FAFC; border-radius: 6px; padding: 12px; font-size: 12px; line-height: 1.55; color: #1F2937; white-space: pre-wrap; }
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
              <strong>Event:</strong> ${escapeHtml(selectedEvent.name)}<br/>
              <strong>Type:</strong> ${selectedEvent.event_type === 'TICKETED' ? 'Ticketed Event' : 'Corporate Event'}<br/>
              <strong>Date:</strong> ${escapeHtml(eventDateLabel)}<br/>
              ${selectedEvent.event_type === 'TICKETED' && selectedEvent.location ? `<strong>Venue:</strong> ${escapeHtml(selectedEvent.location)}<br/>` : ''}
              ${eventAreaDisplay ? `<strong>Area:</strong> ${escapeHtml(eventAreaDisplay)}<br/>` : ''}
              <strong>City:</strong> ${escapeHtml(eventCityDisplay)}
            </div>
            <div style="text-align: right;">
              ${selectedEvent.customer_name ? `<strong>Client Name:</strong> ${escapeHtml(selectedEvent.customer_name)}<br/>` : ''}
              ${customerPhonesHtml}
              <strong>Status:</strong> ${escapeHtml(selectedEvent.status)}<br/>
              <strong>Agreed Budget:</strong> ${formatCurrencyINR(financials.eventBudget)}
            </div>
          </div>

          <div class="section-title">1. Services & Quotations</div>
          <table>
            <thead>
              <tr>
                <th>Service Name</th>
                <th style="text-align: right;">Cost Price</th>
                <th style="text-align: right;">Selling Price</th>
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

          <div class="section-title">4. Self-Feedback</div>
          <div class="feedback-box">${savedFeedback ? escapeHtml(savedFeedback) : 'No self-feedback recorded for this event.'}</div>

          <div class="footer-note">
            Buttercup Events Business Management System · Statement Generated on ${new Date().toLocaleString('en-IN')}
          </div>
        </body>
        </html>
      `;

      const { uri: tempUri } = await Print.printToFileAsync({ html });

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
            placeholder="Search events, clients, venues..."
            value={searchTerm}
            onChangeText={setSearchTerm}
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <TouchableOpacity style={styles.addButton} onPress={openAddEventModal}>
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addButtonText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Events List */}
      <FlatList
        data={filteredEvents}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={[styles.emptyCard, { marginTop: 20 }]}>
            <Calendar size={28} color={colors.textMuted} />
            <Text style={styles.emptyCardText}>No events found</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isTicketed = item.event_type === 'TICKETED';
          return (
            <TouchableOpacity
              style={styles.eventCard}
              onPress={() => {
                setDetailTab('overview');
                setSelectedEventId(item.id);
              }}
              activeOpacity={0.8}
            >
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={styles.eventName}>{item.name}</Text>
                    <View
                      style={[
                        styles.typeBadgeMini,
                        { backgroundColor: isTicketed ? '#F3E8FF' : '#EFF6FF' }
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeBadgeMiniText,
                          { color: isTicketed ? '#7C3AED' : '#2563EB' }
                        ]}
                      >
                        {isTicketed ? 'Ticketed' : 'Corporate'}
                      </Text>
                    </View>
                  </View>

                  {item.customer_name ? (
                    <View style={{ marginTop: 2, gap: 2 }}>
                      <Text style={styles.customerText}>{item.customer_name}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {getContactList(item.customer_contacts, 'Primary', item.customer_phone).map((c, idx) => (
                          <TouchableOpacity
                            key={idx}
                            onPress={() => Linking.openURL(toSafeTelUri(c.phone))}
                            activeOpacity={0.7}
                          >
                            <Text style={[styles.customerText, { color: colors.primary, fontWeight: '700' }]}>
                              {c.name}: {c.phone}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={[
                      styles.statusBadge,
                      item.status === 'Completed' && { backgroundColor: '#ECFDF5' }
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        item.status === 'Completed' && { color: colors.success }
                      ]}
                    >
                      {item.status}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.cardEditBtn}
                    onPress={() => openEditEventModal(item)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Edit2 size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.cardFooter}>
                <View style={[styles.footerRow, { flex: 1 }]}>
                  <Calendar size={13} color={colors.primary} />
                  <Text style={styles.metaText}>{item.event_start_date || item.event_date}</Text>
                  {item.location ? (
                    <>
                      <MapPin size={13} color={colors.textSecondary} style={{ marginLeft: 8 }} />
                      <Text style={[styles.metaText, { flex: 1 }]} numberOfLines={1}>
                        {item.location}
                      </Text>
                    </>
                  ) : null}
                </View>
                <Text style={styles.budgetText}>{formatCurrencyINR(item.budget)}</Text>
              </View>

              {(() => {
                const evPayment = resolveMobileEventPaymentStatus(item, fallbackPaymentMap);
                const isPaymentDone = evPayment === 'Completed';
                return (
                  <View style={styles.cardPaymentRow}>
                    <View
                      style={[
                        styles.paymentPill,
                        { backgroundColor: isPaymentDone ? '#ECFDF5' : '#FEF3C7' }
                      ]}
                    >
                      <Text
                        style={[
                          styles.paymentPillText,
                          { color: isPaymentDone ? '#047857' : '#92400E' }
                        ]}
                      >
                        Payment: {evPayment}
                      </Text>
                    </View>
                    {item.status !== 'Completed' ? (
                      <TouchableOpacity
                        style={styles.cardMarkCompleteBtn}
                        onPress={() => handleMarkAsComplete(item)}
                        activeOpacity={0.8}
                      >
                        <CheckCircle2 size={12} color="#FFFFFF" />
                        <Text style={styles.cardMarkCompleteText}>Mark as Complete</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })()}
            </TouchableOpacity>
          );
        }}
      />

      {/* Event Details Sheet */}
      {selectedEvent && financials && (
        <Modal
          visible={!!selectedEvent}
          animationType="slide"
          onRequestClose={() => {
            if (detailTab !== 'overview') {
              setDetailTab('overview');
            } else {
              setSelectedEventId(null);
            }
          }}
        >
          <View style={styles.detailContainer}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailTitle} numberOfLines={1}>{selectedEvent.name}</Text>
                <Text style={styles.detailSubtitle} numberOfLines={1}>
                  {selectedEvent.event_start_date || selectedEvent.event_date}
                  {selectedEvent.location ? ` · ${selectedEvent.location}` : ''}
                </Text>
                {selectedEvent.customer_name ? (
                  <View style={{ marginTop: 4, gap: 2 }}>
                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                      {selectedEvent.customer_name}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {getContactList(selectedEvent.customer_contacts, 'Primary', selectedEvent.customer_phone).map((c, idx) => (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => Linking.openURL(toSafeTelUri(c.phone))}
                          activeOpacity={0.7}
                        >
                          <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
                            📞 {c.name}: {c.phone}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  style={styles.headerEditButton}
                  onPress={() => openEditEventModal(selectedEvent)}
                  activeOpacity={0.7}
                >
                  <Edit2 size={14} color={colors.textPrimary} />
                </TouchableOpacity>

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

            {/* Module Back Bar when inside a specific module */}
            {detailTab !== 'overview' && (() => {
              const moduleHeaderMeta: Record<
                'services' | 'expenses' | 'feedback' | 'reports',
                { title: string; color: string; bg: string; icon: any }
              > = {
                services: { title: `Services (${services.length})`, color: '#2563EB', bg: '#EFF6FF', icon: Layers },
                expenses: { title: `Expenses (${expenses.length})`, color: '#D97706', bg: '#FFFBEB', icon: CreditCard },
                feedback: { title: `Self-Feedback (${feedbackEntries.length})`, color: '#DB2777', bg: '#FDF2F8', icon: MessageSquare },
                reports: { title: 'Reports & PDF', color: '#059669', bg: '#ECFDF5', icon: Download }
              };
              const activeMeta = moduleHeaderMeta[detailTab];
              const ActiveIcon = activeMeta.icon;
              return (
                <View style={styles.moduleNavBar}>
                  <TouchableOpacity
                    style={styles.moduleBackBtn}
                    onPress={() => setDetailTab('overview')}
                    activeOpacity={0.75}
                  >
                    <ArrowLeft size={15} color="#0F172A" />
                    <Text style={styles.moduleBackText}>Overview</Text>
                  </TouchableOpacity>
                  <View style={[styles.moduleActiveBadge, { backgroundColor: activeMeta.bg }]}>
                    <ActiveIcon size={13} color={activeMeta.color} />
                    <Text style={[styles.moduleActiveBadgeText, { color: activeMeta.color }]}>
                      {activeMeta.title}
                    </Text>
                  </View>
                </View>
              );
            })()}

            {/* DEFAULT OVERVIEW SCREEN: 1st Card = To-Do List, followed by Other Module Cards & Event Details */}
            {detailTab === 'overview' && (
              <ScrollView
                contentContainerStyle={{ padding: 14, gap: 16, paddingBottom: 32 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* 1st Card: Redesigned Event To-Do List Card */}
                {(() => {
                  const totalTasks = todoLists.reduce((acc, l) => acc + l.items.length, 0);
                  const doneTasks = todoLists.reduce(
                    (acc, l) => acc + l.items.filter((i) => i.status === 'Completed').length,
                    0
                  );
                  const allTasksCompleted = totalTasks > 0 && doneTasks === totalTasks;
                  return (
                    <View style={styles.todoCardModern}>
                      <View style={styles.todoHeaderModern}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <View style={[styles.moduleIconCircle, { backgroundColor: '#FEF2F2' }]}>
                            <ListTodo size={20} color="#DC2626" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.todoCardTitle}>To-Do List</Text>
                            <Text style={styles.todoSubtext}>
                              Tap any task to toggle Pending / Completed
                            </Text>
                          </View>
                        </View>
                        <View
                          style={[
                            styles.badgePill,
                            { backgroundColor: allTasksCompleted ? '#ECFDF5' : '#FEF2F2' }
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgePillText,
                              { color: allTasksCompleted ? '#059669' : '#DC2626' }
                            ]}
                          >
                            {doneTasks}/{totalTasks} Done
                          </Text>
                        </View>
                      </View>

                      {todoSavedBanner ? (
                        <View style={styles.todoSavedBanner}>
                          <Text style={styles.todoSavedText}>{todoSavedBanner}</Text>
                        </View>
                      ) : null}

                      {todoError ? (
                        <View style={[styles.errorBox, { marginTop: 10, marginBottom: 0 }]}>
                          <Text style={styles.errorText}>{todoError}</Text>
                        </View>
                      ) : null}

                      <View style={styles.todoCreateRow}>
                        <TextInput
                          style={styles.todoListInputModern}
                          placeholder="New to-do list name (e.g. Stage Setup)..."
                          placeholderTextColor="#94A3B8"
                          value={newTodoListTitle}
                          onChangeText={setNewTodoListTitle}
                        />
                        <TouchableOpacity
                          style={[styles.todoCreateBtnModern, persistTodoListsMutation.isPending && { opacity: 0.6 }]}
                          disabled={persistTodoListsMutation.isPending}
                          onPress={handleCreateTodoList}
                          activeOpacity={0.8}
                        >
                          <Plus size={14} color="#FFFFFF" />
                          <Text style={styles.todoCreateBtnText}>Create</Text>
                        </TouchableOpacity>
                      </View>

                      {todoLists.length === 0 ? (
                        <View style={styles.todoEmptyBoxModern}>
                          <Text style={styles.todoEmptyHintText}>
                            No to-do lists created yet. Create a list above to track tasks.
                          </Text>
                        </View>
                      ) : (
                        <View style={{ gap: 10, marginTop: 12 }}>
                          {todoLists.map((list) => {
                            const doneCount = list.items.filter((i) => i.status === 'Completed').length;
                            const totalCount = list.items.length;
                            const allDone = totalCount > 0 && doneCount === totalCount;
                            return (
                              <View key={list.id} style={styles.todoListBoxModern}>
                                <View style={styles.todoListHeaderModern}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.todoListTitle}>{list.title}</Text>
                                    <Text style={styles.todoListMeta}>
                                      {doneCount} of {totalCount} completed
                                    </Text>
                                  </View>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <View
                                      style={[
                                        styles.todoProgressPill,
                                        { backgroundColor: allDone ? '#DCFCE7' : '#FEF3C7' }
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.todoProgressText,
                                          { color: allDone ? '#15803D' : '#92400E' }
                                        ]}
                                      >
                                        {allDone ? 'Completed' : `${doneCount}/${totalCount}`}
                                      </Text>
                                    </View>
                                    <TouchableOpacity
                                      onPress={() =>
                                        Alert.alert('Delete To-Do List', `Remove "${list.title}"?`, [
                                          { text: 'Cancel', style: 'cancel' },
                                          {
                                            text: 'Delete',
                                            style: 'destructive',
                                            onPress: () => handleDeleteTodoList(list.id)
                                          }
                                        ])
                                      }
                                      style={{ padding: 2 }}
                                    >
                                      <Trash2 size={14} color={colors.textMuted} />
                                    </TouchableOpacity>
                                  </View>
                                </View>

                                <View style={{ padding: 10, gap: 6 }}>
                                  {list.items.length === 0 ? (
                                    <Text style={styles.todoEmptyTasksText}>
                                      No tasks yet. Add a task description below.
                                    </Text>
                                  ) : (
                                    list.items.map((item) => {
                                      const isDone = item.status === 'Completed';
                                      return (
                                        <TouchableOpacity
                                          key={item.id}
                                          activeOpacity={0.75}
                                          onPress={() => handleToggleTodoItem(list.id, item.id)}
                                          style={[
                                            styles.todoItemRowModern,
                                            isDone && styles.todoItemRowDone
                                          ]}
                                        >
                                          {isDone ? (
                                            <CheckSquare size={17} color="#047857" />
                                          ) : (
                                            <Square size={17} color={colors.textMuted} />
                                          )}
                                          <Text
                                            style={[
                                              styles.todoItemDesc,
                                              isDone && styles.todoItemDescDone
                                            ]}
                                          >
                                            {item.description}
                                          </Text>
                                          <View
                                            style={[
                                              styles.todoStatusBadge,
                                              { backgroundColor: isDone ? '#D1FAE5' : '#FEF3C7' }
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.todoStatusText,
                                                { color: isDone ? '#065F46' : '#92400E' }
                                              ]}
                                            >
                                              {item.status}
                                            </Text>
                                          </View>
                                          <TouchableOpacity
                                            onPress={() => handleDeleteTodoItem(list.id, item.id)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                          >
                                            <X size={14} color={colors.textMuted} />
                                          </TouchableOpacity>
                                        </TouchableOpacity>
                                      );
                                    })
                                  )}

                                  <View style={styles.todoAddTaskRow}>
                                    <TextInput
                                      style={styles.todoTaskInputModern}
                                      placeholder="Add task description..."
                                      placeholderTextColor="#94A3B8"
                                      value={taskInputByListId[list.id] || ''}
                                      onChangeText={(txt) =>
                                        setTaskInputByListId((prev) => ({ ...prev, [list.id]: txt }))
                                      }
                                    />
                                    <TouchableOpacity
                                      style={[styles.todoAddTaskBtn, persistTodoListsMutation.isPending && { opacity: 0.6 }]}
                                      disabled={persistTodoListsMutation.isPending}
                                      onPress={() => handleAddTodoTask(list.id)}
                                    >
                                      <Text style={styles.todoAddTaskBtnText}>+ Add</Text>
                                    </TouchableOpacity>
                                  </View>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  );
                })()}

                {/* Other Module Cards Grid (2-column layout matching Dashboard design; no separate Overview card) */}
                <View style={{ gap: 10 }}>
                  <Text style={styles.modulesSectionTitle}>Modules</Text>
                  <View style={styles.modulesGrid}>
                    {[
                      {
                        key: 'services' as const,
                        title: 'Services',
                        badge: `${services.length} ${services.length === 1 ? 'Item' : 'Items'}`,
                        icon: Layers,
                        color: '#2563EB',
                        bg: '#EFF6FF'
                      },
                      {
                        key: 'expenses' as const,
                        title: 'Expenses',
                        badge: `${expenses.length} Logged`,
                        icon: CreditCard,
                        color: '#D97706',
                        bg: '#FFFBEB'
                      },
                      {
                        key: 'feedback' as const,
                        title: 'Self-Feedback',
                        badge: `${feedbackEntries.length} Notes`,
                        icon: MessageSquare,
                        color: '#DB2777',
                        bg: '#FDF2F8'
                      },
                      {
                        key: 'reports' as const,
                        title: 'Reports & PDF',
                        badge: 'P&L Ready',
                        icon: Download,
                        color: '#059669',
                        bg: '#ECFDF5'
                      }
                    ].map((mod) => {
                      const ModIcon = mod.icon;
                      return (
                        <TouchableOpacity
                          key={mod.key}
                          style={styles.moduleTile}
                          onPress={() => setDetailTab(mod.key)}
                          activeOpacity={0.75}
                        >
                          <View style={styles.moduleTileTop}>
                            <View style={[styles.moduleIconCircle, { backgroundColor: mod.bg }]}>
                              <ModIcon size={20} color={mod.color} />
                            </View>
                            <ChevronRight size={16} color="#CBD5E1" />
                          </View>

                          <View style={styles.moduleTileBottom}>
                            <Text style={styles.moduleTileTitle} numberOfLines={1}>
                              {mod.title}
                            </Text>
                            <View style={[styles.badgePill, { backgroundColor: mod.bg }]}>
                              <Text style={[styles.badgePillText, { color: mod.color }]} numberOfLines={1}>
                                {mod.badge}
                              </Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Financial Summary Cards */}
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

                {/* Event & Client/Venue Info Card */}
                <View style={styles.detailCardModern}>
                  <Text style={styles.sectionHeaderTitle}>EVENT INFORMATION</Text>
                  <View style={{ gap: 8, marginTop: 10 }}>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Event Type:</Text>
                      <Text style={styles.infoVal}>
                        {selectedEvent.event_type === 'TICKETED' ? 'Ticketed Event' : 'Corporate Event'}
                      </Text>
                    </View>
                    {selectedEvent.customer_name ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Customer Name:</Text>
                        <Text style={styles.infoVal}>{selectedEvent.customer_name}</Text>
                      </View>
                    ) : null}
                    {getContactList(selectedEvent.customer_contacts, 'Primary', selectedEvent.customer_phone).map((c, idx) => (
                      <View key={idx} style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Phone ({c.name}):</Text>
                        <TouchableOpacity onPress={() => Linking.openURL(toSafeTelUri(c.phone))}>
                          <Text style={[styles.infoVal, { color: colors.primary, fontWeight: '700' }]}>
                            📞 {c.phone}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                    {selectedEvent.event_type === 'TICKETED' && selectedEvent.location ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Venue:</Text>
                        <Text style={styles.infoVal}>{selectedEvent.location}</Text>
                      </View>
                    ) : null}
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Area:</Text>
                      <Text style={styles.infoVal}>{selectedEvent.area || '—'}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>City:</Text>
                      <Text style={styles.infoVal}>
                        {selectedEvent.city || (selectedEvent.event_type !== 'TICKETED' ? selectedEvent.location : '') || '—'}
                      </Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Event Date:</Text>
                      <Text style={styles.infoVal}>
                        {selectedEvent.event_start_date &&
                        selectedEvent.event_end_date &&
                        selectedEvent.event_start_date !== selectedEvent.event_end_date
                          ? `${selectedEvent.event_start_date} → ${selectedEvent.event_end_date}`
                          : selectedEvent.event_start_date || selectedEvent.event_date}
                      </Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Current Status:</Text>
                      <Text style={[styles.infoVal, { color: selectedEvent.status === 'Completed' ? colors.success : colors.primary, fontWeight: '800' }]}>
                        {selectedEvent.status}
                      </Text>
                    </View>
                    <View style={{ marginTop: 4 }}>
                      <Text style={styles.infoLabel}>Payment Status:</Text>
                      {(() => {
                        const curPayStatus = resolveMobileEventPaymentStatus(selectedEvent, fallbackPaymentMap);
                        return (
                          <View style={{ marginTop: 4 }}>
                            <TouchableOpacity
                              style={[
                                styles.dropdownTrigger,
                                showDetailPaymentDropdown && styles.dropdownTriggerOpen
                              ]}
                              onPress={() => setShowDetailPaymentDropdown(!showDetailPaymentDropdown)}
                              activeOpacity={0.75}
                            >
                              <Text
                                style={[
                                  styles.dropdownTriggerText,
                                  { color: curPayStatus === 'Completed' ? '#047857' : '#92400E', fontWeight: '800' }
                                ]}
                              >
                                {curPayStatus}
                              </Text>
                              {showDetailPaymentDropdown ? (
                                <ChevronUp size={16} color={colors.textSecondary} />
                              ) : (
                                <ChevronDown size={16} color={colors.textSecondary} />
                              )}
                            </TouchableOpacity>
                            {showDetailPaymentDropdown && (
                              <View style={styles.dropdownMenu}>
                                {(['Pending', 'Completed'] as EventPaymentStatus[]).map((opt, idx) => (
                                  <TouchableOpacity
                                    key={opt}
                                    style={[
                                      styles.dropdownOptionRow,
                                      curPayStatus === opt && styles.dropdownOptionRowActive,
                                      idx === 1 && { borderBottomWidth: 0 }
                                    ]}
                                    onPress={() =>
                                      updatePaymentStatusMutation.mutate({
                                        ev: selectedEvent,
                                        nextPaymentStatus: opt
                                      })
                                    }
                                  >
                                    <Text
                                      style={[
                                        styles.servicePickName,
                                        curPayStatus === opt && { color: colors.primary, fontWeight: '700' }
                                      ]}
                                    >
                                      {opt}
                                    </Text>
                                    {curPayStatus === opt && <Check size={15} color={colors.primary} />}
                                  </TouchableOpacity>
                                ))}
                              </View>
                            )}
                          </View>
                        );
                      })()}
                    </View>
                  </View>
                </View>

                {/* Actions Row */}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {selectedEvent.status !== 'Completed' ? (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: '#047857', flex: 1 }]}
                      onPress={() => handleMarkAsComplete(selectedEvent)}
                      activeOpacity={0.8}
                    >
                      <CheckCircle2 size={14} color="#FFFFFF" />
                      <Text style={[styles.actionBtnText, { color: '#FFFFFF' }]}>
                        Mark as Complete
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: '#F3F4F6', flex: 1 }]}
                      onPress={() => toggleStatusMutation.mutate({
                        id: selectedEvent.id,
                        newStatus: 'Not Completed'
                      })}
                    >
                      <Text style={[styles.actionBtnText, { color: colors.textPrimary }]}>
                        Mark Not Completed
                      </Text>
                    </TouchableOpacity>
                  )}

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

            {/* TAB 2: SERVICES (No Qty, Edit Service available) */}
            {detailTab === 'services' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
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

                <View style={styles.sectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.sectionTitle}>Services List</Text>
                    <View style={styles.countBadge}>
                      <Text style={styles.countBadgeText}>{services.length}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={styles.smallAddButton} onPress={openAddServiceModal}>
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
                      const totalCost = s.cost_price * (s.quantity || 1);
                      const totalSelling = s.selling_price * (s.quantity || 1);
                      const margin = totalSelling - totalCost;

                      return (
                        <View key={s.id} style={styles.itemCard}>
                          <View style={styles.itemCardTop}>
                            <View style={[styles.itemIconBox, { backgroundColor: '#FEE2E2' }]}>
                              <Layers size={18} color="#C62828" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemCardTitle}>{s.service_name}</Text>
                              <Text style={styles.itemMetaText}>
                                Cost: {formatCurrencyINR(totalCost)} · Selling: {formatCurrencyINR(totalSelling)}
                              </Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <TouchableOpacity
                                style={styles.editIconButton}
                                onPress={() => openEditServiceModal(s)}
                              >
                                <Edit2 size={14} color={colors.textSecondary} />
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.deleteIconButton}
                                onPress={() => deleteServiceMutation.mutate(s.id)}
                              >
                                <Trash2 size={14} color={colors.primary} />
                              </TouchableOpacity>
                            </View>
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

            {/* TAB 3: EXPENSES (Select Service + Custom + Edit) */}
            {detailTab === 'expenses' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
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

                <View style={styles.sectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.sectionTitle}>Actual Expenses List</Text>
                    <View style={styles.countBadge}>
                      <Text style={styles.countBadgeText}>{expenses.length}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={styles.smallAddButton} onPress={openAddExpenseModal}>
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
                              <Text style={styles.itemCardTitle} numberOfLines={1}>{x.expense_name}</Text>
                              <View style={styles.typeBadge}>
                                <Text style={styles.typeBadgeText}>
                                  {x.expense_type === 'SERVICE_LINKED' ? 'Service' : 'Custom'}
                                </Text>
                              </View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                              <Text style={[styles.expenseAmountText, { color: colors.primary }]}>
                                {formatCurrencyINR(x.expense_amount)}
                              </Text>
                              <Text style={styles.itemMetaText}>· {x.expense_date}</Text>
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <TouchableOpacity
                              style={styles.editIconButton}
                              onPress={() => openEditExpenseModal(x)}
                            >
                              <Edit2 size={14} color={colors.textSecondary} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.deleteIconButton}
                              onPress={() => deleteExpenseMutation.mutate(x.id)}
                            >
                              <Trash2 size={14} color={colors.primary} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            )}

            {/* TAB 4: SELF-FEEDBACK (Before Report Generation - Multi-entry + Edit) */}
            {detailTab === 'feedback' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
                <View style={styles.detailCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={styles.sectionHeaderTitle}>
                      {editingFeedbackId ? 'EDIT SELF-FEEDBACK' : 'ADD SELF-FEEDBACK'}
                    </Text>
                    {feedbackSavedBanner ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#ECFDF5', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 }}>
                        <CheckCircle2 size={12} color={colors.success} />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.success }}>{feedbackSavedBanner}</Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 8 }}>
                    Add multiple notes, client reviews, or vendor feedback for this event. All entries are included at the end of the PDF report.
                  </Text>

                  {feedbackError ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{feedbackError}</Text>
                    </View>
                  ) : null}

                  <Text style={styles.inputLabel}>Topic / Title (Optional)</Text>
                  <TextInput
                    style={[styles.input, { marginBottom: 8 }]}
                    placeholder="e.g., Client Feedback, Vendor Notes"
                    placeholderTextColor={colors.textMuted}
                    value={feedbackTitle}
                    onChangeText={setFeedbackTitle}
                  />

                  <Text style={[styles.inputLabel, { marginTop: 2 }]}>Feedback Details *</Text>
                  <TextInput
                    style={[styles.feedbackTextArea, { minHeight: 95 }]}
                    multiline
                    numberOfLines={4}
                    placeholder="Write self-feedback, client review, vendor notes..."
                    placeholderTextColor={colors.textMuted}
                    value={feedbackNote}
                    onChangeText={setFeedbackNote}
                    textAlignVertical="top"
                  />

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    {editingFeedbackId ? (
                      <TouchableOpacity
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: colors.border,
                          justifyContent: 'center',
                          alignItems: 'center'
                        }}
                        onPress={() => {
                          setEditingFeedbackId(null);
                          setFeedbackTitle('');
                          setFeedbackNote('');
                          setFeedbackError(null);
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textPrimary }}>Cancel</Text>
                      </TouchableOpacity>
                    ) : null}

                    <TouchableOpacity
                      style={[
                        styles.saveButton,
                        { flex: 1, marginTop: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
                        persistFeedbackListMutation.isPending && { opacity: 0.6 }
                      ]}
                      onPress={handleSaveFeedbackEntry}
                      disabled={persistFeedbackListMutation.isPending}
                    >
                      {editingFeedbackId ? <Save size={15} color="#FFFFFF" /> : <Plus size={15} color="#FFFFFF" />}
                      <Text style={styles.saveButtonText}>
                        {persistFeedbackListMutation.isPending
                          ? 'Saving...'
                          : editingFeedbackId
                            ? 'Update Feedback'
                            : 'Add Feedback'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Saved Multiple Feedback Entries List */}
                <View style={styles.detailCard}>
                  <Text style={[styles.sectionHeaderTitle, { marginBottom: 8 }]}>
                    RECORDED FEEDBACKS ({feedbackEntries.length})
                  </Text>

                  {feedbackEntries.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center', paddingVertical: 14 }}>
                      No self-feedback recorded yet. Use the form above to add one or more entries.
                    </Text>
                  ) : (
                    <View style={{ gap: 8 }}>
                      {feedbackEntries.map((item, idx) => (
                        <View
                          key={item.id}
                          style={{
                            padding: 10,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: editingFeedbackId === item.id ? colors.primary : colors.border,
                            backgroundColor: editingFeedbackId === item.id ? colors.primaryLight : '#F9FAFB'
                          }}
                        >
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                              <View style={{ backgroundColor: colors.primaryLight, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary }}>#{idx + 1}</Text>
                              </View>
                              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textPrimary, flex: 1 }} numberOfLines={1}>
                                {item.title || 'General Feedback'}
                              </Text>
                            </View>

                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <TouchableOpacity
                                onPress={() => handleEditFeedbackItem(item)}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 3, padding: 4 }}
                              >
                                <Edit2 size={13} color={colors.textSecondary} />
                                <Text style={{ fontSize: 11, fontWeight: '600', color: colors.textSecondary }}>Edit</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => handleDeleteFeedbackItem(item.id)}
                                disabled={persistFeedbackListMutation.isPending}
                                style={{ padding: 4 }}
                              >
                                <Trash2 size={14} color={colors.primary} />
                              </TouchableOpacity>
                            </View>
                          </View>

                          <Text style={{ fontSize: 12, color: colors.textPrimary, lineHeight: 18 }}>
                            {item.note}
                          </Text>
                          <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 4 }}>
                            {new Date(item.updated_at || item.created_at).toLocaleString()}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </ScrollView>
            )}

            {/* TAB 5: REPORTS & PDF */}
            {detailTab === 'reports' && (
              <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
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

                <View style={styles.pdfCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={styles.pdfIconCircle}>
                      <Download size={20} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pdfCardTitle}>PDF Statement Ready</Text>
                      <Text style={styles.pdfCardSub}>
                        File: {(selectedEvent.name || 'event').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_')}_report.pdf
                      </Text>
                    </View>
                  </View>
                </View>
              </ScrollView>
            )}
            <PaymentVerificationModal
              state={verificationState}
              onClose={() => setVerificationState(null)}
            />
          </View>
        </Modal>
      )}

      {/* Add / Edit Event Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingEvent ? 'Edit Event' : 'New Event'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Event Type Selector */}
              <Text style={styles.inputLabel}>Event Type *</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
                <TouchableOpacity
                  style={[
                    styles.eventTypeBtn,
                    eventType === 'CORPORATE' && styles.eventTypeBtnActive
                  ]}
                  onPress={() => setEventType('CORPORATE')}
                >
                  <Briefcase size={14} color={eventType === 'CORPORATE' ? colors.primary : colors.textSecondary} />
                  <Text
                    style={[
                      styles.eventTypeBtnText,
                      eventType === 'CORPORATE' && styles.eventTypeBtnTextActive
                    ]}
                  >
                    Corporate Event
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.eventTypeBtn,
                    eventType === 'TICKETED' && styles.eventTypeBtnActive
                  ]}
                  onPress={() => setEventType('TICKETED')}
                >
                  <Ticket size={14} color={eventType === 'TICKETED' ? colors.primary : colors.textSecondary} />
                  <Text
                    style={[
                      styles.eventTypeBtnText,
                      eventType === 'TICKETED' && styles.eventTypeBtnTextActive
                    ]}
                  >
                    Ticketed Event
                  </Text>
                </TouchableOpacity>
              </View>

              {eventType === 'CORPORATE' ? (
                <>
                  <Text style={styles.inputLabel}>Event Name *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Deshmukh Wedding"
                    value={name}
                    onChangeText={setName}
                  />

                  <Text style={styles.inputLabel}>Customer Name *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Ananya"
                    value={customerName}
                    onChangeText={setCustomerName}
                  />

                  <View style={{ marginTop: 10 }}>
                    <MobilePhoneContactsField
                      label="Customer Phone Numbers *"
                      contacts={customerContacts}
                      onChange={setCustomerContacts}
                      addLabel="Add Phone"
                      labelPlaceholder="Label (Primary/Office)"
                      numberPlaceholder="Phone Number"
                    />
                  </View>

                  <DatePickerField
                    label="Event Start Date *"
                    value={eventStartDate}
                    onChange={(d) => {
                      setEventStartDate(d);
                      if (!eventEndDate || eventEndDate < d) {
                        setEventEndDate(d);
                      }
                    }}
                  />

                  <DatePickerField
                    label="Event End Date *"
                    value={eventEndDate}
                    onChange={setEventEndDate}
                    minDate={eventStartDate}
                  />

                  <Text style={styles.inputLabel}>Area (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Palayapalayam"
                    value={area}
                    onChangeText={setArea}
                  />

                  <CityAutocompleteInput
                    value={city}
                    onChange={setCity}
                    cities={citySuggestionsList}
                    label="City * (Mandatory - Auto-uppercase & auto-saved)"
                    placeholder="e.g. MUMBAI, ERODE"
                  />

                  <Text style={styles.inputLabel}>Agreed Budget (₹) *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="150000"
                    keyboardType="numeric"
                    value={budget}
                    onChangeText={setBudget}
                  />
                </>
              ) : (
                <>
                  {/* Ticketed Event: Event Title, Venue, Date + Separate Area (Optional) & City * + Optional Budget */}
                  <Text style={styles.inputLabel}>Event Title *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Live Music Concert Night"
                    value={name}
                    onChangeText={setName}
                  />

                  <Text style={styles.inputLabel}>Venue *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Sengunthar Kalyana Mandapam"
                    value={venueNameInput}
                    onChangeText={setVenueNameInput}
                  />
                  {venues.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginTop: 6 }}
                      contentContainerStyle={{ gap: 6 }}
                    >
                      {venues.map(v => (
                        <TouchableOpacity
                          key={v.id}
                          style={[
                            styles.venueChip,
                            venueNameInput === v.name && styles.venueChipActive
                          ]}
                          onPress={() => {
                            setVenueNameInput(v.name);
                            if (!area && v.area) setArea(v.area);
                            if (!city && v.city) setCity(normalizeCity(v.city));
                          }}
                        >
                          <Text
                            style={[
                              styles.venueChipText,
                              venueNameInput === v.name && styles.venueChipTextActive
                            ]}
                          >
                            {v.name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}

                  <Text style={styles.inputLabel}>Area (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Palayapalayam"
                    value={area}
                    onChangeText={setArea}
                  />

                  <CityAutocompleteInput
                    value={city}
                    onChange={setCity}
                    cities={citySuggestionsList}
                    label="City * (Mandatory - Auto-uppercase & auto-saved)"
                    placeholder="e.g. ERODE"
                  />

                  <DatePickerField
                    label="Date *"
                    value={eventStartDate}
                    onChange={(d) => {
                      setEventStartDate(d);
                      setEventEndDate(d);
                    }}
                  />

                  <Text style={styles.inputLabel}>Budget (₹) (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Optional"
                    keyboardType="numeric"
                    value={budget}
                    onChangeText={setBudget}
                  />
                </>
              )}

              {/* Payment Status Dropdown */}
              <Text style={styles.inputLabel}>Payment Status *</Text>
              <TouchableOpacity
                style={[styles.dropdownTrigger, showModalPaymentDropdown && styles.dropdownTriggerOpen]}
                onPress={() => setShowModalPaymentDropdown(!showModalPaymentDropdown)}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.dropdownTriggerText,
                    { color: paymentStatus === 'Completed' ? '#047857' : '#92400E', fontWeight: '800' }
                  ]}
                >
                  {paymentStatus}
                </Text>
                {showModalPaymentDropdown ? (
                  <ChevronUp size={16} color={colors.textSecondary} />
                ) : (
                  <ChevronDown size={16} color={colors.textSecondary} />
                )}
              </TouchableOpacity>
              {showModalPaymentDropdown && (
                <View style={styles.dropdownMenu}>
                  {(['Pending', 'Completed'] as EventPaymentStatus[]).map((opt, idx) => (
                    <TouchableOpacity
                      key={opt}
                      style={[
                        styles.dropdownOptionRow,
                        paymentStatus === opt && styles.dropdownOptionRowActive,
                        idx === 1 && { borderBottomWidth: 0 }
                      ]}
                      onPress={() => {
                        setPaymentStatus(opt);
                        setShowModalPaymentDropdown(false);
                        setFormError(null);
                        if (opt === 'Pending' && isCompleted) {
                          setIsCompleted(false);
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.servicePickName,
                          paymentStatus === opt && { color: colors.primary, fontWeight: '700' }
                        ]}
                      >
                        {opt}
                      </Text>
                      {paymentStatus === opt && <Check size={15} color={colors.primary} />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Completion Toggle */}
              <TouchableOpacity
                style={styles.statusToggleBox}
                onPress={() => {
                  if (!isCompleted && paymentStatus !== 'Completed') {
                    setFormError(PAYMENT_CHECK_MESSAGES.pendingError);
                    return;
                  }
                  setFormError(null);
                  setIsCompleted(!isCompleted);
                }}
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

              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleSaveEvent}
                disabled={saveEventMutation.isPending}
              >
                <Text style={styles.saveButtonText}>
                  {saveEventMutation.isPending
                    ? 'Saving...'
                    : editingEvent
                      ? 'Update Event'
                      : 'Create Event'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add / Edit Service Modal (No Quantity field) */}
      <Modal visible={serviceModalVisible} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingService ? 'Edit Service' : 'Add Service to Event'}
              </Text>
              <TouchableOpacity onPress={() => setServiceModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {serviceError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{serviceError}</Text>
              </View>
            ) : null}

            <Text style={styles.inputLabel}>Service Name *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. DJ, Photography"
              value={serviceName}
              onChangeText={setServiceName}
            />

            <Text style={styles.inputLabel}>Cost Price (₹) *</Text>
            <TextInput
              style={styles.input}
              placeholder="Cost Price (₹)"
              keyboardType="numeric"
              value={costPrice}
              onChangeText={setCostPrice}
            />

            <Text style={styles.inputLabel}>Selling Price (₹) *</Text>
            <TextInput
              style={styles.input}
              placeholder="Selling Price (₹)"
              keyboardType="numeric"
              value={sellingPrice}
              onChangeText={setSellingPrice}
            />

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                style={[styles.saveButton, { flex: 1, backgroundColor: colors.border }]}
                onPress={() => setServiceModalVisible(false)}
              >
                <Text style={[styles.saveButtonText, { color: colors.textPrimary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveButton, { flex: 1 }]}
                onPress={handleSaveService}
                disabled={saveServiceMutation.isPending}
              >
                <Text style={styles.saveButtonText}>
                  {saveServiceMutation.isPending ? 'Saving...' : editingService ? 'Update' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add / Edit Expense Modal (Service Selection List + Custom Option + Date Picker) */}
      <Modal visible={expenseModalVisible} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingExpense ? 'Edit Event Expense' : 'Add Event Expense'}
              </Text>
              <TouchableOpacity onPress={() => setExpenseModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {expenseError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{expenseError}</Text>
              </View>
            ) : null}

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Expense Type Option Tabs: Select Service vs Custom */}
              <View style={styles.expenseTypeRow}>
                <TouchableOpacity
                  style={[
                    styles.expenseTypeBtn,
                    expenseOption === 'SERVICE_LINKED' && styles.expenseTypeBtnActive
                  ]}
                  onPress={() => {
                    setExpenseOption('SERVICE_LINKED');
                    if (services.length > 0 && !selectedServiceId) {
                      handleSelectExpenseService(services[0]);
                    }
                  }}
                >
                  <Text
                    style={[
                      styles.expenseTypeText,
                      expenseOption === 'SERVICE_LINKED' && styles.expenseTypeTextActive
                    ]}
                  >
                    1. Select Service
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.expenseTypeBtn,
                    expenseOption === 'CUSTOM' && styles.expenseTypeBtnActive
                  ]}
                  onPress={() => {
                    setExpenseOption('CUSTOM');
                    setSelectedServiceId(null);
                    setShowServiceDropdown(false);
                    if (!editingExpense) {
                      setExpenseName('');
                      setExpenseAmount('');
                    }
                  }}
                >
                  <Text
                    style={[
                      styles.expenseTypeText,
                      expenseOption === 'CUSTOM' && styles.expenseTypeTextActive
                    ]}
                  >
                    2. Custom Expense
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Service Selection Dropdown when SERVICE_LINKED */}
              {expenseOption === 'SERVICE_LINKED' && (() => {
                const selectedSvc = services.find((s) => s.id === selectedServiceId) || null;
                return (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.inputLabel}>Choose Service *</Text>
                    {services.length === 0 ? (
                      <View style={styles.noServicesNotice}>
                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                          No services added to this event yet. Add a service first or switch to Custom Expense.
                        </Text>
                      </View>
                    ) : (
                      <View style={{ marginTop: 4 }}>
                        <TouchableOpacity
                          style={[
                            styles.dropdownTrigger,
                            showServiceDropdown && styles.dropdownTriggerOpen
                          ]}
                          onPress={() => setShowServiceDropdown((prev) => !prev)}
                          activeOpacity={0.75}
                        >
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text
                              style={[
                                styles.dropdownTriggerText,
                                !selectedSvc && { color: colors.textMuted }
                              ]}
                              numberOfLines={1}
                            >
                              {selectedSvc
                                ? `${selectedSvc.service_name} (Est. ${formatCurrencyINR(selectedSvc.cost_price)})`
                                : '-- Select a Service --'}
                            </Text>
                          </View>
                          {showServiceDropdown ? (
                            <ChevronUp size={16} color={colors.textSecondary} />
                          ) : (
                            <ChevronDown size={16} color={colors.textSecondary} />
                          )}
                        </TouchableOpacity>

                        {showServiceDropdown && (
                          <View style={styles.dropdownMenu}>
                            <ScrollView
                              nestedScrollEnabled
                              keyboardShouldPersistTaps="handled"
                              style={{ maxHeight: 190 }}
                            >
                              {services.map((svc, idx) => {
                                const isSelected = selectedServiceId === svc.id;
                                return (
                                  <TouchableOpacity
                                    key={svc.id}
                                    style={[
                                      styles.dropdownOptionRow,
                                      isSelected && styles.dropdownOptionRowActive,
                                      idx === services.length - 1 && { borderBottomWidth: 0 }
                                    ]}
                                    onPress={() => handleSelectExpenseService(svc)}
                                  >
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                      <Text
                                        style={[
                                          styles.servicePickName,
                                          isSelected && { color: colors.primary, fontWeight: '700' }
                                        ]}
                                        numberOfLines={1}
                                      >
                                        {svc.service_name}
                                      </Text>
                                      <Text style={styles.servicePickCost}>
                                        Est. {formatCurrencyINR(svc.cost_price)}
                                      </Text>
                                    </View>
                                    {isSelected && <Check size={15} color={colors.primary} />}
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>
                          </View>
                        )}
                      </View>
                    )}
                  </View>
                );
              })()}

              <Text style={styles.inputLabel}>Expense Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="Expense Name (e.g. Artist Fee)"
                value={expenseName}
                onChangeText={setExpenseName}
              />

              <Text style={styles.inputLabel}>Actual Amount (₹) *</Text>
              <TextInput
                style={styles.input}
                placeholder="Actual Amount (₹)"
                keyboardType="numeric"
                value={expenseAmount}
                onChangeText={setExpenseAmount}
              />

              <DatePickerField
                label="Expense Date *"
                value={expenseDate}
                onChange={setExpenseDate}
              />

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                <TouchableOpacity
                  style={[styles.saveButton, { flex: 1, backgroundColor: colors.border }]}
                  onPress={() => setExpenseModalVisible(false)}
                >
                  <Text style={[styles.saveButtonText, { color: colors.textPrimary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveButton, { flex: 1 }]}
                  onPress={handleSaveExpense}
                  disabled={saveExpenseMutation.isPending}
                >
                  <Text style={styles.saveButtonText}>
                    {saveExpenseMutation.isPending ? 'Saving...' : editingExpense ? 'Update' : 'Save Expense'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {!selectedEvent && (
        <PaymentVerificationModal
          state={verificationState}
          onClose={() => setVerificationState(null)}
        />
      )}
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
    borderRadius: 6,
    paddingHorizontal: 10,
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
    borderRadius: 6,
    gap: 4
  },
  addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  listContent: { padding: 12, gap: 10 },
  eventCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  eventName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  typeBadgeMini: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  typeBadgeMiniText: { fontSize: 9, fontWeight: '700' },
  customerText: { fontSize: 11, color: colors.textSecondary },
  statusBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4
  },
  statusText: { fontSize: 10, color: colors.primary, fontWeight: '700' },
  cardEditBtn: {
    padding: 5,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
    gap: 8
  },
  footerRow: { flexDirection: 'row', alignItems: 'center' },
  metaText: { fontSize: 11, color: colors.textSecondary, marginLeft: 4 },
  budgetText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  detailContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  moduleNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  moduleBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  moduleBackText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A'
  },
  moduleActiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8
  },
  moduleActiveBadgeText: {
    fontSize: 11,
    fontWeight: '700'
  },
  modulesSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2
  },
  modulesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: MODULE_CARD_GAP
  },
  moduleTile: {
    width: MODULE_CARD_WIDTH,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    justifyContent: 'space-between',
    minHeight: 105,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1
  },
  moduleTileTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  moduleIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center'
  },
  moduleTileBottom: {
    marginTop: 10,
    gap: 4
  },
  moduleTileTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A'
  },
  badgePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '700'
  },
  todoCardModern: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1
  },
  todoHeaderModern: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  todoCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A'
  },
  todoListInputModern: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: '#0F172A',
    backgroundColor: '#F8FAFC'
  },
  todoCreateBtnModern: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10
  },
  todoEmptyBoxModern: {
    marginTop: 12,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center'
  },
  todoEmptyHintText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center'
  },
  todoListBoxModern: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden'
  },
  todoListHeaderModern: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  todoItemRowModern: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF'
  },
  todoTaskInputModern: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: '#0F172A',
    backgroundColor: '#FFFFFF'
  },
  detailCardModern: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 14,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: 'center',
    gap: 8
  },
  detailTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  detailSubtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  headerEditButton: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#F1F5F9'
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
    borderRadius: 16,
    padding: 13,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2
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
  sectionHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.5
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2
  },
  infoLabel: { fontSize: 12, color: colors.textSecondary },
  infoVal: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6
  },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  serviceSummaryStrip: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    justifyContent: 'space-between'
  },
  summaryStripCol: { alignItems: 'center', flex: 1 },
  stripLabel: { fontSize: 10, color: colors.textSecondary, fontWeight: '600' },
  stripVal: { fontSize: 13, fontWeight: '800', color: colors.textPrimary, marginTop: 3 },
  emptyCardSub: { fontSize: 10, color: colors.textSecondary, marginTop: 2 },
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
  statementTable: { gap: 8 },
  statementRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle
  },
  statementRowLabel: { fontSize: 11, color: colors.textSecondary, flex: 1 },
  statementRowVal: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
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
  statementBoldLabel: { fontSize: 11, fontWeight: '800', color: colors.textPrimary, flex: 1 },
  statementBoldValRed: { fontSize: 13, fontWeight: '900', color: colors.primary },
  statementBoldVal: { fontSize: 13, fontWeight: '900' },
  headerPdfButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2'
  },
  headerPdfText: { fontSize: 11, fontWeight: '800', color: colors.primary },
  downloadPdfBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    gap: 8,
    elevation: 2
  },
  downloadPdfBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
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
  pdfCardTitle: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  pdfCardSub: { fontSize: 11, color: colors.textSecondary, lineHeight: 15, marginTop: 2 },
  detailCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 14,
    elevation: 1
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  countBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10
  },
  countBadgeText: { fontSize: 10, fontWeight: '800', color: colors.textSecondary },
  smallAddButton: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4
  },
  smallAddText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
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
  emptyCardText: { fontSize: 12, color: colors.textMuted, fontStyle: 'italic' },
  itemCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    elevation: 1
  },
  itemCardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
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
    marginBottom: 2,
    gap: 6
  },
  itemCardTitle: { fontSize: 13, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
  typeBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  typeBadgeText: { fontSize: 9, fontWeight: '800', color: '#D97706' },
  itemMetaText: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  expenseAmountText: { fontSize: 13, fontWeight: '800' },
  editIconButton: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#F1F5F9'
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
  marginLabel: { fontSize: 10, color: colors.textSecondary },
  marginValue: { fontSize: 11, fontWeight: '800' },
  feedbackTextArea: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    minHeight: 130,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#F8FAFC'
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 16
  },
  modalContent: {
    backgroundColor: colors.background,
    borderRadius: 12,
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
  modalTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  inputLabel: { fontSize: 11, fontWeight: '600', color: colors.textPrimary, marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 40,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  eventTypeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F8FAFC'
  },
  eventTypeBtnActive: {
    backgroundColor: '#FEF2F2',
    borderColor: colors.primary
  },
  eventTypeBtnText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  eventTypeBtnTextActive: { color: colors.primary, fontWeight: '700' },
  venueChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  venueChipActive: {
    backgroundColor: '#FEF2F2',
    borderColor: colors.primary
  },
  venueChipText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  venueChipTextActive: { color: colors.primary, fontWeight: '700' },
  statusToggleBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    padding: 10,
    borderRadius: 6,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border
  },
  expenseTypeRow: {
    flexDirection: 'row',
    gap: 8
  },
  expenseTypeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    backgroundColor: '#F8FAFC'
  },
  expenseTypeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  expenseTypeText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  expenseTypeTextActive: { color: '#FFFFFF', fontWeight: '700' },
  noServicesNotice: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: 10,
    marginTop: 4
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    minHeight: 40,
    backgroundColor: '#FFFFFF'
  },
  dropdownTriggerOpen: {
    borderColor: colors.primary
  },
  dropdownTriggerText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary
  },
  dropdownMenu: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden'
  },
  dropdownOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  dropdownOptionRowActive: {
    backgroundColor: '#FEF2F2'
  },
  servicePickName: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  servicePickCost: { fontSize: 11, fontWeight: '600', color: colors.textSecondary, marginTop: 1 },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 14
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  errorBox: {
    backgroundColor: colors.primaryLight,
    padding: 8,
    borderRadius: 6,
    marginBottom: 8
  },
  errorText: { color: colors.primary, fontSize: 11 },
  todoHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  todoSubtext: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  todoSavedBanner: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  todoSavedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857'
  },
  todoCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10
  },
  todoListInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  todoCreateBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6
  },
  todoCreateBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  todoEmptyBox: {
    marginTop: 10,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: '#F9FAFB',
    alignItems: 'center'
  },
  todoListBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    overflow: 'hidden'
  },
  todoListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  todoListTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary
  },
  todoListMeta: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1
  },
  todoProgressPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10
  },
  todoProgressText: {
    fontSize: 10,
    fontWeight: '800'
  },
  todoEmptyTasksText: {
    fontSize: 11,
    color: colors.textMuted,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 6
  },
  todoItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF'
  },
  todoItemRowDone: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0'
  },
  todoItemDesc: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary
  },
  todoItemDescDone: {
    textDecorationLine: 'line-through',
    color: colors.textSecondary,
    fontWeight: '500'
  },
  todoStatusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  todoStatusText: {
    fontSize: 10,
    fontWeight: '800'
  },
  todoAddTaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4
  },
  todoTaskInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    fontSize: 12,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  todoAddTaskBtn: {
    backgroundColor: '#222222',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6
  },
  todoAddTaskBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700'
  },
  cardPaymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 8
  },
  paymentPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4
  },
  paymentPillText: {
    fontSize: 10,
    fontWeight: '800'
  },
  cardMarkCompleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#047857',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5
  },
  cardMarkCompleteText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700'
  }
});
