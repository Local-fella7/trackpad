export const EXPENSE_TYPES = [
  'Transport',
  'Materials / Decor',
  'Staff / Labor',
  'Rentals',
  'Utilities',
  'Marketing',
  'Fuel',
  'Maintenance',
  'Other',
] as const

export const PAYMENT_MODES = [
  'Cash',
  'Mobile Money',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Other',
] as const

export interface ExpenseRecord {
  id: number
  title: string
  expense_date: string
  amount_minor: number
  expense_type: string
  description: string | null
  payment_mode: string
  created_by: number | null
  created_at: string
  updated_at: string
}

export interface ExpenseInput {
  title: string
  expenseDate: string
  amountMinor: number
  expenseType: string
  description?: string
  paymentMode: string
}

export interface ExpenseListOptions {
  month?: string
  search?: string
  expenseType?: string
  paymentMode?: string
}

export interface ExpenseListResult {
  rows: ExpenseRecord[]
  totalMinor: number
  count: number
}
