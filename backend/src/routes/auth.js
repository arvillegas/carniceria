const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Usuario y contraseña requeridos.' });
    }

    const result = await pool.query(
      'SELECT * FROM users WHERE (username = $1 OR email = $1) AND active = TRUE',
      [username.trim()]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas o usuario inactivo.' });
    }

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Credenciales inválidas.' });
    }

    const payload = {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '12h',
    });

    res.json({ token, user: payload });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, username, email, full_name, role, active, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }
    res.json({ user: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/change-password
router.put('/change-password', authenticateToken, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const valid = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!valid) {
      return res.status(400).json({ error: 'La contraseña actual es incorrecta.' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    res.json({ message: 'Contraseña actualizada correctamente.' });
  } catch (err) {
    next(err);
  }
});

// Admin Users Management
router.get('/users', authenticateToken, authorizeRoles('admin'), async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, username, email, full_name, role, active, created_at FROM users ORDER BY id ASC'
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

router.post('/users', authenticateToken, authorizeRoles('admin'), async (req, res, next) => {
  try {
    const { username, email, full_name, password, role } = req.body;
    if (!username || !email || !full_name || !password) {
      return res.status(400).json({ error: 'Todos los campos son requeridos.' });
    }
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (username, email, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, email, full_name, role, active, created_at`,
      [username.trim(), email.trim(), full_name.trim(), hash, role || 'cajero']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'El usuario o correo electrónico ya existe.' });
    }
    next(err);
  }
});

router.put('/users/:id', authenticateToken, authorizeRoles('admin'), async (req, res, next) => {
  try {
    const { full_name, email, role, active, password } = req.body;
    const { id } = req.params;
    let query, params;
    if (password && password.length >= 6) {
      const hash = await bcrypt.hash(password, 10);
      query = `UPDATE users SET full_name=$1, email=$2, role=$3, active=$4, password_hash=$5
               WHERE id=$6 RETURNING id, username, email, full_name, role, active, created_at`;
      params = [full_name, email, role, active, hash, id];
    } else {
      query = `UPDATE users SET full_name=$1, email=$2, role=$3, active=$4
               WHERE id=$5 RETURNING id, username, email, full_name, role, active, created_at`;
      params = [full_name, email, role, active, id];
    }
    const result = await pool.query(query, params);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Usuario no encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
