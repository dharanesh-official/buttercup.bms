import { z } from 'zod';
import type { ContactEntry, EventFeedbackEntry, EventTodoItem, EventTodoList } from '../types';

/**
 * Normalizes artist category:
 * - Converts to uppercase
 * - Strips all non-alphabetical characters (no numbers, spaces, symbols)
 */
export function normalizeCategory(val: string): string {
  if (!val) return '';
  return val.trim().toUpperCase().replace(/[^A-Z]/g, '');
}

/**
 * Formats live City text while typing:
 * - Converts to uppercase
 * - Keeps alphabetic letters and spaces between words (no leading/repeated spaces)
 */
export function formatCityInput(val: string): string {
  if (!val) return '';
  return val
    .toUpperCase()
    .replace(/[^A-Z ]/g, '')
    .replace(/^\s+/, '')
    .replace(/\s{2,}/g, ' ');
}

/**
 * Normalizes city/location for storage and matching:
 * - Converts to uppercase
 * - Keeps alphabetic letters and single spaces between words, trimmed
 */
export function normalizeCity(val: string): string {
  if (!val) return '';
  return formatCityInput(val).trim();
}

/**
 * Merges, normalizes, deduplicates, and alphabetically sorts city names.
 */
export function mergeCityNames(...lists: Array<Array<string | null | undefined>>): string[] {
  const unique = new Set<string>();
  for (const list of lists) {
    for (const raw of list) {
      const clean = normalizeCity(String(raw || ''));
      if (clean) unique.add(clean);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

/**
 * Dynamically filters and ranks city suggestions based on typed letters:
 * - Prefix matches first (alphabetical), followed by substring matches (alphabetical).
 */
export function getCitySuggestions(savedCities: string[], input: string): string[] {
  const unique = mergeCityNames(savedCities);
  const q = normalizeCity(input);
  if (!q) return unique;

  const prefixMatches = unique.filter((c) => c.startsWith(q));
  const substringMatches = unique.filter((c) => !c.startsWith(q) && c.includes(q));
  return [...prefixMatches, ...substringMatches];
}

/**
 * Checks whether a normalized city already exists in a saved cities list.
 */
export function hasSavedCity(savedCities: string[], input: string): boolean {
  const q = normalizeCity(input);
  if (!q) return false;
  return mergeCityNames(savedCities).includes(q);
}

/**
 * Resolves a contact list for Venues or Artists, falling back to legacy single-contact columns.
 */
export function getContactList(
  contacts?: ContactEntry[] | null,
  fallbackName?: string | null,
  fallbackPhone?: string | null
): ContactEntry[] {
  if (Array.isArray(contacts) && contacts.length > 0) {
    const valid = contacts
      .map((c) => ({
        name: String(c?.name || '').trim() || 'Primary',
        phone: String(c?.phone || '').trim()
      }))
      .filter((c) => c.phone.length > 0);
    if (valid.length > 0) return valid;
  }
  if (fallbackPhone && fallbackPhone.trim().length > 0) {
    return [{ name: (fallbackName || '').trim() || 'Primary', phone: fallbackPhone.trim() }];
  }
  return [];
}

export const DEFAULT_COUNTRY_CODE = '+91';

/**
 * Splits a phone string into `{ countryCode, number }`, defaulting to `+91` (India).
 */
export function splitPhoneCountryAndNumber(
  rawPhone?: string | null,
  defaultCode: string = DEFAULT_COUNTRY_CODE
): { countryCode: string; number: string } {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    return { countryCode: defaultCode, number: '' };
  }
  const spaceMatch = trimmed.match(/^(\+\d{1,4})\s+(.+)$/);
  if (spaceMatch) {
    return {
      countryCode: spaceMatch[1],
      number: spaceMatch[2].replace(/\D/g, '')
    };
  }
  const compact = trimmed.replace(/[\s()-]/g, '');
  if (compact.startsWith('+91')) {
    return { countryCode: '+91', number: compact.slice(3).replace(/\D/g, '') };
  }
  if (compact.startsWith('+')) {
    const plusMatch = compact.match(/^(\+\d{1,3})(\d{6,14})$/);
    if (plusMatch) {
      return { countryCode: plusMatch[1], number: plusMatch[2] };
    }
    return { countryCode: defaultCode, number: compact.replace(/\D/g, '') };
  }
  const digits = compact.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    return { countryCode: '+91', number: digits.slice(2) };
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return { countryCode: defaultCode, number: digits.slice(1) };
  }
  return { countryCode: defaultCode, number: digits };
}

/**
 * Combines country calling code (default `+91`) and local digits into a storable phone string.
 */
export function formatPhoneWithCountryCode(
  countryCode: string,
  localNumber: string,
  defaultCode: string = DEFAULT_COUNTRY_CODE
): string {
  const cleanDigits = String(localNumber || '').replace(/\D/g, '');
  if (!cleanDigits) return '';
  const rawCode = String(countryCode || '').trim();
  const normalizedCode = rawCode
    ? rawCode.startsWith('+')
      ? `+${rawCode.slice(1).replace(/\D/g, '')}`
      : `+${rawCode.replace(/\D/g, '')}`
    : defaultCode;
  const finalCode = normalizedCode === '+' ? defaultCode : normalizedCode;
  return `${finalCode} ${cleanDigits}`;
}

/**
 * Normalizes any raw phone string to include `+91` by default when no country code is present.
 */
export function normalizePhoneWithDefaultCountryCode(
  rawPhone?: string | null,
  defaultCode: string = DEFAULT_COUNTRY_CODE
): string {
  const { countryCode, number } = splitPhoneCountryAndNumber(rawPhone, defaultCode);
  return formatPhoneWithCountryCode(countryCode, number, defaultCode);
}

/**
 * Strips unsafe characters from a phone number before placing it inside a `tel:` URI.
 */
export function toSafeTelUri(rawPhone?: string | null): string {
  const digitsAndPlus = String(rawPhone || '').replace(/[^\d+]/g, '');
  const clean = digitsAndPlus.startsWith('+')
    ? `+${digitsAndPlus.slice(1).replace(/\+/g, '')}`
    : digitsAndPlus.replace(/\+/g, '');
  return `tel:${clean}`;
}
export function hasPhoneDigits(rawPhone?: string | null): boolean {
  const { number } = splitPhoneCountryAndNumber(rawPhone);
  return number.length > 0;
}

/**
 * Checks if a Supabase/PostgREST error indicates a missing column (e.g., before migration runs).
 */
export function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('schema cache') ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
}

export const ContactEntrySchema = z.object({
  name: z.string().trim().min(1, 'Contact name/label is required'),
  phone: z
    .string()
    .trim()
    .min(7, 'Valid phone number is required')
    .max(20, 'Phone number too long')
    .refine((val) => splitPhoneCountryAndNumber(val).number.length >= 7, {
      message: 'Valid phone number is required'
    })
});

export const CategorySchema = z.string()
  .min(1, 'Category is required')
  .transform(normalizeCategory)
  .refine((val) => /^[A-Z]+$/.test(val), {
    message: 'Category must contain alphabetic characters only (no spaces, numbers, or special characters)'
  });

export const CitySchema = z.string()
  .transform(normalizeCity)
  .optional()
  .nullable()
  .transform((val) => val || null);

export const ArtistSchema = z.object({
  category: CategorySchema,
  name: z.string().trim().min(1, 'Artist Name is required'),
  phone: z.string().trim().optional().default(''),
  contacts: z.array(ContactEntrySchema).optional().default([]),
  cost: z.coerce.number().min(0, 'Cost must be non-negative'),
  area: z.string().trim().optional().nullable().transform((val) => val || ''),
  city: z.string().trim().min(1, 'City is required').transform(normalizeCity),
  enquiry_date: z.string().optional().nullable().transform((val) => val || null)
}).superRefine((data, ctx) => {
  if (!data.city || data.city.trim().length < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'City is required (alphabetic characters only)',
      path: ['city']
    });
  }
  const hasContacts = data.contacts && data.contacts.length > 0;
  if (!hasContacts) {
    if (!data.phone || splitPhoneCountryAndNumber(data.phone).number.length < 7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one valid phone number is required',
        path: ['contacts']
      });
    } else if (data.phone.length > 20) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Phone number too long',
        path: ['contacts']
      });
    }
  }
}).transform((data) => {
  const contacts = getContactList(data.contacts, 'Primary', data.phone);
  return {
    ...data,
    contacts,
    phone: contacts[0]?.phone || data.phone
  };
});

export const VenueSchema = z.object({
  name: z.string().trim().min(1, 'Venue Name is required'),
  contact_person: z.string().trim().optional().default(''),
  mobile_number: z.string().trim().optional().default(''),
  contacts: z.array(ContactEntrySchema).optional().default([]),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1 person'),
  cost: z.coerce.number().min(0, 'Venue Cost must be non-negative'),
  area: z.string().trim().optional().nullable().transform((val) => val || ''),
  city: z.string().trim().min(1, 'City is required').transform(normalizeCity),
  description: z.string().trim().optional().nullable().transform((val) => val || null),
  photo_url: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => val || null)
    .refine((val) => !val || /^https?:\/\/.+/.test(val), {
      message: 'Photo URL must start with http:// or https://'
    })
}).superRefine((data, ctx) => {
  const hasContacts = data.contacts && data.contacts.length > 0;
  if (!hasContacts) {
    if (!data.contact_person || data.contact_person.trim().length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one contact name/label is required',
        path: ['contacts']
      });
    }
    if (!data.mobile_number || splitPhoneCountryAndNumber(data.mobile_number).number.length < 7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one valid phone number is required',
        path: ['contacts']
      });
    }
  }
}).transform((data) => {
  const contacts = getContactList(data.contacts, data.contact_person, data.mobile_number);
  return {
    ...data,
    contacts,
    contact_person: contacts[0]?.name || data.contact_person || 'Primary',
    mobile_number: contacts[0]?.phone || data.mobile_number
  };
});

export const EventStatusSchema = z.enum(['Completed', 'Not Completed']);
export const EventPaymentStatusSchema = z.enum(['Pending', 'Completed']).default('Pending');
export const EventTypeSchema = z.enum(['CORPORATE', 'TICKETED']).default('CORPORATE');

export const PAYMENT_CHECK_MESSAGES = {
  checking: 'Checking Payment Status...',
  success: 'Event Marked as Completed Successfully.',
  pendingError: 'This event cannot be marked as completed until the payment status is completed.'
} as const;

export function getEventPaymentStatus(
  ev?: { payment_status?: string | null } | null
): 'Pending' | 'Completed' {
  return ev?.payment_status === 'Completed' ? 'Completed' : 'Pending';
}

export const EventSchema = z.object({
  event_type: EventTypeSchema,
  name: z.string().trim().min(1, 'Event Title is required'),
  customer_name: z.string().trim().optional().nullable().transform((val) => val || ''),
  customer_phone: z.string().trim().optional().nullable().transform((val) => val || ''),
  customer_contacts: z.array(ContactEntrySchema).optional().default([]),
  event_start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format'),
  event_end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be in YYYY-MM-DD format'),
  event_date: z.string().optional(),
  area: z.string().trim().optional().nullable().transform((val) => val || ''),
  city: z.string().trim().optional().nullable().transform((val) => (val ? normalizeCity(val) : '')),
  location: z.string().trim().optional().nullable().transform((val) => val || ''),
  budget: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? 0 : v),
    z.coerce.number().min(0, 'Event Budget must be non-negative')
  ),
  self_feedback: z.string().trim().optional().nullable().transform((val) => val || null),
  payment_status: EventPaymentStatusSchema,
  status: EventStatusSchema.default('Not Completed')
}).superRefine((data, ctx) => {
  if (data.status === 'Completed' && data.payment_status !== 'Completed') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: PAYMENT_CHECK_MESSAGES.pendingError,
      path: ['status']
    });
  }
  if (data.event_end_date < data.event_start_date) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Event End Date cannot be earlier than Event Start Date',
      path: ['event_end_date']
    });
  }

  if (!data.city || data.city.trim().length < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'City is required',
      path: ['city']
    });
  }

  if (data.event_type === 'CORPORATE') {
    if (!data.customer_name || data.customer_name.trim().length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Customer Name is required for Corporate Events',
        path: ['customer_name']
      });
    }
    const hasContacts = data.customer_contacts && data.customer_contacts.length > 0;
    if (!hasContacts) {
      if (!data.customer_phone || splitPhoneCountryAndNumber(data.customer_phone).number.length < 7) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'At least one valid Customer Phone is required for Corporate Events',
          path: ['customer_contacts']
        });
      } else if (data.customer_phone.trim().length > 20) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Customer Phone number is too long',
          path: ['customer_contacts']
        });
      }
    }
  } else if (data.event_type === 'TICKETED') {
    if (!data.location || data.location.trim().length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Venue is required for Ticketed Events',
        path: ['location']
      });
    }
  }
}).transform((data) => {
  const customer_contacts = data.event_type === 'CORPORATE'
    ? getContactList(data.customer_contacts, 'Primary', data.customer_phone)
    : [];
  const primaryPhone = customer_contacts[0]?.phone || data.customer_phone || '';
  const computedLocation =
    data.event_type === 'TICKETED'
      ? data.location
      : data.area
        ? `${data.area}, ${data.city}`
        : data.city;

  return {
    ...data,
    customer_contacts,
    customer_phone: primaryPhone,
    location: computedLocation || data.city || ''
  };
});

export const EventServiceSchema = z.object({
  service_name: z.string().trim().min(1, 'Service Name is required'),
  cost_price: z.coerce.number().min(0, 'Cost Price must be non-negative'),
  selling_price: z.coerce.number().min(0, 'Selling Price must be non-negative'),
  quantity: z.coerce.number().int().min(1).optional().default(1),
  description: z.string().trim().optional().nullable().transform((val) => val || null)
});

export const ExpenseTypeSchema = z.enum(['SERVICE_LINKED', 'CUSTOM']);

export const EventExpenseSchema = z.object({
  expense_name: z.string().trim().min(1, 'Expense Name is required'),
  expense_amount: z.coerce.number().min(0, 'Expense Amount must be non-negative'),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'),
  description: z.string().trim().optional().nullable().transform((val) => val || null),
  expense_type: ExpenseTypeSchema,
  service_id: z.string().optional().nullable().transform((val) => val || null),
  is_edited: z.boolean().optional().nullable().default(false)
});

export const SelfFeedbackSchema = z.object({
  title: z.string().trim().min(1, 'Feedback Title is required'),
  category: z.string().trim().min(1, 'Feedback Category is required'),
  description: z.string().trim().min(1, 'Description is required')
});

/**
 * Sanitizes generic string input:
 * - Strips script tags, HTML tags, null bytes, and event handlers
 * - Prevents Cross-Site Scripting (XSS) and injection attempts
 */
export function sanitizeText(val: string): string {
  if (!val) return '';
  return val
    .replace(/\0/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/on\w+\s*=/gi, '')
    .trim();
}

/**
 * Hardened Password Policy Schema:
 * Minimum 8 characters with at least one letter and at least one digit or symbol
 */
export const PasswordPolicySchema = z.string()
  .min(8, 'Password must be at least 8 characters long')
  .refine((val) => /[A-Za-z]/.test(val), {
    message: 'Password must contain at least one letter'
  })
  .refine((val) => /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(val), {
    message: 'Password must contain at least one number or special character'
  });

export const SignInSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(1, 'Password is required')
});

export const CreateUserSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: PasswordPolicySchema,
  full_name: z.string().trim().min(1, 'Full Name is required').transform(sanitizeText),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'STAFF', 'NORMAL_USER']).default('STAFF')
});

export const FinanceTransactionTypeSchema = z.enum(['CASH_IN', 'CASH_OUT']);
export const FinanceAccountTypeSchema = z.enum(['BANK', 'CASH']).default('CASH');

export function normalizeFinanceAccountType(val?: string | null): 'BANK' | 'CASH' {
  return String(val || '').trim().toUpperCase() === 'BANK' ? 'BANK' : 'CASH';
}

export const FinanceTransactionSchema = z.object({
  type: FinanceTransactionTypeSchema,
  account_type: FinanceAccountTypeSchema,
  title: z.string().trim().min(1, 'Title or Reason is required'),
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  transaction_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'),
  received_from: z.string().trim().optional().nullable().transform((val) => val || null)
});

export const CalendarTaskSchema = z.object({
  task_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Task date must be in YYYY-MM-DD format'),
  description: z.string().trim().min(1, 'Task description is required')
});

export const EventFeedbackEntrySchema = z.object({
  title: z.string().trim().optional().nullable().transform((val) => val || null),
  note: z.string().trim().min(1, 'Feedback note is required')
});

export const EVENT_FEEDBACK_LIST_PREFIX = '[FEEDBACK_LIST]';
export const EVENT_FEEDBACK_FALLBACK_PREFIX = '[FEEDBACK] ';

/**
 * Parses event self-feedback from structured JSON list or legacy plain-text feedback.
 */
export function parseEventFeedbackList(
  ev?: {
    self_feedback?: string | null;
    description?: string | null;
    created_at?: string;
    updated_at?: string;
  } | null
): EventFeedbackEntry[] {
  if (!ev) return [];
  let raw = '';
  if (ev.self_feedback && ev.self_feedback.trim()) {
    raw = ev.self_feedback.trim();
  } else if (ev.description && ev.description.startsWith(EVENT_FEEDBACK_FALLBACK_PREFIX)) {
    raw = ev.description.slice(EVENT_FEEDBACK_FALLBACK_PREFIX.length).trim();
  }
  if (!raw) return [];

  const jsonPayload = raw.startsWith(EVENT_FEEDBACK_LIST_PREFIX)
    ? raw.slice(EVENT_FEEDBACK_LIST_PREFIX.length).trim()
    : raw.startsWith('[')
      ? raw
      : '';

  if (jsonPayload) {
    try {
      const parsed = JSON.parse(jsonPayload);
      if (Array.isArray(parsed)) {
        const now = new Date().toISOString();
        return parsed
          .map((item, idx) => ({
            id: String(item?.id || `fb_${idx + 1}`),
            title: item?.title ? String(item.title).trim() : null,
            note: String(item?.note || '').trim(),
            created_at: String(item?.created_at || ev.created_at || now),
            updated_at: String(item?.updated_at || ev.updated_at || now)
          }))
          .filter((item) => item.note.length > 0);
      }
    } catch {
      // Fallback to treating raw string as a single legacy note
    }
  }

  const timestamp = ev.updated_at || ev.created_at || new Date().toISOString();
  return [
    {
      id: 'fb_legacy_1',
      title: 'Event Feedback',
      note: raw,
      created_at: ev.created_at || timestamp,
      updated_at: timestamp
    }
  ];
}

/**
 * Serializes multiple event feedback entries into a portable string for Supabase TEXT columns.
 */
export function serializeEventFeedbackList(entries: EventFeedbackEntry[]): string | null {
  const cleaned = entries
    .map((item) => ({
      id: item.id,
      title: item.title ? item.title.trim() || null : null,
      note: item.note.trim(),
      created_at: item.created_at,
      updated_at: item.updated_at
    }))
    .filter((item) => item.note.length > 0);

  if (cleaned.length === 0) return null;
  return `${EVENT_FEEDBACK_LIST_PREFIX}${JSON.stringify(cleaned)}`;
}

/**
 * Formats an event's multiple feedback entries into readable multi-line text for previews and PDFs.
 */
export function formatEventFeedbackText(
  ev?: {
    self_feedback?: string | null;
    description?: string | null;
    created_at?: string;
    updated_at?: string;
  } | null
): string {
  const entries = parseEventFeedbackList(ev);
  if (entries.length === 0) return '';
  return entries
    .map((item, idx) => `${idx + 1}. ${item.title ? `[${item.title}] ` : ''}${item.note}`)
    .join('\n');
}

export const EventTodoItemSchema = z.object({
  description: z.string().trim().min(1, 'Task description is required')
});

export const EventTodoListSchema = z.object({
  title: z.string().trim().min(1, 'To-Do list title is required')
});

/**
 * Parses multiple event To-Do lists from JSONB array or serialized JSON string.
 */
export function parseEventTodoLists(
  ev?: { todo_lists?: EventTodoList[] | string | null } | null
): EventTodoList[] {
  if (!ev || !ev.todo_lists) return [];
  let rawList: unknown = ev.todo_lists;
  if (typeof rawList === 'string') {
    const trimmed = rawList.trim();
    if (!trimmed) return [];
    try {
      rawList = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(rawList)) return [];

  const now = new Date().toISOString();
  return rawList
    .map((listItem: any, idx: number): EventTodoList => {
      const title = String(listItem?.title || '').trim() || `To-Do List ${idx + 1}`;
      const rawItems = Array.isArray(listItem?.items) ? listItem.items : [];
      const items: EventTodoItem[] = rawItems
        .map((task: any, tIdx: number): EventTodoItem => ({
          id: String(task?.id || `todo_item_${idx}_${tIdx}`),
          description: String(task?.description || '').trim(),
          status: task?.status === 'Completed' ? 'Completed' : 'Pending',
          created_at: String(task?.created_at || now),
          updated_at: String(task?.updated_at || now)
        }))
        .filter((t: EventTodoItem) => t.description.length > 0);

      return {
        id: String(listItem?.id || `todo_list_${idx + 1}`),
        title,
        items,
        created_at: String(listItem?.created_at || now),
        updated_at: String(listItem?.updated_at || now)
      };
    });
}
