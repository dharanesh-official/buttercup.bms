import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCategory,
  formatCityInput,
  normalizeCity,
  mergeCityNames,
  getCitySuggestions,
  hasSavedCity,
  CategorySchema,
  ArtistSchema,
  VenueSchema,
  EventSchema,
  CalendarTaskSchema,
  EventFeedbackEntrySchema,
  EventTodoListSchema,
  parseEventTodoLists,
  parseEventFeedbackList,
  serializeEventFeedbackList,
  formatEventFeedbackText,
  getHolidayForDate,
  getMuhurthamForDate,
  getHolidaysInMonth,
  getMuhurthamsInMonth,
  getContactList,
  splitPhoneCountryAndNumber,
  formatPhoneWithCountryCode,
  normalizePhoneWithDefaultCountryCode,
  hasPhoneDigits,
  toSafeTelUri,
  FinanceTransactionSchema,
  PAYMENT_CHECK_MESSAGES,
  calculateServiceMetrics,
  calculateServicesSummary,
  calculateExpensesSummary,
  calculateEventFinancials,
  calculateBCECashInHand,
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

test('Venue & Artist Multiple Labeled Contacts + Optional Venue Area', () => {
  const venueParsed = VenueSchema.parse({
    name: 'Grand Hall',
    contacts: [
      { name: 'Manager', phone: '9876543210' },
      { name: 'Booking Desk', phone: '9123456780' }
    ],
    capacity: 500,
    cost: 45000,
    city: 'Erode'
  });
  assert.equal(venueParsed.area, '');
  assert.equal(venueParsed.contact_person, 'Manager');
  assert.equal(venueParsed.mobile_number, '9876543210');
  assert.equal(venueParsed.contacts.length, 2);

  const artistParsed = ArtistSchema.parse({
    category: 'dj',
    name: 'DJ Rohan',
    contacts: [
      { name: 'Personal', phone: '9823456789' },
      { name: 'Agent', phone: '9988776655' }
    ],
    cost: 12000,
    area: 'Indiranagar',
    city: 'Bangalore',
    enquiry_date: '2026-12-01'
  });
  assert.equal(artistParsed.category, 'DJ');
  assert.equal(artistParsed.phone, '9823456789');
  assert.equal(artistParsed.contacts.length, 2);
  assert.equal(artistParsed.area, 'Indiranagar');
  assert.equal(artistParsed.city, 'BANGALORE');
  assert.equal(artistParsed.enquiry_date, '2026-12-01');

  const fallbackContacts = getContactList(null, 'Senthil', '9842712345');
  assert.deepEqual(fallbackContacts, [{ name: 'Senthil', phone: '9842712345' }]);
});

test('Corporate vs Ticketed Event Validation', () => {
  // Corporate event with optional Area omitted, mandatory City & multiple customer contacts
  const corp = EventSchema.parse({
    event_type: 'CORPORATE',
    name: 'Annual Summit',
    customer_name: 'Priya',
    customer_contacts: [
      { name: 'Primary', phone: '9876543210' },
      { name: 'Office', phone: '9123456780' }
    ],
    event_start_date: '2026-12-10',
    event_end_date: '2026-12-11',
    city: 'Chennai',
    budget: 250000
  });
  assert.equal(corp.event_type, 'CORPORATE');
  assert.equal(corp.area, '');
  assert.equal(corp.city, 'CHENNAI');
  assert.equal(corp.location, 'CHENNAI');
  assert.equal(corp.customer_phone, '9876543210');
  assert.equal(corp.customer_contacts.length, 2);

  // Ticketed event with Venue, Date, mandatory City, optional Area & optional Budget
  const ticketed = EventSchema.parse({
    event_type: 'TICKETED',
    name: 'Live Concert',
    location: 'Codissia Hall',
    area: 'Avinashi Road',
    city: 'Coimbatore',
    event_start_date: '2026-12-20',
    event_end_date: '2026-12-20'
  });
  assert.equal(ticketed.event_type, 'TICKETED');
  assert.equal(ticketed.budget, 0);
  assert.equal(ticketed.customer_name, '');
  assert.equal(ticketed.city, 'COIMBATORE');
});

test('City Uppercase Formatting, Merging, and Dynamic Suggestions', () => {
  assert.equal(formatCityInput('erode'), 'ERODE');
  assert.equal(formatCityInput('new  delhi 123'), 'NEW DELHI ');
  assert.equal(normalizeCity('  new   delhi 123 '), 'NEW DELHI');

  const merged = mergeCityNames(['Mumbai', 'erode'], ['MUMBAI', 'Chennai', '', null]);
  assert.deepEqual(merged, ['CHENNAI', 'ERODE', 'MUMBAI']);

  const suggestions = getCitySuggestions(['Coimbatore', 'Erode', 'Salem', 'Madurai', 'Chennai'], 'm');
  assert.deepEqual(suggestions, ['MADURAI', 'COIMBATORE', 'SALEM']);

  const allSuggestions = getCitySuggestions(['Pune', 'Erode'], '');
  assert.deepEqual(allSuggestions, ['ERODE', 'PUNE']);

  assert.equal(hasSavedCity(['ERODE', 'MUMBAI'], 'erode'), true);
  assert.equal(hasSavedCity(['ERODE', 'MUMBAI'], 'madurai'), false);
});

test('Calendar Task Validation', () => {
  const validTask = CalendarTaskSchema.parse({
    task_date: '2026-12-15',
    description: '  Confirm audio rider with sound vendor  '
  });
  assert.equal(validTask.task_date, '2026-12-15');
  assert.equal(validTask.description, 'Confirm audio rider with sound vendor');

  const emptyTask = CalendarTaskSchema.safeParse({
    task_date: '2026-12-15',
    description: '   '
  });
  assert.equal(emptyTask.success, false);
});

test('Multiple Event Feedback Parse, Edit, and Serialize', () => {
  const legacy = parseEventFeedbackList({
    self_feedback: 'Great client coordination',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z'
  });
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].note, 'Great client coordination');

  const entries = [
    ...legacy,
    {
      id: 'fb_2',
      title: 'Vendor Notes',
      note: 'Sound setup finished 30 mins early',
      created_at: '2026-12-02T10:00:00Z',
      updated_at: '2026-12-02T10:00:00Z'
    }
  ];
  const serialized = serializeEventFeedbackList(entries);
  assert.ok(serialized?.startsWith('[FEEDBACK_LIST]'));

  const reparsed = parseEventFeedbackList({ self_feedback: serialized });
  assert.equal(reparsed.length, 2);
  assert.equal(reparsed[1].title, 'Vendor Notes');

  const formatted = formatEventFeedbackText({ self_feedback: serialized });
  assert.ok(formatted.includes('1. [Event Feedback] Great client coordination'));
  assert.ok(formatted.includes('2. [Vendor Notes] Sound setup finished 30 mins early'));
});

test('Event To-Do Lists Validation and Parsing', () => {
  const empty = parseEventTodoLists({ todo_lists: null });
  assert.equal(empty.length, 0);

  const sampleList = {
    id: 'list_1',
    title: 'Stage & Decor Checklist',
    created_at: '2026-12-07T10:00:00Z',
    updated_at: '2026-12-07T10:00:00Z',
    items: [
      {
        id: 'item_1',
        description: 'Confirm floral backdrop colors with client',
        status: 'Pending' as const,
        created_at: '2026-12-07T10:00:00Z',
        updated_at: '2026-12-07T10:00:00Z'
      },
      {
        id: 'item_2',
        description: 'Verify LED wall truss measurements',
        status: 'Completed' as const,
        created_at: '2026-12-07T10:00:00Z',
        updated_at: '2026-12-07T10:05:00Z'
      }
    ]
  };

  assert.equal(EventTodoListSchema.safeParse(sampleList).success, true);

  const parsedFromArray = parseEventTodoLists({ todo_lists: [sampleList] });
  assert.equal(parsedFromArray.length, 1);
  assert.equal(parsedFromArray[0].items.length, 2);
  assert.equal(parsedFromArray[0].items[0].status, 'Pending');
  assert.equal(parsedFromArray[0].items[1].status, 'Completed');

  const parsedFromString = parseEventTodoLists({ todo_lists: JSON.stringify([sampleList]) });
  assert.equal(parsedFromString.length, 1);
  assert.equal(parsedFromString[0].title, 'Stage & Decor Checklist');
});

test('Tamil Nadu Govt Holidays and Muhurtham Calendar Helpers', () => {
  const pongal = getHolidayForDate('2026-01-15');
  assert.equal(pongal?.name, 'Pongal');

  const nonHoliday = getHolidayForDate('2026-01-20');
  assert.equal(nonHoliday, null);

  // Date that is both a Govt Holiday (May Day) and a Muhurtham date
  const mayDayHoliday = getHolidayForDate('2026-05-01');
  const mayDayMuhurtham = getMuhurthamForDate('2026-05-01');
  assert.equal(mayDayHoliday?.name, 'May Day');
  assert.equal(mayDayMuhurtham?.tamilMonth, 'Chithirai');
  assert.equal(mayDayMuhurtham?.paksha, 'Valarpirai');

  const jan2026Holidays = getHolidaysInMonth(2026, 0);
  assert.ok(jan2026Holidays.length >= 5);

  const feb2026Muhurthams = getMuhurthamsInMonth(2026, 1);
  assert.ok(feb2026Muhurthams.length >= 6);
});

test('Event Payment Status Enforcement on Completion', () => {
  const blocked = EventSchema.safeParse({
    event_type: 'CORPORATE',
    name: 'Payment Pending Gala',
    customer_name: 'Arun',
    customer_contacts: [{ name: 'Primary', phone: '9876543210' }],
    event_start_date: '2026-12-22',
    event_end_date: '2026-12-22',
    city: 'Chennai',
    payment_status: 'Pending',
    status: 'Completed'
  });
  assert.equal(blocked.success, false);
  if (!blocked.success) {
    assert.equal(blocked.error.issues[0].message, PAYMENT_CHECK_MESSAGES.pendingError);
  }

  const allowed = EventSchema.safeParse({
    event_type: 'CORPORATE',
    name: 'Paid Gala',
    customer_name: 'Arun',
    customer_contacts: [{ name: 'Primary', phone: '9876543210' }],
    event_start_date: '2026-12-22',
    event_end_date: '2026-12-22',
    city: 'Chennai',
    payment_status: 'Completed',
    status: 'Completed'
  });
  assert.equal(allowed.success, true);
});

test('BCE Finance Separate Bank & Cash Transactions and Balances', () => {
  const bankIn = FinanceTransactionSchema.parse({
    type: 'CASH_IN',
    account_type: 'BANK',
    title: 'Client NEFT Advance',
    amount: 50000,
    transaction_date: '2026-12-01'
  });
  const bankOut = FinanceTransactionSchema.parse({
    type: 'CASH_OUT',
    account_type: 'BANK',
    title: 'Vendor Online Transfer',
    amount: 12000,
    transaction_date: '2026-12-02'
  });
  const cashIn = FinanceTransactionSchema.parse({
    type: 'CASH_IN',
    account_type: 'CASH',
    title: 'Walk-in Cash Deposit',
    amount: 15000,
    transaction_date: '2026-12-03'
  });
  const cashOut = FinanceTransactionSchema.parse({
    type: 'CASH_OUT',
    account_type: 'CASH',
    title: 'Petty Cash Printing',
    amount: 3500,
    transaction_date: '2026-12-04'
  });

  const summary = calculateBCECashInHand(
    { bank: 100000, cash: 20000 },
    [bankIn, bankOut, cashIn, cashOut],
    [],
    []
  );

  // Bank Balance = Opening Bank (100000) + Bank In (50000) - Bank Out (12000) = 138000
  assert.equal(summary.openingBankBalance, 100000);
  assert.equal(summary.bankCashIn, 50000);
  assert.equal(summary.bankCashOut, 12000);
  assert.equal(summary.bankBalance, 138000);

  // Cash Balance = Opening Cash (20000) + Cash In (15000) - Cash Out (3500) = 31500
  assert.equal(summary.openingCashBalance, 20000);
  assert.equal(summary.cashCashIn, 15000);
  assert.equal(summary.cashCashOut, 3500);
  assert.equal(summary.cashBalance, 31500);

  assert.equal(summary.openingBalance, 120000);
});

test('Phone Helpers Default to +91 (India) and Validate Digit Length', () => {
  assert.deepEqual(splitPhoneCountryAndNumber(''), { countryCode: '+91', number: '' });
  assert.deepEqual(splitPhoneCountryAndNumber('9842712345'), { countryCode: '+91', number: '9842712345' });
  assert.deepEqual(splitPhoneCountryAndNumber('09842712345'), { countryCode: '+91', number: '9842712345' });
  assert.deepEqual(splitPhoneCountryAndNumber('+91 98427 12345'), { countryCode: '+91', number: '9842712345' });
  assert.deepEqual(splitPhoneCountryAndNumber('+1 4155551234'), { countryCode: '+1', number: '4155551234' });

  assert.equal(normalizePhoneWithDefaultCountryCode('9842712345'), '+91 9842712345');
  assert.equal(formatPhoneWithCountryCode('+91', '9842712345'), '+91 9842712345');
  assert.equal(hasPhoneDigits('+91 '), false);
  assert.equal(hasPhoneDigits('+91 9842712345'), true);

  const validArtist = ArtistSchema.safeParse({
    category: 'SINGER',
    name: 'Kiran',
    contacts: [{ name: 'Primary', phone: '+91 9842712345' }],
    cost: 12000,
    city: 'Chennai'
  });
  assert.equal(validArtist.success, true);

  // Prefix without enough local digits must fail validation
  const tooShortWithPrefix = ArtistSchema.safeParse({
    category: 'SINGER',
    name: 'Kiran',
    contacts: [{ name: 'Primary', phone: '+91 1234' }],
    cost: 12000,
    city: 'Chennai'
  });
  assert.equal(tooShortWithPrefix.success, false);

  // Safe tel URI sanitization & VenueSchema photo_url scheme defense
  assert.equal(toSafeTelUri('+91 98427-12345;ussd=1'), 'tel:+9198427123451');
  const badPhotoUrlVenue = VenueSchema.safeParse({
    name: 'Test Hall',
    contacts: [{ name: 'Primary', phone: '+91 9842712345' }],
    capacity: 200,
    cost: 10000,
    city: 'Chennai',
    photo_url: 'javascript:alert(1)'
  });
  assert.equal(badPhotoUrlVenue.success, false);
});
