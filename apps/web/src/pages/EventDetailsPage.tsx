import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  EventRecord,
  EventPaymentStatus,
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
  EventServiceSchema,
  EventExpenseSchema,
  EVENT_FEEDBACK_FALLBACK_PREFIX,
  parseEventFeedbackList,
  serializeEventFeedbackList,
  formatEventFeedbackText,
  getContactList,
  toSafeTelUri,
  isMissingColumnError,
  calculateServiceMetrics,
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials,
  roundToTwoDecimals,
  formatCurrencyINR,
  formatCurrencyPDF
} from '@buttercup/shared';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Phone,
  Layers,
  CreditCard,
  FileText,
  Plus,
  Trash2,
  Edit2,
  Download,
  AlertCircle,
  X,
  CheckCircle2,
  CheckSquare,
  Square,
  ListTodo,
  MessageSquare,
  Save,
  ChevronRight
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  getFallbackPaymentStatus,
  resolveEventPaymentStatus,
  saveFallbackPaymentStatus
} from '../lib/eventPaymentStatus';
import {
  PaymentVerificationModal,
  PaymentVerificationModalState
} from '../components/PaymentVerificationModal';

const TODO_FALLBACK_STORAGE_KEY = 'buttercup_event_todos_fallback';

function readFallbackTodosMap(): Record<string, EventTodoList[]> {
  try {
    const raw = localStorage.getItem(TODO_FALLBACK_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function getFallbackEventTodos(eventId: string): EventTodoList[] {
  const map = readFallbackTodosMap();
  return Array.isArray(map[eventId]) ? map[eventId] : [];
}

function saveFallbackEventTodos(eventId: string, lists: EventTodoList[]): void {
  try {
    const map = readFallbackTodosMap();
    map[eventId] = lists;
    localStorage.setItem(TODO_FALLBACK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

type TabType = 'overview' | 'services' | 'expenses' | 'feedback' | 'reports';

export const EventDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabType>('overview');

  // Self-Feedback state (supports multiple entries + editing)
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(null);
  const [feedbackTitle, setFeedbackTitle] = useState('');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSavedMsg, setFeedbackSavedMsg] = useState<string | null>(null);

  // Event To-Do Lists state
  const [newTodoListTitle, setNewTodoListTitle] = useState('');
  const [taskInputByListId, setTaskInputByListId] = useState<Record<string, string>>({});
  const [todoError, setTodoError] = useState<string | null>(null);
  const [todoSavedMsg, setTodoSavedMsg] = useState<string | null>(null);
  const [verificationState, setVerificationState] = useState<PaymentVerificationModalState | null>(null);

  // Fetch Event Details
  const { data: event, isLoading: eventLoading } = useQuery({
    queryKey: ['event-details', id],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getEventById(id!);
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .eq('id', id!)
        .single();
      if (error) throw error;
      const ev = data as EventRecord;
      const fallbackPs = getFallbackPaymentStatus(id!);
      return {
        ...ev,
        todo_lists: ev.todo_lists === undefined ? getFallbackEventTodos(id!) : ev.todo_lists,
        payment_status:
          ev.payment_status === 'Completed' || ev.payment_status === 'Pending'
            ? ev.payment_status
            : fallbackPs ?? 'Pending'
      } as EventRecord;
    },
    enabled: !!id
  });

  const effectivePaymentStatus = resolveEventPaymentStatus(event);

  const updatePaymentStatusMutation = useMutation({
    mutationFn: async (nextPaymentStatus: EventPaymentStatus) => {
      if (!event) return;
      saveFallbackPaymentStatus(event.id, nextPaymentStatus);
      const nextEventStatus =
        nextPaymentStatus === 'Pending' && event.status === 'Completed'
          ? 'Not Completed'
          : event.status;

      if (!isLiveSupabase) {
        localStore.saveEvent({
          id: event.id,
          payment_status: nextPaymentStatus,
          status: nextEventStatus
        });
        return;
      }

      const { error } = await supabase
        .from('events')
        .update({ payment_status: nextPaymentStatus, status: nextEventStatus } as any)
        .eq('id', event.id);

      if (error) {
        if (isMissingColumnError(error)) {
          if (nextEventStatus !== event.status) {
            const retry = await supabase.from('events').update({ status: nextEventStatus }).eq('id', event.id);
            if (retry.error) throw retry.error;
          }
        } else {
          throw error;
        }
      }
      await logUserActivity('UPDATE', 'EVENT_PAYMENT_STATUS', event.id, { payment_status: nextPaymentStatus });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-details', id] });
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
    }
  });

  const reopenEventMutation = useMutation({
    mutationFn: async () => {
      if (!event) return;
      if (!isLiveSupabase) {
        localStore.saveEvent({ id: event.id, status: 'Not Completed' });
        return;
      }
      const { error } = await supabase.from('events').update({ status: 'Not Completed' }).eq('id', event.id);
      if (error) throw error;
      await logUserActivity('UPDATE', 'EVENT_REOPEN', event.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-details', id] });
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
    }
  });

  const handleMarkAsComplete = async () => {
    if (!event) return;
    setVerificationState({
      phase: 'checking',
      eventName: event.name,
      message: PAYMENT_CHECK_MESSAGES.checking
    });

    try {
      const checkPaymentPromise = (async (): Promise<EventPaymentStatus> => {
        if (!isLiveSupabase) {
          return resolveEventPaymentStatus(localStore.getEventById(event.id) || event);
        }
        const { data, error } = await supabase
          .from('events')
          .select('*')
          .eq('id', event.id)
          .maybeSingle();
        if (error || !data) {
          return resolveEventPaymentStatus(event);
        }
        return resolveEventPaymentStatus(data as EventRecord);
      })();

      const [resolvedPayment] = await Promise.all([
        checkPaymentPromise,
        new Promise((resolve) => setTimeout(resolve, 650))
      ]);

      if (resolvedPayment !== 'Completed') {
        setVerificationState({
          phase: 'error',
          eventName: event.name,
          message: PAYMENT_CHECK_MESSAGES.pendingError
        });
        return;
      }

      if (!isLiveSupabase) {
        localStore.saveEvent({ id: event.id, status: 'Completed', payment_status: 'Completed' });
      } else {
        const { error } = await supabase
          .from('events')
          .update({ status: 'Completed' })
          .eq('id', event.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'EVENT_COMPLETE', event.id, { name: event.name });
      }

      queryClient.invalidateQueries({ queryKey: ['event-details', id] });
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });

      setVerificationState({
        phase: 'success',
        eventName: event.name,
        message: PAYMENT_CHECK_MESSAGES.success
      });
    } catch (err: any) {
      setVerificationState({
        phase: 'error',
        eventName: event.name,
        message: err?.message || 'Failed to verify payment status.'
      });
    }
  };

  const todoLists: EventTodoList[] = event
    ? event.todo_lists !== undefined
      ? parseEventTodoLists(event)
      : getFallbackEventTodos(id || '')
    : [];

  const persistTodoListsMutation = useMutation({
    mutationFn: async ({ nextLists, successLabel }: { nextLists: EventTodoList[]; successLabel: string }) => {
      if (!isLiveSupabase) {
        localStore.saveEvent({ id: id!, todo_lists: nextLists });
        return successLabel;
      }

      const { data, error } = await supabase
        .from('events')
        .update({ todo_lists: nextLists } as any)
        .eq('id', id!)
        .select('id')
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          saveFallbackEventTodos(id!, nextLists);
          localStore.saveEvent({ id: id!, todo_lists: nextLists });
        } else {
          throw error;
        }
      } else {
        saveFallbackEventTodos(id!, nextLists);
        if (!data) {
          throw new Error('Could not update event record. Please refresh and verify permissions.');
        }
      }

      await logUserActivity('UPDATE', 'EVENT_TODOS', id!);
      return successLabel;
    },
    onSuccess: (successLabel) => {
      queryClient.invalidateQueries({ queryKey: ['event-details', id] });
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      setTodoError(null);
      setTodoSavedMsg(successLabel);
      setTimeout(() => setTodoSavedMsg(null), 2200);
    },
    onError: (err: any) => {
      setTodoError(err?.errors?.[0]?.message || err?.message || 'Failed to update to-do list');
    }
  });

  const handleCreateTodoList = (e: React.FormEvent) => {
    e.preventDefault();
    setTodoError(null);
    const trimmedTitle = newTodoListTitle.trim();
    const parsed = EventTodoListSchema.safeParse({ title: trimmedTitle });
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

  const handleAddTodoTask = (e: React.FormEvent, listId: string) => {
    e.preventDefault();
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
      successLabel: `Marked as ${newStatusLabel}`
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

  const feedbackEntries: EventFeedbackEntry[] = parseEventFeedbackList(event);

  const persistFeedbackListMutation = useMutation({
    mutationFn: async ({ nextList, successLabel }: { nextList: EventFeedbackEntry[]; successLabel: string }) => {
      const serialized = serializeEventFeedbackList(nextList);
      if (!isLiveSupabase) {
        localStore.saveEvent({ id: id!, self_feedback: serialized });
        return successLabel;
      }

      const { data, error } = await supabase
        .from('events')
        .update({ self_feedback: serialized })
        .eq('id', id!)
        .select('id')
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          const fallbackVal = serialized ? `${EVENT_FEEDBACK_FALLBACK_PREFIX}${serialized}` : null;
          const retry = await supabase
            .from('events')
            .update({ description: fallbackVal })
            .eq('id', id!)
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

      await logUserActivity('UPDATE', 'EVENT_FEEDBACK', id!);
      return successLabel;
    },
    onSuccess: (successLabel) => {
      queryClient.invalidateQueries({ queryKey: ['event-details', id] });
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      setEditingFeedbackId(null);
      setFeedbackTitle('');
      setFeedbackNote('');
      setFeedbackError(null);
      setFeedbackSavedMsg(successLabel);
      setTimeout(() => setFeedbackSavedMsg(null), 2500);
    },
    onError: (err: any) => {
      setFeedbackError(err?.errors?.[0]?.message || err?.message || 'Failed to save self-feedback');
    }
  });

  const handleSaveFeedbackEntry = (e: React.FormEvent) => {
    e.preventDefault();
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
    setFeedbackError(null);
    const nextList = feedbackEntries.filter((item) => item.id !== feedbackId);
    if (editingFeedbackId === feedbackId) {
      setEditingFeedbackId(null);
      setFeedbackTitle('');
      setFeedbackNote('');
    }
    persistFeedbackListMutation.mutate({ nextList, successLabel: 'Feedback deleted' });
  };

  // Fetch Event Services
  const { data: services = [] } = useQuery({
    queryKey: ['event-services', id],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getServices(id!);
      const { data, error } = await supabase
        .from('event_services')
        .select('*')
        .eq('event_id', id!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as EventService[];
    },
    enabled: !!id
  });

  // Fetch Event Expenses
  const { data: expenses = [] } = useQuery({
    queryKey: ['event-expenses', id],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getExpenses(id!);
      const { data, error } = await supabase
        .from('event_expenses')
        .select('*')
        .eq('event_id', id!)
        .order('expense_date', { ascending: true });
      if (error) throw error;
      return (data || []) as EventExpense[];
    },
    enabled: !!id
  });

  // Financial Calculations
  const servicesSummary = calculateServicesSummary(services);
  const expensesSummary = calculateExpensesSummary(expenses);
  const financials = calculateEventFinancials(event?.budget || 0, services, expenses);

  // --------------------------------------------------------------------------
  // SERVICE MODAL STATE & MUTATIONS
  // --------------------------------------------------------------------------
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<EventService | null>(null);
  const [deleteConfirmServiceId, setDeleteConfirmServiceId] = useState<string | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [serviceDesc, setServiceDesc] = useState('');
  const [serviceError, setServiceError] = useState<string | null>(null);

  const openAddServiceModal = () => {
    setEditingService(null);
    setServiceName('');
    setCostPrice('');
    setSellingPrice('');
    setServiceDesc('');
    setServiceError(null);
    setIsServiceModalOpen(true);
  };

  const openEditServiceModal = (svc: EventService) => {
    setEditingService(svc);
    setServiceName(svc.service_name);
    setCostPrice(svc.cost_price.toString());
    setSellingPrice(svc.selling_price.toString());
    setServiceDesc(svc.description || '');
    setServiceError(null);
    setIsServiceModalOpen(true);
  };

  const saveServiceMutation = useMutation({
    mutationFn: async () => {
      const validated = EventServiceSchema.parse({
        service_name: serviceName,
        cost_price: Number(costPrice),
        selling_price: Number(sellingPrice),
        description: serviceDesc || null
      });

      if (!isLiveSupabase) {
        localStore.saveService({
          id: editingService?.id,
          event_id: id!,
          ...validated
        });
        return;
      }

      if (editingService) {
        const { error } = await supabase
          .from('event_services')
          .update(validated)
          .eq('id', editingService.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'EVENT_SERVICES', editingService.id, { service: validated.service_name });
      } else {
        const { error } = await supabase
          .from('event_services')
          .insert([{ ...validated, event_id: id! }]);
        if (error) throw error;
        await logUserActivity('CREATE', 'EVENT_SERVICES', id, { service: validated.service_name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-services', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-services'] });
      setIsServiceModalOpen(false);
    },
    onError: (err: any) => {
      setServiceError(err.message || 'Error saving service');
    }
  });

  const deleteServiceMutation = useMutation({
    mutationFn: async (serviceId: string) => {
      if (!isLiveSupabase) {
        localStore.deleteService(serviceId);
        return;
      }
      const { error } = await supabase.from('event_services').delete().eq('id', serviceId);
      if (error) throw error;
      await logUserActivity('DELETE', 'EVENT_SERVICES', serviceId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-services', id] });
      queryClient.invalidateQueries({ queryKey: ['event-expenses', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-services'] });
      setDeleteConfirmServiceId(null);
    }
  });

  // --------------------------------------------------------------------------
  // EXPENSE MODAL STATE & MUTATIONS
  // --------------------------------------------------------------------------
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseOption, setExpenseOption] = useState<'SERVICE_LINKED' | 'CUSTOM'>('SERVICE_LINKED');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [expenseName, setExpenseName] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [expenseDesc, setExpenseDesc] = useState('');
  const [editingExpense, setEditingExpense] = useState<EventExpense | null>(null);
  const [deleteConfirmExpenseId, setDeleteConfirmExpenseId] = useState<string | null>(null);
  const [expenseError, setExpenseError] = useState<string | null>(null);

  const openAddExpenseModal = () => {
    setEditingExpense(null);
    setExpenseOption(services.length > 0 ? 'SERVICE_LINKED' : 'CUSTOM');
    if (services.length > 0) {
      const first = services[0];
      setSelectedServiceId(first.id);
      setExpenseName(first.service_name);
      setExpenseAmount(first.cost_price.toString());
    } else {
      setSelectedServiceId('');
      setExpenseName('');
      setExpenseAmount('');
    }
    setExpenseDate(new Date().toISOString().split('T')[0]);
    setExpenseDesc('');
    setExpenseError(null);
    setIsExpenseModalOpen(true);
  };

  const openEditExpenseModal = (exp: EventExpense) => {
    setEditingExpense(exp);
    setExpenseOption(exp.expense_type);
    setSelectedServiceId(exp.service_id || '');
    setExpenseName(exp.expense_name);
    setExpenseAmount(exp.expense_amount.toString());
    setExpenseDate(exp.expense_date);
    setExpenseDesc(exp.description || '');
    setExpenseError(null);
    setIsExpenseModalOpen(true);
  };

  const handleServiceSelect = (svcId: string) => {
    setSelectedServiceId(svcId);
    const svc = services.find((s) => s.id === svcId);
    if (svc) {
      setExpenseName(svc.service_name);
      setExpenseAmount(svc.cost_price.toString());
    }
  };

  const saveExpenseMutation = useMutation({
    mutationFn: async () => {
      const isEditing = !!editingExpense;
      const validated = EventExpenseSchema.parse({
        expense_name: expenseName,
        expense_amount: Number(expenseAmount),
        expense_date: expenseDate,
        description: expenseDesc || null,
        expense_type: expenseOption,
        service_id: expenseOption === 'SERVICE_LINKED' ? selectedServiceId : null,
        is_edited: isEditing ? true : false
      });

      if (!isLiveSupabase) {
        localStore.saveExpense({
          id: editingExpense?.id,
          event_id: id!,
          ...validated
        });
        return;
      }

      if (editingExpense) {
        const { error } = await supabase
          .from('event_expenses')
          .update({
            expense_name: validated.expense_name,
            expense_amount: validated.expense_amount,
            expense_date: validated.expense_date,
            description: validated.description,
            expense_type: validated.expense_type,
            service_id: validated.service_id,
            is_edited: true
          })
          .eq('id', editingExpense.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'EVENT_EXPENSES', editingExpense.id, { expense: validated.expense_name });
      } else {
        const { error } = await supabase
          .from('event_expenses')
          .insert([{ ...validated, event_id: id!, is_edited: false }]);
        if (error) throw error;
        await logUserActivity('CREATE', 'EVENT_EXPENSES', id, { expense: validated.expense_name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-expenses', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-expenses'] });
      setIsExpenseModalOpen(false);
    },
    onError: (err: any) => {
      setExpenseError(err.message || 'Error saving expense');
    }
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      if (!isLiveSupabase) {
        localStore.deleteExpense(expenseId);
        return;
      }
      const { error } = await supabase.from('event_expenses').delete().eq('id', expenseId);
      if (error) throw error;
      await logUserActivity('DELETE', 'EVENT_EXPENSES', expenseId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-expenses', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-expenses'] });
      setDeleteConfirmExpenseId(null);
    }
  });

  // --------------------------------------------------------------------------
  // PDF REPORT GENERATOR (jsPDF + autotable with Clean Professional Formatting)
  // --------------------------------------------------------------------------
  const downloadPdfReport = () => {
    if (!event) return;
    const doc = new jsPDF();

    // Red Brand Primary Color & Neutral Grays
    const brandRed = [198, 40, 40] as [number, number, number];
    const textDark = [34, 34, 34] as [number, number, number];
    const headerBg = [245, 246, 248] as [number, number, number];
    const borderGray = [229, 231, 235] as [number, number, number];

    // Top Header Banner
    doc.setFillColor(brandRed[0], brandRed[1], brandRed[2]);
    doc.rect(0, 0, 210, 20, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('BUTTERCUP EVENTS', 14, 13);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text('EVENT FINANCIAL STATEMENT', 142, 13);

    // Event Info Block
    doc.setTextColor(textDark[0], textDark[1], textDark[2]);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Event: ${event.name}`, 14, 29);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(75, 85, 99);
    const dateRange =
      event.event_start_date && event.event_end_date && event.event_start_date !== event.event_end_date
        ? `${event.event_start_date} to ${event.event_end_date}`
        : event.event_start_date || event.event_date;
    const customerContacts = getContactList(event.customer_contacts, 'Primary', event.customer_phone);
    doc.text(`Event Date: ${dateRange}`, 14, 35);
    if (event.customer_name) {
      doc.text(`Client Name: ${event.customer_name}`, 14, 41);
    }
    if (customerContacts.length > 0) {
      const phonesStr = customerContacts.map((c) => `${c.name}: ${c.phone}`).join(', ');
      doc.text(`Phone: ${phonesStr}`, 14, 47);
    }

    const cityDisplay = event.city || (event.event_type !== 'TICKETED' ? event.location : '') || '—';
    const areaDisplay = event.area ? `${event.area}, ` : '';
    const locationLine = event.event_type === 'TICKETED'
      ? `${event.location || '—'}${cityDisplay !== '—' ? ` (${areaDisplay}${cityDisplay})` : ''}`
      : `${areaDisplay}${cityDisplay}`;
    doc.text(`${event.event_type === 'TICKETED' ? 'Venue' : 'Location'}: ${locationLine}`, 120, 35);
    doc.text(`Type: ${event.event_type === 'TICKETED' ? 'Ticketed Event' : 'Corporate Event'} · ${event.status}`, 120, 41);
    doc.text(`Statement Date: ${new Date().toLocaleDateString('en-IN')}`, 120, 47);

    // Section 1: Services & Estimates Table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(brandRed[0], brandRed[1], brandRed[2]);
    doc.text('1. PLANNED SERVICES & PRICING', 14, 57);

    const serviceRows = services.map((s) => {
      const margin = roundToTwoDecimals(s.selling_price - s.cost_price);
      return [
        s.service_name,
        formatCurrencyPDF(s.cost_price),
        formatCurrencyPDF(s.selling_price),
        formatCurrencyPDF(margin)
      ];
    });

    autoTable(doc, {
      startY: 61,
      head: [['Service Name', 'Cost Price', 'Selling Price', 'Margin']],
      body: serviceRows.length > 0 ? serviceRows : [['No services recorded', '-', '-', '-']],
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        cellPadding: 3.5,
        lineColor: borderGray,
        lineWidth: 0.1,
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: headerBg,
        textColor: textDark,
        fontStyle: 'bold',
        fontSize: 8.5,
        lineColor: borderGray
      },
      bodyStyles: {
        textColor: textDark
      },
      columnStyles: {
        0: { cellWidth: 72, halign: 'left' },
        1: { cellWidth: 36, halign: 'right' },
        2: { cellWidth: 36, halign: 'right' },
        3: { cellWidth: 38, halign: 'right', fontStyle: 'bold' }
      }
    });

    let currentY = (doc as any).lastAutoTable.finalY + 10;

    // Section 2: Actual Expenses Table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(brandRed[0], brandRed[1], brandRed[2]);
    doc.text('2. ACTUAL EXPENSES PAID', 14, currentY);

    const expenseRows = expenses.map((e) => {
      const linked = services.find((s) => s.id === e.service_id);
      return [
        e.expense_name + (e.is_edited ? ' (Edited)' : ''),
        e.expense_type === 'SERVICE_LINKED' ? 'Service Linked' : 'Custom Expense',
        linked ? linked.service_name : 'Direct Cost',
        e.expense_date,
        formatCurrencyPDF(e.expense_amount)
      ];
    });

    autoTable(doc, {
      startY: currentY + 4,
      head: [['Expense Description', 'Expense Type', 'Linked Service', 'Paid Date', 'Amount Paid']],
      body: expenseRows.length > 0 ? expenseRows : [['No expenses recorded', '-', '-', '-', '-']],
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        cellPadding: 3.5,
        lineColor: borderGray,
        lineWidth: 0.1,
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: headerBg,
        textColor: textDark,
        fontStyle: 'bold',
        fontSize: 8.5,
        lineColor: borderGray
      },
      bodyStyles: {
        textColor: textDark
      },
      columnStyles: {
        0: { cellWidth: 52, halign: 'left' },
        1: { cellWidth: 34, halign: 'left' },
        2: { cellWidth: 36, halign: 'left' },
        3: { cellWidth: 26, halign: 'center' },
        4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' }
      }
    });

    currentY = (doc as any).lastAutoTable.finalY + 11;

    // Section 3: Simple & Clean Financial Summary Table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(brandRed[0], brandRed[1], brandRed[2]);
    doc.text('3. OVERALL PROFIT & LOSS SUMMARY', 14, currentY);

    autoTable(doc, {
      startY: currentY + 4,
      body: [
        ['Total Agreed Budget (Customer Payment)', formatCurrencyPDF(financials.eventBudget)],
        ['Total Estimated Cost for Services', formatCurrencyPDF(financials.totalServiceCost)],
        ['Total Estimated Selling for Services', formatCurrencyPDF(financials.totalServiceSelling)],
        ['Total Estimated Service Margin', formatCurrencyPDF(financials.totalServiceMargin)],
        ['Total Service-Linked Actual Expenses', formatCurrencyPDF(financials.totalServiceLinkedExpenses)],
        ['Total Other / Custom Expenses', formatCurrencyPDF(financials.totalCustomExpenses)],
        ['TOTAL ACTUAL MONEY SPENT', formatCurrencyPDF(financials.totalActualExpenses)],
        ['FINAL REALIZED PROFIT (Budget - Total Spent)', formatCurrencyPDF(financials.finalEventProfit)]
      ],
      theme: 'plain',
      styles: {
        fontSize: 8.5,
        cellPadding: 3,
        lineColor: borderGray,
        lineWidth: 0
      },
      columnStyles: {
        0: { cellWidth: 126, fontStyle: 'normal', textColor: textDark },
        1: { cellWidth: 56, halign: 'right', fontStyle: 'bold', textColor: textDark }
      },
      didParseCell: (data) => {
        if (data.row.index === 6) {
          data.cell.styles.fillColor = [254, 242, 242];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [185, 28, 28]; // Dark red
        }
        if (data.row.index === 7) {
          data.cell.styles.fillColor = [240, 253, 244]; // Light green or light red
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = financials.finalEventProfit >= 0 ? [21, 128, 61] : [185, 28, 28];
          if (financials.finalEventProfit < 0) {
            data.cell.styles.fillColor = [254, 242, 242];
          }
        }
      }
    });

    // Section 4: Self-Feedback (at the very end of PDF, immediately after Amount / P&L section)
    const savedFeedback = formatEventFeedbackText(event);
    let feedbackStartY = (doc as any).lastAutoTable.finalY + 11;
    if (feedbackStartY > 255) {
      doc.addPage();
      feedbackStartY = 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(brandRed[0], brandRed[1], brandRed[2]);
    doc.text('4. SELF-FEEDBACK', 14, feedbackStartY);

    autoTable(doc, {
      startY: feedbackStartY + 4,
      body:
        feedbackEntries.length > 0
          ? feedbackEntries.map((item, idx) => [
              `${idx + 1}. ${item.title ? `[${item.title}] ` : ''}${item.note}`
            ])
          : [[savedFeedback || 'No self-feedback recorded for this event.']],
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        cellPadding: 4,
        lineColor: borderGray,
        lineWidth: 0.1,
        textColor: feedbackEntries.length > 0 ? textDark : [107, 114, 128],
        overflow: 'linebreak'
      },
      columnStyles: {
        0: { cellWidth: 182, halign: 'left' }
      }
    });

    const safeReportName = (event.name || 'event')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .replace(/_+/g, '_');
    doc.save(`${safeReportName}_report.pdf`);
    logUserActivity('CREATE', 'EVENT_REPORT', event.id, { action: 'DOWNLOAD_PDF' });
  };

  if (eventLoading || !event) {
    return <div className="py-12 text-center text-xs text-[#6B7280]">Loading event details...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Back button and Event Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div className="flex items-center gap-3">
          <Link
            to="/events"
            className="p-1.5 border border-[#E5E7EB] rounded-sm text-[#6B7280] hover:text-[#222222] hover:bg-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-[#222222]">{event.name}</h1>
              <span
                className={`px-2 py-0.5 rounded-xs font-semibold text-[11px] ${
                  event.status === 'Completed'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-[#FEF2F2] text-[#C62828]'
                }`}
              >
                {event.status}
              </span>
              <span
                className={`px-2 py-0.5 rounded-xs font-semibold text-[11px] border ${
                  effectivePaymentStatus === 'Completed'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                Payment: {effectivePaymentStatus}
              </span>
            </div>
            <p className="text-xs text-[#6B7280] mt-0.5 flex items-center gap-3">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#C62828]" />
                {event.event_start_date && event.event_end_date && event.event_start_date !== event.event_end_date
                  ? `${event.event_start_date} → ${event.event_end_date}`
                  : event.event_start_date || event.event_date}
              </span>
              {event.location ? (
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-gray-400" />
                  {event.location}
                </span>
              ) : null}
              {event.customer_name ? (
                <span className="flex items-center gap-1 flex-wrap">
                  <Phone className="w-3.5 h-3.5 text-[#C62828]" />
                  <span>{event.customer_name}</span>
                  {getContactList(event.customer_contacts, 'Primary', event.customer_phone).map((c, idx) => (
                    <a
                      key={idx}
                      href={toSafeTelUri(c.phone)}
                      className="font-medium text-[#C62828] hover:underline"
                      title={`Click to call ${c.name}`}
                    >
                      ({c.name}: {c.phone})
                    </a>
                  ))}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {event.status !== 'Completed' ? (
            <button
              type="button"
              onClick={handleMarkAsComplete}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-sm transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark as Complete</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => reopenEventMutation.mutate()}
              disabled={reopenEventMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E7EB] hover:bg-gray-50 text-[#222222] text-xs font-medium rounded-sm transition-colors"
            >
              <span>Mark Not Completed</span>
            </button>
          )}
          <button
            onClick={downloadPdfReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF Report</span>
          </button>
        </div>
      </div>

      {/* Module Back Bar when viewing a specific module */}
      {activeTab !== 'overview' && (() => {
        const metaMap: Record<
          Exclude<TabType, 'overview'>,
          { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
        > = {
          services: {
            label: `Services (${services.length})`,
            badgeClass: 'bg-blue-50 text-blue-600',
            icon: Layers
          },
          expenses: {
            label: `Expenses (${expenses.length})`,
            badgeClass: 'bg-amber-50 text-amber-600',
            icon: CreditCard
          },
          feedback: {
            label: `Self-Feedback (${feedbackEntries.length})`,
            badgeClass: 'bg-pink-50 text-pink-600',
            icon: MessageSquare
          },
          reports: {
            label: 'Reports & PDF',
            badgeClass: 'bg-emerald-50 text-emerald-600',
            icon: Download
          }
        };
        const current = metaMap[activeTab];
        const Icon = current.icon;
        return (
          <div className="flex items-center justify-between bg-white border border-slate-100 rounded-2xl px-4 py-2.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-900 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Overview</span>
            </button>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold ${current.badgeClass}`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{current.label}</span>
            </span>
          </div>
        );
      })()}

      {/* DEFAULT OVERVIEW SCREEN: 1st Card = To-Do List, followed by Other Module Cards & Event Details */}
      {activeTab === 'overview' && (() => {
        const totalTasks = todoLists.reduce((acc, l) => acc + l.items.length, 0);
        const doneTasks = todoLists.reduce(
          (acc, l) => acc + l.items.filter((i) => i.status === 'Completed').length,
          0
        );
        const allTasksDone = totalTasks > 0 && doneTasks === totalTasks;
        const modules = [
          {
            key: 'services' as const,
            title: 'Services',
            badge: `${services.length} ${services.length === 1 ? 'Item' : 'Items'}`,
            icon: Layers,
            iconBg: 'bg-blue-50',
            iconText: 'text-blue-600',
            badgeBg: 'bg-blue-50',
            badgeText: 'text-blue-600'
          },
          {
            key: 'expenses' as const,
            title: 'Expenses',
            badge: `${expenses.length} Logged`,
            icon: CreditCard,
            iconBg: 'bg-amber-50',
            iconText: 'text-amber-600',
            badgeBg: 'bg-amber-50',
            badgeText: 'text-amber-600'
          },
          {
            key: 'feedback' as const,
            title: 'Self-Feedback',
            badge: `${feedbackEntries.length} Notes`,
            icon: MessageSquare,
            iconBg: 'bg-pink-50',
            iconText: 'text-pink-600',
            badgeBg: 'bg-pink-50',
            badgeText: 'text-pink-600'
          },
          {
            key: 'reports' as const,
            title: 'Reports & PDF',
            badge: 'P&L Ready',
            icon: Download,
            iconBg: 'bg-emerald-50',
            iconText: 'text-emerald-600',
            badgeBg: 'bg-emerald-50',
            badgeText: 'text-emerald-600'
          }
        ];

        return (
          <div className="space-y-5">
            {/* 1st Card: Redesigned Event To-Do List Card */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                    <ListTodo className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">To-Do List</h3>
                    <p className="text-xs text-slate-500">
                      Create checklists for this event. Click any task to toggle Pending / Completed.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {todoSavedMsg && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                      {todoSavedMsg}
                    </span>
                  )}
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                      allTasksDone ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {doneTasks}/{totalTasks} Done
                  </span>
                </div>
              </div>

              {todoError && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{todoError}</span>
                </div>
              )}

              <form onSubmit={handleCreateTodoList} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newTodoListTitle}
                  onChange={(e) => setNewTodoListTitle(e.target.value)}
                  placeholder="New to-do list name (e.g. Stage & Sound Setup, Client Coordination)..."
                  className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#C62828] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={persistTodoListsMutation.isPending}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#C62828] hover:bg-[#B71C1C] disabled:opacity-60 text-white text-xs font-semibold rounded-xl transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </form>

              {todoLists.length === 0 ? (
                <div className="py-6 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50">
                  <ListTodo className="w-7 h-7 mx-auto text-slate-300 mb-1.5" />
                  <p className="text-xs text-slate-500">
                    No to-do lists added yet. Create your first list above.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {todoLists.map((list) => {
                    const completedCount = list.items.filter((i) => i.status === 'Completed').length;
                    const totalCount = list.items.length;
                    return (
                      <div
                        key={list.id}
                        className="border border-slate-200 rounded-xl bg-slate-50 flex flex-col justify-between overflow-hidden"
                      >
                        <div className="p-3 bg-white border-b border-slate-100 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-slate-900 truncate">{list.title}</h4>
                            <span className="text-[11px] font-medium text-slate-500">
                              {completedCount} of {totalCount} completed
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                                totalCount > 0 && completedCount === totalCount
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {totalCount > 0 && completedCount === totalCount
                                ? 'Completed'
                                : `${completedCount}/${totalCount}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteTodoList(list.id)}
                              className="p-1 text-slate-400 hover:text-[#C62828] rounded-md transition-colors"
                              title="Delete to-do list"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="p-3 space-y-2 flex-1">
                          {list.items.length === 0 ? (
                            <p className="text-[11px] text-slate-500 italic py-2 text-center">
                              No tasks in this list yet. Add a task description below.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {list.items.map((item) => {
                                const isDone = item.status === 'Completed';
                                return (
                                  <div
                                    key={item.id}
                                    onClick={() => handleToggleTodoItem(list.id, item.id)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(ev) => {
                                      if (ev.key === 'Enter' || ev.key === ' ') {
                                        ev.preventDefault();
                                        handleToggleTodoItem(list.id, item.id);
                                      }
                                    }}
                                    className={`w-full text-left flex items-start justify-between gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                                      isDone
                                        ? 'bg-emerald-50/70 border-emerald-200 hover:bg-emerald-50'
                                        : 'bg-white border-slate-200 hover:border-[#C62828]/50'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2 min-w-0 flex-1">
                                      {isDone ? (
                                        <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                                      ) : (
                                        <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                                      )}
                                      <span
                                        className={`text-xs break-words leading-snug ${
                                          isDone ? 'line-through text-slate-500' : 'text-slate-900 font-medium'
                                        }`}
                                      >
                                        {item.description}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span
                                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                          isDone
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {item.status}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          handleDeleteTodoItem(list.id, item.id);
                                        }}
                                        className="p-0.5 text-slate-400 hover:text-[#C62828]"
                                        title="Remove task"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => handleAddTodoTask(e, list.id)}
                          className="p-2.5 bg-white border-t border-slate-100 flex gap-1.5"
                        >
                          <input
                            type="text"
                            value={taskInputByListId[list.id] || ''}
                            onChange={(e) =>
                              setTaskInputByListId((prev) => ({ ...prev, [list.id]: e.target.value }))
                            }
                            placeholder="Add task description..."
                            className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#C62828]"
                          />
                          <button
                            type="submit"
                            disabled={persistTodoListsMutation.isPending}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white text-[11px] font-semibold rounded-lg transition-colors shrink-0"
                          >
                            + Add Task
                          </button>
                        </form>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Other Module Cards Grid (No separate Overview card) */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Modules</h3>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {modules.map((mod) => {
                  const ModIcon = mod.icon;
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      onClick={() => setActiveTab(mod.key)}
                      className="text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-xs hover:shadow-md hover:border-slate-200 transition-all flex flex-col justify-between min-h-[118px] group"
                    >
                      <div className="flex items-center justify-between w-full">
                        <div
                          className={`w-10 h-10 rounded-xl ${mod.iconBg} ${mod.iconText} flex items-center justify-center`}
                        >
                          <ModIcon className="w-5 h-5" />
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 transition-colors" />
                      </div>

                      <div className="mt-3 space-y-1.5">
                        <div className="text-sm font-bold text-slate-900 truncate">{mod.title}</div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${mod.badgeBg} ${mod.badgeText}`}
                        >
                          {mod.badge}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Financial KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white p-4 border border-slate-100 rounded-2xl shadow-xs">
                <span className="text-[10px] uppercase font-semibold text-slate-500 block">Agreed Budget</span>
                <div className="text-lg font-bold text-slate-900 mt-1">{formatCurrencyINR(financials.eventBudget)}</div>
                <span className="text-[10px] text-slate-500">Customer agreed</span>
              </div>
              <div className="bg-white p-4 border border-slate-100 rounded-2xl shadow-xs">
                <span className="text-[10px] uppercase font-semibold text-slate-500 block">Estimated Service Selling</span>
                <div className="text-lg font-bold text-slate-900 mt-1">{formatCurrencyINR(financials.totalServiceSelling)}</div>
                <span className="text-[10px] text-slate-500">Analytical sum</span>
              </div>
              <div className="bg-white p-4 border border-slate-100 rounded-2xl shadow-xs">
                <span className="text-[10px] uppercase font-semibold text-slate-500 block">Total Actual Expenses</span>
                <div className="text-lg font-bold text-[#C62828] mt-1">{formatCurrencyINR(financials.totalActualExpenses)}</div>
                <span className="text-[10px] text-slate-500">Real cash spent</span>
              </div>
              <div className="bg-white p-4 border border-slate-100 rounded-2xl shadow-xs">
                <span className="text-[10px] uppercase font-semibold text-slate-500 block">Final Event Profit</span>
                <div className={`text-lg font-bold mt-1 ${financials.finalEventProfit >= 0 ? 'text-emerald-700' : 'text-[#C62828]'}`}>
                  {formatCurrencyINR(financials.finalEventProfit)}
                </div>
                <span className="text-[10px] text-slate-500">Budget − Actual Expenses</span>
              </div>
            </div>

            {/* Event Information Card */}
            <div className="bg-white p-5 border border-slate-100 rounded-2xl shadow-xs space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">Event Details</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-1">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Event Type</span>
                  <span className="font-semibold text-slate-900">
                    {event.event_type === 'TICKETED' ? 'Ticketed Event' : 'Corporate Event'}
                  </span>
                </div>
                {event.event_type === 'TICKETED' && event.location ? (
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Venue</span>
                    <span className="font-semibold text-slate-900">{event.location}</span>
                  </div>
                ) : null}
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Area</span>
                  <span className="font-semibold text-slate-900">{event.area || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">City</span>
                  <span className="font-semibold text-slate-900">
                    {event.city || (event.event_type !== 'TICKETED' ? event.location : '') || '—'}
                  </span>
                </div>
                {event.customer_name ? (
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Customer & Phones</span>
                    <div className="font-semibold text-slate-900">{event.customer_name}</div>
                    {getContactList(event.customer_contacts, 'Primary', event.customer_phone).map((c, idx) => (
                      <div key={idx} className="text-[11px] text-slate-500">
                        {c.name}:{' '}
                        <a href={toSafeTelUri(c.phone)} className="text-[#C62828] font-medium hover:underline">
                          {c.phone}
                        </a>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Status</span>
                  <span className="font-semibold text-slate-900">{event.status}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase mb-1">Payment Status</span>
                  <select
                    value={effectivePaymentStatus}
                    onChange={(e) =>
                      updatePaymentStatusMutation.mutate(e.target.value as EventPaymentStatus)
                    }
                    disabled={updatePaymentStatusMutation.isPending}
                    aria-label="Event Payment Status"
                    className={`px-2.5 py-1 rounded-lg font-semibold text-xs border cursor-pointer focus:outline-none ${
                      effectivePaymentStatus === 'Completed'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <option value="Pending">Pending</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB 2: SERVICES */}
      {activeTab === 'services' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-3 border border-[#E5E7EB] rounded-sm">
            <div className="flex gap-4 text-xs">
              <div>
                <span className="text-[#6B7280]">Total Est. Cost: </span>
                <strong className="text-[#222222]">{formatCurrencyINR(servicesSummary.totalServiceCost)}</strong>
              </div>
              <div>
                <span className="text-[#6B7280]">Total Est. Selling: </span>
                <strong className="text-[#222222]">{formatCurrencyINR(servicesSummary.totalServiceSelling)}</strong>
              </div>
              <div>
                <span className="text-[#6B7280]">Total Est. Margin: </span>
                <strong className="text-emerald-700">{formatCurrencyINR(servicesSummary.totalServiceMargin)}</strong>
              </div>
            </div>
            <button
              onClick={openAddServiceModal}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Service</span>
            </button>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Service Name</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Cost Price</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Selling Price</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Estimated Profit</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {services.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#6B7280]">
                      No services added to this event yet.
                    </td>
                  </tr>
                ) : (
                  services.map((svc) => {
                    const margin = roundToTwoDecimals(svc.selling_price - svc.cost_price);
                    return (
                      <tr key={svc.id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-2 px-3 font-medium text-[#222222]">
                          <div>{svc.service_name}</div>
                          {svc.description && <div className="text-[11px] text-[#6B7280]">{svc.description}</div>}
                        </td>
                        <td className="py-2 px-3 text-right text-[#4B5563]">{formatCurrencyINR(svc.cost_price)}</td>
                        <td className="py-2 px-3 text-right text-[#4B5563]">{formatCurrencyINR(svc.selling_price)}</td>
                        <td className="py-2 px-3 text-right font-semibold text-emerald-700">{formatCurrencyINR(margin)}</td>
                        <td className="py-2 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => openEditServiceModal(svc)}
                              className="p-1 text-[#6B7280] hover:text-[#222222] rounded-xs"
                              title="Edit Service"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteConfirmServiceId(svc.id)}
                              className="p-1 text-[#6B7280] hover:text-[#C62828] rounded-xs"
                              title="Delete Service"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: EXPENSES */}
      {activeTab === 'expenses' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center bg-white p-3 border border-[#E5E7EB] rounded-sm gap-2">
            <div className="flex gap-4 text-xs">
              <div>
                <span className="text-[#6B7280]">Service-Linked: </span>
                <strong className="text-[#222222]">{formatCurrencyINR(expensesSummary.totalServiceLinkedExpenses)}</strong>
              </div>
              <div>
                <span className="text-[#6B7280]">Custom Expenses: </span>
                <strong className="text-[#222222]">{formatCurrencyINR(expensesSummary.totalCustomExpenses)}</strong>
              </div>
              <div>
                <span className="text-[#6B7280]">Total Real Spent: </span>
                <strong className="text-[#C62828]">{formatCurrencyINR(expensesSummary.totalActualExpenses)}</strong>
              </div>
            </div>
            <button
              onClick={openAddExpenseModal}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Expense</span>
            </button>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Expense Name</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Type</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Linked Service</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Date</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actual Amount</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                      No expenses logged for this event.
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => {
                    const linked = services.find((s) => s.id === exp.service_id);
                    return (
                      <tr key={exp.id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-2 px-3 font-medium text-[#222222]">
                          <div className="flex items-center gap-1.5">
                            <span>{exp.expense_name}</span>
                            {exp.is_edited && (
                              <span className="px-1.5 py-0.2 bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-semibold rounded-xs">
                                Edited
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-xs font-semibold text-[10px] ${
                              exp.expense_type === 'SERVICE_LINKED'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {exp.expense_type === 'SERVICE_LINKED' ? 'Service Linked' : 'Custom'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-[#4B5563]">{linked ? linked.service_name : '—'}</td>
                        <td className="py-2 px-3 text-[#4B5563]">{exp.expense_date}</td>
                        <td className="py-2 px-3 text-right font-bold text-[#C62828]">
                          {formatCurrencyINR(exp.expense_amount)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => openEditExpenseModal(exp)}
                              className="p-1 text-[#6B7280] hover:text-[#222222] rounded-xs"
                              title="Edit Expense"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteConfirmExpenseId(exp.id)}
                              className="p-1 text-[#6B7280] hover:text-[#C62828] rounded-xs"
                              title="Delete Expense"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: SELF-FEEDBACK */}
      {activeTab === 'feedback' && (
        <div className="space-y-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#222222]">
                  {editingFeedbackId ? 'Edit Event Self-Feedback' : 'Add Event Self-Feedback'}
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Add multiple operational notes, client feedback, or learnings for this event. All entries appear at the end of the PDF report.
                </p>
              </div>
              {feedbackSavedMsg && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-semibold rounded-sm">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{feedbackSavedMsg}</span>
                </span>
              )}
            </div>

            {feedbackError && (
              <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#C62828] text-xs rounded-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{feedbackError}</span>
              </div>
            )}

            <form onSubmit={handleSaveFeedbackEntry} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Topic / Title (Optional)
                </label>
                <input
                  type="text"
                  value={feedbackTitle}
                  onChange={(e) => setFeedbackTitle(e.target.value)}
                  placeholder="e.g., Client Feedback, Vendor Performance, Sound & Stage"
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Feedback Details *
                </label>
                <textarea
                  rows={4}
                  required
                  value={feedbackNote}
                  onChange={(e) => setFeedbackNote(e.target.value)}
                  placeholder="Enter your self-feedback for this event (e.g., vendor performance, client experience, improvements for future events)..."
                  className="w-full p-3 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              <div className="flex justify-end gap-2">
                {editingFeedbackId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFeedbackId(null);
                      setFeedbackTitle('');
                      setFeedbackNote('');
                      setFeedbackError(null);
                    }}
                    className="px-3 py-2 border border-[#E5E7EB] text-xs font-medium rounded-sm hover:bg-gray-50"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={persistFeedbackListMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-semibold rounded-sm disabled:opacity-50"
                >
                  {editingFeedbackId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>
                    {persistFeedbackListMutation.isPending
                      ? 'Saving...'
                      : editingFeedbackId
                        ? 'Update Feedback'
                        : 'Add Feedback'}
                  </span>
                </button>
              </div>
            </form>
          </div>

          {/* Saved Multiple Feedback Entries */}
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm space-y-3">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#222222]">
                Recorded Feedbacks ({feedbackEntries.length})
              </h3>
            </div>

            {feedbackEntries.length === 0 ? (
              <p className="text-xs text-[#6B7280] py-4 text-center">
                No self-feedback recorded for this event yet. Use the form above to add one or more feedback entries.
              </p>
            ) : (
              <div className="space-y-2.5">
                {feedbackEntries.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`p-3.5 border rounded-sm transition-colors ${
                      editingFeedbackId === item.id
                        ? 'border-[#C62828] bg-[#FEF2F2]/40'
                        : 'border-[#E5E7EB] bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#FEF2F2] text-[#C62828] rounded-xs">
                            #{idx + 1}
                          </span>
                          {item.title ? (
                            <span className="text-xs font-bold text-[#222222]">
                              {item.title}
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-[#6B7280]">
                              General Feedback
                            </span>
                          )}
                          <span className="text-[10px] text-[#9CA3AF]">
                            {new Date(item.updated_at || item.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-[#374151] whitespace-pre-wrap leading-relaxed">
                          {item.note}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditFeedbackItem(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#4B5563] hover:text-[#C62828] hover:bg-white border border-transparent hover:border-[#E5E7EB] rounded-sm"
                          title="Edit feedback"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFeedbackItem(item.id)}
                          disabled={persistFeedbackListMutation.isPending}
                          className="p-1 text-gray-400 hover:text-[#C62828]"
                          title="Delete feedback"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: REPORTS */}
      {activeTab === 'reports' && (
        <div className="bg-white p-6 border border-[#E5E7EB] rounded-sm space-y-4">
          <div className="border-b border-[#E5E7EB] pb-3 flex justify-between items-center">
            <div>
              <h2 className="text-sm font-bold text-[#222222]">Event PDF Statement</h2>
              <p className="text-xs text-[#6B7280]">
                Download official event financial summary formatted in Indian Rupees (₹)
              </p>
            </div>
            <button
              onClick={downloadPdfReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </div>

          <div className="p-4 bg-[#F8F8F8] border border-[#E5E7EB] rounded-sm space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-[#E5E7EB]">
              <span>Event Budget (Agreed Client Payment):</span>
              <span className="font-bold text-[#222222]">{formatCurrencyINR(financials.eventBudget)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#E5E7EB]">
              <span>Service-Linked Expenses:</span>
              <span className="font-medium text-[#222222]">{formatCurrencyINR(financials.totalServiceLinkedExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#E5E7EB]">
              <span>Custom Expenses:</span>
              <span className="font-medium text-[#222222]">{formatCurrencyINR(financials.totalCustomExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#E5E7EB] font-bold text-[#C62828]">
              <span>Total Actual Outflow:</span>
              <span>{formatCurrencyINR(financials.totalActualExpenses)}</span>
            </div>
            <div className="flex justify-between py-2 text-sm font-bold text-emerald-700">
              <span>Overall Net Profit:</span>
              <span>{formatCurrencyINR(financials.finalEventProfit)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Service Modal */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingService ? 'Edit Service' : 'Add Event Service'}
              </h2>
              <button onClick={() => setIsServiceModalOpen(false)}>
                <X className="w-4 h-4 text-gray-400" />
              </button>
            </div>

            {serviceError && (
              <div className="p-2 bg-red-50 text-[#C62828] text-xs rounded-sm">{serviceError}</div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveServiceMutation.mutate();
              }}
              className="space-y-2.5 text-xs"
            >
              <div>
                <label className="block font-medium mb-1">Service Name *</label>
                <input
                  type="text"
                  required
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="e.g. Photography & Drone"
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Cost Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Selling Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsServiceModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveServiceMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white rounded-sm font-medium"
                >
                  {saveServiceMutation.isPending ? 'Saving...' : 'Save Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Expense Modal */}
      {isExpenseModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingExpense ? 'Edit Event Expense' : 'Add Event Expense'}
              </h2>
              <button onClick={() => setIsExpenseModalOpen(false)}>
                <X className="w-4 h-4 text-gray-400" />
              </button>
            </div>

            {expenseError && (
              <div className="p-2 bg-red-50 text-[#C62828] text-xs rounded-sm">{expenseError}</div>
            )}

            {/* Option Tabs: Existing Service vs Custom */}
            <div className="flex border border-[#E5E7EB] rounded-sm text-xs">
              <button
                type="button"
                onClick={() => {
                  setExpenseOption('SERVICE_LINKED');
                  if (services.length > 0) handleServiceSelect(services[0].id);
                }}
                disabled={services.length === 0}
                className={`flex-1 py-1.5 text-center font-medium ${
                  expenseOption === 'SERVICE_LINKED'
                    ? 'bg-[#C62828] text-white'
                    : 'text-[#6B7280] hover:bg-gray-50'
                }`}
              >
                1. Select Service
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpenseOption('CUSTOM');
                  setSelectedServiceId('');
                  setExpenseName('');
                  setExpenseAmount('');
                }}
                className={`flex-1 py-1.5 text-center font-medium ${
                  expenseOption === 'CUSTOM'
                    ? 'bg-[#C62828] text-white'
                    : 'text-[#6B7280] hover:bg-gray-50'
                }`}
              >
                2. Custom Expense
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveExpenseMutation.mutate();
              }}
              className="space-y-2.5 text-xs"
            >
              {expenseOption === 'SERVICE_LINKED' && (
                <div>
                  <label className="block font-medium mb-1">Link to Existing Service *</label>
                  <select
                    value={selectedServiceId}
                    onChange={(e) => handleServiceSelect(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm bg-white focus:outline-none focus:border-[#C62828]"
                  >
                    <option value="" disabled>
                      -- Select a Service --
                    </option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.service_name} (Est. {formatCurrencyINR(s.cost_price)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium mb-1">Expense Name *</label>
                <input
                  type="text"
                  required
                  value={expenseName}
                  onChange={(e) => setExpenseName(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Actual Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Expense Date *</label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveExpenseMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white rounded-sm font-medium"
                >
                  {saveExpenseMutation.isPending ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Service Deletion Confirmation Modal */}
      {deleteConfirmServiceId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Confirm Service Deletion</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to remove this service from the event? Any associated expense links will also be unlinked.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmServiceId(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteServiceMutation.mutate(deleteConfirmServiceId)}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expense Deletion Confirmation Modal */}
      {deleteConfirmExpenseId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Confirm Expense Deletion</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to delete this recorded expense? This will permanently affect actual realized cash outflow totals.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmExpenseId(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteExpenseMutation.mutate(deleteConfirmExpenseId)}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <PaymentVerificationModal
        state={verificationState}
        onClose={() => setVerificationState(null)}
      />
    </div>
  );
};
