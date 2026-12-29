import { app, BrowserWindow, ipcMain, net, protocol } from 'electron'
import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRecoveryKey, hashSecret, verifySecret } from './auth'
import { getSessionUser, lockIfIdle, login, logout, touchSession } from './session'
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from './login-attempts'
import { toIpcResult } from './errors'
import {
  loginSchema,
  recoverByQuestionsSchema,
  recoverSchema,
  saveRecoveryKeySchema,
  setSecurityQuestionsSchema,
  setupSchema,
} from './schemas'
import { normalizeSecurityAnswer } from '../shared/security-questions'
import { openDatabase } from './db'
import type Database from 'better-sqlite3'
import { clearRecords, getRecord, legacyRecordCount, listRecords, nextRecordNumber, saveRecord, softDeleteRecord, updateWorkflow } from './db/repos/records'
import { requireSessionUser } from './session'
import { createStatus, listStatuses, removeStatus, reorderStatuses, setDefaultStatus, updateStatus } from './db/repos/statuses'
import { getSettings, setSetting } from './db/repos/settings'
import { getDashboardData } from './dashboard'
import { getReportData, reportTypes, type ReportType, type ReportParams } from './reports'
import { exportExcel, exportPdf, printOrderItems, printReport, revealReport } from './report-export'
import {
  amendProformaToInvoice,
  createDeliveryNoteFromOrder,
  createOrderFormFromOrder,
  createProformaFromOrder,
  getDocument,
  getSequenceStatus,
  listDocuments,
  listOrdersWithoutDocument,
  setSequenceStart,
} from './db/repos/documents'
import { exportDocumentPdf, printDocument } from './document-export'
import type {
  AmendProformaInput,
  CreateDeliveryNoteInput,
  CreateOrderFormInput,
  CreateProformaInput,
  DocumentType,
  SequenceGroup,
} from '../shared/document-types'
import { applyRetention, backupHealth, copyBackupToDirectory, createBackup, listBackups, validateBackup } from './backup'
import { copyFileSync, existsSync } from 'node:fs'
import { addPayment, deletePayment, listBilling, listPayments } from './db/repos/payments'
import { createExpense, deleteExpense, listExpenses, updateExpense } from './db/repos/expenses'
import type { ExpenseInput, ExpenseListOptions } from '../shared/expense-types'

const isDevelopment = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let database: Database.Database | null = null

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}])

function registerStaticFileProtocol() {
  const staticRoot = path.resolve(app.getAppPath(), '.output', 'public')

  protocol.handle('app', (request) => {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    const filePath = path.resolve(staticRoot, `.${pathname}`)
    if (filePath !== staticRoot && !filePath.startsWith(`${staticRoot}${path.sep}`)) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(filePath).toString())
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 700,
    minWidth: 900,
    minHeight: 600,
    title: 'Trackpad',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.setMenuBarVisibility(false)
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (isDevelopment) {
    void mainWindow.loadURL('http://localhost:3000')
  } else {
    void mainWindow.loadURL('app://trackpad/index.html')
  }
}

app.whenReady().then(() => {
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  database = openDatabase(app.getPath('userData'))
  registerStaticFileProtocol()
  createWindow()

  ipcMain.handle('proof:run', async () => {
    if (!database || !mainWindow) throw new Error('Application is not ready')

    database.prepare('INSERT INTO proof_runs DEFAULT VALUES').run()
    const row = database.prepare('SELECT COUNT(*) AS count FROM proof_runs').get() as { count: number }
    const reportsDirectory = path.join(app.getPath('documents'), 'Trackpad', 'Reports')
    mkdirSync(reportsDirectory, { recursive: true })
    const pdfPath = path.join(reportsDirectory, 'technical-proof.pdf')
    const pdf = await mainWindow.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
    await writeFile(pdfPath, pdf)

    return { recordCount: row.count, pdfPath }
  })

  ipcMain.handle('auth:status', () => toIpcResult(() => ({ hasUser: Boolean(database?.prepare('SELECT 1 FROM users LIMIT 1').get()), user: getSessionUser() })))
  ipcMain.handle('auth:setup', (_event, input: unknown) => toIpcResult(async () => {
    if (!database || typeof input !== 'object' || input === null) throw new Error('INVALID_INPUT')
    if (database.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new Error('SETUP_ALREADY_COMPLETE')
    const { username, displayName, password, securityQ1, securityA1, securityQ2, securityA2 } = setupSchema.parse(input)
    const recoveryKey = createRecoveryKey()
    const hasQuestions = Boolean(securityQ1 && securityA1 && securityQ2 && securityA2)
    const [passwordHash, recoveryHash, a1Hash, a2Hash] = await Promise.all([
      hashSecret(password),
      hashSecret(recoveryKey),
      hasQuestions ? hashSecret(normalizeSecurityAnswer(securityA1!)) : Promise.resolve(null),
      hasQuestions ? hashSecret(normalizeSecurityAnswer(securityA2!)) : Promise.resolve(null),
    ])
    const result = database
      .prepare(
        'INSERT INTO users (username, display_name, password_hash, recovery_hash, security_q1, security_a1_hash, security_q2, security_a2_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        username.trim(),
        displayName.trim(),
        passwordHash,
        recoveryHash,
        hasQuestions ? securityQ1!.trim() : null,
        a1Hash,
        hasQuestions ? securityQ2!.trim() : null,
        a2Hash,
      )
    const sessionUser = { id: Number(result.lastInsertRowid), username: username.trim(), displayName: displayName.trim() }
    login(sessionUser)
    return { recoveryKey, user: sessionUser }
  }))
  ipcMain.handle('auth:login', (_event, input: unknown) => toIpcResult(async () => {
    if (!database || typeof input !== 'object' || input === null) throw new Error('INVALID_INPUT')
    const { username, password } = loginSchema.parse(input)
    assertLoginAllowed(username)
    const user = database.prepare('SELECT id, username, display_name, password_hash FROM users WHERE username = ? COLLATE NOCASE').get(username.trim()) as { id: number; username: string; display_name: string; password_hash: string } | undefined
    if (!user || !await verifySecret(password, user.password_hash)) { recordLoginFailure(username); throw new Error('INVALID_CREDENTIALS') }
    const sessionUser = { id: user.id, username: user.username, displayName: user.display_name }
    login(sessionUser)
    clearLoginFailures(username)
    return sessionUser
  }))
  ipcMain.handle('auth:recover', (_event, input: unknown) => toIpcResult(async () => {
    if (!database) throw new Error('INVALID_INPUT')
    const { username, recoveryKey, newPassword } = recoverSchema.parse(input)
    const user = database.prepare('SELECT id, recovery_hash FROM users WHERE username = ? COLLATE NOCASE').get(username) as { id: number; recovery_hash: string } | undefined
    if (!user || !await verifySecret(recoveryKey, user.recovery_hash)) throw new Error('INVALID_CREDENTIALS')
    const newRecoveryKey = createRecoveryKey()
    const [passwordHash, recoveryHash] = await Promise.all([hashSecret(newPassword), hashSecret(newRecoveryKey)])
    database.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?').run(passwordHash, recoveryHash, user.id)
    return { recoveryKey: newRecoveryKey }
  }))
  ipcMain.handle('auth:getSecurityQuestions', (_event, username: unknown) => toIpcResult(() => {
    if (!database || typeof username !== 'string' || !username.trim()) throw new Error('INVALID_INPUT')
    const user = database
      .prepare('SELECT security_q1, security_q2, security_a1_hash, security_a2_hash FROM users WHERE username = ? COLLATE NOCASE')
      .get(username.trim()) as
      | { security_q1: string | null; security_q2: string | null; security_a1_hash: string | null; security_a2_hash: string | null }
      | undefined
    const hasQuestions = Boolean(user?.security_q1 && user?.security_q2 && user?.security_a1_hash && user?.security_a2_hash)
    return {
      hasQuestions,
      q1: hasQuestions ? user!.security_q1 : null,
      q2: hasQuestions ? user!.security_q2 : null,
    }
  }))
  ipcMain.handle('auth:setSecurityQuestions', (_event, input: unknown) => toIpcResult(async () => {
    if (!database) throw new Error('INVALID_INPUT')
    const session = requireSessionUser()
    const { q1, a1, q2, a2 } = setSecurityQuestionsSchema.parse(input)
    const [a1Hash, a2Hash] = await Promise.all([
      hashSecret(normalizeSecurityAnswer(a1)),
      hashSecret(normalizeSecurityAnswer(a2)),
    ])
    database
      .prepare(
        "UPDATE users SET security_q1 = ?, security_a1_hash = ?, security_q2 = ?, security_a2_hash = ?, updated_at = datetime('now') WHERE id = ?",
      )
      .run(q1.trim(), a1Hash, q2.trim(), a2Hash, session.id)
    return { q1: q1.trim(), q2: q2.trim() }
  }))
  ipcMain.handle('auth:recoverByQuestions', (_event, input: unknown) => toIpcResult(async () => {
    if (!database) throw new Error('INVALID_INPUT')
    const { username, answer1, answer2, newPassword } = recoverByQuestionsSchema.parse(input)
    assertLoginAllowed(username)
    const user = database
      .prepare('SELECT id, security_a1_hash, security_a2_hash FROM users WHERE username = ? COLLATE NOCASE')
      .get(username.trim()) as { id: number; security_a1_hash: string | null; security_a2_hash: string | null } | undefined
    if (!user || !user.security_a1_hash || !user.security_a2_hash) {
      throw new Error('SECURITY_QUESTIONS_NOT_SET')
    }
    const [ok1, ok2] = await Promise.all([
      verifySecret(normalizeSecurityAnswer(answer1), user.security_a1_hash),
      verifySecret(normalizeSecurityAnswer(answer2), user.security_a2_hash),
    ])
    if (!ok1 || !ok2) {
      recordLoginFailure(username)
      throw new Error('INVALID_SECURITY_ANSWERS')
    }
    const newRecoveryKey = createRecoveryKey()
    const [passwordHash, recoveryHash] = await Promise.all([hashSecret(newPassword), hashSecret(newRecoveryKey)])
    database
      .prepare("UPDATE users SET password_hash = ?, recovery_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .run(passwordHash, recoveryHash, user.id)
    clearLoginFailures(username)
    return { recoveryKey: newRecoveryKey }
  }))
  ipcMain.handle('auth:saveRecoveryKey', (_event, input: unknown) => toIpcResult(async () => {
    const { username, recoveryKey } = saveRecoveryKeySchema.parse(input)
    const targetDir = path.join(app.getPath('documents'), 'Trackpad')
    mkdirSync(targetDir, { recursive: true })
    const filePath = path.join(targetDir, 'Trackpad-Recovery-Key.txt')
    const content = [
      'TRACKPAD — ACCOUNT RECOVERY KEY',
      '================================',
      `Username:     ${username}`,
      `Recovery Key: ${recoveryKey}`,
      `Saved At:     ${new Date().toISOString()}`,
      '',
      'Keep this file in a safe place (or copy it to a USB drive).',
      'You can use this key on the "Forgot password?" screen to reset your password.',
      '',
    ].join('\r\n')
    await writeFile(filePath, content, 'utf8')
    return { path: filePath }
  }))
  ipcMain.handle('auth:logout', () => toIpcResult(() => { logout(); return null }))
  ipcMain.handle('auth:touch', () => toIpcResult(() => { touchSession(); return getSessionUser() }))
  ipcMain.handle('auth:lockIfIdle', (_event, minutes: unknown) => toIpcResult(() => lockIfIdle(typeof minutes === 'number' ? minutes : 0)))
  ipcMain.handle('records:list', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    const value = input as Record<string, unknown> | null
    return listRecords(database!, {
      search: typeof value?.search === 'string' ? value.search : '', filter: typeof value?.filter === 'string' ? value.filter : '',
      dateFrom: typeof value?.dateFrom === 'string' ? value.dateFrom : '', dateTo: typeof value?.dateTo === 'string' ? value.dateTo : '',
      status: typeof value?.status === 'string' ? value.status : '', page: typeof value?.page === 'number' ? value.page : 1, pageSize: typeof value?.pageSize === 'number' ? value.pageSize : 25,
    })
  }))
  ipcMain.handle('records:get', (_event, id: unknown) => toIpcResult(() => { requireSessionUser(); return getRecord(database!, Number(id)) }))
  ipcMain.handle('records:nextNumber', () => toIpcResult(() => { requireSessionUser(); return nextRecordNumber(database!) }))
  ipcMain.handle('records:legacyStatus', () => toIpcResult(() => {
    requireSessionUser()
    const settings = getSettings(database!)
    return { count: legacyRecordCount(database!), decided: settings.record_model_upgrade_decided === 'true' }
  }))
  ipcMain.handle('records:clearLegacy', () => toIpcResult(() => {
    requireSessionUser()
    const deleted = clearRecords(database!)
    setSetting(database!, 'record_model_upgrade_decided', 'true')
    return deleted
  }))
  ipcMain.handle('records:keepLegacy', () => toIpcResult(() => { requireSessionUser(); setSetting(database!, 'record_model_upgrade_decided', 'true'); return true }))
  ipcMain.handle('records:create', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser(); const payload = input as { record: import('./db/repos/records').RecordInput; items: import('../shared/types').ItemInput[] }
    return saveRecord(database!, null, payload.record, payload.items, user.id)
  }))
  ipcMain.handle('records:update', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser(); const payload = input as { id: number; record: import('./db/repos/records').RecordInput; items: import('../shared/types').ItemInput[] }
    return saveRecord(database!, payload.id, payload.record, payload.items, user.id)
  }))
  ipcMain.handle('records:delete', (_event, id: unknown) => toIpcResult(() => softDeleteRecord(database!, Number(id), requireSessionUser().id)))
  ipcMain.handle('records:printItems', (_event, id: unknown) => toIpcResult(() => {
    requireSessionUser()
    if (!mainWindow) throw new Error('INVALID_INPUT')
    const detail = getRecord(database!, Number(id)) as { record: Record<string, unknown>; items: Record<string, unknown>[] } | null
    if (!detail) throw new Error('INVALID_INPUT')
    return printOrderItems(mainWindow, detail)
  }))
  ipcMain.handle('records:workflow', (_event, input: unknown) => toIpcResult(() => { const value=input as {id?:unknown;stage?:unknown;enabled?:unknown}; if (!value || !Number.isInteger(value.id) || !['confirmed','paid','delivered'].includes(String(value.stage)) || typeof value.enabled !== 'boolean') throw new Error('INVALID_INPUT'); return updateWorkflow(database!, value.id as number, value.stage as 'confirmed'|'paid'|'delivered', value.enabled, requireSessionUser().id) }))
  ipcMain.handle('billing:list', () => toIpcResult(() => { requireSessionUser(); return listBilling(database!) }))
  ipcMain.handle('billing:payments', (_event, recordId: unknown) => toIpcResult(() => { requireSessionUser(); return listPayments(database!, Number(recordId)) }))
  ipcMain.handle('billing:add', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser(); const value=input as Record<string,unknown>|null
    if (!value || !Number.isInteger(Number(value.recordId)) || !(Number(value.amountMinor) > 0) || typeof value.paymentDate !== 'string') throw new Error('INVALID_PAYMENT')
    return addPayment(database!, {recordId:Number(value.recordId),amountMinor:Math.round(Number(value.amountMinor)),paymentDate:value.paymentDate,method:typeof value.method==='string'?value.method:undefined,reference:typeof value.reference==='string'?value.reference:undefined,notes:typeof value.notes==='string'?value.notes:undefined})
  }))
  ipcMain.handle('billing:delete', (_event, id: unknown) => toIpcResult(() => { requireSessionUser(); return deletePayment(database!, Number(id)) }))
  ipcMain.handle('expenses:list', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    const value = (input ?? {}) as ExpenseListOptions
    return listExpenses(database!, {
      month: typeof value.month === 'string' ? value.month : undefined,
      search: typeof value.search === 'string' ? value.search : undefined,
      expenseType: typeof value.expenseType === 'string' ? value.expenseType : undefined,
      paymentMode: typeof value.paymentMode === 'string' ? value.paymentMode : undefined,
    })
  }))
  ipcMain.handle('expenses:create', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    if (!input || typeof input !== 'object') throw new Error('INVALID_EXPENSE')
    return createExpense(database!, input as ExpenseInput, user.id)
  }))
  ipcMain.handle('expenses:update', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const payload = input as { id?: unknown; expense?: ExpenseInput } | null
    if (!payload || !Number.isInteger(Number(payload.id)) || !payload.expense) throw new Error('INVALID_EXPENSE')
    return updateExpense(database!, Number(payload.id), payload.expense, user.id)
  }))
  ipcMain.handle('expenses:delete', (_event, id: unknown) => toIpcResult(() => deleteExpense(database!, Number(id), requireSessionUser().id)))
  ipcMain.handle('statuses:list', () => toIpcResult(() => { requireSessionUser(); return listStatuses(database!) }))
  ipcMain.handle('statuses:create', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    if (!input || typeof input !== 'object') throw new Error('INVALID_INPUT')
    const value = input as Record<string, unknown>
    if (typeof value.name !== 'string' || typeof value.color !== 'string') throw new Error('INVALID_INPUT')
    return createStatus(database!, { name: value.name.trim(), color: value.color, isActive: value.isActive !== false, excludeFromTotals: value.excludeFromTotals === true })
  }))
  ipcMain.handle('statuses:update', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser(); const value = input as Record<string, unknown>
    if (!value || typeof value.id !== 'number' || typeof value.name !== 'string' || typeof value.color !== 'string') throw new Error('INVALID_INPUT')
    return updateStatus(database!, value.id, { name: value.name.trim(), color: value.color, isActive: value.isActive !== false, excludeFromTotals: value.excludeFromTotals === true })
  }))
  ipcMain.handle('statuses:reorder', (_event, ids: unknown) => toIpcResult(() => { requireSessionUser(); if (!Array.isArray(ids) || !ids.every(Number.isInteger)) throw new Error('INVALID_INPUT'); return reorderStatuses(database!, ids) }))
  ipcMain.handle('statuses:setDefault', (_event, id: unknown) => toIpcResult(() => { requireSessionUser(); return setDefaultStatus(database!, Number(id)) }))
  ipcMain.handle('statuses:remove', (_event, id: unknown) => toIpcResult(() => { requireSessionUser(); return removeStatus(database!, Number(id)) }))
  ipcMain.handle('settings:get', () => toIpcResult(() => { requireSessionUser(); return getSettings(database!) }))
  ipcMain.handle('settings:set', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    if (!input || typeof input !== 'object') throw new Error('INVALID_INPUT')
    const value = input as Record<string, unknown>
    if (typeof value.key !== 'string' || typeof value.value !== 'string') throw new Error('INVALID_INPUT')
    setSetting(database!, value.key, value.value)
    return { key: value.key, value: value.value }
  }))
  ipcMain.handle('dashboard:data', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    const payload = input as { days?: unknown; month?: unknown; deliveryDay?: unknown } | null
    const days = typeof payload?.days === 'number' ? payload.days : 30
    const month = typeof payload?.month === 'string' ? payload.month : undefined
    const deliveryDay = typeof payload?.deliveryDay === 'string' ? payload.deliveryDay : undefined
    return getDashboardData(database!, new Date().toISOString().slice(0, 10), days, month, deliveryDay)
  }))
  ipcMain.handle('reports:data', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    if (!input || typeof input !== 'object') throw new Error('INVALID_INPUT')
    const value = input as { type?: string; params?: ReportParams }
    if (!reportTypes.includes(value.type as ReportType)) throw new Error('INVALID_INPUT')
    return getReportData(database!, value.type as ReportType, value.params ?? {})
  }))
  ipcMain.handle('reports:exportExcel', (_event, report: unknown) => toIpcResult(() => { requireSessionUser(); if (!mainWindow || !report || typeof report !== 'object') throw new Error('INVALID_INPUT'); return exportExcel(mainWindow, report as { period: string; rows: Record<string, unknown>[]; summary: Record<string, unknown>[] }) }))
  ipcMain.handle('reports:exportPdf', (_event, report: unknown) => toIpcResult(() => { requireSessionUser(); if (!mainWindow || !report || typeof report !== 'object') throw new Error('INVALID_INPUT'); return exportPdf(mainWindow, report as { title?: string; period: string; rows: Record<string, unknown>[]; summary: Record<string, unknown>[] }) }))
  ipcMain.handle('reports:print', (_event, report: unknown) => toIpcResult(() => { requireSessionUser(); if (!mainWindow || !report || typeof report !== 'object') throw new Error('INVALID_INPUT'); return printReport(mainWindow, report as { title?: string; period: string; rows: Record<string, unknown>[]; summary: Record<string, unknown>[] }) }))
  ipcMain.handle('reports:openFolder', (_event, file: unknown) => toIpcResult(() => { requireSessionUser(); if (typeof file !== 'string') throw new Error('INVALID_INPUT'); return revealReport(file) }))
  ipcMain.handle('documents:sequenceStatus', (_event, sequenceGroup: unknown) => toIpcResult(() => {
    requireSessionUser()
    return getSequenceStatus(database!, sequenceGroup as SequenceGroup)
  }))
  ipcMain.handle('documents:setSequenceStart', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const value = input as { sequenceGroup?: SequenceGroup; startNumber?: number } | null
    if (!value?.sequenceGroup || value.startNumber === undefined) throw new Error('INVALID_INPUT')
    return setSequenceStart(database!, value.sequenceGroup, value.startNumber, user.id)
  }))
  ipcMain.handle('documents:pendingOrders', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    const value = input as { docKind?: 'proforma' | 'order_form' | 'delivery_note'; search?: string } | null
    if (!value?.docKind || !['proforma', 'order_form', 'delivery_note'].includes(value.docKind)) {
      throw new Error('INVALID_INPUT')
    }
    return listOrdersWithoutDocument(database!, value.docKind, typeof value.search === 'string' ? value.search : '')
  }))
  ipcMain.handle('documents:list', (_event, input: unknown) => toIpcResult(() => {
    requireSessionUser()
    const value = (input ?? {}) as { sequenceGroup?: SequenceGroup; docTypes?: DocumentType[]; search?: string }
    return listDocuments(database!, value)
  }))
  ipcMain.handle('documents:get', (_event, id: unknown) => toIpcResult(() => {
    requireSessionUser()
    return getDocument(database!, Number(id))
  }))
  ipcMain.handle('documents:createProforma', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const value = input as CreateProformaInput | null
    if (!value || !Number.isInteger(Number(value.recordId))) throw new Error('INVALID_INPUT')
    return createProformaFromOrder(database!, { ...value, recordId: Number(value.recordId) }, user.id)
  }))
  ipcMain.handle('documents:amendProforma', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const value = input as AmendProformaInput | null
    if (!value || !Number.isInteger(Number(value.sourceDocumentId))) throw new Error('INVALID_INPUT')
    return amendProformaToInvoice(database!, { ...value, sourceDocumentId: Number(value.sourceDocumentId) }, user.id)
  }))
  ipcMain.handle('documents:createOrderForm', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const value = input as CreateOrderFormInput | null
    if (!value || !Number.isInteger(Number(value.recordId))) throw new Error('INVALID_INPUT')
    return createOrderFormFromOrder(database!, { ...value, recordId: Number(value.recordId) }, user.id)
  }))
  ipcMain.handle('documents:createDeliveryNote', (_event, input: unknown) => toIpcResult(() => {
    const user = requireSessionUser()
    const value = input as CreateDeliveryNoteInput | null
    if (!value || !Number.isInteger(Number(value.recordId))) throw new Error('INVALID_INPUT')
    return createDeliveryNoteFromOrder(database!, { ...value, recordId: Number(value.recordId) }, user.id)
  }))
  ipcMain.handle('documents:exportPdf', (_event, id: unknown) => toIpcResult(async () => {
    requireSessionUser()
    if (!mainWindow) throw new Error('INVALID_INPUT')
    const doc = getDocument(database!, Number(id))
    if (!doc) throw new Error('DOCUMENT_NOT_FOUND')
    return exportDocumentPdf(mainWindow, doc)
  }))
  ipcMain.handle('documents:print', (_event, id: unknown) => toIpcResult(async () => {
    requireSessionUser()
    if (!mainWindow) throw new Error('INVALID_INPUT')
    const doc = getDocument(database!, Number(id))
    if (!doc) throw new Error('DOCUMENT_NOT_FOUND')
    return printDocument(mainWindow, doc)
  }))
  const backupDirectory = path.join(app.getPath('userData'), 'backups')
  const makeBackup = async () => {
    const file = await createBackup(database!, backupDirectory)
    applyRetention(backupDirectory)
    const driveDirectory = getSettings(database!).backup_dir_drive
    if (driveDirectory) copyBackupToDirectory(file, driveDirectory)
    return file
  }
  ipcMain.handle('backup:now', () => toIpcResult(async () => { requireSessionUser(); return makeBackup() }))
  ipcMain.handle('backup:list', () => toIpcResult(() => { requireSessionUser(); return listBackups(backupDirectory) }))
  ipcMain.handle('backup:health', () => toIpcResult(() => { requireSessionUser(); return backupHealth(backupDirectory) }))
  ipcMain.handle('backup:restore', (_event, file: unknown) => toIpcResult(() => {
    requireSessionUser()
    if (typeof file !== 'string' || !existsSync(file) || !validateBackup(file)) throw new Error('INVALID_BACKUP')
    const live = path.join(app.getPath('userData'), 'data', 'records.db')
    database?.close()
    copyFileSync(file, live)
    app.relaunch(); app.exit(0)
    return true
  }))
  setInterval(() => { if (database) void makeBackup().catch(() => undefined) }, 60 * 60 * 1000).unref()
})

app.on('second-instance', () => mainWindow?.focus())
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => database?.close())
