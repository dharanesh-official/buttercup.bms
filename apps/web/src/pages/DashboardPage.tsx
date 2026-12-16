import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase, isLiveSupabase, localStore } from '../lib/supabase';
import {
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials,
  formatCurrencyINR,
  EventRecord,
  EventService,
  EventExpense
} from '@buttercup/shared';
import {
  Users,
  Calendar,
  CheckCircle2,
  Clock,
  TrendingUp,
  CreditCard,
  Layers,
  ArrowUpRight
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend
} from 'recharts';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

type DateFilter = 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_YEAR' | 'ALL';

function matchesDateFilter(dateStr: string | undefined | null, filter: DateFilter): boolean {
  if (filter === 'ALL' || !dateStr) return true;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const thisMonthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  if (filter === 'THIS_MONTH') {
    return dateStr.startsWith(thisMonthPrefix);
  }
  if (filter === 'LAST_MONTH') {
    const prevDate = new Date(year, now.getMonth() - 1, 1);
    const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    return dateStr.startsWith(prevPrefix);
  }
  if (filter === 'THIS_YEAR') {
    return dateStr.startsWith(`${year}-`);
  }
  return true;
}

export const DashboardPage: React.FC = () => {
  const { isSuperAdmin } = useAuth();
  const [filter, setFilter] = useState<DateFilter>('ALL');

  // Fetch all base business entities
  const { data: artists = [] } = useQuery({
    queryKey: ['dashboard-artists'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getArtists();
      const { data, error } = await supabase.from('artists').select('id');
      if (error) throw error;
      return data || [];
    }
  });

  const { data: events = [], isLoading } = useQuery({
    queryKey: ['dashboard-events'],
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

  const { data: services = [] } = useQuery({
    queryKey: ['dashboard-services'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getServices();
      const { data, error } = await supabase
        .from('event_services')
        .select('*');
      if (error) throw error;
      return (data || []) as EventService[];
    }
  });

  const { data: expenses = [] } = useQuery({
    queryKey: ['dashboard-expenses'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getExpenses();
      const { data, error } = await supabase
        .from('event_expenses')
        .select('*');
      if (error) throw error;
      return (data || []) as EventExpense[];
    }
  });

  const { data: recentLogs = [] } = useQuery({
    queryKey: ['dashboard-logs'],
    enabled: isSuperAdmin,
    queryFn: async () => {
      if (!isSuperAdmin || !isLiveSupabase) return [];
      const { data } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(6);
      return data || [];
    }
  });

  // Apply selected date period filter to dashboard events, linked services, and expenses
  const filteredEvents = events.filter((e) =>
    matchesDateFilter(e.event_start_date || e.event_date, filter)
  );
  const filteredEventIds = new Set(filteredEvents.map((e) => e.id));
  const filteredServices =
    filter === 'ALL' ? services : services.filter((s) => filteredEventIds.has(s.event_id));
  const filteredExpenses =
    filter === 'ALL'
      ? expenses
      : expenses.filter((ex) => matchesDateFilter(ex.expense_date, filter) || filteredEventIds.has(ex.event_id));

  // Calculate aggregate metrics dynamically from the filtered dataset
  const totalArtists = artists.length;
  const totalEvents = filteredEvents.length;
  const upcomingEvents = filteredEvents.filter((e) => e.status !== 'Completed');
  const completedEvents = filteredEvents.filter((e) => e.status === 'Completed');

  const totalEventBudgets = filteredEvents.reduce((sum, e) => sum + Number(e.budget || 0), 0);
  const servicesSummary = calculateServicesSummary(filteredServices);
  const expensesSummary = calculateExpensesSummary(filteredExpenses);

  // Overall Business Profit = Total Event Budgets - Total Actual Expenses
  const overallProfit = totalEventBudgets - expensesSummary.totalActualExpenses;

  // Monthly breakdown for Recharts
  const monthlyDataMap: Record<string, { month: string; revenue: number; expense: number; profit: number }> = {};

  filteredEvents.forEach((ev) => {
    const monthKey = (ev.event_start_date || ev.event_date).slice(0, 7); // YYYY-MM
    if (!monthlyDataMap[monthKey]) {
      monthlyDataMap[monthKey] = { month: monthKey, revenue: 0, expense: 0, profit: 0 };
    }
    monthlyDataMap[monthKey].revenue += Number(ev.budget || 0);
  });

  filteredExpenses.forEach((ex) => {
    const monthKey = ex.expense_date.slice(0, 7);
    if (!monthlyDataMap[monthKey]) {
      monthlyDataMap[monthKey] = { month: monthKey, revenue: 0, expense: 0, profit: 0 };
    }
    monthlyDataMap[monthKey].expense += Number(ex.expense_amount || 0);
  });

  const chartData = Object.values(monthlyDataMap)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6)
    .map((item) => ({
      ...item,
      profit: item.revenue - item.expense
    }));

  return (
    <div className="space-y-6">
      {/* Page Title & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Business Dashboard</h1>
          <p className="text-xs text-[#6B7280]">Real-time operational and financial overview</p>
        </div>
        <div className="flex items-center gap-1 bg-white border border-[#E5E7EB] p-0.5 rounded-sm text-xs">
          {(['ALL', 'THIS_MONTH', 'LAST_MONTH', 'THIS_YEAR'] as DateFilter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded-xs font-medium transition-colors ${
                filter === f
                  ? 'bg-[#C62828] text-white'
                  : 'text-[#6B7280] hover:text-[#222222]'
              }`}
            >
              {f.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Metric Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 border border-[#E5E7EB] rounded-sm">
          <div className="flex items-center justify-between text-[#6B7280] mb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider">Total Artists</span>
            <Users className="w-4 h-4 text-[#C62828]" />
          </div>
          <div className="text-xl font-bold text-[#222222]">{totalArtists}</div>
          <div className="text-[10px] text-[#6B7280] mt-0.5">Active catalog</div>
        </div>

        <div className="bg-white p-3.5 border border-[#E5E7EB] rounded-sm">
          <div className="flex items-center justify-between text-[#6B7280] mb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider">Total Events</span>
            <Calendar className="w-4 h-4 text-[#C62828]" />
          </div>
          <div className="text-xl font-bold text-[#222222]">{totalEvents}</div>
          <div className="text-[10px] text-[#6B7280] mt-0.5">
            {upcomingEvents.length} upcoming · {completedEvents.length} completed
          </div>
        </div>

        <div className="bg-white p-3.5 border border-[#E5E7EB] rounded-sm">
          <div className="flex items-center justify-between text-[#6B7280] mb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider">Agreed Budgets</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold text-[#222222]">
            {formatCurrencyINR(totalEventBudgets)}
          </div>
          <div className="text-[10px] text-[#6B7280] mt-0.5">Client committed</div>
        </div>

        <div className="bg-white p-3.5 border border-[#E5E7EB] rounded-sm">
          <div className="flex items-center justify-between text-[#6B7280] mb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider">Overall Profit</span>
            <CheckCircle2 className="w-4 h-4 text-[#C62828]" />
          </div>
          <div className={`text-xl font-bold ${overallProfit >= 0 ? 'text-emerald-700' : 'text-[#C62828]'}`}>
            {formatCurrencyINR(overallProfit)}
          </div>
          <div className="text-[10px] text-[#6B7280] mt-0.5">Budget − Actual Expenses</div>
        </div>
      </div>

      {/* Financial Breakdown Section */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm">
          <div className="text-xs font-semibold text-[#222222] mb-3 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[#C62828]" />
            <span>Service Estimates</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
              <span className="text-[#6B7280]">Total Service Cost:</span>
              <span className="font-semibold text-[#222222]">{formatCurrencyINR(servicesSummary.totalServiceCost)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
              <span className="text-[#6B7280]">Total Service Selling:</span>
              <span className="font-semibold text-[#222222]">{formatCurrencyINR(servicesSummary.totalServiceSelling)}</span>
            </div>
            <div className="flex justify-between py-1 text-emerald-700 font-semibold">
              <span>Analytical Margin:</span>
              <span>{formatCurrencyINR(servicesSummary.totalServiceMargin)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm">
          <div className="text-xs font-semibold text-[#222222] mb-3 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-[#C62828]" />
            <span>Actual Outflow (Real Spent)</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
              <span className="text-[#6B7280]">Service-Linked Expenses:</span>
              <span className="font-semibold text-[#222222]">{formatCurrencyINR(expensesSummary.totalServiceLinkedExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
              <span className="text-[#6B7280]">Custom Expenses:</span>
              <span className="font-semibold text-[#222222]">{formatCurrencyINR(expensesSummary.totalCustomExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 text-[#C62828] font-semibold">
              <span>Total Actual Expenses:</span>
              <span>{formatCurrencyINR(expensesSummary.totalActualExpenses)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold text-[#222222] mb-3 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>Net Financial Position</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
                <span className="text-[#6B7280]">Agreed Client Inflow:</span>
                <span className="font-semibold text-[#222222]">{formatCurrencyINR(totalEventBudgets)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F8F8F8]">
                <span className="text-[#6B7280]">Total Actual Outflow:</span>
                <span className="font-semibold text-[#C62828]">- {formatCurrencyINR(expensesSummary.totalActualExpenses)}</span>
              </div>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-[#E5E7EB] flex justify-between items-center">
            <span className="text-xs font-bold text-[#222222]">Net Realized Profit:</span>
            <span className={`text-base font-bold ${overallProfit >= 0 ? 'text-emerald-700' : 'text-[#C62828]'}`}>
              {formatCurrencyINR(overallProfit)}
            </span>
          </div>
        </div>
      </div>

      {/* Performance Chart & Upcoming Events Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Monthly Revenue vs Expense Chart */}
        <div className="lg:col-span-2 bg-white p-4 border border-[#E5E7EB] rounded-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222]">
              Financial Performance Trend
            </h2>
            <span className="text-[10px] text-[#6B7280]">Last 6 periods</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F0F0F0" vertical={false} />
                <XAxis dataKey="month" stroke="#888888" fontSize={11} tickLine={false} />
                <YAxis stroke="#888888" fontSize={11} tickLine={false} />
                <Tooltip
                  formatter={(val: number) => formatCurrencyINR(val)}
                  contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', fontSize: '11px' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                <Bar dataKey="revenue" name="Budget" fill="#222222" radius={[2, 2, 0, 0]} />
                <Bar dataKey="expense" name="Actual Expense" fill="#C62828" radius={[2, 2, 0, 0]} />
                <Bar dataKey="profit" name="Net Profit" fill="#10B981" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Upcoming Events Preview List */}
        <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222]">
                Upcoming Schedule
              </h2>
              <Link to="/events" className="text-[11px] font-semibold text-[#C62828] hover:underline flex items-center gap-0.5">
                <span>View all</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-[#6B7280] py-6 text-center">No upcoming events scheduled</p>
            ) : (
              <div className="space-y-2.5">
                {upcomingEvents.slice(0, 4).map((ev) => (
                  <Link
                    key={ev.id}
                    to={`/events/${ev.id}`}
                    className="block p-2 border border-[#E5E7EB] rounded-sm hover:border-[#C62828] transition-colors"
                  >
                    <div className="flex justify-between items-start">
                      <span className="text-xs font-medium text-[#222222] truncate max-w-[160px]">
                        {ev.name}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-xs bg-[#FEF2F2] text-[#C62828] font-semibold">
                        {ev.status}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#6B7280] mt-1">
                      <span>{ev.event_date}</span>
                      <span className="font-semibold text-[#222222]">{formatCurrencyINR(ev.budget)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Activity Logs preview */}
          {recentLogs.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#E5E7EB]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] block mb-1.5">
                Recent Audit Trail
              </span>
              <div className="space-y-1">
                {recentLogs.slice(0, 2).map((log: any) => (
                  <div key={log.id} className="text-[10px] text-[#6B7280] flex justify-between">
                    <span>
                      <strong className="text-[#222222]">{log.action_type}</strong> on {log.module_name}
                    </span>
                    <span>{new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
