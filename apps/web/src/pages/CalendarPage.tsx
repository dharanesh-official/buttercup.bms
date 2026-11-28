import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase, isLiveSupabase, localStore } from '../lib/supabase';
import { EventRecord, formatCurrencyINR } from '@buttercup/shared';
import { Calendar as BigCalendar, dateFnsLocalizer, View } from 'react-big-calendar';
import { format, parse, startOfWeek, getDay } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { Calendar as CalendarIcon, Clock, MapPin, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

const locales = {
  'en-US': enUS,
};

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 1 }),
  getDay,
  locales,
});

export const CalendarPage: React.FC = () => {
  const [currentView, setCurrentView] = useState<View>('month');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);

  // Calendar strictly uses the same public.events table as Event Management
  const { data: events = [], isLoading } = useQuery({
    queryKey: ['events-calendar'],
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

  // Map events to react-big-calendar format spanning from event_start_date to event_end_date
  const calendarEvents = events.map((ev) => {
    const startDateStr = ev.event_start_date || ev.event_date;
    const endDateStr = ev.event_end_date || startDateStr;

    const [sYear, sMonth, sDay] = startDateStr.split('-').map(Number);
    const [eYear, eMonth, eDay] = endDateStr.split('-').map(Number);

    const startObj = new Date(sYear, sMonth - 1, sDay, 9, 0, 0);
    const endObj = new Date(eYear, eMonth - 1, eDay, 21, 0, 0);

    return {
      id: ev.id,
      title: ev.name,
      start: startObj,
      end: endObj,
      resource: ev
    };
  });

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Event Calendar</h1>
          <p className="text-xs text-[#6B7280]">
            Unified calendar synchronized directly with Event Management
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/events"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
          >
            <span>Manage Events</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Calendar View Container */}
        <div className="lg:col-span-3 bg-white p-3 border border-[#E5E7EB] rounded-sm">
          <div className="h-[650px]">
            <BigCalendar
              localizer={localizer}
              events={calendarEvents}
              startAccessor="start"
              endAccessor="end"
              view={currentView}
              onView={(view) => setCurrentView(view)}
              date={currentDate}
              onNavigate={(date) => setCurrentDate(date)}
              onSelectEvent={(e) => setSelectedEvent(e.resource)}
              views={['month', 'week', 'day']}
              className="text-xs font-medium"
              popup
              components={{
                event: ({ event }) => (
                  <div
                    className="truncate px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white select-none"
                    title={event.title}
                  >
                    {event.title}
                  </div>
                )
              }}
            />
          </div>
        </div>

        {/* Selected Event Details Sidebar */}
        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#222222] border-b border-[#E5E7EB] pb-2 mb-3">
              Event Details Preview
            </div>

            {selectedEvent ? (
              <div className="space-y-3 text-xs">
                <div>
                  <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                    Event Name
                  </span>
                  <div className="font-bold text-[#222222] text-sm mt-0.5">
                    {selectedEvent.name}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Dates
                    </span>
                    <span className="font-medium text-[#222222] flex items-center gap-1 mt-0.5 text-[11px]">
                      <CalendarIcon className="w-3.5 h-3.5 text-[#C62828] shrink-0" />
                      {selectedEvent.event_start_date && selectedEvent.event_end_date && selectedEvent.event_start_date !== selectedEvent.event_end_date
                        ? `${selectedEvent.event_start_date} to ${selectedEvent.event_end_date}`
                        : selectedEvent.event_start_date || selectedEvent.event_date}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Status
                    </span>
                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded-xs bg-[#FEF2F2] text-[#C62828] font-semibold text-[11px]">
                      {selectedEvent.status}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                    Customer
                  </span>
                  <div className="font-medium text-[#222222] mt-0.5 flex items-center gap-1.5">
                    <span>{selectedEvent.customer_name}</span>
                    <a
                      href={`tel:${selectedEvent.customer_phone}`}
                      className="text-xs text-[#C62828] hover:underline font-semibold"
                      title="Click to call customer"
                    >
                      ({selectedEvent.customer_phone})
                    </a>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                    Location
                  </span>
                  <div className="text-[#4B5563] flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span>{selectedEvent.location}</span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                    Budget
                  </span>
                  <div className="font-bold text-sm text-emerald-700 mt-0.5">
                    {formatCurrencyINR(selectedEvent.budget)}
                  </div>
                </div>

                {selectedEvent.description && (
                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Description
                    </span>
                    <p className="text-gray-600 mt-0.5 line-clamp-3">
                      {selectedEvent.description}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-12 text-[#6B7280] space-y-2">
                <CalendarIcon className="w-8 h-8 mx-auto text-gray-300" />
                <p className="text-xs">Click any event on the calendar to inspect its full details</p>
              </div>
            )}
          </div>

          {selectedEvent && (
            <div className="mt-4 pt-3 border-t border-[#E5E7EB]">
              <Link
                to={`/events/${selectedEvent.id}`}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
              >
                <span>Open Financials & Services</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
