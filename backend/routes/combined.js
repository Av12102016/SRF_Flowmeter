'use strict';
const router    = require('express').Router();
const bcrypt    = require('bcryptjs');
const express   = require('express');
const { getAllUsers, getUserById, upsertUser, deleteUser, queryAudit, getAllMeters, getHistoryForMeter, getEmailCfg, saveEmailCfg } = require('../db/store');
const { authMiddleware, requireRole } = require('../middleware/auth');
const audit = require('../services/audit');

// ─────────────────────────────────────────────────────────────
// USERS   /api/users
// ─────────────────────────────────────────────────────────────
const usersRouter = express.Router();

usersRouter.use(authMiddleware);
usersRouter.use(requireRole('Admin'));

usersRouter.get('/', (req, res) => {
  const users = getAllUsers().map(u => ({ ...u, password: undefined }));
  res.json(users);
});

usersRouter.post('/', (req, res) => {
  const { username, password, role, name, email, dept } = req.body;
  if (!username || !password || !role) return res.status(400).json({ error: 'username, password, role required' });
  if (getAllUsers().find(u => u.username === username)) return res.status(409).json({ error: 'Username already exists' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

  const user = {
    id: Date.now(),
    username: username.toLowerCase().trim(),
    password: bcrypt.hashSync(password, 10),
    role, name: name || username, email: email || '',
    dept: dept || 'Operations',
    active: true,
    created: new Date().toISOString(),
    lastLogin: null,
  };
  upsertUser(user);
  audit.log({ severity: 'SECURITY', eventType: 'USER_MGMT', action: `New user created: ${username} (${role})`, user: req.user });
  res.status(201).json({ ...user, password: undefined });
});

usersRouter.put('/:id', (req, res) => {
  const id   = parseInt(req.params.id);
  const existing = getUserById(id);
  if (!existing) return res.status(404).json({ error: 'User not found' });

  const { name, email, role, dept, active, password } = req.body;
  const changes = {};
  if (name  !== undefined) changes.name   = name;
  if (email !== undefined) changes.email  = email;
  if (role  !== undefined) changes.role   = role;
  if (dept  !== undefined) changes.dept   = dept;
  if (active !== undefined) changes.active = active;
  if (password) {
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    changes.password = bcrypt.hashSync(password, 10);
  }

  upsertUser({ ...existing, ...changes });
  audit.log({ severity: 'WARNING', eventType: 'USER_MGMT', action: `User updated: ${existing.username} — ${Object.keys(changes).join(', ')}`, user: req.user });
  res.json({ ...existing, ...changes, password: undefined });
});

usersRouter.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const existing = getUserById(id);
  if (!existing) return res.status(404).json({ error: 'User not found' });
  if (existing.username === 'admin') return res.status(403).json({ error: 'Cannot delete built-in admin' });

  deleteUser(id);
  audit.log({ severity: 'SECURITY', eventType: 'USER_MGMT', action: `User deleted: ${existing.username} (${existing.role})`, user: req.user });
  res.json({ ok: true });
});

// ─────────────────────────────────────────────────────────────
// AUDIT   /api/audit
// ─────────────────────────────────────────────────────────────
const auditRouter = express.Router();
auditRouter.use(authMiddleware);

auditRouter.get('/', (req, res) => {
  const { severity, eventType, username, meter, search, limit = 100, offset = 0 } = req.query;
  const result = queryAudit({ severity, eventType, username, meter, search, limit: parseInt(limit), offset: parseInt(offset) });
  res.json(result);
});

auditRouter.get('/export', authMiddleware, requireRole('Admin'), (req, res) => {
  const { severity, eventType, username, search } = req.query;
  const { rows } = queryAudit({ severity, eventType, username, search, limit: 10000 });
  const header = 'Timestamp,EventID,Severity,EventType,User,Role,Meter,Action\n';
  const csv = rows.map(r =>
    `"${r.ts}","${r.id}","${r.severity}","${r.eventType}","${r.username}","${r.role}","${r.meter||''}","${(r.action||'').replace(/"/g,"'")}"`
  ).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename=AuditTrail_FlowVision_${new Date().toISOString().slice(0,10)}.csv`);
  res.send(header + csv);
});

// ─────────────────────────────────────────────────────────────
// REPORTS  /api/reports
// ─────────────────────────────────────────────────────────────
const reportsRouter = express.Router();
reportsRouter.use(authMiddleware);

reportsRouter.get('/data', (req, res) => {
  const { from, to, meters: meterParam = 'all' } = req.query;
  const allMeters = getAllMeters();
  const selected  = meterParam === 'all' ? allMeters : allMeters.filter(m => m.id === meterParam);

  const fromD = from ? new Date(from).toISOString().slice(0,10) : null;
  const toD   = to   ? new Date(to).toISOString().slice(0,10)   : null;

  const rows = [];
  selected.forEach(m => {
    const hist = getHistoryForMeter(m.id, 365);
    const filtered = hist.filter(h => {
      if (fromD && h.date < fromD) return false;
      if (toD   && h.date > toD)   return false;
      return true;
    });
    filtered.forEach(h => {
      rows.push({
        date:        h.date,
        meter:       m.id,
        tag:         m.tag,
        location:    m.location,
        forward:     h.fwdAvg,
        reverse:     h.revAvg,
        cumulative:  h.cumEnd,
        netRate:     h.todayNet,
        todayNet:    h.todayNet,
        yesterdayNet: h.yesterdayNet,
        consumption: h.consumption,
        commState:   m.commState,
        alarmState:  m.alarmState.toUpperCase(),
      });
    });
  });

  audit.log({ severity: 'INFO', eventType: 'REPORT', action: `Report generated: ${meterParam} ${from||''}–${to||''}`, user: req.user });
  res.json({ rows, totalRows: rows.length });
});

reportsRouter.get('/export-csv', (req, res) => {
  const { from, to, meters: meterParam = 'all' } = req.query;
  const allMeters = getAllMeters();
  const selected  = meterParam === 'all' ? allMeters : allMeters.filter(m => m.id === meterParam);
  const header    = 'Date,Meter,Tag,Location,Forward,Reverse,Cumulative,Net Rate,Today Net,Yest Net,Consumption,Comm,Alarm\n';
  const fromD = from ? new Date(from).toISOString().slice(0,10) : null;
  const toD   = to   ? new Date(to).toISOString().slice(0,10)   : null;

  const csvRows = [];
  selected.forEach(m => {
    getHistoryForMeter(m.id, 365).filter(h => {
      if (fromD && h.date < fromD) return false;
      if (toD   && h.date > toD)   return false;
      return true;
    }).forEach(h => {
      csvRows.push(`${h.date},${m.id},${m.tag},${m.location},${h.fwdAvg||''},${h.revAvg||''},${h.cumEnd||''},${h.todayNet||''},${h.todayNet||''},${h.yesterdayNet||''},${h.consumption||''},${m.commState},${m.alarmState.toUpperCase()}`);
    });
  });

  audit.log({ severity: 'INFO', eventType: 'REPORT', action: `CSV exported: ${meterParam}`, user: req.user });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename=FlowVision_Report_${new Date().toISOString().slice(0,10)}.csv`);
  res.send(header + csvRows.join('\n'));
});

// ─────────────────────────────────────────────────────────────
// CONFIG  /api/config
// ─────────────────────────────────────────────────────────────
const configRouter = express.Router();
configRouter.use(authMiddleware);

// Email config
configRouter.get('/email', (req, res) => res.json(getEmailCfg()));

configRouter.put('/email', requireRole('Admin','Maintenance'), (req, res) => {
  const allowed = ['recipients','alarmOn','dailyOn','dailyTime','commOn','calibOn','smtp','port','from','username','password','encryption'];
  const changes = {};
  for (const k of allowed) if (req.body[k] !== undefined) changes[k] = req.body[k];
  saveEmailCfg(changes);
  audit.log({ severity: 'WARNING', eventType: 'CONFIG_CHANGE', action: `Email config updated: ${Object.keys(changes).filter(k=>k!=='password').join(', ')}`, user: req.user });
  res.json(getEmailCfg());
});

configRouter.post('/email/test', requireRole('Admin','Maintenance'), (req, res) => {
  audit.log({ severity: 'INFO', eventType: 'SYSTEM', action: 'Test email triggered', user: req.user });
  res.json({ ok: true, message: 'Test email queued (configure SMTP for real delivery)' });
});

// Alarms config (thresholds)
configRouter.put('/alarms/:meterId', requireRole('Admin','Maintenance'), (req, res) => {
  const { meterId } = req.params;
  const m = require('../db/store').getMeter(meterId);
  if (!m) return res.status(404).json({ error: 'Meter not found' });
  const threshFields = ['threshFwdHi','threshFwdLo','threshRevHi','threshRevLo','threshNetHi','threshNetLo'];
  const changes = {};
  for (const k of threshFields) if (req.body[k] !== undefined) changes[k] = parseFloat(req.body[k]);
  require('../db/store').updateMeter(meterId, changes);
  audit.log({ severity: 'WARNING', eventType: 'CONFIG_CHANGE', action: `Alarm thresholds updated: ${meterId}`, user: req.user, meter: meterId, newValue: JSON.stringify(changes) });
  res.json({ ok: true });
});

module.exports = { usersRouter, auditRouter, reportsRouter, configRouter };
