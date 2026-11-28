import { z } from 'zod';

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
 * Normalizes city/location:
 * - Converts to uppercase
 * - Strips all non-alphabetical characters (letters only)
 */
export function normalizeCity(val: string): string {
  if (!val) return '';
  return val.trim().toUpperCase().replace(/[^A-Z]/g, '');
}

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
  name: z.string().trim().min(1, 'Artist Name is required'),
  phone: z.string().trim().min(7, 'Valid Phone Number is required').max(15, 'Phone number too long'),
  category: CategorySchema,
  cost: z.coerce.number().min(0, 'Cost must be non-negative'),
  city: z.string().trim().optional().nullable().transform((val) => (val ? normalizeCity(val) : null)),
  booking_date: z.string().optional().nullable().transform((val) => val || null)
});

export const VenueSchema = z.object({
  name: z.string().trim().min(1, 'Venue Name is required'),
  contact_person: z.string().trim().min(1, 'Contact Person Name is required'),
  mobile_number: z.string().trim().min(7, 'Valid Mobile Number is required').max(15, 'Mobile number too long'),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1 person'),
  cost: z.coerce.number().min(0, 'Venue Cost must be non-negative'),
  area: z.string().trim().min(1, 'Area is required'),
  city: z.string().trim().min(1, 'City is required').transform(normalizeCity),
  description: z.string().trim().optional().nullable().transform((val) => val || null),
  photo_url: z.string().optional().nullable().transform((val) => val || null)
});

export const EventStatusSchema = z.enum(['Completed', 'Not Completed']);

export const EventSchema = z.object({
  name: z.string().trim().min(1, 'Event Name is required'),
  customer_name: z.string().trim().min(1, 'Customer Name is required'),
  customer_phone: z.string().trim().min(7, 'Valid Customer Phone is required').max(15, 'Phone number too long'),
  event_start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format'),
  event_end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be in YYYY-MM-DD format'),
  event_date: z.string().optional(),
  location: z.string().trim().min(1, 'Event Location / City is required').transform((val) => normalizeCity(val) || val.toUpperCase()),
  budget: z.coerce.number().min(0, 'Event Budget must be non-negative'),
  description: z.string().trim().optional().nullable().transform((val) => val || null),
  status: EventStatusSchema.default('Not Completed')
}).refine((data) => data.event_end_date >= data.event_start_date, {
  message: 'Event End Date cannot be earlier than Event Start Date',
  path: ['event_end_date']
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
  service_id: z.string().uuid().optional().nullable().transform((val) => val || null),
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

export const FinanceTransactionSchema = z.object({
  type: FinanceTransactionTypeSchema,
  title: z.string().trim().min(1, 'Title or Reason is required'),
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  transaction_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'),
  received_from: z.string().trim().optional().nullable().transform((val) => val || null)
});
