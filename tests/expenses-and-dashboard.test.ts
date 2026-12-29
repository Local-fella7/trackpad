import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrations } from '../electron/db/migrations'
import { getDashboardData } from '../electron/dashboard'
import { createExpense, deleteExpense, listExpenses, updateExpense } from '../electron/db/repos/expenses'
import { addPayment, listBilling } from '../electron/db/repos/payments'
import { listRecords, saveRecord, updateWorkflow } from '../electron/db/repos/records'
import { getReportData } from '../electron/reports'
import { normalizeSecurityAnswer } from '../shared/security-questions'

function createTestDb() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  for (const sql of migrations) {
    db.exec(sql)
  }
  return db
}

function seedOrder(
  db: Database.Database,
  opts: { clientName: string; recordDate: string; eventDate: string; total: number; status?: string; deliveryFormNo?: string },
) {
  const statusName = opts.status ?? 'confirmed'
  const statusRow = db
    .prepare('SELECT id FROM statuses WHERE LOWER(name) = ?')
    .get(statusName.toLowerCase()) as { id: number }
  return saveRecord(
    db,
    null,
    {
      recordDate: opts.recordDate,
      recordNumber: `ORD-${Math.floor(1000 + Math.random() * 8999)}`,
      clientName: opts.clientName,
      eventDate: opts.eventDate,
      deliveryFormNo: opts.deliveryFormNo,
      statusId: statusRow.id,
      currency: 'TZS',
    },
    [{ description: 'Event Package', quantity: 1, unitPrice: opts.total }],
    null,
  )
}

describe('Expenses, Cash-Basis Net Profit, and Daily Deliveries', () => {
  it('supports Expense CRUD, filtering, monthly totals, and expenses report', () => {
    const db = createTestDb()
    const e1 = createExpense(
      db,
      {
        title: 'Truck Fuel',
        expenseDate: '2026-12-10',
        amountMinor: 85000,
        expenseType: 'Fuel',
        paymentMode: 'Cash',
        description: 'Round trip to Moshono',
      },
      null,
    )
    const e2 = createExpense(
      db,
      {
        title: 'Fresh Flowers',
        expenseDate: '2026-12-15',
        amountMinor: 215000,
        expenseType: 'Materials / Decor',
        paymentMode: 'Mobile Money',
      },
      null,
    )
    createExpense(
      db,
      {
        title: 'November Rent',
        expenseDate: '2026-11-05',
        amountMinor: 500000,
        expenseType: 'Rentals',
        paymentMode: 'Bank Transfer',
      },
      null,
    )

    const decList = listExpenses(db, { month: '2026-12' })
    expect(decList.count).toBe(2)
    expect(decList.totalMinor).toBe(300000)

    const updated = updateExpense(
      db,
      e1.id,
      {
        title: 'Truck Fuel (Revised)',
        expenseDate: '2026-12-10',
        amountMinor: 100000,
        expenseType: 'Transport',
        paymentMode: 'Cash',
        description: 'Updated receipt',
      },
      null,
    )
    expect(updated.amount_minor).toBe(100000)
    expect(listExpenses(db, { month: '2026-12' }).totalMinor).toBe(315000)

    const report = getReportData(db, 'expenses', { month: '2026-12' })
    expect(report.rows.length).toBe(2)
    expect((report.summary[0] as any).total_minor).toBe(315000)

    deleteExpense(db, e2.id, null)
    expect(listExpenses(db, { month: '2026-12' }).count).toBe(1)
    expect(listExpenses(db, { month: '2026-12' }).totalMinor).toBe(100000)

    db.close()
  })

  it('attributes payments to the event month (event_date) regardless of payment date and computes monthly net profit', () => {
    const db = createTestDb()
    // Order recorded in November 2026, event happening in December 2026, paid in November AND January -> counts for December!
    const decEventOrder = seedOrder(db, {
      clientName: 'DEC EVENT BOOKED IN NOV',
      recordDate: '2026-11-20',
      eventDate: '2026-12-15',
      total: 1000000,
    })
    addPayment(db, { recordId: decEventOrder, amountMinor: 400000, paymentDate: '2026-11-22', method: 'Bank Transfer' })
    addPayment(db, { recordId: decEventOrder, amountMinor: 200000, paymentDate: '2027-01-05', method: 'Cash' })

    createExpense(
      db,
      {
        title: 'December Staff Wages',
        expenseDate: '2026-12-20',
        amountMinor: 150000,
        expenseType: 'Staff / Labor',
        paymentMode: 'Cash',
      },
      null,
    )

    const novDash = getDashboardData(db, '2026-12-29', 30, '2026-11')
    expect(novDash.paidTotal).toBe(0)
    expect(novDash.outstandingTotal).toBe(0)

    const decDash = getDashboardData(db, '2026-12-29', 30, '2026-12')
    expect(decDash.paidTotal).toBe(600000)
    expect(decDash.outstandingTotal).toBe(400000)
    expect(decDash.monthlyExpenses).toBe(150000)
    expect(decDash.netProfit).toBe(450000)

    db.close()
  })

  it('orders tables by newest recorded first (id DESC) and normalizes security answers', () => {
    const db = createTestDb()
    const first = seedOrder(db, {
      clientName: 'FIRST RECORDED',
      recordDate: '2026-12-29',
      eventDate: '2026-12-30',
      total: 100000,
    })
    const second = seedOrder(db, {
      clientName: 'LAST RECORDED',
      recordDate: '2026-12-01', // earlier date, but recorded AFTER first -> must still appear first!
      eventDate: '2026-12-05',
      total: 200000,
    })

    const orders = listRecords(db)
    expect((orders.rows[0] as any).id).toBe(second)
    expect((orders.rows[1] as any).id).toBe(first)

    const billing = listBilling(db) as any[]
    expect(billing[0].id).toBe(second)
    expect(billing[1].id).toBe(first)

    expect(normalizeSecurityAnswer('  Arusha   City  ')).toBe('arusha city')

    db.close()
  })

  it('rejects future expense dates and builds Cashflow summary and detailed reports matching dashboard net profit', () => {
    const db = createTestDb()
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    expect(() =>
      createExpense(
        db,
        {
          title: 'Future Expense',
          expenseDate: tomorrow,
          amountMinor: 50000,
          expenseType: 'Fuel',
          paymentMode: 'Cash',
        },
        null,
      ),
    ).toThrow('FUTURE_EXPENSE_DATE')

    const decOrder = seedOrder(db, {
      clientName: 'CASHFLOW CLIENT',
      recordDate: '2026-11-18',
      eventDate: '2026-12-10',
      total: 800000,
    })
    addPayment(db, { recordId: decOrder, amountMinor: 500000, paymentDate: '2026-11-20', method: 'NMB' })

    createExpense(
      db,
      {
        title: 'Transport Van',
        expenseDate: '2026-12-08',
        amountMinor: 120000,
        expenseType: 'Transport',
        paymentMode: 'Cash',
      },
      null,
    )
    createExpense(
      db,
      {
        title: 'Flowers Bulk',
        expenseDate: '2026-12-09',
        amountMinor: 80000,
        expenseType: 'Materials / Decor',
        paymentMode: 'Mobile Money',
      },
      null,
    )

    const summary = getReportData(db, 'cashflow', { month: '2026-12', mode: 'summary' })
    expect(summary.rows.length).toBe(3) // 1 inflow row + 2 expense categories
    expect((summary.summary[0] as any).collected_minor).toBe(500000)
    expect((summary.summary[0] as any).expenses_minor).toBe(200000)
    expect((summary.summary[0] as any).total_minor).toBe(300000)

    const detailed = getReportData(db, 'cashflow', { month: '2026-12', mode: 'detailed' })
    expect(detailed.rows.length).toBe(3) // 1 payment + 2 expenses
    expect((detailed.summary[0] as any).collected_minor).toBe(500000)
    expect((detailed.summary[0] as any).expenses_minor).toBe(200000)
    expect((detailed.summary[0] as any).total_minor).toBe(300000)

    const dash = getDashboardData(db, '2026-12-29', 30, '2026-12')
    expect(dash.netProfit).toBe((summary.summary[0] as any).total_minor)

    db.close()
  })

  it('groups daily deliveries by event_date and allows marking unpaid orders delivered', () => {
    const db = createTestDb()
    const orderPending = seedOrder(db, {
      clientName: 'PENDING DELIVERY',
      recordDate: '2026-12-20',
      eventDate: '2026-12-29',
      total: 500000,
    })
    seedOrder(db, {
      clientName: 'DELIVERED VIA NOTE',
      recordDate: '2026-12-20',
      eventDate: '2026-12-29',
      total: 300000,
      deliveryFormNo: '0784',
    })
    seedOrder(db, {
      clientName: 'OTHER DAY ORDER',
      recordDate: '2026-12-20',
      eventDate: '2026-12-30',
      total: 200000,
    })

    const before = getDashboardData(db, '2026-12-29', 30, '2026-12', '2026-12-29')
    expect(before.dailyDeliveries.date).toBe('2026-12-29')
    expect(before.dailyDeliveries.pendingCount).toBe(1)
    expect(before.dailyDeliveries.deliveredCount).toBe(1)

    // Quick Mark Delivered works even without full payment
    updateWorkflow(db, orderPending, 'delivered', true, null)

    const after = getDashboardData(db, '2026-12-29', 30, '2026-12', '2026-12-29')
    expect(after.dailyDeliveries.pendingCount).toBe(0)
    expect(after.dailyDeliveries.deliveredCount).toBe(2)

    db.close()
  })
})
