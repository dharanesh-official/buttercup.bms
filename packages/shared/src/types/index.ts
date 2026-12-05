export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' | 'NORMAL_USER';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  created_at: string;
}

export interface City {
  id: string;
  name: string;
  created_at: string;
}

export interface ContactEntry {
  name: string;
  phone: string;
}

export interface Artist {
  id: string;
  name: string;
  phone: string;
  contacts?: ContactEntry[] | null;
  category: string;
  cost: number;
  area?: string | null;
  city?: string | null;
  enquiry_date?: string | null;
  /** @deprecated Legacy column fallback only; treated strictly as enquiry date */
  booking_date?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Venue {
  id: string;
  name: string;
  contact_person: string;
  mobile_number: string;
  contacts?: ContactEntry[] | null;
  capacity: number;
  cost: number;
  area?: string | null;
  city: string;
  description?: string | null;
  photo_url?: string | null;
  created_at: string;
  updated_at: string;
}

export type EventStatus = 'Completed' | 'Not Completed';
export type EventType = 'CORPORATE' | 'TICKETED';

export interface EventRecord {
  id: string;
  event_type?: EventType | null;
  name: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_contacts?: ContactEntry[] | null;
  event_date: string;
  event_start_date: string;
  event_end_date: string;
  area?: string | null;
  city?: string | null;
  location?: string | null;
  budget: number;
  description?: string | null;
  self_feedback?: string | null;
  status: EventStatus;
  created_at: string;
  updated_at: string;
}

export interface EventService {
  id: string;
  event_id: string;
  service_name: string;
  cost_price: number;
  selling_price: number;
  quantity?: number;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseType = 'SERVICE_LINKED' | 'CUSTOM';

export interface EventExpense {
  id: string;
  event_id: string;
  expense_name: string;
  expense_amount: number;
  expense_date: string;
  description?: string | null;
  expense_type: ExpenseType;
  service_id?: string | null;
  is_edited?: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface SelfFeedback {
  id: string;
  title: string;
  category: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  user_id: string;
  user_email?: string;
  action_type: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT';
  module_name: string;
  record_id?: string | null;
  details?: Record<string, unknown> | null;
  created_at: string;
}

export interface ServiceCalculation {
  totalCost: number;
  totalSelling: number;
  margin: number;
}

export interface ServiceFinancialSummary {
  totalServiceCost: number;
  totalServiceSelling: number;
  totalServiceMargin: number;
  totalServicesCount: number;
}

export interface ExpenseFinancialSummary {
  totalServiceLinkedExpenses: number;
  totalCustomExpenses: number;
  totalActualExpenses: number;
}

export interface EventFinancialSummary {
  eventBudget: number;
  totalServiceCost: number;
  totalServiceSelling: number;
  totalServiceMargin: number;
  totalActualExpenses: number;
  totalCustomExpenses: number;
  totalServiceLinkedExpenses: number;
  finalEventProfit: number;
}

export type FinanceTransactionType = 'CASH_IN' | 'CASH_OUT';

export interface FinanceTransaction {
  id: string;
  type: FinanceTransactionType;
  title: string;
  amount: number;
  transaction_date: string;
  received_from?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BCEFinanceSummary {
  openingBalance: number;
  totalBusinessCashIn: number;
  totalBusinessCashOut: number;
  totalEventIncome: number;
  totalEventExpenses: number;
  currentCashInHand: number;
}

export interface CalendarTask {
  id: string;
  task_date: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface EventFeedbackEntry {
  id: string;
  title?: string | null;
  note: string;
  created_at: string;
  updated_at: string;
}
