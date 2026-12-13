import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  FinanceTransaction,
  FinanceTransactionSchema,
  FinanceTransactionType,
  FinanceAccountType,
  EventRecord,
  EventExpense,
  calculateBCECashInHand,
  normalizeFinanceAccountType,
  isMissingColumnError,
  formatCurrencyINR
} from '@buttercup/shared';
import {
  getFallbackTxAccount,
  saveFallbackTxAccount,
  readFallbackOpeningBalances,
  saveFallbackOpeningBalances
} from '../lib/bceFinanceFallback';
import { formatFriendlyError } from '../lib/security';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Minus,
  Trash2,
  Edit2,
  Calendar,
  Filter,
  Search,
  AlertCircle,
  X,
  Layers,
  Settings,
  Landmark,
  Banknote,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { Link } from 'react-router-dom';

export const BCEFinancePage: React.FC = () => {
  const queryClient = useQueryClient();

  // Filter States
  const [activeTab, setActiveTab] = useState<'ALL' | 'CASH_IN' | 'CASH_OUT' | 'EVENTS'>('ALL');
  const [accountFilter, setAccountFilter] = useState<'ALL' | 'BANK' | 'CASH'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<FinanceTransactionType>('CASH_IN');
  const [modalAccountType, setModalAccountType] = useState<FinanceAccountType>('CASH');
  const [editingTransaction, setEditingTransaction] = useState<FinanceTransaction | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isOpeningBalanceModalOpen, setIsOpeningBalanceModalOpen] = useState(false);
  const [openingAccountType, setOpeningAccountType] = useState<FinanceAccountType>('BANK');

  // Form Fields
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [transactionDate, setTransactionDate] = useState(new Date().toISOString().split('T')[0]);
  const [receivedFrom, setReceivedFrom] = useState('');
  const [openingBalanceInput, setOpeningBalanceInput] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);

  // 1. Fetch BCE General Business Transactions
  const { data: transactions = [], isLoading: isLoadingTx } = useQuery({
    queryKey: ['bce-transactions'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getBCETransactions();
      const { data, error } = await supabase
        .from('bce_transactions')
        .select('*')
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) {
        // Fallback to local store if table not yet migrated
        return localStore.getBCETransactions();
      }
      return ((data || []) as FinanceTransaction[]).map((tx) => ({
        ...tx,
        account_type:
          tx.account_type === 'BANK' || tx.account_type === 'CASH'
            ? tx.account_type
            : getFallbackTxAccount(tx.id) ?? 'CASH'
      }));
    }
  });

  // 2. Fetch All Events (Event Income)
  const { data: events = [] } = useQuery({
    queryKey: ['events-finance-integration'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getEvents();
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: false });
      if (error) throw error;
      return (data || []) as EventRecord[];
    }
  });

  // 3. Fetch All Event Expenses (Event Expenses)
  const { data: eventExpenses = [] } = useQuery({
    queryKey: ['event-expenses-finance-integration'],
    queryFn: async () => {
      if (!isLiveSupabase) {
        // Aggregate all event expenses across events in localStore
        const allEv = localStore.getEvents();
        const allExp: EventExpense[] = [];
        allEv.forEach((ev) => {
          allExp.push(...localStore.getExpenses(ev.id));
        });
        return allExp;
      }
      const { data, error } = await supabase
        .from('event_expenses')
        .select('*')
        .order('expense_date', { ascending: false });
      if (error) throw error;
      return (data || []) as EventExpense[];
    }
  });

  // 4. Fetch Opening Balances (Separate Bank & Cash)
  const { data: openingBalances = { bank: 0, cash: 0 } } = useQuery({
    queryKey: ['bce-opening-balance'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getOpeningBalances();
      const { data, error } = await supabase
        .from('bce_finance_settings')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();
      if (error || !data) {
        const fb = readFallbackOpeningBalances();
        return fb ?? localStore.getOpeningBalances();
      }
      const row = data as any;
      if (row.opening_bank_balance !== undefined || row.opening_cash_balance !== undefined) {
        return {
          bank: Number(row.opening_bank_balance) || 0,
          cash: Number(row.opening_cash_balance) || 0
        };
      }
      const fb = readFallbackOpeningBalances();
      if (fb) return fb;
      return { bank: 0, cash: Number(row.opening_balance) || 0 };
    }
  });

  // Consolidated Financial Calculation
  const financeSummary = calculateBCECashInHand(
    openingBalances,
    transactions,
    events,
    eventExpenses
  );

  // Modal Handlers
  const openAddModal = (type: FinanceTransactionType) => {
    setEditingTransaction(null);
    setModalType(type);
    setModalAccountType(accountFilter === 'BANK' ? 'BANK' : 'CASH');
    setTitle('');
    setAmount('');
    setTransactionDate(new Date().toISOString().split('T')[0]);
    setReceivedFrom('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (tx: FinanceTransaction) => {
    setEditingTransaction(tx);
    setModalType(tx.type);
    setModalAccountType(normalizeFinanceAccountType(tx.account_type));
    setTitle(tx.title);
    setAmount(tx.amount.toString());
    setTransactionDate(tx.transaction_date);
    setReceivedFrom(tx.received_from || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  // Mutation: Save Transaction (Add / Edit)
  const saveMutation = useMutation({
    mutationFn: async () => {
      const validated = FinanceTransactionSchema.parse({
        type: modalType,
        account_type: modalAccountType,
        title,
        amount: Number(amount),
        transaction_date: transactionDate,
        received_from: modalType === 'CASH_IN' ? receivedFrom || null : null
      });

      if (!isLiveSupabase) {
        localStore.saveBCETransaction({
          id: editingTransaction?.id,
          ...validated
        });
        return;
      }

      if (editingTransaction) {
        saveFallbackTxAccount(editingTransaction.id, validated.account_type);
        const { error } = await supabase
          .from('bce_transactions')
          .update(validated as any)
          .eq('id', editingTransaction.id);
        if (error) {
          if (isMissingColumnError(error)) {
            const { account_type: _at, ...legacyPayload } = validated;
            const retry = await supabase
              .from('bce_transactions')
              .update(legacyPayload)
              .eq('id', editingTransaction.id);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
        await logUserActivity('UPDATE', 'FINANCE', editingTransaction.id, {
          title: validated.title,
          amount: validated.amount,
          account_type: validated.account_type
        });
      } else {
        const { data, error } = await supabase
          .from('bce_transactions')
          .insert([validated as any])
          .select('id')
          .single();
        if (error) {
          if (isMissingColumnError(error)) {
            const { account_type: _at, ...legacyPayload } = validated;
            const retry = await supabase
              .from('bce_transactions')
              .insert([legacyPayload])
              .select('id')
              .single();
            if (retry.error) throw retry.error;
            saveFallbackTxAccount(retry.data.id, validated.account_type);
            await logUserActivity('CREATE', 'FINANCE', retry.data.id, {
              title: validated.title,
              amount: validated.amount,
              account_type: validated.account_type
            });
            return;
          }
          throw error;
        }
        saveFallbackTxAccount(data.id, validated.account_type);
        await logUserActivity('CREATE', 'FINANCE', data.id, {
          title: validated.title,
          amount: validated.amount,
          account_type: validated.account_type
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bce-transactions'] });
      setIsModalOpen(false);
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Error saving financial transaction'));
    }
  });

  // Mutation: Delete Transaction
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        localStore.deleteBCETransaction(id);
        return;
      }
      const { error } = await supabase.from('bce_transactions').delete().eq('id', id);
      if (error) throw error;
      await logUserActivity('DELETE', 'FINANCE', id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bce-transactions'] });
      setDeleteConfirmId(null);
    },
    onError: (err: any) => {
      alert(err.message || 'Failed to delete transaction');
    }
  });

  // Mutation: Save Opening Balance (Bank or Cash)
  const saveOpeningBalanceMutation = useMutation({
    mutationFn: async () => {
      const parsedAmount = Number(openingBalanceInput) || 0;
      const nextBalances = {
        bank: openingAccountType === 'BANK' ? parsedAmount : openingBalances.bank,
        cash: openingAccountType === 'CASH' ? parsedAmount : openingBalances.cash
      };
      const totalOpening = nextBalances.bank + nextBalances.cash;
      saveFallbackOpeningBalances(nextBalances);
      localStore.saveOpeningBalances(nextBalances);

      if (!isLiveSupabase) {
        return;
      }

      const { error } = await supabase
        .from('bce_finance_settings')
        .upsert({
          id: 'default',
          opening_balance: totalOpening,
          opening_bank_balance: nextBalances.bank,
          opening_cash_balance: nextBalances.cash,
          updated_at: new Date().toISOString()
        } as any);

      if (error && isMissingColumnError(error)) {
        await supabase
          .from('bce_finance_settings')
          .upsert({
            id: 'default',
            opening_balance: totalOpening,
            updated_at: new Date().toISOString()
          });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bce-opening-balance'] });
      setIsOpeningBalanceModalOpen(false);
    }
  });

  // Filter Transactions
  const filteredTransactions = transactions.filter((tx) => {
    // Tab filter
    if (activeTab === 'CASH_IN' && tx.type !== 'CASH_IN') return false;
    if (activeTab === 'CASH_OUT' && tx.type !== 'CASH_OUT') return false;

    // Account filter (Bank vs Cash separate history)
    const txAccount = normalizeFinanceAccountType(tx.account_type);
    if (accountFilter === 'BANK' && txAccount !== 'BANK') return false;
    if (accountFilter === 'CASH' && txAccount !== 'CASH') return false;

    // Search filter
    const term = searchTerm.toLowerCase();
    const matchesSearch =
      tx.title.toLowerCase().includes(term) ||
      (tx.received_from && tx.received_from.toLowerCase().includes(term));
    if (!matchesSearch) return false;

    // Date range filter
    if (startDate && tx.transaction_date < startDate) return false;
    if (endDate && tx.transaction_date > endDate) return false;

    return true;
  });

  const bankTxCount = transactions.filter((t) => normalizeFinanceAccountType(t.account_type) === 'BANK').length;
  const cashTxCount = transactions.filter((t) => normalizeFinanceAccountType(t.account_type) === 'CASH').length;

  const isDeficit = financeSummary.currentCashInHand < 0;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[#222222]">BCE Finance</h1>
            <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold bg-[#FEF2F2] text-[#C62828] border border-red-200">
              BUSINESS CASH FLOW
            </span>
          </div>
          <p className="text-xs text-[#6B7280]">
            Consolidated overview of general business income, operational expenses, and real-time cash balance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const defaultAcc: FinanceAccountType = accountFilter === 'CASH' ? 'CASH' : 'BANK';
              setOpeningAccountType(defaultAcc);
              setOpeningBalanceInput(
                (defaultAcc === 'BANK' ? openingBalances.bank : openingBalances.cash).toString()
              );
              setIsOpeningBalanceModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E7EB] text-[#222222] hover:bg-gray-50 text-xs font-medium rounded-sm transition-colors"
            title="Configure Opening Bank & Cash Balance"
          >
            <Settings className="w-3.5 h-3.5 text-[#6B7280]" />
            <span>Opening Balance</span>
          </button>
          <button
            onClick={() => openAddModal('CASH_IN')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-sm transition-colors shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Cash In</span>
          </button>
          <button
            onClick={() => openAddModal('CASH_OUT')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors shadow-xs"
          >
            <Minus className="w-3.5 h-3.5" />
            <span>Record Cash Out</span>
          </button>
        </div>
      </div>

      {/* Hero Financial Overview Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Prominent Current Cash in Hand Hero Card */}
        <div
          className={`lg:col-span-1 p-5 rounded-sm border shadow-xs flex flex-col justify-between ${
            isDeficit
              ? 'bg-rose-50 border-rose-300'
              : 'bg-emerald-50/70 border-emerald-300'
          }`}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563] flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-[#222222]" />
                Buttercup Current Cash in Hand
              </span>
              <span
                className={`px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase ${
                  isDeficit
                    ? 'bg-rose-200 text-rose-900'
                    : 'bg-emerald-200 text-emerald-900'
                }`}
              >
                {isDeficit ? 'Deficit' : 'Available Balance'}
              </span>
            </div>

            <div
              className={`text-2xl sm:text-3xl font-extrabold tracking-tight mt-3 ${
                isDeficit ? 'text-rose-700' : 'text-emerald-800'
              }`}
            >
              {formatCurrencyINR(financeSummary.currentCashInHand)}
            </div>
            {isDeficit && (
              <p className="text-[11px] text-rose-600 font-medium mt-1">
                Notice: Expenses exceed total recorded income.
              </p>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-gray-200/60 text-[11px] text-[#4B5563] space-y-1">
            <div className="flex justify-between">
              <span>Opening Total (Bank + Cash):</span>
              <span className="font-semibold text-[#222222]">{formatCurrencyINR(financeSummary.openingBalance)}</span>
            </div>
            <div className="flex justify-between">
              <span>Net Cash Flow (All In - All Out):</span>
              <span className="font-semibold text-[#222222]">
                {formatCurrencyINR(
                  financeSummary.totalBusinessCashIn +
                    financeSummary.totalEventIncome -
                    financeSummary.totalBusinessCashOut -
                    financeSummary.totalEventExpenses
                )}
              </span>
            </div>
          </div>
        </div>

        {/* 4 Supporting Financial Metrics */}
        <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-2 gap-3">
          {/* General Business Cash In */}
          <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider">
                Business Cash In
              </span>
              <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <ArrowDownLeft className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-xl font-bold text-emerald-700 mt-2">
              +{formatCurrencyINR(financeSummary.totalBusinessCashIn)}
            </div>
            <div className="text-[10px] text-[#6B7280] mt-1">
              General business income (non-event)
            </div>
          </div>

          {/* General Business Cash Out */}
          <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider">
                Business Cash Out
              </span>
              <div className="w-6 h-6 rounded-full bg-rose-50 text-[#C62828] flex items-center justify-center">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-xl font-bold text-[#C62828] mt-2">
              -{formatCurrencyINR(financeSummary.totalBusinessCashOut)}
            </div>
            <div className="text-[10px] text-[#6B7280] mt-1">
              General overheads & business expenses
            </div>
          </div>

          {/* Total Event Income */}
          <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider">
                Total Event Income
              </span>
              <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-xl font-bold text-blue-700 mt-2">
              +{formatCurrencyINR(financeSummary.totalEventIncome)}
            </div>
            <div className="text-[10px] text-[#6B7280] mt-1">
              {events.length} booked event contracts
            </div>
          </div>

          {/* Total Event Expenses */}
          <div className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider">
                Total Event Expenses
              </span>
              <div className="w-6 h-6 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center">
                <TrendingDown className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-xl font-bold text-amber-700 mt-2">
              -{formatCurrencyINR(financeSummary.totalEventExpenses)}
            </div>
            <div className="text-[10px] text-[#6B7280] mt-1">
              {eventExpenses.length} actual expenses recorded
            </div>
          </div>
        </div>
      </div>

      {/* Separate Bank Balance & Cash Balance Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Bank Balance Card */}
        <div className="bg-indigo-50/60 border border-indigo-200 rounded-sm p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center">
                <Landmark className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-950">
                  Bank Balance
                </h2>
                <p className="text-[10px] text-indigo-700">
                  Opening Bank Balance + Bank Cash In − Bank Cash Out
                </p>
              </div>
            </div>
            <span
              className={`text-xl font-extrabold ${
                financeSummary.bankBalance >= 0 ? 'text-indigo-800' : 'text-[#C62828]'
              }`}
            >
              {formatCurrencyINR(financeSummary.bankBalance)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-indigo-200/70 text-[11px]">
            <div>
              <span className="text-indigo-700/80 block text-[10px] uppercase">Opening Bank</span>
              <span className="font-bold text-indigo-950">{formatCurrencyINR(financeSummary.openingBankBalance)}</span>
            </div>
            <div>
              <span className="text-emerald-700 block text-[10px] uppercase">Bank Cash In</span>
              <span className="font-bold text-emerald-700">+{formatCurrencyINR(financeSummary.bankCashIn)}</span>
            </div>
            <div>
              <span className="text-[#C62828] block text-[10px] uppercase">Bank Cash Out</span>
              <span className="font-bold text-[#C62828]">-{formatCurrencyINR(financeSummary.bankCashOut)}</span>
            </div>
          </div>
        </div>

        {/* Cash Balance Card */}
        <div className="bg-amber-50/60 border border-amber-200 rounded-sm p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center">
                <Banknote className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-amber-950">
                  Cash Balance
                </h2>
                <p className="text-[10px] text-amber-800">
                  Opening Cash Balance + Cash In − Cash Out
                </p>
              </div>
            </div>
            <span
              className={`text-xl font-extrabold ${
                financeSummary.cashBalance >= 0 ? 'text-amber-900' : 'text-[#C62828]'
              }`}
            >
              {formatCurrencyINR(financeSummary.cashBalance)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-amber-200/70 text-[11px]">
            <div>
              <span className="text-amber-800/80 block text-[10px] uppercase">Opening Cash</span>
              <span className="font-bold text-amber-950">{formatCurrencyINR(financeSummary.openingCashBalance)}</span>
            </div>
            <div>
              <span className="text-emerald-700 block text-[10px] uppercase">Cash In</span>
              <span className="font-bold text-emerald-700">+{formatCurrencyINR(financeSummary.cashCashIn)}</span>
            </div>
            <div>
              <span className="text-[#C62828] block text-[10px] uppercase">Cash Out</span>
              <span className="font-bold text-[#C62828]">-{formatCurrencyINR(financeSummary.cashCashOut)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Formula Explanation Callout */}
      <div className="bg-white border border-[#E5E7EB] p-3 rounded-sm text-xs text-[#4B5563] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-bold text-[#222222] uppercase tracking-wide text-[10px]">Formula:</span>
          <span className="font-mono text-[11px] text-[#222222]">
            Opening Cash ({formatCurrencyINR(financeSummary.openingBalance)}) + Business In ({formatCurrencyINR(financeSummary.totalBusinessCashIn)}) + Event Income ({formatCurrencyINR(financeSummary.totalEventIncome)}) - Business Out ({formatCurrencyINR(financeSummary.totalBusinessCashOut)}) - Event Expenses ({formatCurrencyINR(financeSummary.totalEventExpenses)})
          </span>
        </div>
        <span className="text-[10px] font-bold text-[#C62828] shrink-0">
          = {formatCurrencyINR(financeSummary.currentCashInHand)}
        </span>
      </div>

      {/* Filter and Navigation Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 border border-[#E5E7EB] rounded-sm">
        {/* Module Tabs */}
        <div className="flex items-center gap-1 border-b sm:border-b-0 border-[#E5E7EB] pb-2 sm:pb-0 overflow-x-auto">
          <button
            onClick={() => setActiveTab('ALL')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors ${
              activeTab === 'ALL'
                ? 'bg-[#222222] text-white'
                : 'text-[#4B5563] hover:bg-gray-100'
            }`}
          >
            All Business Transactions ({transactions.length})
          </button>
          <button
            onClick={() => setActiveTab('CASH_IN')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors flex items-center gap-1.5 ${
              activeTab === 'CASH_IN'
                ? 'bg-emerald-700 text-white'
                : 'text-[#4B5563] hover:bg-gray-100'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Cash In ({transactions.filter((t) => t.type === 'CASH_IN').length})
          </button>
          <button
            onClick={() => setActiveTab('CASH_OUT')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors flex items-center gap-1.5 ${
              activeTab === 'CASH_OUT'
                ? 'bg-[#C62828] text-white'
                : 'text-[#4B5563] hover:bg-gray-100'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-red-400"></span>
            Cash Out ({transactions.filter((t) => t.type === 'CASH_OUT').length})
          </button>
          <button
            onClick={() => setActiveTab('EVENTS')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors flex items-center gap-1.5 ${
              activeTab === 'EVENTS'
                ? 'bg-indigo-700 text-white'
                : 'text-[#4B5563] hover:bg-gray-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Event Finances ({events.length})
          </button>
        </div>

        {/* Account Separation Filter + Search Controls */}
        {activeTab !== 'EVENTS' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value as 'ALL' | 'BANK' | 'CASH')}
              aria-label="Filter transactions by Bank or Cash"
              className="px-2.5 py-1 text-xs font-semibold border border-[#E5E7EB] bg-[#F9FAFB] rounded-sm text-[#222222] focus:outline-none focus:border-[#C62828]"
            >
              <option value="ALL">All Accounts ({transactions.length})</option>
              <option value="BANK">Bank Ledger ({bankTxCount})</option>
              <option value="CASH">Cash Ledger ({cashTxCount})</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search description..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 pr-3 py-1 text-xs border border-[#E5E7EB] rounded-sm focus:outline-none focus:border-[#C62828] w-40 sm:w-48"
              />
            </div>
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2 py-1 text-xs border border-[#E5E7EB] rounded-sm focus:outline-none focus:border-[#C62828]"
                title="Start Date"
              />
              <span className="text-gray-400 text-xs">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2 py-1 text-xs border border-[#E5E7EB] rounded-sm focus:outline-none focus:border-[#C62828]"
                title="End Date"
              />
              {(startDate || endDate || searchTerm) && (
                <button
                  onClick={() => {
                    setStartDate('');
                    setEndDate('');
                    setSearchTerm('');
                  }}
                  className="p-1 text-gray-400 hover:text-[#C62828]"
                  title="Clear filters"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {activeTab === 'EVENTS' ? (
        /* Integrated Event Financials Read-only View */
        <div className="space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222] mb-1">
              Integrated Event Financials Summary
            </h2>
            <p className="text-xs text-[#6B7280] mb-4">
              All event agreed budgets and actual expenses recorded across Event Management are automatically included in Buttercup's cash balance calculation without duplication.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Event Name</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Customer</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Event Date</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Agreed Budget (Income)</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actual Expenses</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Net Event Contribution</th>
                    <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {events.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-400">
                        No events found in the system.
                      </td>
                    </tr>
                  ) : (
                    events.map((ev) => {
                      const evExpenses = eventExpenses.filter((exp) => exp.event_id === ev.id);
                      const totalExp = evExpenses.reduce(
                        (sum, exp) => sum + (Number(exp.expense_amount) || 0),
                        0
                      );
                      const netProfit = (Number(ev.budget) || 0) - totalExp;

                      return (
                        <tr key={ev.id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-2.5 px-3 font-semibold text-[#222222]">{ev.name}</td>
                          <td className="py-2.5 px-3 text-[#4B5563]">{ev.customer_name}</td>
                          <td className="py-2.5 px-3 text-[#6B7280]">{ev.event_date}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-blue-700">
                            +{formatCurrencyINR(ev.budget)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-amber-700">
                            -{formatCurrencyINR(totalExp)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold ${
                              netProfit >= 0 ? 'text-emerald-700' : 'text-[#C62828]'
                            }`}
                          >
                            {formatCurrencyINR(netProfit)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Link
                              to={`/events/${ev.id}`}
                              className="text-xs text-[#C62828] hover:underline font-medium"
                            >
                              Inspect Event
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* General Business Cash In & Cash Out Transactions Table */
        <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Type</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Account</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Title / Reason</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Received From / Payee</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Date</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Amount</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400">
                    <p className="text-sm font-medium text-gray-500">No transactions recorded</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Use "Record Cash In" or "Record Cash Out" to log Bank or Cash transactions.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const isCashIn = tx.type === 'CASH_IN';
                  const isBank = normalizeFinanceAccountType(tx.account_type) === 'BANK';
                  return (
                    <tr key={tx.id} className="hover:bg-gray-50 transition-colors">
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs font-bold text-[10px] ${
                            isCashIn
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-rose-50 text-[#C62828] border border-rose-200'
                          }`}
                        >
                          {isCashIn ? (
                            <>
                              <ArrowDownLeft className="w-3 h-3 text-emerald-600" />
                              <span>CASH IN</span>
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="w-3 h-3 text-[#C62828]" />
                              <span>CASH OUT</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs font-bold text-[10px] border ${
                            isBank
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {isBank ? 'Bank' : 'Cash'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#222222]">{tx.title}</td>
                      <td className="py-2.5 px-3 text-[#4B5563]">
                        {tx.received_from || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#6B7280]">{tx.transaction_date}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-bold ${
                          isCashIn ? 'text-emerald-700' : 'text-[#C62828]'
                        }`}
                      >
                        {isCashIn ? '+' : '-'}
                        {formatCurrencyINR(tx.amount)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openEditModal(tx)}
                            className="p-1 text-gray-400 hover:text-[#222222]"
                            title="Edit Transaction"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteConfirmId(tx.id)}
                            className="p-1 text-gray-400 hover:text-[#C62828]"
                            title="Delete Transaction"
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
      )}

      {/* Modal: Add / Edit Transaction */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-sm border border-[#E5E7EB] shadow-lg overflow-hidden animate-in fade-in">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    modalType === 'CASH_IN' ? 'bg-emerald-600' : 'bg-[#C62828]'
                  }`}
                ></span>
                <h3 className="font-bold text-sm text-[#222222]">
                  {editingTransaction
                    ? `Edit ${modalType === 'CASH_IN' ? 'Cash In' : 'Cash Out'}`
                    : `Record ${modalType === 'CASH_IN' ? 'Cash In (Income)' : 'Cash Out (Expense)'}`}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="p-4 space-y-3"
            >
              {formError && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-[#C62828] text-xs flex items-center gap-2 rounded-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Account Type Dropdown (Bank / Cash) */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  {modalType === 'CASH_IN'
                    ? 'Received Account (Bank / Cash) *'
                    : 'Payment Account (Bank / Cash) *'}
                </label>
                <select
                  value={modalAccountType}
                  onChange={(e) => setModalAccountType(e.target.value as FinanceAccountType)}
                  className="w-full px-3 py-1.5 bg-white border border-[#E5E7EB] text-xs font-semibold rounded-sm focus:outline-none focus:border-[#C62828]"
                >
                  <option value="BANK">Bank</option>
                  <option value="CASH">Cash</option>
                </select>
                <p className="text-[10px] text-[#6B7280] mt-1">
                  {modalType === 'CASH_IN'
                    ? 'Select whether this amount was deposited into Bank or received as Cash.'
                    : 'Select whether this expense was paid through Bank or Cash.'}
                </p>
              </div>

              {/* Title / Reason */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  {modalType === 'CASH_IN' ? 'Purpose / Title of Received Amount *' : 'Purpose / Reason for Expense *'}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    modalType === 'CASH_IN'
                      ? 'e.g. Corporate Retainer, Consulting Fee'
                      : 'e.g. Office Electricity Bill, Domain Renewal'
                  }
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              {/* Amount & Date in 2 columns */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="5000"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Transaction Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
              </div>

              {/* Received From (Optional, only for Cash In) */}
              {modalType === 'CASH_IN' && (
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Received From (Optional)
                  </label>
                  <input
                    type="text"
                    value={receivedFrom}
                    onChange={(e) => setReceivedFrom(e.target.value)}
                    placeholder="e.g. Mr. Senthil Kumar, Apex Corp"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
              )}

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
                  className={`px-3 py-1.5 text-white text-xs font-medium rounded-sm disabled:opacity-50 ${
                    modalType === 'CASH_IN'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-[#C62828] hover:bg-[#B71C1C]'
                  }`}
                >
                  {saveMutation.isPending
                    ? 'Saving...'
                    : editingTransaction
                    ? 'Update Transaction'
                    : modalType === 'CASH_IN'
                    ? 'Record Cash In'
                    : 'Record Cash Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Configure Opening Balance */}
      {isOpeningBalanceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-sm border border-[#E5E7EB] shadow-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h3 className="font-bold text-sm text-[#222222]">Configure Opening Balance</h3>
              <button
                onClick={() => setIsOpeningBalanceModalOpen(false)}
                className="text-gray-400 hover:text-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6B7280]">
              Select whether you are setting the Opening Bank Balance or Opening Cash Balance.
            </p>
            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Account Type (Bank / Cash) *
              </label>
              <select
                value={openingAccountType}
                onChange={(e) => {
                  const nextAcc = e.target.value as FinanceAccountType;
                  setOpeningAccountType(nextAcc);
                  setOpeningBalanceInput(
                    (nextAcc === 'BANK' ? openingBalances.bank : openingBalances.cash).toString()
                  );
                }}
                className="w-full px-3 py-1.5 bg-white border border-[#E5E7EB] text-xs font-semibold rounded-sm focus:outline-none focus:border-[#C62828]"
              >
                <option value="BANK">Bank</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Opening {openingAccountType === 'BANK' ? 'Bank' : 'Cash'} Balance (₹)
              </label>
              <input
                type="number"
                step="any"
                value={openingBalanceInput}
                onChange={(e) => setOpeningBalanceInput(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-1.5 border border-[#E5E7EB] text-sm font-semibold rounded-sm focus:outline-none focus:border-[#C62828]"
              />
            </div>
            <div className="bg-[#F8F8F8] border border-[#E5E7EB] rounded-sm p-2.5 text-[11px] space-y-1">
              <div className="flex justify-between text-[#4B5563]">
                <span>Current Opening Bank:</span>
                <strong className="text-indigo-800">{formatCurrencyINR(openingBalances.bank)}</strong>
              </div>
              <div className="flex justify-between text-[#4B5563]">
                <span>Current Opening Cash:</span>
                <strong className="text-amber-800">{formatCurrencyINR(openingBalances.cash)}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsOpeningBalanceModalOpen(false)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => saveOpeningBalanceMutation.mutate()}
                disabled={saveOpeningBalanceMutation.isPending}
                className="px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm"
              >
                {saveOpeningBalanceMutation.isPending ? 'Saving...' : 'Save Balance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-sm border border-[#E5E7EB] shadow-lg p-5 space-y-3">
            <h3 className="font-bold text-sm text-[#222222]">Delete Transaction</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to delete this financial record? The current cash in hand balance will be recalculated immediately.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={() => deleteMutation.mutate(deleteConfirmId)}
                disabled={deleteMutation.isPending}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
