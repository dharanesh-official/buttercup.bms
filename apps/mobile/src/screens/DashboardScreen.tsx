import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Dimensions
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { useMobileAuth } from '../context/MobileAuthContext';
import {
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateBCECashInHand,
  formatCurrencyINR,
  EventRecord,
  Artist,
  Venue,
  EventService,
  EventExpense,
  FinanceTransaction
} from '@buttercup/shared';
import {
  Calendar,
  Users,
  TrendingUp,
  Building2,
  Landmark,
  MessageSquare,
  ShieldCheck,
  ChevronRight,
  Wallet,
  FolderKanban,
  MapPin,
  Clock,
  ArrowUpRight,
  Receipt
} from 'lucide-react-native';
import { readMobileOpeningBalances, readMobileTxAccountMap } from '../lib/bceFinanceFallback';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_GAP = 12;
const CARD_WIDTH = (SCREEN_WIDTH - 32 - CARD_GAP) / 2;

export type NavTab =
  | 'dashboard'
  | 'events'
  | 'calendar'
  | 'artists'
  | 'venues'
  | 'finance'
  | 'feedback'
  | 'users'
  | 'invoices';

interface DashboardScreenProps {
  onNavigate: (tab: NavTab) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ onNavigate }) => {
  const { user, profile, isAdmin, isSuperAdmin } = useMobileAuth();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  // 1. Live Events
  const { data: events = [] } = useQuery({
    queryKey: ['dashboard-events'],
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

  // 2. Live Artists
  const { data: artists = [] } = useQuery({
    queryKey: ['dashboard-artists'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getArtists();
      const { data, error } = await supabase.from('artists').select('*');
      if (error) throw error;
      return (data || []) as Artist[];
    }
  });

  // 3. Live Venues
  const { data: venues = [] } = useQuery({
    queryKey: ['dashboard-venues'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getVenues();
      const { data, error } = await supabase.from('venues').select('*');
      if (error) throw error;
      return (data || []) as Venue[];
    }
  });

  // 4. Live Services
  const { data: services = [] } = useQuery({
    queryKey: ['dashboard-services'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getServices();
      const { data, error } = await supabase.from('event_services').select('*');
      if (error) throw error;
      return (data || []) as EventService[];
    }
  });

  // 5. Live Expenses
  const { data: expenses = [] } = useQuery({
    queryKey: ['dashboard-expenses'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getExpenses();
      const { data, error } = await supabase.from('event_expenses').select('*');
      if (error) throw error;
      return (data || []) as EventExpense[];
    }
  });

  // 6. Live BCE Finance Transactions
  const { data: rawFinanceTransactions = [] } = useQuery({
    queryKey: ['dashboard-bce-transactions'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getFinanceTransactions();
      const { data, error } = await supabase.from('bce_transactions').select('*');
      if (error) {
        return mobileStore.getFinanceTransactions();
      }
      return (data || []) as FinanceTransaction[];
    }
  });

  const { data: fallbackTxAccountMap = {} } = useQuery({
    queryKey: ['dashboard-bce-fallback-accounts'],
    queryFn: readMobileTxAccountMap
  });

  const financeTransactions: FinanceTransaction[] = rawFinanceTransactions.map((tx) => ({
    ...tx,
    account_type:
      tx.account_type === 'BANK' || tx.account_type === 'CASH'
        ? tx.account_type
        : fallbackTxAccountMap[tx.id] ?? 'CASH'
  }));

  // 7. Live Opening Balances (Bank + Cash aligned with BCE Finance module)
  const { data: openingBalances = { bank: 0, cash: 0 } } = useQuery({
    queryKey: ['dashboard-bce-opening-bal'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getOpeningBalances();
      const { data, error } = await supabase
        .from('bce_finance_settings')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();
      if (!error && data) {
        const row = data as any;
        if (row.opening_bank_balance !== undefined || row.opening_cash_balance !== undefined) {
          return {
            bank: Number(row.opening_bank_balance) || 0,
            cash: Number(row.opening_cash_balance) || 0
          };
        }
        const fb = await readMobileOpeningBalances();
        if (fb) return fb;
        return { bank: 0, cash: Number(row.opening_balance) || 0 };
      }
      const fb = await readMobileOpeningBalances();
      return fb ?? mobileStore.getOpeningBalances();
    }
  });
  const openingBalance = openingBalances.bank + openingBalances.cash;

  const totalEventBudgets = events.reduce((sum, e) => sum + Number(e.budget || 0), 0);
  const expensesSummary = calculateExpensesSummary(expenses);
  const overallProfit = totalEventBudgets - expensesSummary.totalActualExpenses;

  // BCE Cash in Hand Calculation (shared math engine with web)
  const bceSummary = calculateBCECashInHand(
    openingBalances,
    financeTransactions,
    events,
    expenses
  );
  const cashInHand = bceSummary.currentCashInHand;
  const upcomingEvents = events.filter(e => e.status !== 'Completed');

  const onRefresh = async () => {
    setRefreshing(true);
    await queryClient.invalidateQueries();
    setRefreshing(false);
  };

  const displayName = profile?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'Admin';

  // Clean, modern 2-column module cards
  const moduleCards: {
    id: NavTab;
    title: string;
    badge: string;
    icon: any;
    color: string;
    bg: string;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'events',
      title: 'Events',
      badge: `${events.length} Total`,
      icon: FolderKanban,
      color: '#DC2626',
      bg: '#FEF2F2'
    },
    {
      id: 'calendar',
      title: 'Calendar',
      badge: `${upcomingEvents.length} Active`,
      icon: Calendar,
      color: '#2563EB',
      bg: '#EFF6FF'
    },
    {
      id: 'artists',
      title: 'Artists',
      badge: `${artists.length} Talent`,
      icon: Users,
      color: '#D97706',
      bg: '#FFFBEB'
    },
    {
      id: 'venues',
      title: 'Venues',
      badge: `${venues.length} Locations`,
      icon: Building2,
      color: '#7C3AED',
      bg: '#F5F3FF'
    },
    {
      id: 'finance',
      title: 'BCE Finance',
      badge: formatCurrencyINR(cashInHand),
      icon: Landmark,
      color: '#059669',
      bg: '#ECFDF5'
    },
    {
      id: 'feedback',
      title: 'Feedback',
      badge: 'Notes',
      icon: MessageSquare,
      color: '#DB2777',
      bg: '#FDF2F8'
    },
    {
      id: 'users',
      title: 'Staff & Roles',
      badge: isSuperAdmin ? 'Super Admin' : 'Admin',
      icon: ShieldCheck,
      color: '#4F46E5',
      bg: '#EEF2FF',
      adminOnly: true
    },
    {
      id: 'invoices',
      title: 'Invoices',
      badge: 'Drive Vault',
      icon: Receipt,
      color: '#B91C1C',
      bg: '#FEE2E2',
      adminOnly: true
    }
  ];

  const visibleModules = moduleCards.filter(m => !m.adminOnly || isAdmin);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[colors.primary]}
        />
      }
    >
      {/* 1. Sleek Welcome Header */}
      <View style={styles.welcomeRow}>
        <View>
          <Text style={styles.greetingText}>Welcome back,</Text>
          <Text style={styles.nameText}>{displayName}</Text>
        </View>
        <View style={styles.liveStatusPill}>
          <View style={styles.greenPulse} />
          <Text style={styles.liveStatusText}>Live Sync</Text>
        </View>
      </View>

      {/* 2. Hero Financial Card (Clean, modern dark luxury aesthetic) */}
      <TouchableOpacity
        style={styles.heroCard}
        onPress={() => onNavigate('finance')}
        activeOpacity={0.88}
      >
        <View style={styles.heroTopRow}>
          <View style={styles.heroTag}>
            <Wallet size={14} color="#94A3B8" />
            <Text style={styles.heroTagText}>CASH IN HAND</Text>
          </View>
          <View style={styles.heroArrowPill}>
            <Text style={styles.heroArrowText}>Finance</Text>
            <ArrowUpRight size={14} color="#CBD5E1" />
          </View>
        </View>

        <Text style={styles.heroAmount}>{formatCurrencyINR(cashInHand)}</Text>

        <View style={styles.heroDivider} />

        <View style={styles.heroStatsRow}>
          <View style={styles.heroSubStat}>
            <Text style={styles.heroSubLabel}>Opening Balance</Text>
            <Text style={styles.heroSubValue}>{formatCurrencyINR(openingBalance)}</Text>
          </View>
          <View style={styles.heroStatSeparator} />
          <View style={styles.heroSubStat}>
            <Text style={styles.heroSubLabel}>Net Margin</Text>
            <Text
              style={[
                styles.heroSubValue,
                { color: overallProfit >= 0 ? '#4ADE80' : '#F87171' }
              ]}
            >
              {formatCurrencyINR(overallProfit)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>

      {/* 3. Clean Modules Grid (2 columns, modern, intuitive, minimal text) */}
      <View style={styles.sectionWrap}>
        <Text style={styles.sectionHeader}>Modules</Text>

        <View style={styles.modulesGrid}>
          {visibleModules.map(m => {
            const Icon = m.icon;
            return (
              <TouchableOpacity
                key={m.id}
                style={styles.moduleTile}
                onPress={() => onNavigate(m.id)}
                activeOpacity={0.75}
              >
                <View style={styles.moduleTileTop}>
                  <View style={[styles.moduleIconCircle, { backgroundColor: m.bg }]}>
                    <Icon size={20} color={m.color} />
                  </View>
                  <ChevronRight size={16} color="#CBD5E1" />
                </View>

                <View style={styles.moduleTileBottom}>
                  <Text style={styles.moduleTileTitle} numberOfLines={1}>
                    {m.title}
                  </Text>
                  <View style={[styles.badgePill, { backgroundColor: m.bg }]}>
                    <Text style={[styles.badgePillText, { color: m.color }]} numberOfLines={1}>
                      {m.badge}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 4. Upcoming Events (Glanceable, clear, uncluttered) */}
      <View style={styles.sectionWrap}>
        <View style={styles.sectionRow}>
          <Text style={styles.sectionHeader}>Upcoming Events</Text>
          <TouchableOpacity onPress={() => onNavigate('events')} activeOpacity={0.7}>
            <Text style={styles.seeAllText}>View All ({events.length})</Text>
          </TouchableOpacity>
        </View>

        {events.length === 0 ? (
          <View style={styles.emptyCard}>
            <FolderKanban size={28} color="#94A3B8" />
            <Text style={styles.emptyText}>No events scheduled yet</Text>
          </View>
        ) : (
          <View style={styles.eventsList}>
            {events.slice(0, 3).map(ev => {
              const isComp = ev.status === 'Completed';
              return (
                <TouchableOpacity
                  key={ev.id}
                  style={styles.eventRowCard}
                  onPress={() => onNavigate('events')}
                  activeOpacity={0.75}
                >
                  <View style={styles.eventDateBox}>
                    <Clock size={12} color={colors.primary} />
                    <Text style={styles.eventDateText}>
                      {ev.event_start_date || ev.event_date || 'TBD'}
                    </Text>
                  </View>

                  <View style={styles.eventRowBody}>
                    <View style={styles.eventNameRow}>
                      <Text style={styles.eventRowName} numberOfLines={1}>
                        {ev.name}
                      </Text>
                      <View
                        style={[
                          styles.statusTag,
                          isComp ? styles.statusCompleted : styles.statusUpcoming
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusTagText,
                            isComp ? styles.statusCompletedText : styles.statusUpcomingText
                          ]}
                        >
                          {ev.status || 'Active'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.eventMetaRow}>
                      {ev.location ? (
                        <View style={styles.metaItem}>
                          <MapPin size={12} color="#64748B" />
                          <Text style={styles.metaText} numberOfLines={1}>
                            {ev.location}
                          </Text>
                        </View>
                      ) : null}
                      <Text style={styles.eventBudget}>
                        {formatCurrencyINR(ev.budget)}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 36,
    gap: 18
  },

  // Welcome Header
  welcomeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2
  },
  greetingText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '500'
  },
  nameText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3
  },
  liveStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    gap: 6
  },
  greenPulse: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#10B981'
  },
  liveStatusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
    letterSpacing: 0.2
  },

  // Hero Financial Card
  heroCard: {
    backgroundColor: '#0F172A',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 4
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  heroTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  heroTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.8
  },
  heroArrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    gap: 4
  },
  heroArrowText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#E2E8F0'
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 10,
    letterSpacing: -0.5
  },
  heroDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginVertical: 14
  },
  heroStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  heroSubStat: {
    flex: 1
  },
  heroStatSeparator: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginHorizontal: 12
  },
  heroSubLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
    marginBottom: 2
  },
  heroSubValue: {
    fontSize: 15,
    fontWeight: '700',
    color: '#F8FAFC'
  },

  // Sections
  sectionWrap: {
    gap: 10
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary
  },

  // Modules Grid
  modulesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_GAP
  },
  moduleTile: {
    width: CARD_WIDTH,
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

  // Events List
  eventsList: {
    gap: 10
  },
  eventRowCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1
  },
  eventDateBox: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 70,
    gap: 2
  },
  eventDateText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary
  },
  eventRowBody: {
    flex: 1,
    gap: 4
  },
  eventNameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  eventRowName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
    marginRight: 6
  },
  statusTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  statusUpcoming: {
    backgroundColor: '#EFF6FF'
  },
  statusCompleted: {
    backgroundColor: '#ECFDF5'
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '700'
  },
  statusUpcomingText: {
    color: '#2563EB'
  },
  statusCompletedText: {
    color: '#059669'
  },
  eventMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1
  },
  metaText: {
    fontSize: 11,
    color: '#64748B'
  },
  eventBudget: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A'
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    gap: 8
  },
  emptyText: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500'
  }
});
