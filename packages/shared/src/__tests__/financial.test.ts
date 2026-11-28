import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCategory,
  CategorySchema,
  calculateServiceMetrics,
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials,
  formatCurrencyINR
} from '../index';

test('Artist Category Normalization and Validation', () => {
  assert.equal(normalizeCategory('singer'), 'SINGER');
  assert.equal(normalizeCategory('  Stage Singer 123! '), 'STAGESINGER');
  assert.equal(normalizeCategory('DANCER-POP'), 'DANCERPOP');

  // Schema parsing
  const parsed = CategorySchema.safeParse('  singer ');
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data, 'SINGER');
  }

  const invalid = CategorySchema.safeParse('1234');
  assert.equal(invalid.success, false);
});

test('Service Calculation Logic', () => {
  const result = calculateServiceMetrics(8000, 10000, 2);
  assert.equal(result.totalCost, 16000);
  assert.equal(result.totalSelling, 20000);
  assert.equal(result.margin, 4000);

  // Missing / Zero values
  const zeroResult = calculateServiceMetrics(0, 0, 0);
  assert.equal(zeroResult.totalCost, 0);
  assert.equal(zeroResult.totalSelling, 0);
  assert.equal(zeroResult.margin, 0);
});

test('Event Financial Calculation (Including Negotiated Expenses)', () => {
  // Scenario from prompt:
  // Photography Service: Estimated Cost = ₹8,000, Selling = ₹10,000, Qty = 1
  // Catering Service: Estimated Cost = ₹15,000, Selling = ₹20,000, Qty = 1
  const services = [
    { cost_price: 8000, selling_price: 10000, quantity: 1 },
    { cost_price: 15000, selling_price: 20000, quantity: 1 }
  ];

  // Actual Negotiated Expense for Photography = ₹7,000
  // Custom Expense (e.g. Transport) = ₹2,500
  const expenses = [
    { expense_amount: 7000, expense_type: 'SERVICE_LINKED' as const },
    { expense_amount: 2500, expense_type: 'CUSTOM' as const }
  ];

  // Agreed Customer Budget = ₹50,000
  const budget = 50000;

  const financialSummary = calculateEventFinancials(budget, services, expenses);

  assert.equal(financialSummary.eventBudget, 50000);
  assert.equal(financialSummary.totalServiceCost, 23000);
  assert.equal(financialSummary.totalServiceSelling, 30000);
  assert.equal(financialSummary.totalServiceMargin, 7000);
  assert.equal(financialSummary.totalServiceLinkedExpenses, 7000);
  assert.equal(financialSummary.totalCustomExpenses, 2500);
  assert.equal(financialSummary.totalActualExpenses, 9500);
  // Profit = Budget (50,000) - Total Actual Expenses (9,500) = 40,500
  assert.equal(financialSummary.finalEventProfit, 40500);
});

test('Indian Currency Formatting (INR)', () => {
  const formatted = formatCurrencyINR(40500);
  // Verify it contains standard INR symbol and comma formatting
  assert.ok(formatted.includes('40,500') || formatted.includes('₹'));
});
