import type Database from 'better-sqlite3'
import type { ExpenseInput, ExpenseListOptions, ExpenseListResult, ExpenseRecord } from '../../../shared/expense-types'
import { writeAudit } from './audit'

function localTodayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function validateExpenseInput(input: ExpenseInput) {
  const title = String(input.title ?? '').trim()
  const expenseDate = String(input.expenseDate ?? '').trim()
  const amountMinor = Math.round(Number(input.amountMinor))
  const expenseType = String(input.expenseType ?? '').trim()
  const paymentMode = String(input.paymentMode ?? '').trim()
  const description = input.description?.trim() || null

  if (
    !title ||
    !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) ||
    !Number.isFinite(amountMinor) ||
    amountMinor <= 0 ||
    !expenseType ||
    !paymentMode
  ) {
    throw new Error('INVALID_EXPENSE')
  }

  if (expenseDate > localTodayIso()) {
    throw new Error('FUTURE_EXPENSE_DATE')
  }

  return { title, expenseDate, amountMinor, expenseType, paymentMode, description }
}

export function listExpenses(db: Database.Database, options: ExpenseListOptions = {}): ExpenseListResult {
  const conditions: string[] = ['deleted_at IS NULL']
  const params: unknown[] = []

  if (options.month && /^\d{4}-\d{2}$/.test(options.month)) {
    conditions.push('expense_date LIKE ?')
    params.push(`${options.month}-%`)
  }
  if (options.expenseType?.trim()) {
    conditions.push('expense_type = ? COLLATE NOCASE')
    params.push(options.expenseType.trim())
  }
  if (options.paymentMode?.trim()) {
    conditions.push('payment_mode = ? COLLATE NOCASE')
    params.push(options.paymentMode.trim())
  }
  if (options.search?.trim()) {
    const term = `%${options.search.trim()}%`
    conditions.push(
      '(title LIKE ? COLLATE NOCASE OR COALESCE(description, "") LIKE ? COLLATE NOCASE OR expense_type LIKE ? COLLATE NOCASE OR payment_mode LIKE ? COLLATE NOCASE)',
    )
    params.push(term, term, term, term)
  }

  const where = `WHERE ${conditions.join(' AND ')}`
  const rows = db
    .prepare(`SELECT * FROM expenses ${where} ORDER BY id DESC`)
    .all(...params) as ExpenseRecord[]

  const totalMinor = rows.reduce((sum, row) => sum + Number(row.amount_minor || 0), 0)
  return { rows, totalMinor, count: rows.length }
}

export function getExpense(db: Database.Database, id: number): ExpenseRecord | null {
  const row = db
    .prepare('SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL')
    .get(id) as ExpenseRecord | undefined
  return row ?? null
}

export function createExpense(
  db: Database.Database,
  input: ExpenseInput,
  userId: number | null,
): ExpenseRecord {
  const clean = validateExpenseInput(input)
  return db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO expenses (title, expense_date, amount_minor, expense_type, description, payment_mode, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        clean.title,
        clean.expenseDate,
        clean.amountMinor,
        clean.expenseType,
        clean.description,
        clean.paymentMode,
        userId,
      )
    const id = Number(result.lastInsertRowid)
    writeAudit(db, userId, 'expense.create', 'expense', id, clean)
    return getExpense(db, id)!
  })()
}

export function updateExpense(
  db: Database.Database,
  id: number,
  input: ExpenseInput,
  userId: number | null,
): ExpenseRecord {
  const clean = validateExpenseInput(input)
  return db.transaction(() => {
    const existing = getExpense(db, id)
    if (!existing) throw new Error('EXPENSE_NOT_FOUND')

    db.prepare(
      `UPDATE expenses
       SET title = ?, expense_date = ?, amount_minor = ?, expense_type = ?, description = ?, payment_mode = ?, updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`,
    ).run(
      clean.title,
      clean.expenseDate,
      clean.amountMinor,
      clean.expenseType,
      clean.description,
      clean.paymentMode,
      id,
    )

    writeAudit(db, userId, 'expense.update', 'expense', id, clean)
    return getExpense(db, id)!
  })()
}

export function deleteExpense(db: Database.Database, id: number, userId: number | null): number {
  const result = db
    .prepare("UPDATE expenses SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL")
    .run(id)
  if (result.changes) {
    writeAudit(db, userId, 'expense.delete', 'expense', id, {})
  }
  return result.changes
}

export function getMonthlyExpenseTotal(db: Database.Database, month: string): number {
  if (!/^\d{4}-\d{2}$/.test(month)) return 0
  const row = db
    .prepare('SELECT COALESCE(SUM(amount_minor), 0) AS total FROM expenses WHERE deleted_at IS NULL AND expense_date LIKE ?')
    .get(`${month}-%`) as { total: number } | undefined
  return Number(row?.total || 0)
}
