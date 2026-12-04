// backend/routes/adminUsers.js
const express = require('express');
const router = express.Router();
const pool = require('../db');

// 1. GET ALL USERS (Paginated & Searched - Single Query)
router.get('/all', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();

    let baseQuery = 'FROM users WHERE role != $1 AND is_deleted = FALSE';
    const params = ['admin'];
    let paramIndex = 2;

    if (search) {
      baseQuery += ` AND (full_name ILIKE $${paramIndex} OR phone_number ILIKE $${paramIndex})`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    const dataQuery = `
      SELECT 
        id, 
        full_name, 
        phone_number, 
        wallet_balance, 
        role,
        COUNT(*) OVER() AS total_count
      ${baseQuery}
      ORDER BY id DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;

    const result = await pool.query(dataQuery, [...params, limit, offset]);

    let totalItems = 0;
    if (result.rows.length > 0) {
      totalItems = parseInt(result.rows[0].total_count, 10);
    } else if (page > 1) {
      const countRes = await pool.query(`SELECT COUNT(*) ${baseQuery}`, params);
      totalItems = parseInt(countRes.rows[0].count, 10);
    }

    const totalPages = Math.max(1, Math.ceil(totalItems / limit));
    const users = result.rows.map(({ total_count, ...user }) => user);

    res.json({
      users,
      pagination: {
        currentPage: page,
        totalPages,
        totalItems,
      },
    });
  } catch (error) {
    console.error('Fetch Users Error:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// 2. GET USER PASSBOOK (LEDGER)
router.get('/:id/passbook', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'SELECT id, type, amount, created_at FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Passbook error:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// 3. ADD OR DEDUCT FUNDS (Crash-safe Transaction)
router.patch('/update-funds', async (req, res) => {
  const { user_id, amount, action } = req.body;
  const numericAmount = Number(amount);

  if (!user_id || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ error: 'Valid amount is required' });
  }

  let client;

  try {
    client = await pool.connect();
    await client.query('BEGIN');

    let userQuery = '';
    let transactionType = '';

    if (action === 'add') {
      userQuery =
        'UPDATE users SET wallet_balance = wallet_balance + $1 WHERE id = $2 RETURNING wallet_balance';
      transactionType = 'ADMIN_CREDIT';
    } else if (action === 'deduct') {
      userQuery =
        'UPDATE users SET wallet_balance = wallet_balance - $1 WHERE id = $2 AND wallet_balance >= $1 RETURNING wallet_balance';
      transactionType = 'ADMIN_DEBIT';
    } else {
      const err = new Error('Invalid action.');
      err.isClientError = true;
      throw err;
    }

    const result = await client.query(userQuery, [numericAmount, user_id]);

    if (result.rowCount === 0) {
      const err = new Error(
        action === 'deduct'
          ? 'Insufficient balance to deduct that amount.'
          : 'User not found.'
      );
      err.isClientError = true;
      throw err;
    }

    await client.query(
      'INSERT INTO transactions (user_id, type, amount) VALUES ($1, $2, $3)',
      [user_id, transactionType, numericAmount]
    );

    await client.query('COMMIT');

    res.json({
      message: `Successfully ${action === 'add' ? 'added' : 'deducted'} ${numericAmount} points.`,
      new_balance: result.rows[0].wallet_balance,
    });
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Update funds error:', error);
    const status = error.isClientError ? 400 : 500;
    res.status(status).json({
      error: error.isClientError ? error.message : 'Transaction failed. Please try again.',
    });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;