// backend/db.js
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
  max: 10,
  idleTimeoutMillis: 20000,       // Close idle clients before Supabase/Render drops them
  connectionTimeoutMillis: 15000, // Give Supabase pooler enough time on cold starts
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

pool.on('error', (err) => {
  // Log only — DO NOT call process.exit(-1)
  console.error('Idle PG client dropped (pool will reconnect automatically):', err.message);
});

module.exports = pool;