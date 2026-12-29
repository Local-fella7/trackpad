export interface IpcError { code: string; message: string }
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

export function asIpcError(error: unknown): IpcError {
  const code = error instanceof Error ? error.message : 'UNEXPECTED_ERROR'
  const messages: Record<string, string> = {
    INVALID_INPUT: 'Please check the information you entered.',
    INVALID_RECORD: 'Please check the order details and items you entered.',
    INVALID_PAYMENT: 'Please enter a valid payment amount and date.',
    PAYMENT_EXCEEDS_BALANCE: 'The payment amount cannot exceed the remaining order balance.',
    PAID_RECORD_LOCKED: 'Paid orders are locked from financial edits.',
    INVALID_CREDENTIALS: 'The username or password is incorrect.',
    LOGIN_THROTTLED: 'Too many attempts. Please wait 30 seconds and try again.',
    SETUP_ALREADY_COMPLETE: 'A user has already been created.',
    NOT_LOGGED_IN: 'Please log in to continue.',
    PDF_EXPORT_FAILED: 'Could not create the PDF report. Please try again.',
    PDF_RENDER_FAILED: 'The report could not be rendered as a PDF. Please try again.',
    PDF_WRITE_FAILED: 'The PDF file could not be saved.',
    REPORT_STORAGE_FAILED: 'Could not create Documents\\Trackpad\\Reports. Check that the Documents folder is available and writable.',
    REPORT_RENDER_FAILED: 'The report could not be prepared for PDF or printing.',
    PRINT_FAILED: 'The report could not be sent to the printer.',
    REPORT_FILE_NOT_FOUND: 'The saved report could not be found.',
    SEQUENCE_NOT_CONFIGURED: 'Please set a starting document number before generating your first document.',
    INVALID_SEQUENCE_START: 'Please enter a valid starting number (1 or greater).',
    ORDER_NOT_FOUND: 'The selected order could not be found.',
    ORDER_HAS_NO_ITEMS: 'This order has no line items. Add items to the order first.',
    DOCUMENT_NOT_FOUND: 'The requested document could not be found.',
    INVALID_EXPENSE: 'Please enter a valid expense title, date, amount, type, and payment mode.',
    FUTURE_EXPENSE_DATE: 'Expense date cannot be in the future. Please select today or an earlier date.',
    EXPENSE_NOT_FOUND: 'The requested expense could not be found.',
    SECURITY_QUESTIONS_NOT_SET: 'No security questions are configured for this account. Use your recovery key instead.',
    INVALID_SECURITY_ANSWERS: 'The security question answers do not match. Please try again.',
  }
  return { code, message: messages[code] ?? 'Something went wrong. Please try again.' }
}

export async function toIpcResult<T>(operation: () => T | Promise<T>): Promise<IpcResult<T>> {
  try { return { ok: true, data: await operation() } } catch (error) { return { ok: false, error: asIpcError(error) } }
}
