'use strict';
const router = require('express').Router();
const { getActiveOverrides, getAllOverrides, insertOverride, clearOverride, getMeter, getReadings } = require('../db/store');
const { authMiddleware, requireRole } = require('../middleware/auth');
const audit = require('../services/audit');

const canOverride = role => role === 'Admin' || role === 'Maintenance';

// GET /api/overrides — all active overrides
router.get('/', authMiddleware, (req, res) => {
  const all = req.query.all === '1' ? getAllOverrides() : getActiveOverrides();
  res.json(all);
});

// GET /api/overrides/gaps?meter=FM-01&from=&to=&resolution=1min
router.get('/gaps', authMiddleware, (req, res) => {
  const { meter, from, to, resolution = '1min' } = req.query;
  if (!meter || !from || !to) return res.status(400).json({ error: 'meter, from, to required' });

  const fromMs = new Date(from).getTime();
  const toMs   = new Date(to).getTime();
  if (isNaN(fromMs) || isNaN(toMs)) return res.status(400).json({ error: 'Invalid date range' });
  if (toMs <= fromMs) return res.status(400).json({ error: 'to must be after from' });
  if (toMs > Date.now()) return res.status(400).json({ error: 'Cannot query future range' });

  // Resolution step in ms
  const stepMs = resolution === '2sec' ? 2000 : resolution === '5min' ? 300000
    : resolution === '15min' ? 900000 : resolution === '1hr' ? 3600000 : 60000;

  const meterObj = getMeter(meter);
  if (!meterObj) return res.status(404).json({ error: 'Meter not found' });

  // Build gap list from readings store
  const readings = getReadings(meter, (toMs - fromMs) / 3600000 + 1);
  const readingMap = new Map(readings.map(r => [Math.floor(r.ms / stepMs) * stepMs, r]));
  const activeOvr  = getActiveOverrides().filter(o => o.meterId === meter);

  const slots = [];
  for (let ts = fromMs; ts < toMs; ts += stepMs) {
    const key    = Math.floor(ts / stepMs) * stepMs;
    const r      = readingMap.get(key);
    const ovr    = activeOvr.find(o => new Date(o.from).getTime() <= ts && new Date(o.to).getTime() >= ts);

    let quality = 'NULL';
    if (ovr)           quality = 'OVERRIDDEN';
    else if (r && r.f !== null && r.f > 0) quality = 'VALID';
    else if (r && r.f === 0)               quality = 'ZERO';

    slots.push({
      ts:      new Date(ts).toLocaleString('en-GB'),
      tsISO:   new Date(ts).toISOString(),
      fwd:     r ? (r.f !== null ? r.f : 'NULL') : 'NULL',
      rev:     r ? (r.r !== null ? r.r : 'NULL') : 'NULL',
      cum:     r ? (r.c !== null ? r.c : 'NULL') : 'NULL',
      net:     r ? (r.n !== null ? r.n : 'NULL') : 'NULL',
      quality,
      commState: r ? r.st : 'OFFLINE',
      ovId:    ovr ? ovr.id : null,
    });
  }

  res.json({
    meter,
    from,
    to,
    resolution,
    totalSlots:    slots.length,
    nullCount:     slots.filter(s => s.quality === 'NULL').length,
    zeroCount:     slots.filter(s => s.quality === 'ZERO').length,
    validCount:    slots.filter(s => s.quality === 'VALID').length,
    overriddenCount: slots.filter(s => s.quality === 'OVERRIDDEN').length,
    slots,
  });
});

// POST /api/overrides — submit override
router.post('/', authMiddleware, (req, res) => {
  if (!canOverride(req.user.role)) return res.status(403).json({ error: 'Maintenance or Admin role required' });

  const { meterId, from, to, fwdValue, revValue, cumValue, netValue, reasonCode, reasonDetail, refSource, approvedBy } = req.body;

  if (!meterId || !from || !to)    return res.status(400).json({ error: 'meterId, from, to required' });
  if (!reasonCode || !reasonDetail) return res.status(400).json({ error: 'reasonCode and reasonDetail required' });
  if ((reasonDetail || '').length < 20) return res.status(400).json({ error: 'reasonDetail must be at least 20 characters' });
  if (new Date(to) > new Date())    return res.status(400).json({ error: 'Override range must be in the past' });

  const meter = getMeter(meterId);
  if (!meter) return res.status(404).json({ error: 'Meter not found' });

  const now  = new Date();
  const date = now.toISOString().slice(0,10).replace(/-/g,'');
  const seq  = getActiveOverrides().filter(o => o.meterId === meterId).length + 1;
  const id   = `OVR-${date}-${meterId.replace('-','')}-${String(seq).padStart(3,'0')}`;

  // Estimate slot count
  const fromMs = new Date(from).getTime();
  const toMs   = new Date(to).getTime();
  const slotsCount = Math.ceil((toMs - fromMs) / 60000);

  const ovr = {
    id, meterId, from, to,
    fwdValue:   parseFloat(fwdValue)  || 0,
    revValue:   parseFloat(revValue)  || 0,
    cumValue:   parseFloat(cumValue)  || null,
    netValue:   parseFloat(netValue)  || null,
    reasonCode, reasonDetail, refSource: refSource || '',
    approvedBy: approvedBy || null,
    submittedBy:  req.user.username,
    submitterRole: req.user.role,
    submitTime: now.toISOString(),
    active: true,
    slotsCount,
  };

  insertOverride(ovr);
  audit.log({
    severity: 'CRITICAL', eventType: 'OVERRIDE',
    action: `Override submitted: ${id} — ${meterId} ${from} → ${to} (${slotsCount} slots) — ${reasonCode}`,
    user: req.user, meter: meterId,
    newValue: JSON.stringify({ fwdValue, revValue, cumValue, netValue }),
  });

  res.status(201).json(ovr);
});

// DELETE /api/overrides/:id — clear override
router.delete('/:id', authMiddleware, (req, res) => {
  if (!canOverride(req.user.role)) return res.status(403).json({ error: 'Maintenance or Admin role required' });

  const { clearReason = 'Not specified' } = req.body;
  const ok = clearOverride(req.params.id, req.user.username, clearReason);
  if (!ok) return res.status(404).json({ error: 'Override not found or already cleared' });

  audit.log({
    severity: 'WARNING', eventType: 'OVERRIDE',
    action: `Override cleared: ${req.params.id} — reason: ${clearReason}`,
    user: req.user,
  });
  res.json({ ok: true });
});

module.exports = router;
