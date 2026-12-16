import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isLiveSupabase, localStore } from '../lib/supabase';
import {
  CalendarTask,
  EventRecord,
  formatEventFeedbackText,
  getContactList,
  formatCurrencyINR,
  getHolidayForDate,
  getMuhurthamForDate,
  getHolidaysInMonth,
  getMuhurthamsInMonth,
  toSafeTelUri
} from '@buttercup/shared';
import { ThaliIcon } from '../components/ThaliIcon';
import {
  Calendar as BigCalendar,
  dateFnsLocalizer,
  View,
  SlotInfo
} from 'react-big-calendar';
import { format, parse, startOfWeek, getDay } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import {
  Calendar as CalendarIcon,
  MapPin,
  ArrowRight,
  CheckSquare,
  Plus,
  Trash2,
  X,
  FolderPlus,
  ListTodo
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { createCalendarTask, deleteCalendarTask, fetchCalendarTasks } from '../lib/calendarTasks';

const locales = {
  'en-US': enUS
};

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 1 }),
  getDay,
  locales
});

type CalendarEntry =
  | {
      id: string;
      kind: 'event';
      title: string;
      start: Date;
      end: Date;
      allDay?: boolean;
      resource: EventRecord;
    }
  | {
      id: string;
      kind: 'task';
      title: string;
      start: Date;
      end: Date;
      allDay: boolean;
      resource: CalendarTask;
    };

export const CalendarPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [currentView, setCurrentView] = useState<View>('month');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
  const [selectedTask, setSelectedTask] = useState<CalendarTask | null>(null);
  const [selectedDayStr, setSelectedDayStr] = useState<string>(
    format(new Date(), 'yyyy-MM-dd')
  );

  // Date Cell Click Action Modal State
  const [actionDateStr, setActionDateStr] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'choose' | 'task'>('choose');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskError, setTaskError] = useState<string | null>(null);

  // Calendar strictly uses Events and Calendar Tasks (no Artist/Venue enquiry dates)
  const { data: events = [], isLoading: eventsLoading } = useQuery({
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

  const { data: tasks = [] } = useQuery({
    queryKey: ['calendar-tasks'],
    queryFn: fetchCalendarTasks
  });

  const isLoading = eventsLoading;

  const createTaskMutation = useMutation({
    mutationFn: async () => {
      if (!actionDateStr) throw new Error('No date selected');
      return createCalendarTask({
        task_date: actionDateStr,
        description: taskDescription
      });
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['calendar-tasks'] });
      setSelectedDayStr(created.task_date);
      setSelectedEvent(null);
      setSelectedTask(created);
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
    mutationFn: deleteCalendarTask,
    onSuccess: (_res, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ['calendar-tasks'] });
      if (selectedTask?.id === deletedId) {
        setSelectedTask(null);
      }
    }
  });

  const openDateActionModal = (dateStr: string) => {
    setSelectedDayStr(dateStr);
    setActionDateStr(dateStr);
    setActionMode('choose');
    setTaskDescription('');
    setTaskError(null);
  };

  const handleSelectSlot = (slotInfo: SlotInfo) => {
    const clickedDate = format(slotInfo.start, 'yyyy-MM-dd');
    openDateActionModal(clickedDate);
  };

  const handleDrillDown = (date: Date) => {
    const clickedDate = format(date, 'yyyy-MM-dd');
    openDateActionModal(clickedDate);
  };

  // Map events and calendar tasks to react-big-calendar entries
  const eventEntries: CalendarEntry[] = events.map((ev) => {
    const startDateStr = ev.event_start_date || ev.event_date;
    const endDateStr = ev.event_end_date || startDateStr;

    const [sYear, sMonth, sDay] = startDateStr.split('-').map(Number);
    const [eYear, eMonth, eDay] = endDateStr.split('-').map(Number);

    const startObj = new Date(sYear, sMonth - 1, sDay, 9, 0, 0);
    const endObj = new Date(eYear, eMonth - 1, eDay, 21, 0, 0);

    return {
      id: ev.id,
      kind: 'event',
      title: ev.name,
      start: startObj,
      end: endObj,
      resource: ev
    };
  });

  const taskEntries: CalendarEntry[] = tasks.map((t) => {
    const [y, m, d] = t.task_date.split('-').map(Number);
    const startObj = new Date(y, m - 1, d, 0, 0, 0);
    const endObj = new Date(y, m - 1, d, 23, 59, 0);

    return {
      id: t.id,
      kind: 'task',
      title: `Task: ${t.description}`,
      start: startObj,
      end: endObj,
      allDay: true,
      resource: t
    };
  });

  const calendarEntries: CalendarEntry[] = [...eventEntries, ...taskEntries];
  const dayTasks = tasks.filter((t) => t.task_date === selectedDayStr);
  const selectedHoliday = getHolidayForDate(selectedDayStr);
  const selectedMuhurtham = getMuhurthamForDate(selectedDayStr);
  const monthHolidays = getHolidaysInMonth(currentDate.getFullYear(), currentDate.getMonth());
  const monthMuhurthams = getMuhurthamsInMonth(currentDate.getFullYear(), currentDate.getMonth());

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Event Calendar</h1>
          <p className="text-xs text-[#6B7280]">
            Click any date cell to create an Event or Task • Synchronized with Event Management
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#6B7280]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#C62828] inline-block" /> Events
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1D4ED8] inline-block" /> Tasks
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded-[2px] bg-[#EDE9FE] text-[#6D28D9] border border-[#C4B5FD] text-[9px] font-bold leading-none">
                Holiday
              </span>
              <span>TN Govt Holiday</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <ThaliIcon size={14} />
              <span>Muhurtham</span>
            </span>
          </div>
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
            <BigCalendar<CalendarEntry>
              localizer={localizer}
              events={calendarEntries}
              startAccessor="start"
              endAccessor="end"
              view={currentView}
              onView={(view) => setCurrentView(view)}
              date={currentDate}
              onNavigate={(date) => setCurrentDate(date)}
              selectable
              onSelectSlot={handleSelectSlot}
              onDrillDown={handleDrillDown}
              onSelectEvent={(item) => {
                if (item.kind === 'event') {
                  setSelectedEvent(item.resource);
                  setSelectedTask(null);
                  setSelectedDayStr(
                    item.resource.event_start_date || item.resource.event_date
                  );
                } else {
                  setSelectedTask(item.resource);
                  setSelectedEvent(null);
                  setSelectedDayStr(item.resource.task_date);
                }
              }}
              eventPropGetter={(item) => {
                if (item.kind === 'task') {
                  return {
                    style: {
                      backgroundColor: '#1D4ED8',
                      borderColor: '#1E40AF',
                      color: '#FFFFFF'
                    }
                  };
                }
                return {
                  style: {
                    backgroundColor: '#C62828',
                    borderColor: '#991B1B',
                    color: '#FFFFFF'
                  }
                };
              }}
              dayPropGetter={(date) => {
                const dateStr = format(date, 'yyyy-MM-dd');
                const holiday = getHolidayForDate(dateStr);
                const muhurtham = getMuhurthamForDate(dateStr);
                if (holiday) {
                  return {
                    style: {
                      backgroundColor: '#F5F3FF'
                    }
                  };
                }
                if (muhurtham) {
                  return {
                    style: {
                      backgroundColor: '#FFFBEB'
                    }
                  };
                }
                return {};
              }}
              views={['month', 'week', 'day']}
              className="text-xs font-medium"
              popup
              components={{
                month: {
                  dateHeader: ({ date, label }) => {
                    const dateStr = format(date, 'yyyy-MM-dd');
                    const holiday = getHolidayForDate(dateStr);
                    const muhurtham = getMuhurthamForDate(dateStr);
                    return (
                      <div className="flex items-center justify-between gap-1 px-1 pt-0.5 w-full">
                        <div className="flex items-center gap-1 min-w-0">
                          {holiday && (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSelectedDayStr(dateStr);
                                setSelectedEvent(null);
                                setSelectedTask(null);
                              }}
                              title={`TN Govt Holiday: ${holiday.name}${holiday.note ? ` (${holiday.note})` : ''}`}
                              className="px-1 py-0.5 rounded-[2px] bg-[#EDE9FE] text-[#6D28D9] border border-[#C4B5FD] text-[9px] font-bold leading-none hover:bg-[#DDD6FE]"
                            >
                              Holiday
                            </button>
                          )}
                          {muhurtham && (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSelectedDayStr(dateStr);
                                setSelectedEvent(null);
                                setSelectedTask(null);
                              }}
                              title={`Subha Muhurtham (${muhurtham.tamilMonth} • ${muhurtham.paksha})`}
                              className="inline-flex items-center leading-none"
                            >
                              <ThaliIcon size={14} title={`Subha Muhurtham (${muhurtham.tamilMonth})`} />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openDateActionModal(dateStr);
                          }}
                          className="text-xs font-semibold hover:text-[#C62828] ml-auto"
                        >
                          {label}
                        </button>
                      </div>
                    );
                  }
                },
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

        {/* Right Sidebar: Event Details / Tasks Preview */}
        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[#222222]">
                  {selectedEvent
                    ? 'Event Details Preview'
                    : selectedTask
                      ? 'Task Details Preview'
                      : 'Calendar Preview'}
                </span>
                <button
                  type="button"
                  onClick={() => openDateActionModal(selectedDayStr)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add ({selectedDayStr})</span>
                </button>
              </div>

              {(selectedHoliday || selectedMuhurtham) && (
                <div className="space-y-2 mb-3">
                  {selectedHoliday && (
                    <div className="p-2.5 rounded-sm bg-[#F5F3FF] border border-[#C4B5FD]">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-[#6D28D9] text-white text-[9px] font-bold uppercase tracking-wide">
                          Holiday
                        </span>
                        <span className="text-[11px] font-bold text-[#4C1D95] truncate">
                          {selectedHoliday.name}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#6D28D9] mt-1">
                        Tamil Nadu Government Public Holiday
                        {selectedHoliday.note ? ` (${selectedHoliday.note})` : ''} · {selectedDayStr}
                      </p>
                    </div>
                  )}
                  {selectedMuhurtham && (
                    <div className="p-2.5 rounded-sm bg-[#FFFBEB] border border-[#FDE68A] flex items-center gap-2">
                      <ThaliIcon size={18} />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[#92400E]">Subha Muhurtham Date</div>
                        <div className="text-[10px] text-[#B45309]">
                          {selectedMuhurtham.tamilMonth} Month · {selectedMuhurtham.paksha} · {selectedDayStr}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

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
                        {selectedEvent.event_start_date &&
                        selectedEvent.event_end_date &&
                        selectedEvent.event_start_date !== selectedEvent.event_end_date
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

                  {selectedEvent.customer_name ? (
                    <div>
                      <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                        Customer
                      </span>
                      <div className="font-medium text-[#222222] mt-0.5 space-y-0.5">
                        <div>{selectedEvent.customer_name}</div>
                        {getContactList(
                          selectedEvent.customer_contacts,
                          'Primary',
                          selectedEvent.customer_phone
                        ).map((c, idx) => (
                          <div key={idx} className="text-[11px] flex items-center gap-1">
                            <span className="text-[#6B7280]">{c.name}:</span>
                            <a
                              href={toSafeTelUri(c.phone)}
                              className="text-xs text-[#C62828] hover:underline font-semibold"
                              title={`Click to call ${c.name}`}
                            >
                              {c.phone}
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {selectedEvent.location || selectedEvent.area || selectedEvent.city ? (
                    <div>
                      <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                        {selectedEvent.event_type === 'TICKETED'
                          ? 'Venue / Area / City'
                          : 'Area / City'}
                      </span>
                      <div className="text-[#4B5563] flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                        <span>
                          {selectedEvent.event_type === 'TICKETED'
                            ? [selectedEvent.location, selectedEvent.area, selectedEvent.city]
                                .filter(Boolean)
                                .join(', ')
                            : [
                                selectedEvent.area,
                                selectedEvent.city || selectedEvent.location
                              ]
                                .filter(Boolean)
                                .join(', ')}
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Budget
                    </span>
                    <div className="font-bold text-sm text-emerald-700 mt-0.5">
                      {formatCurrencyINR(selectedEvent.budget)}
                    </div>
                  </div>

                  {formatEventFeedbackText(selectedEvent) && (
                    <div>
                      <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                        Self-Feedback
                      </span>
                      <p className="text-gray-600 mt-0.5 line-clamp-4 whitespace-pre-wrap">
                        {formatEventFeedbackText(selectedEvent)}
                      </p>
                    </div>
                  )}
                </div>
              ) : selectedTask ? (
                <div className="space-y-3 text-xs">
                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Task Date
                    </span>
                    <div className="font-medium text-[#222222] flex items-center gap-1.5 mt-0.5">
                      <CheckSquare className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      <span>{selectedTask.task_date}</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-[#6B7280] uppercase tracking-wider block">
                      Task Notes
                    </span>
                    <p className="mt-1 p-2.5 bg-[#EFF6FF] border border-[#BFDBFE] rounded-sm text-[#1E3A8A] whitespace-pre-wrap">
                      {selectedTask.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => deleteTaskMutation.mutate(selectedTask.id)}
                    disabled={deleteTaskMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#C62828] border border-[#FECACA] bg-[#FEF2F2] rounded-sm hover:bg-red-100"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete Task</span>
                  </button>
                </div>
              ) : (
                <div className="text-center py-8 text-[#6B7280] space-y-2">
                  <CalendarIcon className="w-8 h-8 mx-auto text-gray-300" />
                  <p className="text-xs">
                    {isLoading
                      ? 'Loading calendar...'
                      : 'Click any date cell to create an Event or Task, or click an entry to preview.'}
                  </p>
                </div>
              )}
            </div>

            {/* Tasks for Selected Day */}
            <div className="pt-3 border-t border-[#E5E7EB]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#222222]">
                  Tasks on {selectedDayStr} ({dayTasks.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActionDateStr(selectedDayStr);
                    setActionMode('task');
                    setTaskDescription('');
                    setTaskError(null);
                  }}
                  className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                >
                  + Add Task
                </button>
              </div>
              {dayTasks.length === 0 ? (
                <p className="text-[11px] text-[#6B7280]">No tasks on this date.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {dayTasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-start justify-between gap-2 p-2 bg-[#EFF6FF] border border-[#DBEAFE] rounded-sm text-xs"
                    >
                      <span className="text-[#1E3A8A] break-words flex-1">
                        {t.description}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteTaskMutation.mutate(t.id)}
                        className="text-gray-400 hover:text-[#C62828] shrink-0"
                        title="Delete task"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Month TN Govt Holidays & Muhurthams Summary */}
            {(monthHolidays.length > 0 || monthMuhurthams.length > 0) && (
              <div className="pt-3 border-t border-[#E5E7EB] space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#222222] block">
                  {format(currentDate, 'MMMM yyyy')} Markings
                </span>
                {monthHolidays.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase text-[#6D28D9] block">
                      TN Govt Holidays ({monthHolidays.length})
                    </span>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {monthHolidays.map((h) => (
                        <button
                          key={h.date}
                          type="button"
                          onClick={() => {
                            setSelectedDayStr(h.date);
                            setSelectedEvent(null);
                            setSelectedTask(null);
                          }}
                          className="w-full text-left flex items-center justify-between gap-2 px-2 py-1 rounded-xs bg-[#F5F3FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[11px]"
                        >
                          <span className="font-semibold text-[#4C1D95] truncate">{h.name}</span>
                          <span className="text-[10px] font-bold text-[#6D28D9] shrink-0">
                            {h.date.slice(5)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {monthMuhurthams.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase text-[#B45309] flex items-center gap-1">
                      <ThaliIcon size={12} />
                      <span>Muhurtham Dates ({monthMuhurthams.length})</span>
                    </span>
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                      {monthMuhurthams.map((m) => (
                        <button
                          key={m.date}
                          type="button"
                          onClick={() => {
                            setSelectedDayStr(m.date);
                            setSelectedEvent(null);
                            setSelectedTask(null);
                          }}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border text-[10px] font-semibold ${
                            selectedDayStr === m.date
                              ? 'bg-[#FDE68A] border-[#D97706] text-[#78350F]'
                              : 'bg-[#FFFBEB] hover:bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
                          }`}
                          title={`${m.tamilMonth} • ${m.paksha}`}
                        >
                          <ThaliIcon size={11} />
                          <span>{m.date.slice(5)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {selectedEvent && (
            <div className="mt-2 pt-3 border-t border-[#E5E7EB]">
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

      {/* Date Cell Action Modal (Option 1: Event | Option 2: Task) */}
      {actionDateStr && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm w-full max-w-md shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
              <div>
                <h2 className="text-sm font-bold text-[#222222]">
                  {actionMode === 'choose' ? 'Add to Calendar' : 'Add Calendar Task'}
                </h2>
                <p className="text-[11px] text-[#6B7280] mt-0.5">
                  Selected Date: <span className="font-semibold text-[#222222]">{actionDateStr}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionDateStr(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {actionMode === 'choose' ? (
              <div className="p-4 space-y-3">
                <p className="text-xs text-[#6B7280]">
                  Choose what you would like to create for this date:
                </p>

                <button
                  type="button"
                  onClick={() => {
                    const targetDate = actionDateStr;
                    setActionDateStr(null);
                    navigate(`/events?create=1&date=${targetDate}`);
                  }}
                  className="w-full flex items-center justify-between p-3 border border-[#E5E7EB] rounded-sm hover:border-[#C62828] hover:bg-[#FEF2F2]/60 text-left transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-sm bg-[#FEF2F2] text-[#C62828] flex items-center justify-center shrink-0">
                      <FolderPlus className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#222222] group-hover:text-[#C62828]">
                        Event
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Open Event Creation with {actionDateStr} pre-filled
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-[#C62828]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActionMode('task');
                    setTaskError(null);
                  }}
                  className="w-full flex items-center justify-between p-3 border border-[#E5E7EB] rounded-sm hover:border-[#1D4ED8] hover:bg-[#EFF6FF]/60 text-left transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-sm bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                      <ListTodo className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#222222] group-hover:text-[#1D4ED8]">
                        Task
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Enter task details or notes for {actionDateStr}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-[#1D4ED8]" />
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createTaskMutation.mutate();
                }}
                className="p-4 space-y-3"
              >
                {taskError && (
                  <div className="p-2 bg-[#FEF2F2] border border-[#FECACA] text-[#C62828] text-xs rounded-sm">
                    {taskError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Task Description / Notes *
                  </label>
                  <textarea
                    rows={4}
                    required
                    autoFocus
                    value={taskDescription}
                    onChange={(e) => setTaskDescription(e.target.value)}
                    placeholder="Enter task details, reminders, or follow-up notes..."
                    className="w-full px-3 py-2 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-[#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => setActionMode('choose')}
                    className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
                  >
                    Back
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setActionDateStr(null)}
                      className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={createTaskMutation.isPending}
                      className="px-3 py-1.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-sm disabled:opacity-50"
                    >
                      {createTaskMutation.isPending ? 'Saving...' : 'Save Task'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
