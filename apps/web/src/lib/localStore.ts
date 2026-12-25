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

// Initial Mock Seed Data for offline local exploration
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

// Initial Mock Seed Data for offline local exploration
const SEED_CATEGORIES: Category[] = [
  { id: 'c1', name: 'SINGER', created_at: new Date().toISOString() },
  { id: 'c2', name: 'SINGING', created_at: new Date().toISOString() },
  { id: 'c3', name: 'STAGESINGER', created_at: new Date().toISOString() },
  { id: 'c4', name: 'ANCHOR', created_at: new Date().toISOString() },
  { id: 'c5', name: 'DJ', created_at: new Date().toISOString() },
  { id: 'c6', name: 'MAGICIAN', created_at: new Date().toISOString() },
  { id: 'c7', name: 'DANCER', created_at: new Date().toISOString() },
  { id: 'c8', name: 'PHOTOGRAPHER', created_at: new Date().toISOString() }
];

const SEED_CITIES: City[] = [
  { id: 'city_1', name: 'ERODE', created_at: new Date().toISOString() },
  { id: 'city_2', name: 'MUMBAI', created_at: new Date().toISOString() },
  { id: 'city_3', name: 'PUNE', created_at: new Date().toISOString() },
  { id: 'city_4', name: 'DELHI', created_at: new Date().toISOString() }
];

const SEED_ARTISTS: Artist[] = [
  { id: 'a1', name: 'Aarav Sharma', phone: '9876543210', category: 'SINGER', cost: 15000, city: 'MUMBAI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a2', name: 'Rohan Verma', phone: '9823456789', category: 'DJ', cost: 12000, city: 'PUNE', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a3', name: 'Priya Sen', phone: '9988776655', category: 'ANCHOR', cost: 8000, city: 'MUMBAI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'a4', name: 'Vikram Malhotra', phone: '9123456780', category: 'MAGICIAN', cost: 10000, city: 'DELHI', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

const SEED_EVENTS: EventRecord[] = [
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

const SEED_SERVICES: EventService[] = [
  { id: 's1', event_id: 'e1', service_name: 'Live Singer Performance', cost_price: 15000, selling_price: 22000, quantity: 1, description: '3-hour live acoustic session', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 's2', event_id: 'e1', service_name: 'Photography & Cinematic Video', cost_price: 25000, selling_price: 35000, quantity: 1, description: 'Full day coverage with drone', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 's3', event_id: 'e1', service_name: 'Sound & Lighting Setup', cost_price: 18000, selling_price: 26000, quantity: 1, description: 'Line array sound system', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

const SEED_EXPENSES: EventExpense[] = [
  { id: 'x1', event_id: 'e1', expense_name: 'Live Singer (Negotiated Fee)', expense_amount: 14000, expense_date: new Date().toISOString().split('T')[0], description: 'Negotiated rate with artist manager', expense_type: 'SERVICE_LINKED', service_id: 's1', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'x2', event_id: 'e1', expense_name: 'Sound Advance', expense_amount: 10000, expense_date: new Date().toISOString().split('T')[0], description: 'Advance deposit to vendor', expense_type: 'SERVICE_LINKED', service_id: 's3', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'x3', event_id: 'e1', expense_name: 'Crew Logistics & Generator', expense_amount: 3500, expense_date: new Date().toISOString().split('T')[0], description: 'Transit and fuel', expense_type: 'CUSTOM', service_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

const SEED_FEEDBACK: SelfFeedback[] = [
  { id: 'f1', title: 'Artist Negotiation Playbook', category: 'Artist Negotiation', description: 'Always bundle sound setup with the artist to negotiate a 10-15% package discount.', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  { id: 'f2', title: 'Advance Payment Rule', category: 'Business Ideas', description: 'Require minimum 50% advance before locking calendar dates.', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
];

function getStore<T>(key: string, defaultVal: T): T {
  const item = localStorage.getItem('buttercup_' + key);
  if (!item) {
    localStorage.setItem('buttercup_' + key, JSON.stringify(defaultVal));
    return defaultVal;
  }
  try {
    return JSON.parse(item);
  } catch (e) {
    return defaultVal;
  }
}

function setStore<T>(key: string, val: T) {
  localStorage.setItem('buttercup_' + key, JSON.stringify(val));
}

function cleanEnvValue(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
}

function isValidSupabaseUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.includes('placeholder') || lower.includes('your-project') || lower.includes('demo')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

const configuredUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const configuredAnonKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

// Check that both Supabase URL and public anon key are genuinely configured
export const isLiveSupabase = Boolean(
  isValidSupabaseUrl(configuredUrl) &&
  configuredAnonKey.length >= 20 &&
  !configuredAnonKey.toLowerCase().includes('placeholder') &&
  !configuredAnonKey.toLowerCase().includes('your-anon-key')
);

// Offline Data Store API
export const localStore = {
  getCategories: (): Category[] => getStore('categories', SEED_CATEGORIES),
  saveCategory: (cat: Category) => {
    const list = localStore.getCategories();
    if (!list.some(c => c.name === cat.name)) {
      list.push(cat);
      setStore('categories', list);
    }
  },

  getCities: (): City[] => getStore('cities', SEED_CITIES),
  saveCity: (rawName: string): string | null => {
    const clean = normalizeCity(rawName);
    if (!clean) return null;
    const list = localStore.getCities();
    if (!list.some(c => normalizeCity(c.name) === clean)) {
      list.push({ id: 'city_' + Date.now(), name: clean, created_at: new Date().toISOString() });
      setStore('cities', list);
    }
    return clean;
  },

  getArtists: (): Artist[] => getStore('artists', SEED_ARTISTS),
  saveArtist: (artist: Partial<Artist>): Artist => {
    const normalizedCity = normalizeCity(artist.city || '');
    if (normalizedCity) localStore.saveCity(normalizedCity);
    const list = localStore.getArtists();
    if (artist.id) {
      const idx = list.findIndex(a => a.id === artist.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...artist, city: normalizedCity || list[idx].city, updated_at: new Date().toISOString() } as Artist;
        setStore('artists', list);
        return list[idx];
      }
    }
    const newArt: Artist = {
      id: 'a_' + Date.now(),
      name: artist.name!,
      phone: artist.phone!,
      contacts: artist.contacts || [{ name: 'Primary', phone: artist.phone! }],
      category: artist.category!,
      cost: artist.cost || 0,
      area: artist.area || '',
      city: normalizedCity,
      enquiry_date: artist.enquiry_date || artist.booking_date || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newArt);
    setStore('artists', list);
    return newArt;
  },
  deleteArtist: (id: string) => {
    const list = localStore.getArtists().filter(a => a.id !== id);
    setStore('artists', list);
  },

  getEvents: (): EventRecord[] => getStore('events', SEED_EVENTS),
  getEventById: (id: string): EventRecord | undefined => localStore.getEvents().find(e => e.id === id),
  saveEvent: (event: Partial<EventRecord>): EventRecord => {
    const normalizedCity = normalizeCity(event.city || '');
    if (normalizedCity) localStore.saveCity(normalizedCity);
    const list = localStore.getEvents();
    if (event.id) {
      const idx = list.findIndex(e => e.id === event.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...event, city: normalizedCity || list[idx].city, updated_at: new Date().toISOString() } as EventRecord;
        setStore('events', list);
        return list[idx];
      }
    }
    const newEv: EventRecord = {
      id: 'e_' + Date.now(),
      event_type: event.event_type || 'CORPORATE',
      name: event.name!,
      customer_name: event.customer_name || '',
      customer_phone: event.customer_phone || '',
      customer_contacts: event.customer_contacts || (event.customer_phone ? [{ name: 'Primary', phone: event.customer_phone }] : []),
      event_date: event.event_start_date || event.event_date!,
      event_start_date: event.event_start_date || event.event_date!,
      event_end_date: event.event_end_date || event.event_start_date || event.event_date!,
      area: event.area || '',
      city: normalizedCity,
      location: event.location || '',
      budget: event.budget || 0,
      description: event.description || null,
      self_feedback: event.self_feedback || null,
      todo_lists: event.todo_lists || [],
      payment_status: event.payment_status || 'Pending',
      status: event.status || 'Not Completed',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newEv);
    setStore('events', list);
    return newEv;
  },
  deleteEvent: (id: string) => {
    const list = localStore.getEvents().filter(e => e.id !== id);
    setStore('events', list);
    // Cascade delete services and expenses
    setStore('services', localStore.getServices().filter(s => s.event_id !== id));
    setStore('expenses', localStore.getExpenses().filter(x => x.event_id !== id));
  },

  getServices: (eventId?: string): EventService[] => {
    const list = getStore('services', SEED_SERVICES);
    return eventId ? list.filter(s => s.event_id === eventId) : list;
  },
  saveService: (svc: Partial<EventService>): EventService => {
    const list = getStore('services', SEED_SERVICES);
    if (svc.id) {
      const idx = list.findIndex(s => s.id === svc.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...svc, updated_at: new Date().toISOString() } as EventService;
        setStore('services', list);
        return list[idx];
      }
    }
    const newSvc: EventService = {
      id: 's_' + Date.now(),
      event_id: svc.event_id!,
      service_name: svc.service_name!,
      cost_price: svc.cost_price || 0,
      selling_price: svc.selling_price || 0,
      quantity: svc.quantity || 1,
      description: svc.description || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.push(newSvc);
    setStore('services', list);
    return newSvc;
  },
  deleteService: (id: string) => {
    const list = getStore('services', SEED_SERVICES).filter(s => s.id !== id);
    setStore('services', list);
  },

  getExpenses: (eventId?: string): EventExpense[] => {
    const list = getStore('expenses', SEED_EXPENSES);
    return eventId ? list.filter(e => e.event_id === eventId) : list;
  },
  saveExpense: (exp: Partial<EventExpense>): EventExpense => {
    const list = getStore('expenses', SEED_EXPENSES);
    if (exp.id) {
      const idx = list.findIndex(e => e.id === exp.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...exp, is_edited: true, updated_at: new Date().toISOString() } as EventExpense;
        setStore('expenses', list);
        return list[idx];
      }
    }
    const newExp: EventExpense = {
      id: 'x_' + Date.now(),
      event_id: exp.event_id!,
      expense_name: exp.expense_name!,
      expense_amount: exp.expense_amount || 0,
      expense_date: exp.expense_date!,
      description: exp.description || null,
      expense_type: exp.expense_type || 'CUSTOM',
      service_id: exp.service_id || null,
      is_edited: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.push(newExp);
    setStore('expenses', list);
    return newExp;
  },
  deleteExpense: (id: string) => {
    const list = getStore('expenses', SEED_EXPENSES).filter(e => e.id !== id);
    setStore('expenses', list);
  },

  getFeedback: (): SelfFeedback[] => getStore('feedback', SEED_FEEDBACK),
  saveFeedback: (fb: Partial<SelfFeedback>): SelfFeedback => {
    const list = localStore.getFeedback();
    if (fb.id) {
      const idx = list.findIndex(f => f.id === fb.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...fb, updated_at: new Date().toISOString() } as SelfFeedback;
        setStore('feedback', list);
        return list[idx];
      }
    }
    const newFb: SelfFeedback = {
      id: 'f_' + Date.now(),
      title: fb.title!,
      category: fb.category!,
      description: fb.description!,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newFb);
    setStore('feedback', list);
    return newFb;
  },
  deleteFeedback: (id: string) => {
    const list = localStore.getFeedback().filter(f => f.id !== id);
    setStore('feedback', list);
  },

  getProfiles: (): Profile[] => {
    return getStore('bce_profiles', [
      { id: '00000000-0000-0000-0000-000000000001', email: 'info.dheerandharanesh@gmail.com', full_name: 'Super Administrator', role: 'SUPER_ADMIN', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: '00000000-0000-0000-0000-000000000002', email: 'buttercup.bsm@gmail.com', full_name: 'Admin Operator', role: 'ADMIN', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: '00000000-0000-0000-0000-000000000003', email: 'staff@buttercupevents.com', full_name: 'Event Coordinator', role: 'STAFF', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    ]);
  },
  saveProfile: (p: Partial<Profile>): Profile => {
    const list = localStore.getProfiles();
    const newProfile: Profile = {
      id: p.id || 'u_' + Date.now(),
      email: p.email!,
      full_name: p.full_name!,
      role: (p.role as any) || 'STAFF',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newProfile);
    setStore('bce_profiles', list);
    return newProfile;
  },
  deleteProfile: (id: string) => {
    const list = localStore.getProfiles().filter(p => p.id !== id);
    setStore('bce_profiles', list);
  },

  getVenues: (): Venue[] => getStore('venues', SEED_VENUES),
  saveVenue: (venue: Partial<Venue>): Venue => {
    const normalizedCity = normalizeCity(venue.city || '');
    if (normalizedCity) localStore.saveCity(normalizedCity);
    const list = localStore.getVenues();
    if (venue.id) {
      const idx = list.findIndex(v => v.id === venue.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...venue, city: normalizedCity || list[idx].city, updated_at: new Date().toISOString() } as Venue;
        setStore('venues', list);
        return list[idx];
      }
    }
    const newVenue: Venue = {
      id: 'v_' + Date.now(),
      name: venue.name!,
      contact_person: venue.contact_person!,
      mobile_number: venue.mobile_number!,
      contacts: venue.contacts || [{ name: venue.contact_person || 'Primary', phone: venue.mobile_number! }],
      capacity: venue.capacity || 100,
      cost: venue.cost || 0,
      area: venue.area || '',
      city: normalizedCity,
      description: venue.description || null,
      photo_url: venue.photo_url || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newVenue);
    setStore('venues', list);
    return newVenue;
  },
  deleteVenue: (id: string) => {
    const list = localStore.getVenues().filter(v => v.id !== id);
    setStore('venues', list);
  },

  getBCETransactions: (): FinanceTransaction[] => getStore('bce_transactions', [
    {
      id: 'ft1',
      type: 'CASH_IN',
      title: 'Annual Business Retainer',
      amount: 50000,
      transaction_date: new Date(Date.now() - 3 * 86400000).toISOString().split('T')[0],
      received_from: 'Apex Event Partners',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    },
    {
      id: 'ft2',
      type: 'CASH_OUT',
      title: 'Office Infrastructure & Software',
      amount: 4500,
      transaction_date: new Date(Date.now() - 2 * 86400000).toISOString().split('T')[0],
      received_from: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    },
    {
      id: 'ft3',
      type: 'CASH_OUT',
      title: 'Marketing & Digital Ads Campaign',
      amount: 6000,
      transaction_date: new Date(Date.now() - 1 * 86400000).toISOString().split('T')[0],
      received_from: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }
  ]),
  saveBCETransaction: (tx: Partial<FinanceTransaction>): FinanceTransaction => {
    const list = localStore.getBCETransactions();
    if (tx.id) {
      const idx = list.findIndex(t => t.id === tx.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...tx, updated_at: new Date().toISOString() } as FinanceTransaction;
        setStore('bce_transactions', list);
        return list[idx];
      }
    }
    const newTx: FinanceTransaction = {
      id: 'ft_' + Date.now(),
      type: tx.type || 'CASH_IN',
      account_type: tx.account_type || 'CASH',
      title: tx.title!,
      amount: Number(tx.amount) || 0,
      transaction_date: tx.transaction_date || new Date().toISOString().split('T')[0],
      received_from: tx.received_from || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.unshift(newTx);
    setStore('bce_transactions', list);
    return newTx;
  },
  deleteBCETransaction: (id: string) => {
    const list = localStore.getBCETransactions().filter(t => t.id !== id);
    setStore('bce_transactions', list);
  },
  getOpeningBalance: (): number => {
    const balances = localStore.getOpeningBalances();
    return Number((balances.bank + balances.cash).toFixed(2));
  },
  saveOpeningBalance: (amount: number): number => {
    const safe = Number(amount) || 0;
    const existing = localStore.getOpeningBalances();
    setStore('bce_opening_balance', safe);
    setStore('bce_opening_balances', { bank: existing.bank, cash: safe });
    return safe;
  },
  getOpeningBalances: (): { bank: number; cash: number } => {
    const stored = getStore<{ bank?: number; cash?: number } | null>('bce_opening_balances', null);
    if (stored && typeof stored === 'object') {
      return {
        bank: Number(stored.bank) || 0,
        cash: Number(stored.cash) || 0
      };
    }
    const legacy = Number(getStore('bce_opening_balance', 0)) || 0;
    return { bank: 0, cash: legacy };
  },
  saveOpeningBalances: (balances: { bank: number; cash: number }): { bank: number; cash: number } => {
    const next = {
      bank: Number(balances.bank) || 0,
      cash: Number(balances.cash) || 0
    };
    setStore('bce_opening_balances', next);
    setStore('bce_opening_balance', next.bank + next.cash);
    return next;
  },

  getCalendarTasks: (): CalendarTask[] => getStore('calendar_tasks', []),
  saveCalendarTask: (task: Partial<CalendarTask> & { task_date: string; description: string }): CalendarTask => {
    const list = localStore.getCalendarTasks();
    if (task.id) {
      const idx = list.findIndex((t) => t.id === task.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...task, updated_at: new Date().toISOString() } as CalendarTask;
        setStore('calendar_tasks', list);
        return list[idx];
      }
    }
    const newTask: CalendarTask = {
      id: 'ct_' + Date.now(),
      task_date: task.task_date,
      description: task.description,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    list.push(newTask);
    setStore('calendar_tasks', list);
    return newTask;
  },
  deleteCalendarTask: (id: string) => {
    const list = localStore.getCalendarTasks().filter((t) => t.id !== id);
    setStore('calendar_tasks', list);
  }
};
