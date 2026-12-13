import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  EventRecord,
  EventPaymentStatus,
  EventSchema,
  EventType,
  Venue,
  ContactEntry,
  PAYMENT_CHECK_MESSAGES,
  getContactList,
  isMissingColumnError,
  normalizeCity,
  mergeCityNames,
  formatCurrencyINR
} from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import { saveCityName, useSavedCities } from '../lib/cities';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import {
  getFallbackPaymentStatus,
  resolveEventPaymentStatus,
  saveFallbackPaymentStatus
} from '../lib/eventPaymentStatus';
import {
  PaymentVerificationModal,
  PaymentVerificationModalState
} from '../components/PaymentVerificationModal';
import { Search, Plus, Trash2, Edit2, AlertCircle, ArrowUpRight, X, Briefcase, Ticket, CheckCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

export const EventsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Form State
  const [eventType, setEventType] = useState<EventType>('CORPORATE');
  const [name, setName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContacts, setCustomerContacts] = useState<ContactEntry[]>([{ name: 'Primary', phone: '' }]);
  const [eventStartDate, setEventStartDate] = useState('');
  const [eventEndDate, setEventEndDate] = useState('');
  const [venueNameInput, setVenueNameInput] = useState('');
  const [showVenueSuggestions, setShowVenueSuggestions] = useState(false);
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [budget, setBudget] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<EventPaymentStatus>('Pending');
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [verificationState, setVerificationState] = useState<PaymentVerificationModalState | null>(null);

  // Fetch Events
  const { data: events = [], isLoading } = useQuery({
    queryKey: ['events-list'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getEvents();
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: true });
      if (error) throw error;
      return ((data || []) as EventRecord[]).map((ev) => ({
        ...ev,
        payment_status:
          ev.payment_status === 'Completed' || ev.payment_status === 'Pending'
            ? ev.payment_status
            : getFallbackPaymentStatus(ev.id) ?? 'Pending'
      }));
    }
  });

  // Fetch Venues for Venue & City suggestions
  const { data: venues = [] } = useQuery({
    queryKey: ['venues-list'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getVenues();
      const { data, error } = await supabase
        .from('venues')
        .select('*')
        .order('name', { ascending: true });
      if (error) return [];
      return (data || []) as Venue[];
    }
  });

  const { data: savedCities = [] } = useSavedCities();

  const existingCities = mergeCityNames(
    savedCities,
    events.map((e) => e.city || (e.event_type !== 'TICKETED' ? (e.location?.includes(',') ? e.location.split(',').pop() : e.location) : '')),
    venues.map((v) => v.city)
  );

  const venueSuggestions = venues.filter((v) =>
    v.name.toLowerCase().includes(venueNameInput.toLowerCase())
  );

  const openAddModalForDate = (targetDate?: string) => {
    setEditingEvent(null);
    setEventType('CORPORATE');
    setName('');
    setCustomerName('');
    setCustomerContacts([{ name: 'Primary', phone: '' }]);
    const effectiveDate = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
      ? targetDate
      : new Date().toISOString().split('T')[0];
    setEventStartDate(effectiveDate);
    setEventEndDate(effectiveDate);
    setVenueNameInput('');
    setShowVenueSuggestions(false);
    setArea('');
    setCity('');
    setBudget('');
    setPaymentStatus('Pending');
    setIsCompleted(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openAddModal = () => openAddModalForDate();

  useEffect(() => {
    const createFlag = searchParams.get('create');
    const prefillDate = searchParams.get('date');
    if (createFlag === '1' && prefillDate && /^\d{4}-\d{2}-\d{2}$/.test(prefillDate)) {
      openAddModalForDate(prefillDate);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openEditModal = (event: EventRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const evType = event.event_type || 'CORPORATE';
    setEditingEvent(event);
    setEventType(evType);
    setName(event.name);
    setCustomerName(event.customer_name || '');
    const existingContacts = getContactList(event.customer_contacts, 'Primary', event.customer_phone);
    setCustomerContacts(existingContacts.length > 0 ? existingContacts : [{ name: 'Primary', phone: '' }]);
    setEventStartDate(event.event_start_date || event.event_date);
    setEventEndDate(event.event_end_date || event.event_start_date || event.event_date);
    setVenueNameInput(evType === 'TICKETED' ? (event.location || '') : '');
    setShowVenueSuggestions(false);
    setArea(event.area || '');
    setCity(normalizeCity(event.city || (evType !== 'TICKETED' ? (event.location || '') : '')));
    setBudget(event.budget ? event.budget.toString() : '');
    setPaymentStatus(resolveEventPaymentStatus(event));
    setIsCompleted(event.status === 'Completed');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleContactChange = (index: number, field: 'name' | 'phone', val: string) => {
    setCustomerContacts((prev) => prev.map((c, i) => (i === index ? { ...c, [field]: val } : c)));
  };

  const addContactRow = () => {
    setCustomerContacts((prev) => [...prev, { name: '', phone: '' }]);
  };

  const removeContactRow = (index: number) => {
    setCustomerContacts((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const effectiveEndDate = eventType === 'TICKETED' ? eventStartDate : eventEndDate;
      const cleanedContacts = customerContacts
        .map((c) => ({ name: c.name.trim() || 'Primary', phone: c.phone.trim() }))
        .filter((c) => c.phone.length > 0);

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

      if (!isLiveSupabase) {
        await saveCityName(validated.city);
        localStore.saveEvent({
          id: editingEvent?.id,
          ...validated
        });
        return;
      }

      await saveCityName(validated.city);

      if (editingEvent) {
        saveFallbackPaymentStatus(editingEvent.id, validated.payment_status);
        const { error } = await supabase
          .from('events')
          .update(validated)
          .eq('id', editingEvent.id);
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.customer_contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to store multiple customer phone numbers.');
            }
            const { event_type: _et, self_feedback: _sf, area: _ar, city: _ct, customer_contacts: _cc, payment_status: _ps, ...legacyPayload } = validated;
            const retry = await supabase.from('events').update(legacyPayload).eq('id', editingEvent.id);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
        await logUserActivity('UPDATE', 'EVENTS', editingEvent.id, { name: validated.name });
      } else {
        const { data, error } = await supabase
          .from('events')
          .insert([validated])
          .select('id')
          .single();
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.customer_contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to store multiple customer phone numbers.');
            }
            const { event_type: _et, self_feedback: _sf, area: _ar, city: _ct, customer_contacts: _cc, payment_status: _ps, ...legacyPayload } = validated;
            const retry = await supabase.from('events').insert([legacyPayload]).select('id').single();
            if (retry.error) throw retry.error;
            saveFallbackPaymentStatus(retry.data.id, validated.payment_status);
            await logUserActivity('CREATE', 'EVENTS', retry.data.id, { name: validated.name });
            return;
          }
          throw error;
        }
        saveFallbackPaymentStatus(data.id, validated.payment_status);
        await logUserActivity('CREATE', 'EVENTS', data.id, { name: validated.name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
      queryClient.invalidateQueries({ queryKey: ['cities'] });
      setIsModalOpen(false);
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Error saving event'));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        localStore.deleteEvent(id);
        return;
      }
      const { error } = await supabase.from('events').delete().eq('id', id);
      if (error) throw error;
      await logUserActivity('DELETE', 'EVENTS', id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
      setDeleteConfirmId(null);
    }
  });

  const updatePaymentStatusMutation = useMutation({
    mutationFn: async ({ ev, nextPaymentStatus }: { ev: EventRecord; nextPaymentStatus: EventPaymentStatus }) => {
      saveFallbackPaymentStatus(ev.id, nextPaymentStatus);
      const nextEventStatus =
        nextPaymentStatus === 'Pending' && ev.status === 'Completed'
          ? 'Not Completed'
          : ev.status;

      if (!isLiveSupabase) {
        localStore.saveEvent({
          id: ev.id,
          payment_status: nextPaymentStatus,
          status: nextEventStatus
        });
        return;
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
      await logUserActivity('UPDATE', 'EVENT_PAYMENT_STATUS', ev.id, { payment_status: nextPaymentStatus });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['event-details'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
    }
  });

  const handleMarkAsComplete = async (ev: EventRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setVerificationState({
      phase: 'checking',
      eventName: ev.name,
      message: PAYMENT_CHECK_MESSAGES.checking
    });

    try {
      const checkPaymentPromise = (async (): Promise<EventPaymentStatus> => {
        if (!isLiveSupabase) {
          return resolveEventPaymentStatus(localStore.getEventById(ev.id) || ev);
        }
        const { data, error } = await supabase
          .from('events')
          .select('*')
          .eq('id', ev.id)
          .maybeSingle();
        if (error || !data) {
          return resolveEventPaymentStatus(ev);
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
          eventName: ev.name,
          message: PAYMENT_CHECK_MESSAGES.pendingError
        });
        return;
      }

      if (!isLiveSupabase) {
        localStore.saveEvent({ id: ev.id, status: 'Completed', payment_status: 'Completed' });
      } else {
        const { error } = await supabase
          .from('events')
          .update({ status: 'Completed' })
          .eq('id', ev.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'EVENT_COMPLETE', ev.id, { name: ev.name });
      }

      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['event-details'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });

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

  const filteredEvents = events.filter((ev) => {
    const q = searchTerm.toLowerCase();
    const contacts = getContactList(ev.customer_contacts, 'Primary', ev.customer_phone);
    const matchesSearch =
      ev.name.toLowerCase().includes(q) ||
      (ev.customer_name || '').toLowerCase().includes(q) ||
      contacts.some((c) => c.name.toLowerCase().includes(q) || c.phone.includes(searchTerm)) ||
      (ev.area || '').toLowerCase().includes(q) ||
      (ev.city || '').toLowerCase().includes(q) ||
      (ev.location || '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'ALL' || ev.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Event Management</h1>
          <p className="text-xs text-[#6B7280]">
            Complete event operations, financial budgets, and client tracking
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>New Event</span>
        </button>
      </div>

      {/* Search and Filters */}
      <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
          <input
            type="text"
            placeholder="Search by event title, client name, phone, area, city or venue..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-1.5 border border-[#E5E7EB] text-xs rounded-sm text-[#222222] focus:outline-none focus:border-[#C62828]"
        >
          <option value="ALL">All Statuses</option>
          <option value="Not Completed">Not Completed</option>
          <option value="Completed">Completed</option>
        </select>
      </div>

      {/* Events Table */}
      <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Event Title</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Type</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Date</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Customer</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Area / City</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Payment Status</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Status</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Budget</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {filteredEvents.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-[#6B7280]">
                  {isLoading ? 'Loading events...' : 'No events found'}
                </td>
              </tr>
            ) : (
              filteredEvents.map((ev) => {
                const isTicketed = ev.event_type === 'TICKETED';
                const evContacts = getContactList(ev.customer_contacts, 'Primary', ev.customer_phone);
                const areaCityDisplay = isTicketed
                  ? [ev.location, ev.area, ev.city].filter(Boolean).join(', ')
                  : [ev.area, ev.city || ev.location].filter(Boolean).join(', ');

                return (
                  <tr key={ev.id} className="hover:bg-[#FDF2F2]/40 transition-colors">
                    <td className="py-2 px-3">
                      <Link
                        to={`/events/${ev.id}`}
                        className="font-semibold text-[#222222] hover:text-[#C62828] flex items-center gap-1"
                      >
                        <span>{ev.name}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
                      </Link>
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-xs font-semibold text-[10px] ${
                          isTicketed
                            ? 'bg-purple-50 text-purple-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {isTicketed ? 'Ticketed' : 'Corporate'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[#4B5563]">
                      {ev.event_start_date && ev.event_end_date && ev.event_start_date !== ev.event_end_date
                        ? `${ev.event_start_date} → ${ev.event_end_date}`
                        : ev.event_start_date || ev.event_date}
                    </td>
                    <td className="py-2 px-3 text-[#4B5563]">
                      {ev.customer_name ? (
                        <div>
                          <div className="font-medium text-[#222222]">{ev.customer_name}</div>
                          {evContacts.map((c, idx) => (
                            <div key={idx} className="flex items-center gap-1 text-[11px]">
                              <span className="text-[#6B7280]">{c.name}:</span>
                              <a
                                href={`tel:${c.phone}`}
                                className="text-[#C62828] hover:underline font-medium"
                                title={`Click to call ${c.name}`}
                              >
                                {c.phone}
                              </a>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[#4B5563]">{areaCityDisplay || '—'}</td>
                    <td className="py-2 px-3">
                      <select
                        value={resolveEventPaymentStatus(ev)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          updatePaymentStatusMutation.mutate({
                            ev,
                            nextPaymentStatus: e.target.value as EventPaymentStatus
                          })
                        }
                        aria-label={`Payment status for ${ev.name}`}
                        className={`px-2 py-0.5 rounded-xs font-semibold text-[11px] border cursor-pointer focus:outline-none ${
                          resolveEventPaymentStatus(ev) === 'Completed'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        <option value="Pending">Pending</option>
                        <option value="Completed">Completed</option>
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-xs font-semibold text-[11px] ${
                          ev.status === 'Completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-[#FEF2F2] text-[#C62828]'
                        }`}
                      >
                        {ev.status === 'Completed' ? 'Completed' : 'Not Completed'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-medium text-[#222222]">
                      {formatCurrencyINR(ev.budget)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {ev.status !== 'Completed' && (
                          <button
                            type="button"
                            onClick={(e) => handleMarkAsComplete(ev, e)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs transition-colors mr-1"
                            title="Mark as Complete"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Mark as Complete</span>
                          </button>
                        )}
                        <button
                          onClick={(e) => openEditModal(ev, e)}
                          className="p-1 text-[#6B7280] hover:text-[#222222] rounded-xs"
                          title="Edit Event"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteConfirmId(ev.id);
                          }}
                          className="p-1 text-[#6B7280] hover:text-[#C62828] rounded-xs"
                          title="Delete Event"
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

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Confirm Event Deletion</h3>
            <p className="text-xs text-[#6B7280]">
              Deleting this event will automatically delete all linked services and recorded expenses. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(deleteConfirmId)}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Event Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingEvent ? 'Edit Event Details' : 'Create New Event'}
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-black">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-red-50 border border-red-200 text-[#C62828] text-xs rounded-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-3"
            >
              {/* Event Type Selector */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1.5">
                  Event Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEventType('CORPORATE');
                      setShowVenueSuggestions(false);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-sm border text-xs font-semibold transition-colors ${
                      eventType === 'CORPORATE'
                        ? 'bg-[#FEF2F2] border-[#C62828] text-[#C62828]'
                        : 'bg-white border-[#E5E7EB] text-[#6B7280] hover:bg-gray-50'
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Corporate Event</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEventType('TICKETED');
                      setShowVenueSuggestions(false);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-sm border text-xs font-semibold transition-colors ${
                      eventType === 'TICKETED'
                        ? 'bg-[#FEF2F2] border-[#C62828] text-[#C62828]'
                        : 'bg-white border-[#E5E7EB] text-[#6B7280] hover:bg-gray-50'
                    }`}
                  >
                    <Ticket className="w-3.5 h-3.5" />
                    <span>Ticketed Event</span>
                  </button>
                </div>
              </div>

              {eventType === 'CORPORATE' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Event Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Deshmukh Grand Wedding"
                      className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Customer Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Ananya Deshmukh"
                      className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                    />
                  </div>

                  {/* Multiple Labeled Customer Phone Numbers */}
                  <div className="space-y-2 bg-[#F8FAFC] p-2.5 border border-[#E5E7EB] rounded-sm">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-[#222222]">
                        Customer Phone Numbers *
                      </label>
                      <button
                        type="button"
                        onClick={addContactRow}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Phone Number</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {customerContacts.map((c, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-5">
                            <input
                              type="text"
                              required
                              value={c.name}
                              onChange={(e) => handleContactChange(idx, 'name', e.target.value)}
                              placeholder="Label (e.g. Primary, Office)"
                              className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                            />
                          </div>
                          <div className={customerContacts.length > 1 ? 'col-span-6' : 'col-span-7'}>
                            <input
                              type="tel"
                              required
                              value={c.phone}
                              onChange={(e) => handleContactChange(idx, 'phone', e.target.value)}
                              placeholder="e.g. 9871122334"
                              className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                            />
                          </div>
                          {customerContacts.length > 1 && (
                            <div className="col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => removeContactRow(idx)}
                                className="p-1 text-gray-400 hover:text-[#C62828]"
                                title="Remove phone"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Event Start Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={eventStartDate}
                        onChange={(e) => {
                          setEventStartDate(e.target.value);
                          if (!eventEndDate || eventEndDate < e.target.value) {
                            setEventEndDate(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Event End Date *
                      </label>
                      <input
                        type="date"
                        required
                        min={eventStartDate}
                        value={eventEndDate}
                        onChange={(e) => setEventEndDate(e.target.value)}
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Area (Optional)
                      </label>
                      <input
                        type="text"
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="e.g. Palayapalayam"
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                    <CityAutocompleteInput
                      value={city}
                      onChange={setCity}
                      cities={existingCities}
                      label="City * (Mandatory)"
                      placeholder="e.g. MUMBAI, ERODE"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Agreed Budget (₹) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      placeholder="150000"
                      className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* Ticketed Event: Event Title, Venue, Date + Separate Area (Optional) & City * + Optional Budget */}
                  <div>
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Event Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Live Music Concert Night"
                      className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                    />
                  </div>

                  <div className="relative">
                    <label className="block text-xs font-medium text-[#222222] mb-1">
                      Venue *
                    </label>
                    <input
                      type="text"
                      required
                      value={venueNameInput}
                      onFocus={() => setShowVenueSuggestions(true)}
                      onChange={(e) => {
                        setVenueNameInput(e.target.value);
                        setShowVenueSuggestions(true);
                      }}
                      placeholder="e.g. Sengunthar Kalyana Mandapam"
                      className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                    />

                    {showVenueSuggestions && venueSuggestions.length > 0 && (
                      <div className="absolute z-10 w-full mt-1 bg-white border border-[#E5E7EB] rounded-sm shadow-md max-h-36 overflow-y-auto">
                        {venueSuggestions.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setVenueNameInput(v.name);
                              if (!area && v.area) setArea(v.area);
                              if (!city && v.city) setCity(v.city);
                              setShowVenueSuggestions(false);
                            }}
                            className="w-full text-left px-3 py-1.5 text-xs text-[#222222] hover:bg-[#FEF2F2] hover:text-[#C62828] border-b border-gray-50 last:border-none flex justify-between items-center"
                          >
                            <span>{v.name}</span>
                            <span className="text-[10px] text-gray-400">{v.city}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Area (Optional)
                      </label>
                      <input
                        type="text"
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="e.g. Palayapalayam"
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                    <CityAutocompleteInput
                      value={city}
                      onChange={setCity}
                      cities={existingCities}
                      label="City * (Mandatory)"
                      placeholder="e.g. ERODE"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={eventStartDate}
                        onChange={(e) => {
                          setEventStartDate(e.target.value);
                          setEventEndDate(e.target.value);
                        }}
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#222222] mb-1">
                        Budget (₹) (Optional)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Payment Status Selector */}
              <div className="bg-[#F8F8F8] border border-[#E5E7EB] p-3 rounded-sm space-y-1.5">
                <label className="block text-xs font-bold text-[#222222]">
                  Payment Status *
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => {
                    const nextPs = e.target.value as EventPaymentStatus;
                    setPaymentStatus(nextPs);
                    setFormError(null);
                    if (nextPs === 'Pending' && isCompleted) {
                      setIsCompleted(false);
                    }
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-[#E5E7EB] text-xs font-semibold rounded-sm focus:outline-none focus:border-[#C62828]"
                >
                  <option value="Pending">Pending</option>
                  <option value="Completed">Completed</option>
                </select>
                <p className="text-[11px] text-[#6B7280]">
                  Events can only be marked as Completed when Payment Status is Completed.
                </p>
              </div>

              {/* Event Completion Toggle */}
              <div className="bg-[#F8F8F8] border border-[#E5E7EB] p-3 rounded-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-[#222222] block">
                      Event Progress Status
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      {isCompleted
                        ? 'Event is marked as COMPLETED (All operations finished)'
                        : 'Event is NOT COMPLETED (Ongoing or upcoming planning)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isCompleted && paymentStatus !== 'Completed') {
                        setFormError(PAYMENT_CHECK_MESSAGES.pendingError);
                        return;
                      }
                      setFormError(null);
                      setIsCompleted(!isCompleted);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      isCompleted ? 'bg-emerald-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        isCompleted ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C] disabled:opacity-50"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Event'}
                </button>
              </div>
            </form>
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
