import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  EventRecord,
  EventSchema,
  EventStatus,
  normalizeCity,
  formatCurrencyINR
} from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import { Search, Plus, Trash2, Edit2, AlertCircle, ArrowUpRight, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export const EventsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [eventStartDate, setEventStartDate] = useState('');
  const [eventEndDate, setEventEndDate] = useState('');
  const [location, setLocation] = useState('');
  const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
  const [budget, setBudget] = useState('');
  const [description, setDescription] = useState('');
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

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
      return (data || []) as EventRecord[];
    }
  });

  const existingLocations = Array.from(new Set(events.map((e) => e.location).filter(Boolean))) as string[];
  const suggestedLocations = existingLocations.filter((l) =>
    l.includes(normalizeCity(location))
  );

  const openAddModal = () => {
    setEditingEvent(null);
    setName('');
    setCustomerName('');
    setCustomerPhone('');
    const today = new Date().toISOString().split('T')[0];
    setEventStartDate(today);
    setEventEndDate(today);
    setLocation('');
    setShowLocationSuggestions(false);
    setBudget('');
    setDescription('');
    setIsCompleted(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (event: EventRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingEvent(event);
    setName(event.name);
    setCustomerName(event.customer_name);
    setCustomerPhone(event.customer_phone);
    setEventStartDate(event.event_start_date || event.event_date);
    setEventEndDate(event.event_end_date || event.event_date);
    setLocation(event.location);
    setShowLocationSuggestions(false);
    setBudget(event.budget.toString());
    setDescription(event.description || '');
    setIsCompleted(event.status === 'Completed');
    setFormError(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const validated = EventSchema.parse({
        name,
        customer_name: customerName,
        customer_phone: customerPhone,
        event_start_date: eventStartDate,
        event_end_date: eventEndDate,
        event_date: eventStartDate,
        location,
        budget: Number(budget),
        description: description || null,
        status: isCompleted ? 'Completed' : 'Not Completed'
      });

      if (!isLiveSupabase) {
        localStore.saveEvent({
          id: editingEvent?.id,
          ...validated
        });
        return;
      }

      if (editingEvent) {
        const { error } = await supabase
          .from('events')
          .update(validated)
          .eq('id', editingEvent.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'EVENTS', editingEvent.id, { name: validated.name });
      } else {
        const { data, error } = await supabase
          .from('events')
          .insert([validated])
          .select('id')
          .single();
        if (error) throw error;
        await logUserActivity('CREATE', 'EVENTS', data.id, { name: validated.name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events-list'] });
      queryClient.invalidateQueries({ queryKey: ['events-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-events'] });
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

  const filteredEvents = events.filter((ev) => {
    const matchesSearch =
      ev.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      ev.customer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      ev.customer_phone.includes(searchTerm) ||
      ev.location.toLowerCase().includes(searchTerm.toLowerCase());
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
            placeholder="Search by event, client name, phone, or venue..."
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
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Event Name</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Date</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Customer</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Location</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Status</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Agreed Budget</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {filteredEvents.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#6B7280]">
                  {isLoading ? 'Loading events...' : 'No events found'}
                </td>
              </tr>
            ) : (
              filteredEvents.map((ev) => (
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
                  <td className="py-2 px-3 text-[#4B5563]">
                    {ev.event_start_date && ev.event_end_date && ev.event_start_date !== ev.event_end_date
                      ? `${ev.event_start_date} → ${ev.event_end_date}`
                      : ev.event_start_date || ev.event_date}
                  </td>
                  <td className="py-2 px-3 text-[#4B5563]">
                    <div>{ev.customer_name}</div>
                    <a
                      href={`tel:${ev.customer_phone}`}
                      className="text-xs text-[#C62828] hover:underline font-medium"
                      title="Click to call customer"
                    >
                      {ev.customer_phone}
                    </a>
                  </td>
                  <td className="py-2 px-3 text-[#4B5563]">{ev.location}</td>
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
              ))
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
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-md w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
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

              <div className="grid grid-cols-2 gap-2">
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
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Customer Phone *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 9871122334"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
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
                <div className="relative">
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Location / City * (Alphabets only, auto-converted to uppercase)
                  </label>
                  <input
                    type="text"
                    required
                    value={location}
                    onFocus={() => setShowLocationSuggestions(true)}
                    onChange={(e) => {
                      const clean = normalizeCity(e.target.value);
                      setLocation(clean);
                      setShowLocationSuggestions(true);
                    }}
                    placeholder="e.g. MUMBAI, CHENNAI"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs font-mono uppercase rounded-sm focus:outline-none focus:border-[#C62828]"
                  />

                  {showLocationSuggestions && suggestedLocations.length > 0 && (
                    <div className="absolute z-10 w-full mt-1 bg-white border border-[#E5E7EB] rounded-sm shadow-md max-h-36 overflow-y-auto">
                      {suggestedLocations.map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          onClick={() => {
                            setLocation(loc);
                            setShowLocationSuggestions(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-xs text-[#222222] hover:bg-[#FEF2F2] hover:text-[#C62828] border-b border-gray-50 last:border-none flex justify-between items-center"
                        >
                          <span>{loc}</span>
                          <span className="text-[10px] text-gray-400">Existing</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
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
                    onClick={() => setIsCompleted(!isCompleted)}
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

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Description / Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Special client requirements, decor themes, etc."
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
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
    </div>
  );
};
