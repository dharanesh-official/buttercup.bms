import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  EventRecord,
  EventService,
  EventExpense,
  EventFeedbackEntry,
  EventFeedbackEntrySchema,
  EventServiceSchema,
  EventExpenseSchema,
  EVENT_FEEDBACK_FALLBACK_PREFIX,
  parseEventFeedbackList,
  serializeEventFeedbackList,
  formatEventFeedbackText,
  getContactList,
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
  MessageSquare,
  Save
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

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
      return data as EventRecord;
    },
    enabled: !!id
  });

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
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#222222]">{event.name}</h1>
              <span className="px-2 py-0.5 rounded-xs bg-[#FEF2F2] text-[#C62828] font-semibold text-[11px]">
                {event.status}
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
                      href={`tel:${c.phone}`}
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

        <button
          onClick={downloadPdfReport}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>Download PDF Report</span>
        </button>
      </div>

      {/* Internal Module Tabs */}
      <div className="flex overflow-x-auto border-b border-[#E5E7EB] bg-white rounded-t-sm px-2">
        {[
          { key: 'overview', label: '1. Overview', icon: FileText },
          { key: 'services', label: `2. Services (${services.length})`, icon: Layers },
          { key: 'expenses', label: `3. Expenses (${expenses.length})`, icon: CreditCard },
          { key: 'feedback', label: `4. Self-Feedback (${feedbackEntries.length})`, icon: MessageSquare },
          { key: 'reports', label: '5. Reports & PDF', icon: Download }
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as TabType)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-[#C62828] text-[#C62828] font-semibold'
                : 'border-transparent text-[#6B7280] hover:text-[#222222]'
            }`}
          >
            <tab.icon className="w-3.5 h-3.5" />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm">
              <span className="text-[10px] uppercase font-semibold text-[#6B7280] block">Agreed Budget</span>
              <div className="text-lg font-bold text-[#222222] mt-0.5">{formatCurrencyINR(financials.eventBudget)}</div>
              <span className="text-[10px] text-[#6B7280]">Customer agreed</span>
            </div>
            <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm">
              <span className="text-[10px] uppercase font-semibold text-[#6B7280] block">Estimated Service Selling</span>
              <div className="text-lg font-bold text-[#222222] mt-0.5">{formatCurrencyINR(financials.totalServiceSelling)}</div>
              <span className="text-[10px] text-[#6B7280]">Analytical sum</span>
            </div>
            <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm">
              <span className="text-[10px] uppercase font-semibold text-[#6B7280] block">Total Actual Expenses</span>
              <div className="text-lg font-bold text-[#C62828] mt-0.5">{formatCurrencyINR(financials.totalActualExpenses)}</div>
              <span className="text-[10px] text-[#6B7280]">Real cash spent</span>
            </div>
            <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm">
              <span className="text-[10px] uppercase font-semibold text-[#6B7280] block">Final Event Profit</span>
              <div className={`text-lg font-bold mt-0.5 ${financials.finalEventProfit >= 0 ? 'text-emerald-700' : 'text-[#C62828]'}`}>
                {formatCurrencyINR(financials.finalEventProfit)}
              </div>
              <span className="text-[10px] text-[#6B7280]">Budget − Actual Expenses</span>
            </div>
          </div>

          <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#222222]">Event Details</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-1">
              <div>
                <span className="text-[#6B7280] block text-[10px] uppercase">Event Type</span>
                <span className="font-semibold text-[#222222]">
                  {event.event_type === 'TICKETED' ? 'Ticketed Event' : 'Corporate Event'}
                </span>
              </div>
              {event.event_type === 'TICKETED' && event.location ? (
                <div>
                  <span className="text-[#6B7280] block text-[10px] uppercase">Venue</span>
                  <span className="font-semibold text-[#222222]">{event.location}</span>
                </div>
              ) : null}
              <div>
                <span className="text-[#6B7280] block text-[10px] uppercase">Area</span>
                <span className="font-semibold text-[#222222]">{event.area || '—'}</span>
              </div>
              <div>
                <span className="text-[#6B7280] block text-[10px] uppercase">City</span>
                <span className="font-semibold text-[#222222]">
                  {event.city || (event.event_type !== 'TICKETED' ? event.location : '') || '—'}
                </span>
              </div>
              {event.customer_name ? (
                <div>
                  <span className="text-[#6B7280] block text-[10px] uppercase">Customer & Phones</span>
                  <div className="font-semibold text-[#222222]">{event.customer_name}</div>
                  {getContactList(event.customer_contacts, 'Primary', event.customer_phone).map((c, idx) => (
                    <div key={idx} className="text-[11px] text-[#6B7280]">
                      {c.name}:{' '}
                      <a href={`tel:${c.phone}`} className="text-[#C62828] font-medium hover:underline">
                        {c.phone}
                      </a>
                    </div>
                  ))}
                </div>
              ) : null}
              <div>
                <span className="text-[#6B7280] block text-[10px] uppercase">Status</span>
                <span className="font-semibold text-[#222222]">{event.status}</span>
              </div>
            </div>
          </div>
        </div>
      )}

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
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  >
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
    </div>
  );
};
