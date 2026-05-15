'use strict';
/**
 * FlowVision Pro v3 — In-Memory Store with JSON Persistence
 * Production replacement: swap readDB/saveDB for pg pool queries.
 * All data is kept in memory for sub-millisecond reads;
 * persisted to JSON files every 30s and on clean shutdown.
 */

const fs   = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '../data');

fs.mkdirSync(DATA, { recursive: true });

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')); }
  catch { return fallback; }
}
function writeJSON(file, data) {
  fs.writeFileSync(path.join(DATA, file), JSON.stringify(data, null, 2));
}

// ─────────────────────────────────────────────────────────────
// In-memory state
// ─────────────────────────────────────────────────────────────
const db = {
  users:      readJSON('users.json', []),
  meters:     readJSON('meters.json', []),
  readings:   {},          // meterId → circular buffer of last 86400 readings (24h at 1s)
  dailySums:  readJSON('daily_summaries.json', []),
  overrides:  readJSON('overrides.json', []),
  audit:      readJSON('audit.json', []),
  alarms:     readJSON('alarms.json', []),
  emailCfg:   readJSON('email_config.json', {}),
};

// Load RT readings from disk (only last 2h to keep startup fast)
const savedRt = readJSON('readings.json', {});
for (const [mid, arr] of Object.entries(savedRt)) {
  const cutoff = Date.now() - 2 * 3600_000;
  db.readings[mid] = arr.filter(r => r.ms > cutoff);
}

// ─────────────────────────────────────────────────────────────
// Persist helpers
// ─────────────────────────────────────────────────────────────
function flush() {
  writeJSON('users.json',    db.users);
  writeJSON('meters.json',   db.meters);
  writeJSON('daily_summaries.json', db.dailySums);
  writeJSON('overrides.json', db.overrides);
  writeJSON('audit.json',    db.audit.slice(-10000));
  writeJSON('alarms.json',   db.alarms);
  writeJSON('email_config.json', db.emailCfg);
  // Save last 2h of readings
  const cutoff = Date.now() - 2 * 3600_000;
  const rt = {};
  for (const [mid, arr] of Object.entries(db.readings)) {
    rt[mid] = arr.filter(r => r.ms > cutoff).slice(-3600);
  }
  writeJSON('readings.json', rt);
}
setInterval(flush, 30_000);
process.on('SIGINT', () => { flush(); process.exit(0); });
process.on('SIGTERM', () => { flush(); process.exit(0); });

// ─────────────────────────────────────────────────────────────
// Query helpers
// ─────────────────────────────────────────────────────────────
function getMeter(id)    { return db.meters.find(m => m.id === id) || null; }
function getAllMeters()   { return db.meters; }

function updateMeter(id, changes) {
  const idx = db.meters.findIndex(m => m.id === id);
  if (idx < 0) return null;
  db.meters[idx] = { ...db.meters[idx], ...changes };
  writeJSON('meters.json', db.meters);
  return db.meters[idx];
}

function pushReading(meterId, reading) {
  if (!db.readings[meterId]) db.readings[meterId] = [];
  db.readings[meterId].push(reading);
  if (db.readings[meterId].length > 86400) {
    db.readings[meterId] = db.readings[meterId].slice(-86400);
  }
}

function getReadings(meterId, hoursBack = 1) {
  const cutoff = Date.now() - hoursBack * 3600_000;
  return (db.readings[meterId] || []).filter(r => r.ms >= cutoff);
}

function getHistoryForMeter(meterId, daysBack = 30) {
  return db.dailySums
    .filter(s => s.meterId === meterId)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-daysBack);
}

function upsertDailySummary(meterId, date, data) {
  const idx = db.dailySums.findIndex(s => s.meterId === meterId && s.date === date);
  if (idx >= 0) { db.dailySums[idx] = { ...db.dailySums[idx], ...data }; }
  else          { db.dailySums.push({ meterId, date, ...data }); }
}

// Users
function getUser(username)   { return db.users.find(u => u.username === username) || null; }
function getUserById(id)     { return db.users.find(u => u.id === id) || null; }
function getAllUsers()        { return db.users; }
function upsertUser(user) {
  const idx = db.users.findIndex(u => u.id === user.id);
  if (idx >= 0) db.users[idx] = { ...db.users[idx], ...user };
  else db.users.push(user);
  writeJSON('users.json', db.users);
  return user;
}
function deleteUser(id) {
  db.users = db.users.filter(u => u.id !== id);
  writeJSON('users.json', db.users);
}

// Alarms
function getAlarms()              { return db.alarms; }
function upsertAlarm(alarm) {
  const idx = db.alarms.findIndex(a => a.meterId === alarm.meterId && a.active);
  if (idx >= 0) db.alarms[idx] = { ...db.alarms[idx], ...alarm };
  else db.alarms.push(alarm);
}
function ackAlarm(meterId, username) {
  db.alarms.filter(a => a.meterId === meterId && a.active).forEach(a => {
    a.acknowledgedAt = new Date().toISOString();
    a.acknowledgedBy = username;
    a.acked = true;
  });
}
function resolveAlarm(meterId) {
  db.alarms.filter(a => a.meterId === meterId && a.active).forEach(a => {
    a.resolvedAt = new Date().toISOString();
    a.active = false;
  });
}

// Overrides
function getActiveOverrides()    { return db.overrides.filter(o => o.active); }
function getAllOverrides()        { return db.overrides; }
function insertOverride(ovr)     { db.overrides.push(ovr); writeJSON('overrides.json', db.overrides); }
function clearOverride(id, username, reason) {
  const ovr = db.overrides.find(o => o.id === id);
  if (!ovr) return false;
  ovr.active = false;
  ovr.clearedBy = username;
  ovr.clearTime = new Date().toISOString();
  ovr.clearReason = reason;
  writeJSON('overrides.json', db.overrides);
  return true;
}

// Audit
function appendAudit(entry)   { db.audit.unshift(entry); if (db.audit.length > 10000) db.audit = db.audit.slice(0, 10000); }
function queryAudit({ severity, eventType, username, meter, search, limit = 100, offset = 0 }) {
  let rows = db.audit;
  if (severity && severity !== 'ALL') rows = rows.filter(r => r.severity === severity);
  if (eventType && eventType !== 'ALL') rows = rows.filter(r => r.eventType === eventType);
  if (username)  rows = rows.filter(r => r.username === username);
  if (meter)     rows = rows.filter(r => r.meter === meter);
  if (search)    rows = rows.filter(r => r.action.toLowerCase().includes(search.toLowerCase()) || (r.username||'').toLowerCase().includes(search.toLowerCase()));
  return { total: rows.length, rows: rows.slice(offset, offset + limit) };
}

// Email config
function getEmailCfg()        { return db.emailCfg; }
function saveEmailCfg(cfg)    { Object.assign(db.emailCfg, cfg); writeJSON('email_config.json', db.emailCfg); }

module.exports = {
  db,
  flush,
  getMeter, getAllMeters, updateMeter,
  pushReading, getReadings,
  getHistoryForMeter, upsertDailySummary,
  getUser, getUserById, getAllUsers, upsertUser, deleteUser,
  getAlarms, upsertAlarm, ackAlarm, resolveAlarm,
  getActiveOverrides, getAllOverrides, insertOverride, clearOverride,
  appendAudit, queryAudit,
  getEmailCfg, saveEmailCfg,
};
