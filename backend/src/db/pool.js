const { Pool } = require('pg');
require('dotenv').config();

const connectionString = process.env.DATABASE_URL || '';
const useSSL =
  process.env.DB_SSL === 'true' ||
  /sslmode=require|neon\.tech|render\.com|supabase\.co/i.test(connectionString);

// Strip channel_binding param if pg driver doesn't need it, while keeping sslmode
const cleanConnString = connectionString.replace(/([?&])channel_binding=[^&]*(&?)/i, (m, p1, p2) =>
  p1 === '?' && p2 ? '?' : p2 ? p1 : ''
);

const pool = new Pool({
  connectionString: cleanConnString,
  ssl: useSSL ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL idle client error:', err);
});

module.exports = pool;
