import {
  EventExpense,
  EventFinancialSummary,
  EventService,
  ExpenseFinancialSummary,
  ServiceCalculation,
  ServiceFinancialSummary,
  FinanceTransaction,
  EventRecord,
  BCEFinanceSummary
} from '../types';

/**
 * Rounds a number to exactly 2 decimal places to avoid standard IEEE-754 floating point issues.
 */
export function roundToTwoDecimals(num: number): number {
  if (isNaN(num) || !isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates financial metrics for an individual service:
 * Service Total Cost = Cost Price * Quantity
 * Service Total Selling = Selling Price * Quantity
 * Service Margin = Total Selling - Total Cost
 */
export function calculateServiceMetrics(
  costPrice: number,
  sellingPrice: number,
  quantity: number = 1
): ServiceCalculation {
  const safeCost = Math.max(0, costPrice || 0);
  const safeSelling = Math.max(0, sellingPrice || 0);
  const safeQty = Math.max(1, Math.floor(quantity || 1));

  const totalCost = roundToTwoDecimals(safeCost * safeQty);
  const totalSelling = roundToTwoDecimals(safeSelling * safeQty);
  const margin = roundToTwoDecimals(totalSelling - totalCost);

  return { totalCost, totalSelling, margin };
}

/**
 * Calculates aggregate summary across all services for an event:
 * Total Service Cost = Sum of all service cost totals
 * Total Service Selling = Sum of all service selling totals
 * Total Service Margin = Total Service Selling - Total Service Cost
 */
export function calculateServicesSummary(services: Array<Pick<EventService, 'cost_price' | 'selling_price' | 'quantity'>>): ServiceFinancialSummary {
  let totalServiceCost = 0;
  let totalServiceSelling = 0;

  for (const s of services) {
    const metrics = calculateServiceMetrics(s.cost_price, s.selling_price, s.quantity);
    totalServiceCost += metrics.totalCost;
    totalServiceSelling += metrics.totalSelling;
  }

  totalServiceCost = roundToTwoDecimals(totalServiceCost);
  totalServiceSelling = roundToTwoDecimals(totalServiceSelling);
  const totalServiceMargin = roundToTwoDecimals(totalServiceSelling - totalServiceCost);

  return {
    totalServiceCost,
    totalServiceSelling,
    totalServiceMargin,
    totalServicesCount: services.length
  };
}

/**
 * Calculates actual expenses summary:
 * - Service-linked expenses (actual expenses replacing estimated service costs)
 * - Custom expenses (independent expenses)
 * Total Actual Expenses = Service Linked + Custom Expenses
 */
export function calculateExpensesSummary(expenses: Array<Pick<EventExpense, 'expense_amount' | 'expense_type'>>): ExpenseFinancialSummary {
  let totalServiceLinkedExpenses = 0;
  let totalCustomExpenses = 0;

  for (const exp of expenses) {
    const amount = roundToTwoDecimals(Math.max(0, exp.expense_amount || 0));
    if (exp.expense_type === 'SERVICE_LINKED') {
      totalServiceLinkedExpenses += amount;
    } else {
      totalCustomExpenses += amount;
    }
  }

  totalServiceLinkedExpenses = roundToTwoDecimals(totalServiceLinkedExpenses);
  totalCustomExpenses = roundToTwoDecimals(totalCustomExpenses);
  const totalActualExpenses = roundToTwoDecimals(totalServiceLinkedExpenses + totalCustomExpenses);

  return {
    totalServiceLinkedExpenses,
    totalCustomExpenses,
    totalActualExpenses
  };
}

/**
 * Calculates overall event financial summary:
 * Event Budget = Total agreed customer payment
 * Total Actual Expenses = Service-linked actual expenses + Custom expenses
 * Overall Event Profit = Event Budget - Total Actual Expenses
 *
 * NOTE: Service Selling Total is an analytical figure and is NOT added to Event Budget.
 */
export function calculateEventFinancials(
  budget: number,
  services: Array<Pick<EventService, 'cost_price' | 'selling_price' | 'quantity'>>,
  expenses: Array<Pick<EventExpense, 'expense_amount' | 'expense_type'>>
): EventFinancialSummary {
  const eventBudget = roundToTwoDecimals(Math.max(0, budget || 0));
  const servicesSummary = calculateServicesSummary(services);
  const expensesSummary = calculateExpensesSummary(expenses);

  const finalEventProfit = roundToTwoDecimals(eventBudget - expensesSummary.totalActualExpenses);

  return {
    eventBudget,
    totalServiceCost: servicesSummary.totalServiceCost,
    totalServiceSelling: servicesSummary.totalServiceSelling,
    totalServiceMargin: servicesSummary.totalServiceMargin,
    totalActualExpenses: expensesSummary.totalActualExpenses,
    totalCustomExpenses: expensesSummary.totalCustomExpenses,
    totalServiceLinkedExpenses: expensesSummary.totalServiceLinkedExpenses,
    finalEventProfit
  };
}

/**
 * Formats a numeric amount in standard Indian Currency Format (₹)
 * Example: 100000 -> "₹1,00,000.00"
 */
export function formatCurrencyINR(amount: number): string {
  const safeAmount = roundToTwoDecimals(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(safeAmount);
}

/**
 * Formats a numeric amount for PDF reports using "Rs." prefix without Unicode symbol
 * to avoid standard PDF font glyph corruption (which renders as stray quotes ' or superscript 1).
 * Example: 100000 -> "Rs. 1,00,000.00", -5000 -> "-Rs. 5,000.00"
 */
export function formatCurrencyPDF(amount: number): string {
  const safeAmount = roundToTwoDecimals(amount || 0);
  const isNegative = safeAmount < 0;
  const absAmount = Math.abs(safeAmount);

  const formattedNum = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(absAmount);

  return `${isNegative ? '-' : ''}Rs. ${formattedNum}`;
}

export interface BCEOpeningBalancesInput {
  bank?: number;
  cash?: number;
}

/**
 * Calculates consolidated Buttercup Current Cash in Hand & separate Bank / Cash Balances:
 * - Bank Balance: Opening Bank Balance + Bank Cash In - Bank Cash Out
 * - Cash Balance: Opening Cash Balance + Cash Cash In - Cash Cash Out
 * - Consolidated Cash in Hand: Opening Total + General Business Cash In + Event Income - General Business Cash Out - Event Expenses
 */
export function calculateBCECashInHand(
  openingBalance: number | BCEOpeningBalancesInput = 0,
  businessTransactions: Array<Pick<FinanceTransaction, 'type' | 'amount' | 'account_type'>>,
  events: Array<Pick<EventRecord, 'budget'>>,
  eventExpenses: Array<Pick<EventExpense, 'expense_amount'>>
): BCEFinanceSummary {
  let totalBusinessCashIn = 0;
  let totalBusinessCashOut = 0;
  let bankCashIn = 0;
  let bankCashOut = 0;
  let cashCashIn = 0;
  let cashCashOut = 0;

  for (const t of businessTransactions) {
    const amt = roundToTwoDecimals(Math.max(0, Number(t.amount) || 0));
    const isBank = String(t.account_type || '').trim().toUpperCase() === 'BANK';
    if (t.type === 'CASH_IN') {
      totalBusinessCashIn += amt;
      if (isBank) {
        bankCashIn += amt;
      } else {
        cashCashIn += amt;
      }
    } else if (t.type === 'CASH_OUT') {
      totalBusinessCashOut += amt;
      if (isBank) {
        bankCashOut += amt;
      } else {
        cashCashOut += amt;
      }
    }
  }

  let totalEventIncome = 0;
  for (const e of events) {
    totalEventIncome += roundToTwoDecimals(Math.max(0, Number(e.budget) || 0));
  }

  let totalEventExpenses = 0;
  for (const exp of eventExpenses) {
    totalEventExpenses += roundToTwoDecimals(Math.max(0, Number(exp.expense_amount) || 0));
  }

  totalBusinessCashIn = roundToTwoDecimals(totalBusinessCashIn);
  totalBusinessCashOut = roundToTwoDecimals(totalBusinessCashOut);
  bankCashIn = roundToTwoDecimals(bankCashIn);
  bankCashOut = roundToTwoDecimals(bankCashOut);
  cashCashIn = roundToTwoDecimals(cashCashIn);
  cashCashOut = roundToTwoDecimals(cashCashOut);
  totalEventIncome = roundToTwoDecimals(totalEventIncome);
  totalEventExpenses = roundToTwoDecimals(totalEventExpenses);

  const openingBankBalance =
    typeof openingBalance === 'object' && openingBalance !== null
      ? roundToTwoDecimals(Number(openingBalance.bank) || 0)
      : 0;
  const openingCashBalance =
    typeof openingBalance === 'object' && openingBalance !== null
      ? roundToTwoDecimals(Number(openingBalance.cash) || 0)
      : roundToTwoDecimals(Number(openingBalance) || 0);
  const safeOpeningBalance = roundToTwoDecimals(openingBankBalance + openingCashBalance);

  const bankBalance = roundToTwoDecimals(openingBankBalance + bankCashIn - bankCashOut);
  const cashBalance = roundToTwoDecimals(openingCashBalance + cashCashIn - cashCashOut);

  // Buttercup Current Cash in Hand formula:
  // Opening Balance + General Business Cash In + Event Income - General Business Cash Out - Event Expenses
  const currentCashInHand = roundToTwoDecimals(
    safeOpeningBalance + totalBusinessCashIn + totalEventIncome - totalBusinessCashOut - totalEventExpenses
  );

  return {
    openingBalance: safeOpeningBalance,
    totalBusinessCashIn,
    totalBusinessCashOut,
    totalEventIncome,
    totalEventExpenses,
    currentCashInHand,
    openingBankBalance,
    openingCashBalance,
    bankCashIn,
    bankCashOut,
    cashCashIn,
    cashCashOut,
    bankBalance,
    cashBalance
  };
}
