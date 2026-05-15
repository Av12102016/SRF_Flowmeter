'use strict';
const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const { getUser, updateMeter } = require('../db/store');
const { sign, authMiddleware } = require('../middleware/auth');
const audit = require('../services/audit');

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const user = getUser(username.trim());
  if (!user || !user.active) {
    audit.log({ severity: 'SECURITY', eventType: 'LOGIN', action: `Login failed: unknown user "${username}"`, ip: req.ip });
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  const match = bcrypt.compareSync(password, user.password);
  if (!match) {
    audit.log({ severity: 'SECURITY', eventType: 'LOGIN', action: `Login failed: wrong password for "${username}"`, ip: req.ip });
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // Update last login
  user.lastLogin = new Date().toISOString();
  require('../db/store').upsertUser(user);

  const token = sign({ id: user.id, username: user.username, role: user.role });
  audit.log({ severity: 'INFO', eventType: 'LOGIN', action: `User logged in: ${user.username} (${user.role})`, user, ip: req.ip });

  res.json({
    token,
    user: {
      id: user.id, username: user.username, role: user.role,
      name: user.name, email: user.email, dept: user.dept,
    },
  });
});

// POST /api/auth/logout
router.post('/logout', authMiddleware, (req, res) => {
  audit.log({ severity: 'INFO', eventType: 'LOGOUT', action: `User logged out: ${req.user.username}`, user: req.user, ip: req.ip });
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', authMiddleware, (req, res) => {
  const u = req.user;
  res.json({ id: u.id, username: u.username, role: u.role, name: u.name, email: u.email });
});

module.exports = router;
