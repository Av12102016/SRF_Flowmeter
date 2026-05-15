'use strict';
const router = require('express').Router();
const { getAllMeters, getMeter, updateMeter, getReadings, getHistoryForMeter } = require('../db/store');
const { authMiddleware, requireRole } = require('../middleware/auth');
const audit = require('../services/audit');

const canEdit = role => role === 'Admin' || role === 'Maintenance';

// GET /api/meters — all meters full state
router.get('/', authMiddleware, (req, res) => {
  res.json(getAllMeters());
});

// GET /api/meters/:id — single meter
router.get('/:id', authMiddleware, (req, res) => {
  const m = getMeter(req.params.id);
  if (!m) return res.status(404).json({ error: 'Meter not found' });
  res.json(m);
});

// GET /api/meters/:id/rt?hours=1 — real-time readings
router.get('/:id/rt', authMiddleware, (req, res) => {
  const hours = parseFloat(req.query.hours) || 1;
  const data  = getReadings(req.params.id, hours);
  res.json(data);
});

// GET /api/meters/:id/history?days=30 — daily summaries
router.get('/:id/history', authMiddleware, (req, res) => {
  const days = parseInt(req.query.days) || 30;
  const data = getHistoryForMeter(req.params.id, days);
  res.json(data);
});

// PUT /api/meters/:id — update meter config
router.put('/:id', authMiddleware, (req, res) => {
  if (!canEdit(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
  const m = getMeter(req.params.id);
  if (!m) return res.status(404).json({ error: 'Meter not found' });

  const allowed = ['tag','location','model','serial','modbusAddr','baudRate','parity','stopBits',
    'fwdReg','revReg','cumReg','dataType','wordOrder','flowUnit','maxFlow','calibDone','calibDue',
    'threshFwdHi','threshFwdLo','threshRevHi','threshRevLo','threshNetHi','threshNetLo'];
  const changes = {};
  for (const k of allowed) {
    if (req.body[k] !== undefined) changes[k] = req.body[k];
  }

  const updated = updateMeter(req.params.id, changes);
  audit.log({
    severity: 'WARNING', eventType: 'CONFIG_CHANGE',
    action: `Meter config updated: ${req.params.id} — ${Object.keys(changes).join(', ')}`,
    user: req.user, meter: req.params.id,
    previousValue: JSON.stringify(Object.fromEntries(Object.keys(changes).map(k => [k, m[k]]))),
    newValue: JSON.stringify(changes),
  });
  res.json(updated);
});

// POST /api/meters/:id/ack — acknowledge alarm
router.post('/:id/ack', authMiddleware, (req, res) => {
  const m = getMeter(req.params.id);
  if (!m) return res.status(404).json({ error: 'Meter not found' });
  updateMeter(req.params.id, { alarmAck: true });
  require('../db/store').ackAlarm(req.params.id, req.user.username);
  audit.log({ severity: 'INFO', eventType: 'ALARM', action: `Alarm acknowledged: ${req.params.id}`, user: req.user, meter: req.params.id });
  res.json({ ok: true });
});

module.exports = router;
