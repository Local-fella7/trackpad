import type Database from 'better-sqlite3'
import { getMonthlyExpenseTotal } from './db/repos/expenses'
import { syncCompletedOrders } from './db/repos/records'

export function getDashboardData(
  db: Database.Database,
  today: string,
  activityDays = 30,
  requestedMonth?: string,
  requestedDeliveryDay?: string,
) {
  syncCompletedOrders(db)
  const selectedMonth =
    requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : today.slice(0, 7)
  const deliveryDay =
    requestedDeliveryDay && /^\d{4}-\d{2}-\d{2}$/.test(requestedDeliveryDay) ? requestedDeliveryDay : today
  const monthPattern = `${selectedMonth}-%`
  const monthStart = `${selectedMonth}-01`
  const effectiveDateExpr = "COALESCE(NULLIF(r.event_date, ''), r.record_date)"

  const recordsToday = (
    db.prepare('SELECT COUNT(*) AS count FROM records WHERE deleted_at IS NULL AND record_date = ?').get(today) as {
      count: number
    }
  ).count
  const activeRecords = (db.prepare('SELECT COUNT(*) AS count FROM records WHERE deleted_at IS NULL').get() as {
    count: number
  }).count
  const monthOrderCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM records r WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} LIKE ?`,
      )
      .get(monthPattern) as { count: number }
  ).count
  const monthEventCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM records r JOIN statuses s ON s.id = r.status_id
         WHERE r.deleted_at IS NULL AND LOWER(s.name) <> 'cancelled' AND ${effectiveDateExpr} LIKE ?`,
      )
      .get(monthPattern) as { count: number }
  ).count

  const monthSummary = db
    .prepare(
      `SELECT r.currency, COUNT(*) AS count, COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN r.grand_total_minor ELSE 0 END), 0) AS total
       FROM records r JOIN statuses s ON s.id = r.status_id
       WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} LIKE ?
       GROUP BY r.currency`,
    )
    .all(monthPattern)
  const previousMonthTotal = (
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN s.exclude_from_totals = 0 THEN r.grand_total_minor ELSE 0 END),0) AS total
         FROM records r JOIN statuses s ON s.id=r.status_id
         WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} >= date(?, '-1 month') AND ${effectiveDateExpr} < ?`,
      )
      .get(monthStart, monthStart) as { total: number }
  ).total

  const confirmedExpr =
    "(LOWER(s.name) IN ('confirmed','completed','paid','delivered','proforma sent','invoiced') OR r.confirmed_at IS NOT NULL)"
  const normalizedStatus = `CASE WHEN LOWER(s.name)='cancelled' THEN 'Cancelled' WHEN LOWER(s.name)='completed' THEN 'Completed' WHEN ${confirmedExpr} THEN 'Confirmed' ELSE 'Pending' END`
  const byStatus = db
    .prepare(
      `SELECT ${normalizedStatus} AS name,
        CASE
          WHEN LOWER(s.name)='cancelled' THEN '#76453B'
          WHEN LOWER(s.name)='completed' THEN '#2d504a'
          WHEN ${confirmedExpr} THEN '#43766C'
          ELSE '#B19470'
        END AS color,
        COUNT(r.id) AS count
      FROM statuses s
      LEFT JOIN records r ON r.status_id = s.id AND r.deleted_at IS NULL
      WHERE s.is_active = 1
      GROUP BY name
      ORDER BY CASE name WHEN 'Pending' THEN 1 WHEN 'Confirmed' THEN 2 WHEN 'Completed' THEN 3 ELSE 4 END`,
    )
    .all()

  const paidTotal = Number(
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(p.amount_minor),0) AS total
           FROM payments p
           JOIN records r ON r.id = p.record_id
           WHERE r.deleted_at IS NULL AND ${effectiveDateExpr} LIKE ?`,
        )
        .get(monthPattern) as { total: number }
    ).total,
  )
  const monthlyExpenses = getMonthlyExpenseTotal(db, selectedMonth)
  const netProfit = paidTotal - monthlyExpenses
  const dailyDeliveryRows = db
    .prepare(
      `SELECT r.id, r.record_number, r.client_name, r.contacts, r.location, r.event_date,
              r.delivery_form_no, r.delivered_at, r.grand_total_minor, r.currency,
              s.name AS status_name, s.color AS status_color,
              COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id = r.id), 0) AS paid_minor,
              CASE
                WHEN r.delivered_at IS NOT NULL
                  OR LOWER(s.name) = 'completed'
                  OR (r.delivery_form_no IS NOT NULL AND TRIM(r.delivery_form_no) <> '')
                THEN 1 ELSE 0
              END AS is_delivered
       FROM records r
       JOIN statuses s ON s.id = r.status_id
       WHERE r.deleted_at IS NULL
         AND LOWER(s.name) <> 'cancelled'
         AND r.event_date = ?
       ORDER BY is_delivered ASC, r.id DESC`,
    )
    .all(deliveryDay) as Array<Record<string, any>>
  const dailyDeliveries = {
    date: deliveryDay,
    pending: dailyDeliveryRows.filter(row => !row.is_delivered),
    delivered: dailyDeliveryRows.filter(row => Boolean(row.is_delivered)),
    pendingCount: dailyDeliveryRows.filter(row => !row.is_delivered).length,
    deliveredCount: dailyDeliveryRows.filter(row => Boolean(row.is_delivered)).length,
  }
  const outstandingTotal = Number(
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(r.grand_total_minor-COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id=r.id),0)),0) AS total
           FROM records r JOIN statuses s ON s.id=r.status_id
           WHERE r.deleted_at IS NULL
             AND LOWER(s.name) <> 'cancelled'
             AND ${effectiveDateExpr} LIKE ?
             AND r.grand_total_minor > COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id=r.id),0)`,
        )
        .get(monthPattern) as { total: number }
    ).total,
  )
  const monthUnpaidCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM records r JOIN statuses s ON s.id=r.status_id
         WHERE r.deleted_at IS NULL
           AND LOWER(s.name) <> 'cancelled'
           AND ${effectiveDateExpr} LIKE ?
           AND r.grand_total_minor > COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id=r.id),0)`,
      )
      .get(monthPattern) as { count: number }
  ).count
  const upcomingEvents = db
    .prepare(
      `SELECT r.id, r.event_date, r.client_name, r.location, r.contacts, r.grand_total_minor, r.currency, s.name AS status_name, CASE WHEN ${confirmedExpr} THEN 1 ELSE 0 END AS is_confirmed FROM records r JOIN statuses s ON s.id=r.status_id WHERE r.deleted_at IS NULL AND LOWER(s.name) <> 'cancelled' AND r.event_date BETWEEN ? AND date(?, '+30 days') ORDER BY r.event_date`,
    )
    .all(today, today)
  const unpaidCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM records r JOIN statuses s ON s.id=r.status_id WHERE r.deleted_at IS NULL AND LOWER(s.name)<> 'cancelled' AND r.grand_total_minor>COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id=r.id),0)`,
      )
      .get() as { count: number }
  ).count
  const deliveryCount = (
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM records WHERE deleted_at IS NULL AND confirmed_at IS NOT NULL AND delivered_at IS NULL AND (delivery_form_no IS NULL OR delivery_form_no = '') AND event_date <= date(?, '+3 days')",
      )
      .get(today) as { count: number }
  ).count
  const range = Math.max(7, Math.min(activityDays, 90))
  const eventActivity = db
    .prepare(
      "SELECT event_date, COALESCE(SUM(grand_total_minor),0) AS total FROM records WHERE deleted_at IS NULL AND confirmed_at IS NOT NULL AND paid_at IS NOT NULL AND event_date BETWEEN date(?, '-' || ? || ' days') AND ? GROUP BY event_date ORDER BY event_date",
    )
    .all(today, range - 1, today)
  const last30Days = db
    .prepare(
      `SELECT record_date, COUNT(*) AS count FROM records WHERE deleted_at IS NULL AND record_date BETWEEN date(?, '-29 days') AND ? GROUP BY record_date ORDER BY record_date`,
    )
    .all(today, today)
  const calendar = db
    .prepare(
      `SELECT r.event_date, COUNT(*) AS count,
        SUM(CASE WHEN ${confirmedExpr} THEN 1 ELSE 0 END) AS confirmed_count,
        SUM(CASE WHEN NOT ${confirmedExpr} THEN 1 ELSE 0 END) AS pending_count,
        GROUP_CONCAT(r.client_name || ' (' || s.name || ')', ' · ') AS clients_list,
        COALESCE(SUM(r.grand_total_minor), 0) AS total
      FROM records r JOIN statuses s ON s.id = r.status_id
      WHERE r.deleted_at IS NULL AND r.event_date IS NOT NULL AND r.event_date <> '' AND LOWER(s.name) <> 'cancelled'
      GROUP BY r.event_date`,
    )
    .all()
  const revenueByStatus = db
    .prepare(
      `SELECT s.name, s.color, COALESCE(SUM(r.grand_total_minor),0) AS total FROM statuses s LEFT JOIN records r ON r.status_id=s.id AND r.deleted_at IS NULL WHERE s.is_active = 1 GROUP BY s.id ORDER BY total DESC`,
    )
    .all()
  const topClients = db
    .prepare(
      `SELECT client_name, COALESCE(SUM(grand_total_minor),0) AS total FROM records WHERE deleted_at IS NULL GROUP BY client_name ORDER BY total DESC LIMIT 50`,
    )
    .all()
  const outstandingClients = db
    .prepare(
      `SELECT r.client_name, COUNT(*) AS orders, SUM(r.grand_total_minor-COALESCE((SELECT SUM(p.amount_minor) FROM payments p WHERE p.record_id=r.id),0)) AS balance_minor FROM records r JOIN statuses s ON s.id=r.status_id WHERE r.deleted_at IS NULL AND LOWER(s.name)<> 'cancelled' GROUP BY r.client_name HAVING balance_minor>0 ORDER BY balance_minor DESC LIMIT 50`,
    )
    .all()
  const currentTotal = Number((monthSummary[0] as { total?: number } | undefined)?.total ?? 0)
  return {
    selectedMonth,
    recordsToday,
    activeRecords,
    monthOrderCount,
    monthEventCount,
    monthUnpaidCount,
    monthSummary,
    previousMonthTotal,
    paidTotal,
    outstandingTotal,
    monthlyExpenses,
    netProfit,
    dailyDeliveries,
    valueTrend: previousMonthTotal ? Math.round(((currentTotal - previousMonthTotal) / previousMonthTotal) * 100) : null,
    byStatus,
    upcomingEvents,
    calendar,
    revenueByStatus,
    topClients,
    outstandingClients,
    unpaidCount,
    deliveryCount,
    eventActivity,
    activityDays: range,
    last30Days,
    generatedAt: new Date().toISOString(),
  }
}
