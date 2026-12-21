require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const pool = require('./db/pool');

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const productsRoutes = require('./routes/products');
const customersRoutes = require('./routes/customers');
const salesRoutes = require('./routes/sales');
const reportsRoutes = require('./routes/reports');
const employeesRoutes = require('./routes/employees');
const expensesRoutes = require('./routes/expenses');
const suppliersRoutes = require('./routes/suppliers');
const paymentsRoutes = require('./routes/payments');
const offersRoutes = require('./routes/offers');
const inventorySessionsRoutes = require('./routes/inventorySessions');

const app = express();
const PORT = process.env.PORT || 4100;

app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);

// Dynamic CORS: supports comma-separated CORS_ORIGIN env var, or allows all if unset
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length === 0 ? true : allowedOrigins,
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/api/health', async (req, res) => {
  try {
    const dbRes = await pool.query('SELECT NOW() AS db_time');
    res.json({
      status: 'ok',
      service: 'carniceria-api',
      database: 'connected',
      db_time: dbRes.rows[0].db_time,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      service: 'carniceria-api',
      database: 'disconnected',
      error: err.message,
    });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/employees', employeesRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/suppliers', suppliersRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/offers', offersRoutes);
app.use('/api/inventory-sessions', inventorySessionsRoutes);

// Optional full-stack static serving (ideal for single-service deploy on Render/Railway)
const frontendDistPath = path.resolve(__dirname, '../../frontend/dist');
const shouldServeFrontend =
  process.env.SERVE_FRONTEND === 'true' ||
  (process.env.NODE_ENV === 'production' && fs.existsSync(frontendDistPath));

if (shouldServeFrontend && fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
  app.get(/^\/(?!api).*/, (req, res) => {
    res.sendFile(path.join(frontendDistPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      service: 'Carnicería Suprema API',
      health: '/api/health',
    });
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Error interno del servidor.',
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Carnicería Suprema API running on port ${PORT}`);
});
