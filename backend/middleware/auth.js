'use strict';
const jwt = require('jsonwebtoken');
const { getUserById } = require('../db/store');

const SECRET = process.env.JWT_SECRET || 'flowvision_pro_v3_secret_2025';

function sign(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: '12h' });
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  try {
    const payload = jwt.verify(header.slice(7), SECRET);
    const user = getUserById(payload.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Invalid or inactive user' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Token expired or invalid' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
    }
    next();
  };
}

module.exports = { sign, authMiddleware, requireRole, SECRET };
