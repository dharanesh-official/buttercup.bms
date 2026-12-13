import {
  Artist,
  CalendarTask,
  Category,
  City,
  EventExpense,
  EventRecord,
  EventService,
  Profile,
  SelfFeedback,
  Venue,
  FinanceTransaction,
  normalizeCity
} from '@buttercup/shared';

// Initial Mock Seed Data for offline exploration
const SEED_VENUES: Venue[] = [
  {
    id: 'v1',
    name: 'Sengunthar Kalyana Mandapam',
    contact_person: 'M. Senthil Kumar',
    mobile_number: '9842712345',
    capacity: 1200,
    cost: 85000,
    area: 'Palayapalayam',
    city: 'ERODE',
    description: 'Spacious air-conditioned hall with centralized dining, 4 AC guest rooms, and generator backup.',
    photo_url: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=600&q=80',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'v2',
    name: 'The Grand Palace Hall',
    contact_person: 'R. Rajesh',
    mobile_number: '9443298765',
    capacity: 600,
    cost: 45000,
    area: 'Perundurai Road',
    city: 'ERODE',
    description: 'Ideal for receptions, corporate galas, and musical nights with sound-dampened acoustics.',
    photo_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }
];

let categories: Category[] = [
  { id: 'c1', name: 'SINGER', created_at: new Date().toISOString() },
  { id: 'c2', name: 'SINGING', created_at: new Date().toISOString() },
  { id: 'c3', name: 'STAGESINGER', created_at: new Date().toISOString() },
  { id: 'c4', name: 'ANCHOR', created_at: new Date().toISOString() },
  { id: 'c5', name: 'DJ', created_at: new Date().toISOString() },
  { id: 'c6', name: 'MAGICIAN', created_at: new Date().toISOString() },
  { id: 'c7', name: 'DANCER', created_at: new Date().toISOString() },
  { id: 'c8', name: 'PHOTOGRAPHER', created_at: new Date().toISOString() }
];

let cities: City[] = [
  { id: 'city_1', name: 'ERODE', created_at: new Date().toISOString() },
  { id: 'city_2', name: 'MUMBAI', created_at: new Date().toISOString() },
  { id: 'city_3', name: 'PUNE', created_at: new Date().toISOString() },
  { id: 'city_4', name: 'DELHI', created_at: new Date().toISOString() }
];

let artists: Artist[] = [
  { id: 'a1', name: 'Aarav Sharma', phone: '9876543210', category: 'SINGER', cost: 15000, city: 'MUMBAI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a2', name: 'Rohan Verma', phone: '9823456789', category: 'DJ', cost: 12000, city: 'PUNE', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a3', name: 'Priya Sen', phone: '9988776655', category: 'ANCHOR', cost: 8000, city: 'MUMBAI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a4', name: 'Vikram Malhotra', phone: '9123456780', category: 'MAGICIAN', cost: 10000, city: 'DELHI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

let venues: Venue[] = [...SEED_VENUES];

let events: EventRecord[] = [
  {
    id: 'e1',
    name: 'Deshmukh Grand Wedding',
    customer_name: 'Ananya Deshmukh',
    customer_phone: '9871122334',
    event_date: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0],
    event_start_date: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0],
    event_end_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
    city: 'MUMBAI',
    location: 'The Grand Ballroom, Mumbai',
    budget: 150000,
    description: 'Full wedding management including decor, sound, and artist coordination.',
    status: 'Not Completed',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'e2',
    name: 'TechCorp Annual Gala 2026',
    customer_name: 'Rajesh Gupta',
    customer_phone: '9988223344',
    event_date: new Date(Date.now() + 12 * 86400000).toISOString().split('T')[0],
    event_start_date: new Date(Date.now() + 12 * 86400000).toISOString().split('T')[0],
    event_end_date: new Date(Date.now() + 13 * 86400000).toISOString().split('T')[0],
    city: 'PUNE',
    location: 'JW Marriott, Pune',
    budget: 90000,
    description: 'Corporate celebration and award ceremony.',
    status: 'Not Completed',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }
];

let services: EventService[] = [
  { id: 's1', event_id: 'e1', service_name: 'Live Singer Performance', cost_price: 15000, selling_price: 22000, quantity: 1, description: '3-hour live acoustic session', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 's2', event_id: 'e1', service_name: 'Photography & Cinematic Video', cost_price: 25000, selling_price: 35000, quantity: 1, description: 'Full day coverage with drone', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 's3', event_id: 'e1', service_name: 'Sound & Lighting Setup', cost_price: 18000, selling_price: 26000, quantity: 1, description: 'Line array sound system', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

let expenses: EventExpense[] = [
  { id: 'x1', event_id: 'e1', expense_name: 'Live Singer (Negotiated Fee)', expense_amount: 14000, expense_date: new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0], description: 'Negotiated rate', expense_type: 'SERVICE_LINKED', service_id: 's1', is_edited: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'x2', event_id: 'e1', expense_name: 'Sound Equipment Advance', expense_amount: 10000, expense_date: new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0], description: 'Initial vendor deposit', expense_type: 'SERVICE_LINKED', service_id: 's3', is_edited: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'x3', event_id: 'e1', expense_name: 'Crew Logistics & Generator Fuel', expense_amount: 3500, expense_date: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0], description: 'Fuel for backup power', expense_type: 'CUSTOM', service_id: null, is_edited: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

let feedback: SelfFeedback[] = [
  { id: 'f1', title: 'Artist Negotiation Playbook', category: 'Artist Negotiation', description: 'Always bundle sound setup with the artist to negotiate a 10-15% package discount.', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'f2', title: 'Power Backup Rule', category: 'Logistics', description: 'Ensure secondary 62kVA generator is stationed 2 hours before prime time.', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

let calendarTasks: CalendarTask[] = [];

let bceTransactions: FinanceTransaction[] = [
  {
    id: 'ft_1',
    type: 'CASH_IN',
    title: 'Consulting Retainer Q4',
    amount: 50000,
    transaction_date: new Date(Date.now() - 3 * 86400000).toISOString().split('T')[0],
    received_from: 'Apex Corporate Hub',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'ft_2',
    type: 'CASH_OUT',
    title: 'HQ Office Lease & Utilities',
    amount: 18000,
    transaction_date: new Date(Date.now() - 2 * 86400000).toISOString().split('T')[0],
    received_from: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'ft_3',
    type: 'CASH_OUT',
    title: 'Marketing & Digital Ads Campaign',
    amount: 6000,
    transaction_date: new Date(Date.now() - 1 * 86400000).toISOString().split('T')[0],
    received_from: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }
];

let openingBankBalance: number = 0;
let openingCashBalance: number = 25000;
let openingBalance: number = 25000;

let profiles: Profile[] = [
  { id: '00000000-0000-0000-0000-000000000001', email: 'info.dheerandharanesh@gmail.com', full_name: 'Super Administrator', role: 'SUPER_ADMIN', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: '00000000-0000-0000-0000-000000000002', email: 'buttercup.bms@gmail.com', full_name: 'Lakshmiya (Admin)', role: 'ADMIN', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: '00000000-0000-0000-0000-000000000003', email: 'staff@buttercupevents.com', full_name: 'Event Coordinator', role: 'STAFF', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

let activityLogs = [
  {
    id: 'log_1',
    user_id: '00000000-0000-0000-0000-000000000001',
    user_email: 'info.dheerandharanesh@gmail.com',
    action_type: 'LOGIN',
    module_name: 'AUTH',
    record_id: null,
    details: null,
    created_at: new Date().toISOString()
  }
];

export const mobileStore = {
  getCategories: () => [...categories],
  saveCategory: (name: string) => {
    if (!categories.some(c => c.name === name)) {
      categories.push({ id: 'c_' + Date.now(), name, created_at: new Date().toISOString() });
    }
  },

  getCities: () => [...cities],
  saveCity: (rawName: string): string | null => {
    const clean = normalizeCity(rawName);
    if (!clean) return null;
    if (!cities.some(c => normalizeCity(c.name) === clean)) {
      cities.push({ id: 'city_' + Date.now(), name: clean, created_at: new Date().toISOString() });
    }
    return clean;
  },

  getArtists: () => [...artists],
  saveArtist: (artist: Partial<Artist>) => {
    const cleanCity = normalizeCity(artist.city || '');
    if (cleanCity) mobileStore.saveCity(cleanCity);
    if (artist.id) {
      artists = artists.map(a => a.id === artist.id ? { ...a, ...artist, city: cleanCity || a.city, updated_at: new Date().toISOString() } as Artist : a);
    } else {
      artists.unshift({
        id: 'a_' + Date.now(),
        name: artist.name!,
        phone: artist.phone!,
        contacts: artist.contacts || [{ name: 'Primary', phone: artist.phone! }],
        category: artist.category!,
        cost: Number(artist.cost) || 0,
        area: artist.area || '',
        city: cleanCity,
        enquiry_date: artist.enquiry_date || artist.booking_date || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteArtist: (id: string) => {
    artists = artists.filter(a => a.id !== id);
  },

  getVenues: () => [...venues],
  saveVenue: (venue: Partial<Venue>) => {
    const cleanCity = normalizeCity(venue.city || '');
    if (cleanCity) mobileStore.saveCity(cleanCity);
    if (venue.id) {
      venues = venues.map(v => v.id === venue.id ? { ...v, ...venue, city: cleanCity || v.city, updated_at: new Date().toISOString() } as Venue : v);
    } else {
      venues.unshift({
        id: 'v_' + Date.now(),
        name: venue.name!,
        contact_person: venue.contact_person!,
        mobile_number: venue.mobile_number!,
        contacts: venue.contacts || [{ name: venue.contact_person || 'Primary', phone: venue.mobile_number! }],
        capacity: Number(venue.capacity) || 0,
        cost: Number(venue.cost) || 0,
        area: venue.area || '',
        city: cleanCity || 'ERODE',
        description: venue.description || null,
        photo_url: venue.photo_url || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteVenue: (id: string) => {
    venues = venues.filter(v => v.id !== id);
  },

  getEvents: () => [...events],
  saveEvent: (ev: Partial<EventRecord>) => {
    const cleanCity = normalizeCity(ev.city || '');
    if (cleanCity) mobileStore.saveCity(cleanCity);
    if (ev.id) {
      events = events.map(e => e.id === ev.id ? { ...e, ...ev, city: cleanCity || e.city, updated_at: new Date().toISOString() } as EventRecord : e);
    } else {
      events.unshift({
        id: 'e_' + Date.now(),
        event_type: ev.event_type || 'CORPORATE',
        name: ev.name!,
        customer_name: ev.customer_name || '',
        customer_phone: ev.customer_phone || '',
        customer_contacts: ev.customer_contacts || (ev.customer_phone ? [{ name: 'Primary', phone: ev.customer_phone }] : []),
        event_date: ev.event_start_date || ev.event_date || new Date().toISOString().split('T')[0],
        event_start_date: ev.event_start_date || new Date().toISOString().split('T')[0],
        event_end_date: ev.event_end_date || new Date().toISOString().split('T')[0],
        area: ev.area || '',
        city: cleanCity,
        location: ev.location || '',
        budget: Number(ev.budget) || 0,
        description: ev.description || null,
        self_feedback: ev.self_feedback || null,
        todo_lists: ev.todo_lists || [],
        payment_status: ev.payment_status || 'Pending',
        status: ev.status || 'Not Completed',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteEvent: (id: string) => {
    events = events.filter(e => e.id !== id);
  },

  getServices: (eventId?: string) => eventId ? services.filter(s => s.event_id === eventId) : [...services],
  saveService: (svc: Partial<EventService>) => {
    if (svc.id) {
      services = services.map(s => s.id === svc.id ? { ...s, ...svc, updated_at: new Date().toISOString() } as EventService : s);
    } else {
      services.push({
        id: 's_' + Date.now(),
        event_id: svc.event_id!,
        service_name: svc.service_name!,
        cost_price: Number(svc.cost_price) || 0,
        selling_price: Number(svc.selling_price) || 0,
        quantity: Number(svc.quantity) || 1,
        description: svc.description || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteService: (id: string) => {
    services = services.filter(s => s.id !== id);
  },

  getExpenses: (eventId?: string) => eventId ? expenses.filter(x => x.event_id === eventId) : [...expenses],
  saveExpense: (exp: Partial<EventExpense>) => {
    if (exp.id) {
      expenses = expenses.map(x => x.id === exp.id ? { ...x, ...exp, is_edited: true, updated_at: new Date().toISOString() } as EventExpense : x);
    } else {
      expenses.push({
        id: 'x_' + Date.now(),
        event_id: exp.event_id!,
        expense_name: exp.expense_name!,
        expense_amount: Number(exp.expense_amount) || 0,
        expense_date: exp.expense_date || new Date().toISOString().split('T')[0],
        description: exp.description || null,
        expense_type: exp.expense_type || 'CUSTOM',
        service_id: exp.service_id || null,
        is_edited: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteExpense: (id: string) => {
    expenses = expenses.filter(x => x.id !== id);
  },

  getBCETransactions: () => [...bceTransactions],
  getFinanceTransactions: () => [...bceTransactions],
  saveFinanceTransaction: (tx: Partial<FinanceTransaction>) => {
    mobileStore.saveBCETransaction(tx);
  },
  deleteFinanceTransaction: (id: string) => {
    mobileStore.deleteBCETransaction(id);
  },
  saveBCETransaction: (tx: Partial<FinanceTransaction>) => {
    if (tx.id) {
      bceTransactions = bceTransactions.map(t => t.id === tx.id ? { ...t, ...tx, updated_at: new Date().toISOString() } as FinanceTransaction : t);
    } else {
      bceTransactions.unshift({
        id: 'ft_' + Date.now(),
        type: tx.type || 'CASH_IN',
        account_type: tx.account_type || 'CASH',
        title: tx.title!,
        amount: Number(tx.amount) || 0,
        transaction_date: tx.transaction_date || new Date().toISOString().split('T')[0],
        received_from: tx.received_from || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteBCETransaction: (id: string) => {
    bceTransactions = bceTransactions.filter(t => t.id !== id);
  },

  getOpeningBalance: () => openingBankBalance + openingCashBalance,
  saveOpeningBalance: (bal: number) => {
    openingCashBalance = Number(bal) || 0;
    openingBalance = openingBankBalance + openingCashBalance;
    return openingBalance;
  },
  getOpeningBalances: () => ({
    bank: openingBankBalance,
    cash: openingCashBalance
  }),
  saveOpeningBalances: (balances: { bank: number; cash: number }) => {
    openingBankBalance = Number(balances.bank) || 0;
    openingCashBalance = Number(balances.cash) || 0;
    openingBalance = openingBankBalance + openingCashBalance;
    return { bank: openingBankBalance, cash: openingCashBalance };
  },

  getFeedback: () => [...feedback],
  saveFeedback: (fb: Partial<SelfFeedback>) => {
    if (fb.id) {
      feedback = feedback.map(f => f.id === fb.id ? { ...f, ...fb, updated_at: new Date().toISOString() } as SelfFeedback : f);
    } else {
      feedback.unshift({
        id: 'f_' + Date.now(),
        title: fb.title!,
        category: fb.category || 'General',
        description: fb.description!,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  },
  deleteFeedback: (id: string) => {
    feedback = feedback.filter(f => f.id !== id);
  },

  getProfiles: () => [...profiles],
  saveProfile: (p: Partial<Profile>) => {
    const newP: Profile = {
      id: p.id || 'u_' + Date.now(),
      email: p.email!,
      full_name: p.full_name || 'Authorized Operator',
      role: (p.role as any) || 'STAFF',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    profiles.unshift(newP);
    return newP;
  },
  deleteProfile: (id: string) => {
    profiles = profiles.filter(p => p.id !== id);
  },

  getActivityLogs: () => [...activityLogs],
  logActivity: (action_type: string, module_name: string, details?: any) => {
    activityLogs.unshift({
      id: 'log_' + Date.now(),
      user_id: '00000000-0000-0000-0000-000000000001',
      user_email: 'info.dheerandharanesh@gmail.com',
      action_type,
      module_name,
      record_id: null,
      details: details || null,
      created_at: new Date().toISOString()
    });
  },

  getCalendarTasks: () => [...calendarTasks],
  saveCalendarTask: (task: { id?: string; task_date: string; description: string }): CalendarTask => {
    if (task.id) {
      let updated: CalendarTask | null = null;
      calendarTasks = calendarTasks.map((t) => {
        if (t.id === task.id) {
          updated = { ...t, ...task, updated_at: new Date().toISOString() };
          return updated;
        }
        return t;
      });
      if (updated) return updated;
    }
    const created: CalendarTask = {
      id: 'ct_' + Date.now(),
      task_date: task.task_date,
      description: task.description,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    calendarTasks.push(created);
    return created;
  },
  deleteCalendarTask: (id: string) => {
    calendarTasks = calendarTasks.filter((t) => t.id !== id);
  }
};
