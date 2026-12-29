export const migrations = [
  `
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE statuses (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      color TEXT NOT NULL DEFAULT '#64748b',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      exclude_from_totals INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE records (
      id INTEGER PRIMARY KEY,
      record_date TEXT NOT NULL,
      record_number TEXT,
      client_name TEXT NOT NULL,
      contacts TEXT,
      location TEXT,
      source_of_info TEXT,
      proforma_no TEXT,
      invoice_no TEXT,
      event_date TEXT,
      order_form_no TEXT,
      delivery_form_no TEXT,
      status_id INTEGER NOT NULL REFERENCES statuses(id),
      currency TEXT NOT NULL DEFAULT 'TZS',
      tax_rate_bp INTEGER NOT NULL DEFAULT 0,
      subtotal_minor INTEGER NOT NULL DEFAULT 0,
      tax_minor INTEGER NOT NULL DEFAULT 0,
      grand_total_minor INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE record_items (
      id INTEGER PRIMARY KEY,
      record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
      line_no INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity_x100 INTEGER NOT NULL DEFAULT 100,
      unit_price_minor INTEGER NOT NULL DEFAULT 0,
      line_total_minor INTEGER NOT NULL DEFAULT 0,
      UNIQUE(record_id, line_no)
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE proof_runs (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL DEFAULT (datetime('now')),
      user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT
    );
    CREATE INDEX idx_records_date ON records(record_date) WHERE deleted_at IS NULL;
    CREATE INDEX idx_records_status ON records(status_id);
    CREATE INDEX idx_records_client ON records(client_name COLLATE NOCASE);
    CREATE INDEX idx_records_event ON records(event_date);
    CREATE INDEX idx_records_invoice ON records(invoice_no);
    CREATE INDEX idx_records_proforma ON records(proforma_no);
    CREATE INDEX idx_items_record ON record_items(record_id);
    INSERT INTO statuses (name, color, sort_order, is_default, exclude_from_totals) VALUES
      ('Pending', '#d97706', 1, 1, 0), ('Confirmed', '#0ea5e9', 2, 0, 0),
      ('Proforma Sent', '#8b5cf6', 3, 0, 0), ('Invoiced', '#6366f1', 4, 0, 0),
      ('Paid', '#16a34a', 5, 0, 0), ('Delivered', '#0d9488', 6, 0, 0),
      ('Cancelled', '#dc2626', 7, 0, 1);
    INSERT INTO settings (key, value) VALUES
      ('currency', 'TZS'), ('tax_rate_bp', '0'), ('language', 'en'), ('autolock_minutes', '0');
  `,
  `
    ALTER TABLE records ADD COLUMN confirmed_at TEXT;
    ALTER TABLE records ADD COLUMN paid_at TEXT;
    ALTER TABLE records ADD COLUMN delivered_at TEXT;
    UPDATE records SET confirmed_at = updated_at WHERE status_id IN (SELECT id FROM statuses WHERE name IN ('Confirmed','Paid','Delivered'));
    UPDATE records SET paid_at = updated_at WHERE status_id IN (SELECT id FROM statuses WHERE name IN ('Paid','Delivered'));
    UPDATE records SET delivered_at = updated_at WHERE status_id IN (SELECT id FROM statuses WHERE name = 'Delivered');
    CREATE INDEX idx_records_paid ON records(paid_at);
    CREATE INDEX idx_records_delivery_ready ON records(confirmed_at, delivered_at, event_date);
  `,
  `
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY,
      record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
      amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
      payment_date TEXT NOT NULL,
      method TEXT,
      reference TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payments_record ON payments(record_id);
  `,
  `
    UPDATE records SET status_id = (SELECT id FROM statuses WHERE LOWER(name)='confirmed')
      WHERE status_id IN (SELECT id FROM statuses WHERE LOWER(name) IN ('paid','delivered','proforma sent','invoiced'));
    UPDATE statuses SET is_active=0 WHERE LOWER(name) NOT IN ('pending','confirmed','cancelled');
    INSERT OR IGNORE INTO statuses (name,color,sort_order,is_default,is_active,exclude_from_totals)
      SELECT 'Pending','#d97706',1,1,1,0 WHERE NOT EXISTS (SELECT 1 FROM statuses WHERE LOWER(name)='pending');
    INSERT OR IGNORE INTO statuses (name,color,sort_order,is_default,is_active,exclude_from_totals)
      SELECT 'Confirmed','#0ea5e9',2,0,1,0 WHERE NOT EXISTS (SELECT 1 FROM statuses WHERE LOWER(name)='confirmed');
    INSERT OR IGNORE INTO statuses (name,color,sort_order,is_default,is_active,exclude_from_totals)
      SELECT 'Cancelled','#dc2626',3,0,1,1 WHERE NOT EXISTS (SELECT 1 FROM statuses WHERE LOWER(name)='cancelled');
    UPDATE records SET status_id = (SELECT id FROM statuses WHERE LOWER(name)='pending') WHERE status_id IN (SELECT id FROM statuses WHERE LOWER(name) NOT IN ('pending','confirmed','cancelled') AND is_active=0);
  `,
  `
    ALTER TABLE records ADD COLUMN discount_minor INTEGER NOT NULL DEFAULT 0;
    UPDATE records SET record_number = 'ORD-' || SUBSTR(record_number, 5) WHERE record_number GLOB 'REC-[0-9]*';
    INSERT OR IGNORE INTO statuses (name, color, sort_order, is_default, is_active, exclude_from_totals)
      SELECT 'Completed', '#2d504a', 3, 0, 1, 0 WHERE NOT EXISTS (SELECT 1 FROM statuses WHERE LOWER(name) = 'completed');
    UPDATE statuses SET is_active = 1, color = '#43766C', sort_order = 2 WHERE LOWER(name) = 'confirmed';
    UPDATE statuses SET is_active = 1, color = '#B19470', sort_order = 1 WHERE LOWER(name) = 'pending';
    UPDATE statuses SET is_active = 1, color = '#2d504a', sort_order = 3 WHERE LOWER(name) = 'completed';
    UPDATE statuses SET is_active = 1, color = '#76453B', sort_order = 4, exclude_from_totals = 1 WHERE LOWER(name) = 'cancelled';
    UPDATE statuses SET is_active = 0 WHERE LOWER(name) NOT IN ('pending', 'confirmed', 'completed', 'cancelled');
  `,
  `
    CREATE TABLE IF NOT EXISTS document_sequences (
      sequence_group TEXT PRIMARY KEY CHECK (sequence_group IN ('proforma_invoice', 'order_form', 'delivery_note')),
      start_number INTEGER,
      next_number INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO document_sequences (sequence_group, start_number, next_number) VALUES
      ('proforma_invoice', NULL, NULL),
      ('order_form', NULL, NULL),
      ('delivery_note', NULL, NULL);
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('proforma', 'invoice', 'order_form', 'delivery_note')),
      sequence_group TEXT NOT NULL CHECK (sequence_group IN ('proforma_invoice', 'order_form', 'delivery_note')),
      doc_number TEXT NOT NULL,
      doc_number_int INTEGER NOT NULL,
      record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
      parent_document_id INTEGER REFERENCES documents(id),
      issue_date TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT,
      alt_phone TEXT,
      location TEXT,
      event_date TEXT,
      setup_date TEXT,
      takedown_date TEXT,
      event_colors TEXT,
      show_prices INTEGER NOT NULL DEFAULT 1,
      subtotal_minor INTEGER NOT NULL DEFAULT 0,
      discount_minor INTEGER NOT NULL DEFAULT 0,
      grand_total_minor INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      items_json TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(sequence_group, doc_number)
    );
    CREATE INDEX IF NOT EXISTS idx_documents_type ON documents(doc_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_documents_record ON documents(record_id);
    CREATE INDEX IF NOT EXISTS idx_documents_seq_num ON documents(sequence_group, doc_number_int);
  `,
  `
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
      expense_type TEXT NOT NULL,
      description TEXT,
      payment_mode TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_expenses_type ON expenses(expense_type) WHERE deleted_at IS NULL;
  `,
  `
    ALTER TABLE users ADD COLUMN security_q1 TEXT;
    ALTER TABLE users ADD COLUMN security_a1_hash TEXT;
    ALTER TABLE users ADD COLUMN security_q2 TEXT;
    ALTER TABLE users ADD COLUMN security_a2_hash TEXT;
  `,
]
