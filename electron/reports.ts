import type Database from 'better-sqlite3'
import { syncCompletedOrders } from './db/repos/records'

export const reportTypes = [
  'general',
  'daily',
  'monthly',
  'cashflow',
  'expenses',
  'upcoming-events',
  'unpaid-invoices',
  'delivery-due',
  'status-summary',
  'client-summary',
] as const

export type ReportType = (typeof reportTypes)[number]
export type ReportParams = { day?: string; month?: string; days?: number; mode?: 'summary' | 'detailed' }

export interface ReportColumn {
  key: string
  label: string
  kind?: 'text' | 'date' | 'money' | 'number'
  total?: boolean
}

const paidSubquery = `COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id = r.id), 0)`
const itemsSubquery = `COALESCE((SELECT GROUP_CONCAT('• ' || ri.description || ' (x' || CAST(ri.quantity_x100 / 100 AS INTEGER) || ')', char(10)) FROM record_items ri WHERE ri.record_id = r.id), '-')`

const baseSelect = `SELECT
  r.*,
  s.name AS status_name,
  s.color AS status_color,
  ${paidSubquery} AS paid_minor,
  MAX(0, r.grand_total_minor - ${paidSubquery}) AS balance_minor,
  ${itemsSubquery} AS items_summary,
  CAST(MAX(0, julianday('now') - julianday(r.record_date)) AS INTEGER) AS age_days,
  CASE
    WHEN r.event_date IS NULL OR r.event_date = '' THEN '-'
    WHEN r.event_date = date('now') THEN 'Today'
    ELSE CAST(julianday(r.event_date) - julianday(date('now')) AS INTEGER) || ' days'
  END AS days_until,
  CASE
    WHEN ${paidSubquery} <= 0 THEN 'Pending'
    WHEN ${paidSubquery} < r.grand_total_minor THEN 'Partially Paid'
    ELSE 'Fully Paid'
  END AS payment_status
  FROM records r
  JOIN statuses s ON s.id = r.status_id
  WHERE r.deleted_at IS NULL`

const summary = (db: Database.Database, where: string, params: unknown[]) =>
  db
    .prepare(
      `SELECT r.currency, COUNT(*) AS records, COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN r.grand_total_minor ELSE 0 END), 0) AS total_minor FROM records r JOIN statuses s ON s.id = r.status_id WHERE r.deleted_at IS NULL ${where} GROUP BY r.currency`,
    )
    .all(...params)

export function getReportData(db: Database.Database, type: ReportType, params: ReportParams = {}) {
  syncCompletedOrders(db)
  const day = params.day ?? new Date().toISOString().slice(0, 10)
  const month = params.month ?? day.slice(0, 7)
  const days = Math.max(1, Math.min(params.days ?? 7, 365))

  if (type === 'general') {
    const columns: ReportColumn[] = [
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'record_date', label: 'Order Date', kind: 'date' },
      { key: 'event_date', label: 'Event Date', kind: 'date' },
      { key: 'status_name', label: 'Status', kind: 'text' },
      { key: 'invoice_no', label: 'Invoice No', kind: 'text' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'payment_status', label: 'Payment Status', kind: 'text' },
      { key: 'grand_total_minor', label: 'Total Amount', kind: 'money', total: true },
      { key: 'paid_minor', label: 'Amount Paid', kind: 'money', total: true },
      { key: 'balance_minor', label: 'Balance Due', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'General Orders Master Report',
      period: 'All Records',
      columns,
      rows: db.prepare(`${baseSelect} ORDER BY r.record_date DESC, r.id DESC`).all(),
      summary: summary(db, '', []),
    }
  }

  if (type === 'daily') {
    const columns: ReportColumn[] = [
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'contacts', label: 'Contacts', kind: 'text' },
      { key: 'items_summary', label: 'Items / Services', kind: 'text' },
      { key: 'status_name', label: 'Status', kind: 'text' },
      { key: 'subtotal_minor', label: 'Subtotal', kind: 'money', total: true },
      { key: 'discount_minor', label: 'Discount', kind: 'money', total: true },
      { key: 'grand_total_minor', label: 'Total Amount', kind: 'money', total: true },
      { key: 'paid_minor', label: 'Amount Paid', kind: 'money', total: true },
      { key: 'balance_minor', label: 'Balance Due', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'Daily Orders Register',
      period: day,
      columns,
      rows: db.prepare(`${baseSelect} AND r.record_date = ? ORDER BY r.id`).all(day),
      summary: summary(db, 'AND r.record_date = ?', [day]),
    }
  }

  if (type === 'monthly') {
    const columns: ReportColumn[] = [
      { key: 'record_date', label: 'Order Date', kind: 'date' },
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'invoice_no', label: 'Invoice No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'status_name', label: 'Status', kind: 'text' },
      { key: 'payment_status', label: 'Payment Status', kind: 'text' },
      { key: 'grand_total_minor', label: 'Total Billed', kind: 'money', total: true },
      { key: 'paid_minor', label: 'Amount Paid', kind: 'money', total: true },
      { key: 'balance_minor', label: 'Balance Due', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'Monthly Revenue & Orders Statement',
      period: month,
      columns,
      rows: db.prepare(`${baseSelect} AND r.record_date LIKE ? ORDER BY r.record_date, r.id`).all(`${month}-%`),
      summary: summary(db, 'AND r.record_date LIKE ?', [`${month}-%`]),
    }
  }

  if (type === 'upcoming-events') {
    const columns: ReportColumn[] = [
      { key: 'event_date', label: 'Event Date', kind: 'date' },
      { key: 'days_until', label: 'Schedule', kind: 'text' },
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'contacts', label: 'Contacts', kind: 'text' },
      { key: 'location', label: 'Event Location', kind: 'text' },
      { key: 'items_summary', label: 'Items / Services', kind: 'text' },
      { key: 'status_name', label: 'Status', kind: 'text' },
      { key: 'payment_status', label: 'Billing', kind: 'text' },
      { key: 'grand_total_minor', label: 'Order Value', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'Upcoming Events Operational Schedule',
      period: `Next ${days} days`,
      columns,
      rows: db
        .prepare(
          `${baseSelect} AND r.event_date BETWEEN date('now') AND date('now', '+' || ? || ' days') ORDER BY r.event_date, r.client_name`,
        )
        .all(days),
      summary: [],
    }
  }

  if (type === 'unpaid-invoices') {
    const balanceWhere = `AND LOWER(s.name) <> 'cancelled' AND r.grand_total_minor > ${paidSubquery}`
    const columns: ReportColumn[] = [
      { key: 'record_date', label: 'Order Date', kind: 'date' },
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'invoice_no', label: 'Invoice No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'contacts', label: 'Contacts', kind: 'text' },
      { key: 'age_days', label: 'Age (Days)', kind: 'number' },
      { key: 'grand_total_minor', label: 'Invoiced Amount', kind: 'money', total: true },
      { key: 'paid_minor', label: 'Amount Paid', kind: 'money', total: true },
      { key: 'balance_minor', label: 'Balance Due', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'Outstanding Invoices & Receivables Report',
      period: 'Current',
      columns,
      rows: db.prepare(`${baseSelect} ${balanceWhere} ORDER BY balance_minor DESC, r.record_date`).all(),
      summary: summary(db, balanceWhere, []),
    }
  }

  if (type === 'delivery-due') {
    const columns: ReportColumn[] = [
      { key: 'event_date', label: 'Event Date', kind: 'date' },
      { key: 'record_number', label: 'Order No', kind: 'text' },
      { key: 'order_form_no', label: 'Order Form No', kind: 'text' },
      { key: 'delivery_form_no', label: 'Delivery Form No', kind: 'text' },
      { key: 'client_name', label: 'Client Name', kind: 'text' },
      { key: 'contacts', label: 'Contacts', kind: 'text' },
      { key: 'location', label: 'Delivery Location', kind: 'text' },
      { key: 'items_summary', label: 'Items to Deliver', kind: 'text' },
      { key: 'grand_total_minor', label: 'Order Value', kind: 'money', total: true },
    ]
    return {
      type,
      title: 'Delivery Due Dispatch Sheet',
      period: 'Due in the next 3 days',
      columns,
      rows: db
        .prepare(
          `${baseSelect} AND LOWER(s.name) <> 'cancelled' AND r.confirmed_at IS NOT NULL AND ${paidSubquery} >= r.grand_total_minor AND r.delivered_at IS NULL AND r.event_date <= date('now', '+3 days') ORDER BY r.event_date, r.client_name`,
        )
        .all(),
      summary: [],
    }
  }

  if (type === 'cashflow') {
    const mode = params.mode === 'detailed' ? 'detailed' : 'summary'
    const monthPattern = `${month}-%`
    const effectiveDateExpr = "COALESCE(NULLIF(r.event_date, ''), r.record_date)"

    if (mode === 'detailed') {
      const columns: ReportColumn[] = [
        { key: 'tx_date', label: 'Date', kind: 'date' },
        { key: 'flow_type', label: 'Flow', kind: 'text' },
        { key: 'reference', label: 'Reference', kind: 'text' },
        { key: 'particulars', label: 'Client / Expense Title', kind: 'text' },
        { key: 'category_mode', label: 'Category / Mode', kind: 'text' },
        { key: 'inflow_minor', label: 'Collected', kind: 'money', total: true },
        { key: 'outflow_minor', label: 'Expenses', kind: 'money', total: true },
        { key: 'net_minor', label: 'Net', kind: 'money', total: true },
      ]

      const inflows = db
        .prepare(
          `SELECT p.payment_date AS tx_date,
                  'Inflow' AS flow_type,
                  COALESCE(NULLIF(r.invoice_no, ''), r.record_number, '#' || r.id) AS reference,
                  r.client_name AS particulars,
                  COALESCE(NULLIF(p.method, ''), 'Payment') AS category_mode,
                  p.amount_minor AS inflow_minor,
                  0 AS outflow_minor,
                  p.amount_minor AS net_minor,
                  p.id AS sort_id
           FROM payments p
           JOIN records r ON r.id = p.record_id
           WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} LIKE ?`,
        )
        .all(monthPattern) as Array<Record<string, any>>

      const outflows = db
        .prepare(
          `SELECT e.expense_date AS tx_date,
                  'Expense' AS flow_type,
                  'EXP-' || e.id AS reference,
                  e.title AS particulars,
                  e.expense_type || ' · ' || e.payment_mode AS category_mode,
                  0 AS inflow_minor,
                  e.amount_minor AS outflow_minor,
                  -e.amount_minor AS net_minor,
                  e.id AS sort_id
           FROM expenses e
           WHERE e.deleted_at IS NULL AND e.expense_date LIKE ?`,
        )
        .all(monthPattern) as Array<Record<string, any>>

      const rows = [...inflows, ...outflows].sort((a, b) => {
        const dateCmp = String(b.tx_date || '').localeCompare(String(a.tx_date || ''))
        if (dateCmp !== 0) return dateCmp
        return (Number(b.sort_id) || 0) - (Number(a.sort_id) || 0)
      })

      const totalCollected = inflows.reduce((s, r) => s + Number(r.inflow_minor || 0), 0)
      const totalExpenses = outflows.reduce((s, r) => s + Number(r.outflow_minor || 0), 0)
      const netProfit = totalCollected - totalExpenses

      return {
        type,
        title: 'Monthly Cashflow Statement (Detailed)',
        period: month,
        columns,
        rows,
        summary: [
          {
            currency: 'TZS',
            records: rows.length,
            collected_minor: totalCollected,
            expenses_minor: totalExpenses,
            total_minor: netProfit,
          },
        ],
      }
    }

    // Summary mode: Collections total + Expenses grouped by type
    const columns: ReportColumn[] = [
      { key: 'category', label: 'Category / Line', kind: 'text' },
      { key: 'flow_type', label: 'Type', kind: 'text' },
      { key: 'entries', label: 'Entries', kind: 'number', total: true },
      { key: 'inflow_minor', label: 'Collected', kind: 'money', total: true },
      { key: 'outflow_minor', label: 'Expenses', kind: 'money', total: true },
      { key: 'net_minor', label: 'Net Impact', kind: 'money', total: true },
    ]

    const inflowRow = db
      .prepare(
        `SELECT COUNT(*) AS entries, COALESCE(SUM(p.amount_minor), 0) AS total
         FROM payments p
         JOIN records r ON r.id = p.record_id
         WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} LIKE ?`,
      )
      .get(monthPattern) as { entries: number; total: number }

    const expenseGroups = db
      .prepare(
        `SELECT expense_type AS category,
                'Expense' AS flow_type,
                COUNT(*) AS entries,
                0 AS inflow_minor,
                COALESCE(SUM(amount_minor), 0) AS outflow_minor,
                -COALESCE(SUM(amount_minor), 0) AS net_minor
         FROM expenses
         WHERE deleted_at IS NULL AND expense_date LIKE ?
         GROUP BY expense_type
         ORDER BY outflow_minor DESC, expense_type ASC`,
      )
      .all(monthPattern) as Array<Record<string, any>>

    const totalCollected = Number(inflowRow?.total || 0)
    const totalExpenses = expenseGroups.reduce((s, r) => s + Number(r.outflow_minor || 0), 0)
    const netProfit = totalCollected - totalExpenses

    const rows: Array<Record<string, any>> = [
      {
        category: 'Client Collections (Event Month)',
        flow_type: 'Inflow',
        entries: Number(inflowRow?.entries || 0),
        inflow_minor: totalCollected,
        outflow_minor: 0,
        net_minor: totalCollected,
      },
      ...expenseGroups,
    ]

    return {
      type,
      title: 'Monthly Cashflow Summary',
      period: month,
      columns,
      rows,
      summary: [
        {
          currency: 'TZS',
          records: rows.length,
          collected_minor: totalCollected,
          expenses_minor: totalExpenses,
          total_minor: netProfit,
        },
      ],
    }
  }

  if (type === 'expenses') {
    const columns: ReportColumn[] = [
      { key: 'expense_date', label: 'Date', kind: 'date' },
      { key: 'title', label: 'Expense Title', kind: 'text' },
      { key: 'expense_type', label: 'Type', kind: 'text' },
      { key: 'payment_mode', label: 'Payment Mode', kind: 'text' },
      { key: 'description', label: 'Description', kind: 'text' },
      { key: 'amount_minor', label: 'Amount', kind: 'money', total: true },
    ]
    const rows = db
      .prepare(
        `SELECT id, expense_date, title, expense_type, payment_mode, COALESCE(description, '-') AS description, amount_minor
         FROM expenses
         WHERE deleted_at IS NULL AND expense_date LIKE ?
         ORDER BY expense_date DESC, id DESC`,
      )
      .all(`${month}-%`) as Array<{ amount_minor: number }>
    const totalExpenses = rows.reduce((sum, r) => sum + Number(r.amount_minor || 0), 0)
    return {
      type,
      title: 'Monthly Expenses Statement',
      period: month,
      columns,
      rows,
      summary: [{ currency: 'TZS', records: rows.length, total_minor: totalExpenses }],
    }
  }

  if (type === 'status-summary') {
    const normalizedStatus =
      "CASE WHEN LOWER(s.name)='cancelled' THEN 'Cancelled' WHEN LOWER(s.name)='completed' THEN 'Completed' WHEN LOWER(s.name) IN ('confirmed','paid','delivered','proforma sent','invoiced') OR r.confirmed_at IS NOT NULL THEN 'Confirmed' ELSE 'Pending' END"
    const rows = db
      .prepare(
        `SELECT
          ${normalizedStatus} AS status_name,
          COUNT(r.id) AS records,
          COALESCE(SUM(CASE WHEN LOWER(s.name)='cancelled' THEN 0 ELSE r.grand_total_minor END), 0) AS grand_total_minor,
          COALESCE(SUM(CASE WHEN LOWER(s.name)='cancelled' THEN 0 ELSE ${paidSubquery} END), 0) AS paid_minor,
          COALESCE(SUM(CASE WHEN LOWER(s.name)='cancelled' THEN 0 ELSE MAX(0, r.grand_total_minor - ${paidSubquery}) END), 0) AS balance_minor,
          'TZS' AS currency
        FROM statuses s
        LEFT JOIN records r ON r.status_id = s.id AND r.deleted_at IS NULL
        WHERE s.is_active = 1
        GROUP BY status_name
        ORDER BY CASE status_name WHEN 'Pending' THEN 1 WHEN 'Confirmed' THEN 2 WHEN 'Completed' THEN 3 ELSE 4 END`,
      )
      .all()
    const columns: ReportColumn[] = [
      { key: 'status_name', label: 'Workflow Status', kind: 'text' },
      { key: 'records', label: 'Orders Count', kind: 'number', total: true },
      { key: 'grand_total_minor', label: 'Total Billed', kind: 'money', total: true },
      { key: 'paid_minor', label: 'Total Paid', kind: 'money', total: true },
      { key: 'balance_minor', label: 'Outstanding Balance', kind: 'money', total: true },
    ]
    return { type, title: 'Order Status Financial Summary', period: 'Current', columns, rows, summary: rows }
  }

  const rows = db
    .prepare(
      `SELECT
        r.client_name,
        COALESCE(MAX(NULLIF(r.contacts, '')), '-') AS contacts,
        COUNT(*) AS records,
        MAX(r.record_date) AS last_record_date,
        COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN r.grand_total_minor ELSE 0 END), 0) AS grand_total_minor,
        COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN ${paidSubquery} ELSE 0 END), 0) AS paid_minor,
        COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN MAX(0, r.grand_total_minor - ${paidSubquery}) ELSE 0 END), 0) AS balance_minor,
        'TZS' AS currency
      FROM records r
      JOIN statuses s ON s.id = r.status_id
      WHERE r.deleted_at IS NULL
      GROUP BY r.client_name
      ORDER BY grand_total_minor DESC, r.client_name`,
    )
    .all()
  const columns: ReportColumn[] = [
    { key: 'client_name', label: 'Client Name', kind: 'text' },
    { key: 'contacts', label: 'Contacts', kind: 'text' },
    { key: 'records', label: 'Orders Count', kind: 'number', total: true },
    { key: 'last_record_date', label: 'Last Order Date', kind: 'date' },
    { key: 'grand_total_minor', label: 'Total Billed', kind: 'money', total: true },
    { key: 'paid_minor', label: 'Total Paid', kind: 'money', total: true },
    { key: 'balance_minor', label: 'Outstanding Balance', kind: 'money', total: true },
  ]
  return { type, title: 'Client Account & Revenue Summary', period: 'All Records', columns, rows, summary: rows }
}
