const { Client, Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const rawDbUrl = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/carniceria_db';

function stripChannelBinding(url) {
  return url.replace(/([?&])channel_binding=[^&]*(&?)/i, (m, p1, p2) =>
    p1 === '?' && p2 ? '?' : p2 ? p1 : ''
  );
}

function needsSSL(url) {
  return process.env.DB_SSL === 'true' || /sslmode=require|neon\.tech|render\.com|supabase\.co/i.test(url);
}

function getDbNameFromUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.pathname.replace(/^\//, '') || process.env.DB_NAME || 'carniceria_db';
  } catch {
    return process.env.DB_NAME || 'carniceria_db';
  }
}

function replaceDbInUrl(url, newDbName) {
  const parsed = new URL(url);
  parsed.pathname = `/${newDbName}`;
  return stripChannelBinding(parsed.toString());
}

const DATABASE_URL = stripChannelBinding(rawDbUrl);
const DB_NAME = getDbNameFromUrl(DATABASE_URL);

async function ensureDatabaseExists() {
  // First check if target database is already reachable directly (common on Neon/managed DBs)
  const directClient = new Client({
    connectionString: DATABASE_URL,
    ssl: needsSSL(DATABASE_URL) ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 15000,
  });

  try {
    await directClient.connect();
    await directClient.end();
    console.log(`Database "${DB_NAME}" is already reachable.`);
    return;
  } catch (err) {
    try {
      await directClient.end();
    } catch {
      // ignore
    }
    // 3D000 = invalid_catalog_name (database does not exist yet)
    if (err.code !== '3D000') {
      throw err;
    }
    console.log(`Database "${DB_NAME}" does not exist yet. Attempting to create it...`);
  }

  // Try admin DBs: explicit PG_ADMIN_URL, then neondb (for Neon), then postgres
  const candidates = [];
  if (process.env.PG_ADMIN_URL) candidates.push(stripChannelBinding(process.env.PG_ADMIN_URL));
  if (/neon\.tech/i.test(DATABASE_URL)) {
    candidates.push(replaceDbInUrl(DATABASE_URL, 'neondb'));
  }
  candidates.push(replaceDbInUrl(DATABASE_URL, 'postgres'));

  let lastErr = null;
  for (const adminUrl of candidates) {
    const client = new Client({
      connectionString: adminUrl,
      ssl: needsSSL(adminUrl) ? { rejectUnauthorized: false } : false,
      connectionTimeoutMillis: 15000,
    });
    try {
      await client.connect();
      const res = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
      if (res.rowCount === 0) {
        await client.query(`CREATE DATABASE "${DB_NAME}"`);
        console.log(`Database "${DB_NAME}" created successfully.`);
      } else {
        console.log(`Database "${DB_NAME}" already exists.`);
      }
      await client.end();
      return;
    } catch (e) {
      lastErr = e;
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }

  throw lastErr || new Error(`Could not create database "${DB_NAME}".`);
}

const schemaSQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(120) UNIQUE NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'cajero' CHECK (role IN ('admin', 'cajero', 'almacen')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  contact_name VARCHAR(120),
  phone VARCHAR(40),
  email VARCHAR(120),
  address TEXT,
  tax_id VARCHAR(40),
  category VARCHAR(80) DEFAULT 'Carnes',
  payment_terms VARCHAR(80) DEFAULT 'Contado',
  balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(40) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  main_group VARCHAR(30) NOT NULL DEFAULT 'Carne' CHECK (main_group IN ('Carne', 'Productos Extras')),
  category VARCHAR(80) NOT NULL DEFAULT 'Res',
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  cost_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  sale_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  wholesale_cost NUMERIC(10,2),
  wholesale_price NUMERIC(10,2),
  wholesale_min_qty NUMERIC(12,3) NOT NULL DEFAULT 5,
  stock NUMERIC(12,3) NOT NULL DEFAULT 0,
  min_stock NUMERIC(12,3) NOT NULL DEFAULT 5,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(40),
  email VARCHAR(120),
  address TEXT,
  tax_id VARCHAR(40),
  customer_type VARCHAR(40) NOT NULL DEFAULT 'Minorista',
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  folio VARCHAR(40) UNIQUE NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(150) NOT NULL DEFAULT 'Público General',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(40) NOT NULL DEFAULT 'Efectivo',
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  change_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'completada' CHECK (status IN ('completada', 'cancelada')),
  notes TEXT,
  sale_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(150) NOT NULL,
  product_group VARCHAR(30) NOT NULL DEFAULT 'Carne',
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  quantity NUMERIC(12,3) NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  cost_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  movement_type VARCHAR(20) NOT NULL CHECK (movement_type IN ('entrada', 'salida', 'ajuste', 'merma', 'devolucion')),
  quantity NUMERIC(12,3) NOT NULL,
  previous_stock NUMERIC(12,3) NOT NULL,
  new_stock NUMERIC(12,3) NOT NULL,
  reference_type VARCHAR(40),
  reference_id INTEGER,
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supplier_purchases (
  id SERIAL PRIMARY KEY,
  folio VARCHAR(40) UNIQUE NOT NULL,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'parcial', 'pagado')),
  invoice_number VARCHAR(60),
  notes TEXT,
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supplier_purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES supplier_purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  quantity NUMERIC(12,3) NOT NULL,
  unit_cost NUMERIC(10,2) NOT NULL,
  subtotal NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  position VARCHAR(80) NOT NULL,
  phone VARCHAR(40),
  email VARCHAR(120),
  hire_date DATE NOT NULL DEFAULT CURRENT_DATE,
  base_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  pay_frequency VARCHAR(30) NOT NULL DEFAULT 'Quincenal',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payrolls (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  base_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  bonuses NUMERIC(12,2) NOT NULL DEFAULT 0,
  overtime NUMERIC(12,2) NOT NULL DEFAULT 0,
  deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'pagado')),
  paid_at TIMESTAMPTZ,
  payment_method VARCHAR(40) DEFAULT 'Transferencia',
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  category VARCHAR(80) NOT NULL,
  description VARCHAR(255) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL DEFAULT 'Efectivo',
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receipt_ref VARCHAR(80),
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  payroll_id INTEGER REFERENCES payrolls(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  payment_type VARCHAR(20) NOT NULL CHECK (payment_type IN ('proveedor', 'nomina', 'gasto', 'otro')),
  reference_id INTEGER,
  beneficiary VARCHAR(150) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL DEFAULT 'Transferencia',
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reference_code VARCHAR(80),
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS offers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  offer_type VARCHAR(30) NOT NULL DEFAULT 'percentage' CHECK (offer_type IN ('percentage', 'fixed_price', 'fixed_discount')),
  discount_value NUMERIC(10,2) NOT NULL DEFAULT 0,
  scope VARCHAR(30) NOT NULL DEFAULT 'product' CHECK (scope IN ('product', 'group', 'category', 'all')),
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  target_group VARCHAR(40),
  target_category VARCHAR(80),
  min_quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_sessions (
  id SERIAL PRIMARY KEY,
  folio VARCHAR(40) UNIQUE NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'abierta' CHECK (status IN ('abierta', 'cerrada', 'cancelada')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  total_items INTEGER NOT NULL DEFAULT 0,
  total_quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
  total_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  payable_folios TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS inventory_session_items (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(150) NOT NULL,
  sku VARCHAR(40),
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  movement_type VARCHAR(20) NOT NULL DEFAULT 'entrada',
  quantity NUMERIC(12,3) NOT NULL,
  unit_cost NUMERIC(10,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent column upgrades for existing databases
ALTER TABLE products ADD COLUMN IF NOT EXISTS wholesale_cost NUMERIC(10,2);
ALTER TABLE products ADD COLUMN IF NOT EXISTS wholesale_price NUMERIC(10,2);
ALTER TABLE products ADD COLUMN IF NOT EXISTS wholesale_min_qty NUMERIC(12,3) NOT NULL DEFAULT 5;

ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS pricing_tier VARCHAR(30) DEFAULT 'regular';
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS offer_name VARCHAR(150);
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS original_price NUMERIC(10,2);

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS session_id INTEGER REFERENCES inventory_sessions(id) ON DELETE SET NULL;
ALTER TABLE supplier_purchases ADD COLUMN IF NOT EXISTS inventory_session_id INTEGER REFERENCES inventory_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_products_group ON products(main_group);
CREATE INDEX IF NOT EXISTS idx_products_stock ON products(stock, min_stock);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_offers_active_dates ON offers(active, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_inv_sessions_status ON inventory_sessions(status);
CREATE INDEX IF NOT EXISTS idx_inv_session_items_session ON inventory_session_items(session_id);
`;

async function seedData(pool) {
  const userCheck = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
  if (userCheck.rows[0].cnt > 0) {
    console.log('Seed data already present, skipping seed.');
    return;
  }

  console.log('Seeding initial data for Carnicería Suprema...');

  const adminHash = await bcrypt.hash('admin123', 10);
  const cajeroHash = await bcrypt.hash('cajero123', 10);
  const almacenHash = await bcrypt.hash('almacen123', 10);

  const usersRes = await pool.query(
    `INSERT INTO users (username, email, full_name, password_hash, role) VALUES
      ('admin', 'admin@carniceriasuprema.com', 'Carlos Mendoza (Administrador)', $1, 'admin'),
      ('cajero', 'cajero@carniceriasuprema.com', 'Lucía Ramírez (Cajera)', $2, 'cajero'),
      ('almacen', 'almacen@carniceriasuprema.com', 'Jorge Navarro (Almacén)', $3, 'almacen')
     RETURNING id, username`,
    [adminHash, cajeroHash, almacenHash]
  );
  const adminId = usersRes.rows[0].id;
  const cajeroId = usersRes.rows[1].id;

  const suppliersRes = await pool.query(
    `INSERT INTO suppliers (name, contact_name, phone, email, address, tax_id, category, payment_terms, balance, notes) VALUES
      ('Ganadera El Norte S.A.', 'Ing. Roberto Garza', '81-8340-1122', 'ventas@ganaderaelnorte.mx', 'Carr. Nacional Km 14, Monterrey', 'GEN980412AB1', 'Res y Cortes Finos', 'Crédito 15 días', 18500.00, 'Entregas lunes y jueves 6:00 AM'),
      ('Porcícola San Marcos', 'Martha Salinas', '81-8210-4455', 'pedidos@porcicolasanmarcos.mx', 'Parque Industrial Apodaca #45', 'PSM040821CD4', 'Cerdo y Embutidos', 'Crédito 7 días', 6400.00, 'Canal fresco y cortes empacados al vacío'),
      ('Avícola Valle Dorado', 'Luis Treviño', '81-8190-7788', 'contacto@valledorado.mx', 'Blvd. Díaz Ordaz 902', 'AVD110315EF8', 'Pollo y Aves', 'Contado', 0.00, 'Entrega diaria temprana'),
      ('Distribuidora El Asador', 'Sofía Herrera', '81-8400-3321', 'sophia@elasador.mx', 'Av. Ruiz Cortines 2210', 'DEA150620GH2', 'Productos Extras', 'Crédito 15 días', 3200.00, 'Carbón mezquite, salsas, especias y tortillas')
     RETURNING id, name`
  );
  const [supRes, supCerdo, supPollo, supExtras] = suppliersRes.rows.map((r) => r.id);

  const productsData = [
    ['CAR-RES-001', 'Arrachera Marinada Premium', 'Carne', 'Res', 'kg', 195.00, 289.00, 32.5, 12.0, supRes],
    ['CAR-RES-002', 'Rib Eye Nacional Choice', 'Carne', 'Res', 'kg', 250.00, 365.00, 6.2, 10.0, supRes],
    ['CAR-RES-003', 'Diezmillo sin Hueso', 'Carne', 'Res', 'kg', 148.00, 215.00, 48.0, 15.0, supRes],
    ['CAR-RES-004', 'Molida Especial 90/10', 'Carne', 'Res', 'kg', 128.00, 189.00, 29.0, 15.0, supRes],
    ['CAR-RES-005', 'Bistec de Res Suave', 'Carne', 'Res', 'kg', 142.00, 205.00, 7.5, 12.0, supRes],
    ['CAR-RES-006', 'Costilla Cargada de Res', 'Carne', 'Res', 'kg', 135.00, 198.00, 24.0, 10.0, supRes],
    ['CAR-RES-007', 'T-Bone Steak', 'Carne', 'Res', 'kg', 230.00, 340.00, 14.5, 8.0, supRes],
    ['CAR-CER-001', 'Chuleta de Cerdo Natural', 'Carne', 'Cerdo', 'kg', 88.00, 132.00, 35.0, 12.0, supCerdo],
    ['CAR-CER-002', 'Costilla de Cerdo BBQ', 'Carne', 'Cerdo', 'kg', 98.00, 149.00, 4.0, 10.0, supCerdo],
    ['CAR-CER-003', 'Pierna de Cerdo en Trozo', 'Carne', 'Cerdo', 'kg', 82.00, 124.00, 28.0, 10.0, supCerdo],
    ['CAR-POL-001', 'Pechuga de Pollo Sin Hueso', 'Carne', 'Pollo', 'kg', 85.00, 129.00, 41.0, 15.0, supPollo],
    ['CAR-POL-002', 'Alitas Naturales', 'Carne', 'Pollo', 'kg', 72.00, 112.00, 19.0, 10.0, supPollo],
    ['CAR-EMB-001', 'Chorizo Artesanal de Cerdo', 'Carne', 'Embutidos', 'kg', 92.00, 145.00, 16.5, 8.0, supCerdo],
    ['CAR-EMB-002', 'Salchicha Polaca para Asar', 'Carne', 'Embutidos', 'paquete', 62.00, 95.00, 5.0, 10.0, supCerdo],
    ['EXT-CAR-001', 'Carbón de Mezquite 4 kg', 'Productos Extras', 'Carbón y Asado', 'bolsa', 58.00, 95.00, 42.0, 15.0, supExtras],
    ['EXT-SAL-001', 'Salsa Molcajeteada Verde 500ml', 'Productos Extras', 'Salsas y Condimentos', 'pza', 28.00, 52.00, 26.0, 10.0, supExtras],
    ['EXT-SAL-002', 'Salsa Macha Artesanal 250ml', 'Productos Extras', 'Salsas y Condimentos', 'pza', 42.00, 75.00, 4.0, 8.0, supExtras],
    ['EXT-CON-001', 'Sazonador Parrillero Premium', 'Productos Extras', 'Salsas y Condimentos', 'pza', 36.00, 68.00, 22.0, 8.0, supExtras],
    ['EXT-TOR-001', 'Tortillas de Harina Artesanales 1kg', 'Productos Extras', 'Tortillas y Lácteos', 'paquete', 32.00, 58.00, 30.0, 12.0, supExtras],
    ['EXT-LAC-001', 'Queso Asadero para Fundir 500g', 'Productos Extras', 'Tortillas y Lácteos', 'paquete', 55.00, 89.00, 18.0, 8.0, supExtras],
    ['EXT-BEB-001', 'Refresco Familiar 2L', 'Productos Extras', 'Bebidas', 'pza', 24.00, 42.00, 35.0, 12.0, supExtras],
  ];

  const insertedProducts = [];
  for (const p of productsData) {
    const r = await pool.query(
      `INSERT INTO products (sku, name, main_group, category, unit, cost_price, sale_price, stock, min_stock, supplier_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      p
    );
    insertedProducts.push(r.rows[0]);
  }

  const customersRes = await pool.query(
    `INSERT INTO customers (name, phone, email, address, tax_id, customer_type, notes) VALUES
      ('Restaurante El Mesón Norteño', '81-8312-9090', 'compras@mesonnorteno.mx', 'Av. Vasconcelos 410, San Pedro', 'RMN120510KL3', 'Restaurante', 'Compra arrachera y rib eye cada viernes'),
      ('Taquería Los Compadres', '81-8145-2211', 'tacos.compadres@gmail.com', 'Calle Hidalgo 88, Centro', 'TLC190301MN7', 'Restaurante', 'Pedido diario de diezmillo y bistec'),
      ('María Elena Vázquez', '81-1554-7821', 'me.vazquez@hotmail.com', 'Col. Cumbres 3er Sector #214', '', 'Minorista', 'Cliente frecuente fin de semana'),
      ('Alejandro Domínguez', '81-2089-6630', 'alex.dominguez@gmail.com', 'Col. Contry Sol #119', 'DOMA850912QR1', 'Minorista', 'Prefiere cortes gruesos 1.5 pulgadas'),
      ('Banquetes La Hacienda', '81-8390-5500', 'eventos@lahacienda.mx', 'Av. Alfonso Reyes 1400', 'BLH090722ST5', 'Mayorista', 'Pedidos grandes para eventos sábados')
     RETURNING id, name`
  );
  const customers = customersRes.rows;

  const employeesRes = await pool.query(
    `INSERT INTO employees (full_name, position, phone, email, hire_date, base_salary, pay_frequency, notes) VALUES
      ('Martín Morales', 'Maestro Carnicero', '81-1022-3344', 'martin.m@carniceriasuprema.com', '2023-03-15', 7800.00, 'Quincenal', 'Especialista en cortes finos'),
      ('Lucía Ramírez', 'Cajera Principal', '81-2033-4455', 'lucia.r@carniceriasuprema.com', '2024-01-10', 5600.00, 'Quincenal', 'Turno matutino'),
      ('Jorge Navarro', 'Encargado de Almacén y Cámaras', '81-3044-5566', 'jorge.n@carniceriasuprema.com', '2023-09-01', 6200.00, 'Quincenal', 'Control de cadena de frío e inventarios'),
      ('Pedro Castillo', 'Ayudante de Carnicería', '81-4055-6677', 'pedro.c@carniceriasuprema.com', '2025-02-01', 4800.00, 'Quincenal', 'Despacho y limpieza'),
      ('Ana Sofía López', 'Repartidora y Pedidos', '81-5066-7788', 'ana.l@carniceriasuprema.com', '2025-06-15', 5100.00, 'Quincenal', 'Entregas a restaurantes')
     RETURNING id, full_name, base_salary`
  );
  const employees = employeesRes.rows;

  // Generate 45 days of historical sales inside a single transaction for speed over remote Neon latency!
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let folioCounter = 1001;
    const paymentMethods = ['Efectivo', 'Tarjeta', 'Transferencia'];
    const now = new Date();

    let seed = 42;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let daysAgo = 44; daysAgo >= 0; daysAgo--) {
      const dayDate = new Date(now);
      dayDate.setDate(now.getDate() - daysAgo);
      const dow = dayDate.getDay();
      const isWeekend = dow === 5 || dow === 6 || dow === 0;
      const growthFactor = 1 + ((44 - daysAgo) / 44) * 0.28;
      const baseTxCount = isWeekend ? 7 : 4;
      const txCount = Math.max(2, Math.round(baseTxCount * growthFactor * (0.85 + rand() * 0.35)));

      for (let t = 0; t < txCount; t++) {
        const txTime = new Date(dayDate);
        const hour = 8 + Math.floor(rand() * 11);
        const min = Math.floor(rand() * 60);
        txTime.setHours(hour, min, 0, 0);
        if (txTime > now) txTime.setTime(now.getTime() - Math.floor(rand() * 3600000));

        let customerId = null;
        let customerName = 'Público General';
        if (rand() < 0.4) {
          const c = customers[Math.floor(rand() * customers.length)];
          customerId = c.id;
          customerName = c.name;
        }

        const itemCount = 1 + Math.floor(rand() * 4);
        const chosenIds = new Set();
        const items = [];
        let subtotal = 0;

        for (let i = 0; i < itemCount; i++) {
          const prodIndex =
            rand() < 0.72
              ? Math.floor(rand() * 14)
              : 14 + Math.floor(rand() * (insertedProducts.length - 14));
          const prod = insertedProducts[prodIndex];
          if (chosenIds.has(prod.id)) continue;
          chosenIds.add(prod.id);

          const isKg = prod.unit === 'kg';
          const rawQty = isKg
            ? Math.round((0.5 + rand() * (isWeekend ? 3.5 : 2.0)) * 4) / 4
            : 1 + Math.floor(rand() * 3);
          const lineSub = Number((rawQty * Number(prod.sale_price)).toFixed(2));
          subtotal += lineSub;
          items.push({ prod, qty: rawQty, lineSub });
        }

        if (items.length === 0) continue;

        const discount = rand() < 0.12 ? Number((subtotal * 0.05).toFixed(2)) : 0;
        const total = Number((subtotal - discount).toFixed(2));
        const pm = paymentMethods[Math.floor(rand() * paymentMethods.length)];
        const folio = `V-${folioCounter++}`;

        const saleRes = await client.query(
          `INSERT INTO sales (folio, customer_id, customer_name, user_id, subtotal, discount, total, payment_method, amount_paid, change_amount, status, sale_date, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,'completada',$10,$10) RETURNING id`,
          [folio, customerId, customerName, t % 2 === 0 ? cajeroId : adminId, subtotal, discount, total, pm, total, txTime]
        );
        const saleId = saleRes.rows[0].id;

        for (const it of items) {
          await client.query(
            `INSERT INTO sale_items (sale_id, product_id, product_name, product_group, unit, quantity, unit_price, cost_price, subtotal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [saleId, it.prod.id, it.prod.name, it.prod.main_group, it.prod.unit, it.qty, it.prod.sale_price, it.prod.cost_price, it.lineSub]
          );
        }
      }
    }

    for (let i = 0; i < 8; i++) {
      const p = insertedProducts[i];
      await client.query(
        `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, notes, user_id, created_at)
         VALUES ($1, 'entrada', 25, $2, $3, 'compra_inicial', 'Abastecimiento inicial de cámara fría', $4, NOW() - INTERVAL '3 days')`,
        [p.id, Math.max(0, Number(p.stock) - 25), p.stock, adminId]
      );
    }

    const pur1 = await client.query(
      `INSERT INTO supplier_purchases (folio, supplier_id, user_id, total, paid_amount, status, invoice_number, notes, purchase_date)
       VALUES ('OC-2001', $1, $2, 32500.00, 14000.00, 'parcial', 'FAC-GN-8841', 'Res canal y cortes Choice semanal', NOW() - INTERVAL '6 days') RETURNING id`,
      [supRes, adminId]
    );
    await client.query(
      `INSERT INTO supplier_purchase_items (purchase_id, product_id, quantity, unit_cost, subtotal) VALUES
        ($1, $2, 80, 195.00, 15600.00),
        ($1, $3, 67.6, 250.00, 16900.00)`,
      [pur1.rows[0].id, insertedProducts[0].id, insertedProducts[1].id]
    );
    await client.query(
      `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, payment_date, reference_code, notes, user_id)
       VALUES ('proveedor', $1, 'Ganadera El Norte S.A.', 14000.00, 'Transferencia', NOW() - INTERVAL '4 days', 'SPEI-99210', 'Abono inicial factura FAC-GN-8841', $2)`,
      [pur1.rows[0].id, adminId]
    );

    const pur2 = await client.query(
      `INSERT INTO supplier_purchases (folio, supplier_id, user_id, total, paid_amount, status, invoice_number, notes, purchase_date)
       VALUES ('OC-2002', $1, $2, 6400.00, 0.00, 'pendiente', 'FAC-SM-4410', 'Surtido de chuleta, costilla y embutidos', NOW() - INTERVAL '3 days') RETURNING id`,
      [supCerdo, adminId]
    );
    await client.query(
      `INSERT INTO supplier_purchase_items (purchase_id, product_id, quantity, unit_cost, subtotal) VALUES
        ($1, $2, 50, 88.00, 4400.00),
        ($1, $3, 21.74, 92.00, 2000.00)`,
      [pur2.rows[0].id, insertedProducts[7].id, insertedProducts[12].id]
    );

    const pur3 = await client.query(
      `INSERT INTO supplier_purchases (folio, supplier_id, user_id, total, paid_amount, status, invoice_number, notes, purchase_date)
       VALUES ('OC-2003', $1, $2, 3200.00, 0.00, 'pendiente', 'FAC-EA-1209', 'Carbón mezquite, salsas y sazonadores', NOW() - INTERVAL '2 days') RETURNING id`,
      [supExtras, adminId]
    );
    await client.query(
      `INSERT INTO supplier_purchase_items (purchase_id, product_id, quantity, unit_cost, subtotal) VALUES
        ($1, $2, 40, 58.00, 2320.00),
        ($1, $3, 24.44, 36.00, 880.00)`,
      [pur3.rows[0].id, insertedProducts[14].id, insertedProducts[17].id]
    );

    for (const emp of employees) {
      const base = Number(emp.base_salary);
      const bonus = emp.full_name.includes('Martín') ? 600 : 300;
      const net = base + bonus;
      const pPaid = await client.query(
        `INSERT INTO payrolls (employee_id, period_start, period_end, base_amount, bonuses, overtime, deductions, net_total, status, paid_at, payment_method, notes, user_id)
         VALUES ($1, CURRENT_DATE - 20, CURRENT_DATE - 6, $2, $3, 0, 0, $4, 'pagado', NOW() - INTERVAL '5 days', 'Transferencia', 'Nómina quincenal anterior', $5) RETURNING id`,
        [emp.id, base, bonus, net, adminId]
      );
      await client.query(
        `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, payment_date, reference_code, notes, user_id)
         VALUES ('nomina', $1, $2, $3, 'Transferencia', NOW() - INTERVAL '5 days', $4, 'Pago de nómina quincenal', $5)`,
        [pPaid.rows[0].id, emp.full_name, net, `NOM-${pPaid.rows[0].id}`, adminId]
      );
      await client.query(
        `INSERT INTO expenses (category, description, amount, payment_method, expense_date, receipt_ref, payroll_id, user_id)
         VALUES ('Nómina', $1, $2, 'Transferencia', CURRENT_DATE - 5, $3, $4, $5)`,
        [`Pago nómina - ${emp.full_name}`, net, `NOM-${pPaid.rows[0].id}`, pPaid.rows[0].id, adminId]
      );

      await client.query(
        `INSERT INTO payrolls (employee_id, period_start, period_end, base_amount, bonuses, overtime, deductions, net_total, status, payment_method, notes, user_id)
         VALUES ($1, CURRENT_DATE - 5, CURRENT_DATE + 9, $2, 0, 0, 0, $2, 'pendiente', 'Transferencia', 'Nómina en curso', $3)`,
        [emp.id, base, adminId]
      );
    }

    const expensesSeed = [
      ['Renta', 'Renta mensual local comercial y bodega', 18500.00, 'Transferencia', 10, 'REC-RENTA-12'],
      ['Electricidad y Refrigeración', 'Recibo CFE cámaras frigoríficas y vitrinas', 8420.50, 'Transferencia', 8, 'CFE-981122'],
      ['Insumos y Empaque', 'Bolsas al vacío, charolas térmicas y papel carnicero', 3150.00, 'Tarjeta', 6, 'TK-EMP-402'],
      ['Mantenimiento', 'Servicio preventivo sierra sinfín y molino de carne', 2400.00, 'Efectivo', 4, 'MNT-2026-11'],
      ['Transporte y Gasolina', 'Combustible camioneta refrigerada repartos', 1850.00, 'Tarjeta', 2, 'GAS-7731'],
      ['Insumos y Empaque', 'Artículos de sanitización y grado alimenticio', 1120.00, 'Efectivo', 1, 'SAN-109'],
    ];

    for (const [cat, desc, amt, pm, daysAgo, ref] of expensesSeed) {
      const expRes = await client.query(
        `INSERT INTO expenses (category, description, amount, payment_method, expense_date, receipt_ref, user_id)
         VALUES ($1,$2,$3,$4,CURRENT_DATE - $5::int,$6,$7) RETURNING id`,
        [cat, desc, amt, pm, daysAgo, ref, adminId]
      );
      await client.query(
        `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, payment_date, reference_code, notes, user_id)
         VALUES ('gasto', $1, $2, $3, $4, NOW() - ($5::int || ' days')::interval, $6, $7, $8)`,
        [expRes.rows[0].id, cat, amt, pm, daysAgo, ref, desc, adminId]
      );
    }

    await client.query('COMMIT');
    console.log('Seed completed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function seedWholesaleAndOffers(pool) {
  // Populate sensible default wholesale cost & sale price where not yet set
  await pool.query(
    `UPDATE products
     SET wholesale_cost = COALESCE(wholesale_cost, ROUND(cost_price * 0.92, 2)),
         wholesale_price = COALESCE(wholesale_price, ROUND(sale_price * 0.88, 2)),
         wholesale_min_qty = COALESCE(wholesale_min_qty, CASE WHEN unit = 'kg' THEN 5 ELSE 6 END)
     WHERE wholesale_price IS NULL OR wholesale_cost IS NULL`
  );

  const offerCnt = await pool.query('SELECT COUNT(*)::int AS cnt FROM offers');
  if (offerCnt.rows[0].cnt === 0) {
    const arrachera = await pool.query("SELECT id FROM products WHERE sku = 'CAR-RES-001' LIMIT 1");
    const carbon = await pool.query("SELECT id FROM products WHERE sku = 'EXT-CAR-001' LIMIT 1");

    if (arrachera.rowCount > 0) {
      await pool.query(
        `INSERT INTO offers (name, description, offer_type, discount_value, scope, product_id, min_quantity, start_date, end_date, active)
         VALUES ('Especial Parrillero Arrachera', 'Precio especial en Arrachera Marinada Premium', 'fixed_price', 259.00, 'product', $1, 1, CURRENT_DATE - 2, CURRENT_DATE + 30, TRUE)`,
        [arrachera.rows[0].id]
      );
    }

    await pool.query(
      `INSERT INTO offers (name, description, offer_type, discount_value, scope, target_category, min_quantity, start_date, end_date, active)
       VALUES ('Semana del Pollo Fresco 10%', '10% de descuento en toda la categoría Pollo', 'percentage', 10.00, 'category', 'Pollo', 0, CURRENT_DATE - 1, CURRENT_DATE + 20, TRUE)`
    );

    if (carbon.rowCount > 0) {
      await pool.query(
        `INSERT INTO offers (name, description, offer_type, discount_value, scope, product_id, min_quantity, start_date, end_date, active)
         VALUES ('Descuento Carbón 2+ Bolsas', '$15 menos por bolsa al llevar 2 o más', 'fixed_discount', 15.00, 'product', $1, 2, CURRENT_DATE, CURRENT_DATE + 30, TRUE)`,
        [carbon.rows[0].id]
      );
    }
    console.log('Seeded initial wholesale pricing and offers.');
  }
}

async function initDB() {
  await ensureDatabaseExists();
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: needsSSL(DATABASE_URL) ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 15000,
  });
  try {
    await pool.query(schemaSQL);
    console.log('Database schema verified/created.');
    await seedData(pool);
    await seedWholesaleAndOffers(pool);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  initDB()
    .then(() => {
      console.log('Database initialization complete.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database initialization failed:', err);
      process.exit(1);
    });
}

module.exports = { initDB };
