import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  Alert
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  FinanceTransaction,
  FinanceTransactionSchema,
  FinanceTransactionType,
  EventRecord,
  EventExpense,
  calculateBCECashInHand,
  formatCurrencyINR
} from '@buttercup/shared';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Minus,
  Trash2,
  Edit2,
  Calendar,
  X,
  Settings,
  Clock,
  ArrowUp,
  ArrowDown
} from 'lucide-react-native';

export const BCEFinanceScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'CASH_IN' | 'CASH_OUT'>('ALL');

  // Modals state
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinanceTransaction | null>(null);
  const [txType, setTxType] = useState<FinanceTransactionType>('CASH_IN');

  const [txTitle, setTxTitle] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().split('T')[0]);
  const [txReceivedFrom, setTxReceivedFrom] = useState('');
  const [txError, setTxError] = useState<string | null>(null);

  // Opening Balance Modal
  const [isOpeningModalOpen, setIsOpeningModalOpen] = useState(false);
  const [newOpeningBalance, setNewOpeningBalance] = useState('');

  // 1. Fetch BCE Transactions
  const { data: transactions = [], isLoading: isTxLoading } = useQuery({
    queryKey: ['mobile-bce-transactions'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getBCETransactions();
      const { data, error } = await supabase
        .from('bce_transactions')
        .select('*')
        .order('transaction_date', { ascending: false });
      if (error) throw error;
      return (data || []) as FinanceTransaction[];
    }
  });

  // 2. Fetch Events (for Event Income calculation)
  const { data: events = [] } = useQuery({
    queryKey: ['mobile-events-finance'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getEvents();
      const { data, error } = await supabase.from('events').select('*');
      if (error) throw error;
      return (data || []) as EventRecord[];
    }
  });

  // 3. Fetch Event Expenses (for Event Expenses calculation)
  const { data: expenses = [] } = useQuery({
    queryKey: ['mobile-expenses-finance'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getExpenses();
      const { data, error } = await supabase.from('event_expenses').select('*');
      if (error) throw error;
      return (data || []) as EventExpense[];
    }
  });

  // 4. Fetch Opening Balance
  const { data: openingBalance = 0 } = useQuery({
    queryKey: ['mobile-bce-opening-balance'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getOpeningBalance();
      const { data, error } = await supabase
        .from('bce_finance_settings')
        .select('setting_value')
        .eq('setting_key', 'opening_balance')
        .maybeSingle();
      if (error) return 0;
      return Number(data?.setting_value) || 0;
    }
  });

  // Consolidated Financial Totals
  const totals = calculateBCECashInHand(
    openingBalance,
    transactions,
    events,
    expenses
  );

  const totalInflow = totals.totalBusinessCashIn + totals.totalEventIncome;
  const totalOutflow = totals.totalBusinessCashOut + totals.totalEventExpenses;

  // Transaction Mutation
  const saveTxMutation = useMutation({
    mutationFn: async () => {
      const validated = FinanceTransactionSchema.parse({
        type: txType,
        title: txTitle,
        amount: Number(txAmount),
        transaction_date: txDate,
        received_from: txType === 'CASH_IN' ? txReceivedFrom || null : null
      });

      if (!isLiveSupabase) {
        mobileStore.saveBCETransaction({
          id: editingTx?.id,
          ...validated
        });
        return { success: true };
      }

      if (editingTx?.id) {
        const { error } = await supabase
          .from('bce_transactions')
          .update({ ...validated, updated_at: new Date().toISOString() })
          .eq('id', editingTx.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('bce_transactions').insert([validated]);
        if (error) throw error;
      }
      return { success: true };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-bce-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-bce-transactions'] });
      setIsTxModalOpen(false);
      resetTxForm();
    },
    onError: (err: any) => {
      setTxError(err.message || 'Failed to save transaction');
    }
  });

  // Delete Mutation
  const deleteTxMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteBCETransaction(id);
        return;
      }
      const { error } = await supabase.from('bce_transactions').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-bce-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-bce-transactions'] });
    }
  });

  // Save Opening Balance Mutation
  const saveOpeningMutation = useMutation({
    mutationFn: async (val: number) => {
      if (!isLiveSupabase) {
        mobileStore.saveOpeningBalance(val);
        return;
      }
      const { error } = await supabase
        .from('bce_finance_settings')
        .upsert(
          [{ setting_key: 'opening_balance', setting_value: String(val) }],
          { onConflict: 'setting_key' }
        );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-bce-opening-balance'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-bce-opening-bal'] });
      setIsOpeningModalOpen(false);
    }
  });

  const resetTxForm = () => {
    setEditingTx(null);
    setTxTitle('');
    setTxAmount('');
    setTxDate(new Date().toISOString().split('T')[0]);
    setTxReceivedFrom('');
    setTxError(null);
  };

  const openAddTx = (type: FinanceTransactionType) => {
    resetTxForm();
    setTxType(type);
    setIsTxModalOpen(true);
  };

  const openEditTx = (tx: FinanceTransaction) => {
    setEditingTx(tx);
    setTxType(tx.type);
    setTxTitle(tx.title);
    setTxAmount(String(tx.amount));
    setTxDate(tx.transaction_date);
    setTxReceivedFrom(tx.received_from || '');
    setTxError(null);
    setIsTxModalOpen(true);
  };

  const filteredTransactions = transactions.filter((t) => {
    if (activeFilter === 'ALL') return true;
    return t.type === activeFilter;
  });

  const cashInCount = transactions.filter((t) => t.type === 'CASH_IN').length;
  const cashOutCount = transactions.filter((t) => t.type === 'CASH_OUT').length;

  return (
    <View style={styles.container}>
      {/* 1. Header Bar */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.screenTitle}>BCE Finance</Text>
          <Text style={styles.screenSubtitle}>Cash flow & balance ledger</Text>
        </View>

        <TouchableOpacity
          style={styles.openingBtn}
          onPress={() => {
            setNewOpeningBalance(String(openingBalance));
            setIsOpeningModalOpen(true);
          }}
          activeOpacity={0.7}
        >
          <Settings size={13} color="#64748B" />
          <Text style={styles.openingBtnText}>Opening: {formatCurrencyINR(openingBalance)}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 2. Hero Cash in Hand Card (Clean dark luxury theme) */}
        <View style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <View style={styles.heroTag}>
              <Wallet size={14} color="#94A3B8" />
              <Text style={styles.heroTagText}>CURRENT CASH IN HAND</Text>
            </View>
            <View style={styles.liveSyncBadge}>
              <View style={styles.greenDot} />
              <Text style={styles.liveSyncText}>Synced</Text>
            </View>
          </View>

          <Text
            style={[
              styles.heroAmount,
              totals.currentCashInHand < 0 && styles.deficitAmount
            ]}
          >
            {formatCurrencyINR(totals.currentCashInHand)}
          </Text>

          <View style={styles.heroDivider} />

          <View style={styles.heroStatsRow}>
            <View style={styles.heroSubStat}>
              <View style={styles.flowLabelRow}>
                <ArrowDown size={12} color="#4ADE80" />
                <Text style={styles.heroSubLabel}>Total Inflow</Text>
              </View>
              <Text style={[styles.heroSubValue, { color: '#4ADE80' }]}>
                +{formatCurrencyINR(totalInflow)}
              </Text>
            </View>

            <View style={styles.heroStatSeparator} />

            <View style={styles.heroSubStat}>
              <View style={styles.flowLabelRow}>
                <ArrowUp size={12} color="#F87171" />
                <Text style={styles.heroSubLabel}>Total Outflow</Text>
              </View>
              <Text style={[styles.heroSubValue, { color: '#F87171' }]}>
                -{formatCurrencyINR(totalOutflow)}
              </Text>
            </View>
          </View>
        </View>

        {/* 3. Action Buttons: Record Cash In / Out */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.primaryActionBtn, styles.cashInBtn]}
            onPress={() => openAddTx('CASH_IN')}
            activeOpacity={0.8}
          >
            <Plus size={16} color="#059669" />
            <Text style={styles.cashInBtnText}>Record Cash In</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryActionBtn, styles.cashOutBtn]}
            onPress={() => openAddTx('CASH_OUT')}
            activeOpacity={0.8}
          >
            <Minus size={16} color="#DC2626" />
            <Text style={styles.cashOutBtnText}>Record Cash Out</Text>
          </TouchableOpacity>
        </View>

        {/* 4. Filter Pills */}
        <View style={styles.filterBar}>
          <TouchableOpacity
            style={[styles.filterPill, activeFilter === 'ALL' && styles.filterPillActive]}
            onPress={() => setActiveFilter('ALL')}
            activeOpacity={0.7}
          >
            <Text
              style={[styles.filterPillText, activeFilter === 'ALL' && styles.filterPillTextActive]}
            >
              All ({transactions.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, activeFilter === 'CASH_IN' && styles.filterPillActive]}
            onPress={() => setActiveFilter('CASH_IN')}
            activeOpacity={0.7}
          >
            <Text
              style={[styles.filterPillText, activeFilter === 'CASH_IN' && styles.filterPillTextActive]}
            >
              Cash In ({cashInCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, activeFilter === 'CASH_OUT' && styles.filterPillActive]}
            onPress={() => setActiveFilter('CASH_OUT')}
            activeOpacity={0.7}
          >
            <Text
              style={[styles.filterPillText, activeFilter === 'CASH_OUT' && styles.filterPillTextActive]}
            >
              Cash Out ({cashOutCount})
            </Text>
          </TouchableOpacity>
        </View>

        {/* 5. Transaction History List */}
        <View style={styles.txSection}>
          <Text style={styles.txSectionTitle}>Transactions</Text>

          {filteredTransactions.length === 0 ? (
            <View style={styles.emptyCard}>
              <Wallet size={26} color="#94A3B8" />
              <Text style={styles.emptyCardText}>No transactions recorded</Text>
            </View>
          ) : (
            filteredTransactions.map((tx) => {
              const isCashIn = tx.type === 'CASH_IN';
              return (
                <View key={tx.id} style={styles.txCard}>
                  <View style={styles.txLeft}>
                    <View
                      style={[
                        styles.txIconBox,
                        { backgroundColor: isCashIn ? '#ECFDF5' : '#FEF2F2' }
                      ]}
                    >
                      {isCashIn ? (
                        <ArrowDownLeft size={18} color="#059669" />
                      ) : (
                        <ArrowUpRight size={18} color="#DC2626" />
                      )}
                    </View>

                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.txTitle} numberOfLines={1}>{tx.title}</Text>
                      <View style={styles.txMetaRow}>
                        <Clock size={11} color="#64748B" />
                        <Text style={styles.txMetaText}>{tx.transaction_date}</Text>
                        {tx.received_from ? (
                          <Text style={styles.txMetaText} numberOfLines={1}>• {tx.received_from}</Text>
                        ) : null}
                      </View>
                    </View>
                  </View>

                  <View style={styles.txRight}>
                    <Text
                      style={[
                        styles.txAmount,
                        { color: isCashIn ? '#059669' : '#DC2626' }
                      ]}
                    >
                      {isCashIn ? '+' : '-'}
                      {formatCurrencyINR(tx.amount)}
                    </Text>

                    <View style={styles.txActionRow}>
                      <TouchableOpacity
                        style={styles.txActionBtn}
                        onPress={() => openEditTx(tx)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Edit2 size={13} color="#64748B" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.txActionBtn}
                        onPress={() => {
                          Alert.alert('Delete Transaction', `Delete "${tx.title}"?`, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: () => deleteTxMutation.mutate(tx.id)
                            }
                          ]);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Trash2 size={13} color="#DC2626" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Record / Edit Transaction Modal */}
      <Modal visible={isTxModalOpen} transparent animationType="slide" onRequestClose={() => setIsTxModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingTx ? 'Edit Transaction' : `Record ${txType === 'CASH_IN' ? 'Cash In' : 'Cash Out'}`}
              </Text>
              <TouchableOpacity onPress={() => setIsTxModalOpen(false)}>
                <X size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              {txError ? <Text style={styles.errorBanner}>{txError}</Text> : null}

              <Text style={styles.fieldLabel}>Type</Text>
              <View style={styles.typeSelectorRow}>
                <TouchableOpacity
                  style={[styles.typeOptionBtn, txType === 'CASH_IN' && styles.typeOptionActiveGreen]}
                  onPress={() => setTxType('CASH_IN')}
                >
                  <Text style={[styles.typeOptionText, txType === 'CASH_IN' && styles.typeOptionTextActiveGreen]}>
                    + Cash In
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.typeOptionBtn, txType === 'CASH_OUT' && styles.typeOptionActiveRed]}
                  onPress={() => setTxType('CASH_OUT')}
                >
                  <Text style={[styles.typeOptionText, txType === 'CASH_OUT' && styles.typeOptionTextActiveRed]}>
                    - Cash Out
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Title *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Client Advance, Vendor Lighting"
                value={txTitle}
                onChangeText={setTxTitle}
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.fieldLabel}>Amount (₹) *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., 10000"
                value={txAmount}
                onChangeText={setTxAmount}
                keyboardType="numeric"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.fieldLabel}>Date (YYYY-MM-DD) *</Text>
              <TextInput
                style={styles.textInput}
                value={txDate}
                onChangeText={setTxDate}
                placeholderTextColor="#94A3B8"
              />

              {txType === 'CASH_IN' && (
                <>
                  <Text style={styles.fieldLabel}>Received From (Optional)</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g., Mr. Murugan"
                    value={txReceivedFrom}
                    onChangeText={setTxReceivedFrom}
                    placeholderTextColor="#94A3B8"
                  />
                </>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setIsTxModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={() => saveTxMutation.mutate()}
                disabled={saveTxMutation.isPending}
              >
                <Text style={styles.saveBtnText}>
                  {saveTxMutation.isPending ? 'Saving...' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Opening Balance Modal */}
      <Modal visible={isOpeningModalOpen} transparent animationType="fade" onRequestClose={() => setIsOpeningModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContainer, { maxHeight: '60%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Opening Cash Balance</Text>
              <TouchableOpacity onPress={() => setIsOpeningModalOpen(false)}>
                <X size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <View style={{ marginVertical: 14 }}>
              <Text style={styles.fieldLabel}>Opening Cash in Hand (₹) *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., 25000"
                value={newOpeningBalance}
                onChangeText={setNewOpeningBalance}
                keyboardType="numeric"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setIsOpeningModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={() => saveOpeningMutation.mutate(Number(newOpeningBalance) || 0)}
              >
                <Text style={styles.saveBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3
  },
  screenSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1
  },
  openingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8
  },
  openingBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155'
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
    gap: 14
  },

  // Hero Card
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
  heroHeader: {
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
  liveSyncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981'
  },
  liveSyncText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#34D399'
  },
  heroAmount: {
    fontSize: 30,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 10,
    letterSpacing: -0.5
  },
  deficitAmount: {
    color: '#F87171'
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
  flowLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2
  },
  heroSubLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500'
  },
  heroSubValue: {
    fontSize: 15,
    fontWeight: '700'
  },

  // Action Buttons
  actionRow: {
    flexDirection: 'row',
    gap: 12
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6
  },
  cashInBtn: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  cashInBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#059669'
  },
  cashOutBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  cashOutBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#DC2626'
  },

  // Filter Bar
  filterBar: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 10,
    padding: 3
  },
  filterPill: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8
  },
  filterPillActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B'
  },
  filterPillTextActive: {
    color: '#0F172A',
    fontWeight: '700'
  },

  // Transaction List
  txSection: {
    gap: 10
  },
  txSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2
  },
  txCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1
  },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  txIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  txTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A'
  },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2
  },
  txMetaText: {
    fontSize: 11,
    color: '#64748B'
  },
  txRight: {
    alignItems: 'flex-end',
    gap: 6,
    marginLeft: 10
  },
  txAmount: {
    fontSize: 14,
    fontWeight: '800'
  },
  txActionRow: {
    flexDirection: 'row',
    gap: 8
  },
  txActionBtn: {
    padding: 4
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
  emptyCardText: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500'
  },

  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: 20
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 5
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A'
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginTop: 12,
    marginBottom: 6
  },
  typeSelectorRow: {
    flexDirection: 'row',
    gap: 10
  },
  typeOptionBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC'
  },
  typeOptionActiveGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0'
  },
  typeOptionActiveRed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA'
  },
  typeOptionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B'
  },
  typeOptionTextActiveGreen: {
    color: '#059669'
  },
  typeOptionTextActiveRed: {
    color: '#DC2626'
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#F8FAFC'
  },
  errorBanner: {
    backgroundColor: '#FEE2E2',
    color: '#DC2626',
    padding: 8,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9'
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9'
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B'
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.primary
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF'
  }
});
