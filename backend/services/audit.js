'use strict';

const { appendAudit, flush } = require('../db/store');

function makeEventId() {
  const stamp = new Date().toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..+/, '')
    .replace('T', '-');
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `AUD-${stamp}-${suffix}`;
}

function log(entry = {}) {
  const user = entry.user || {};
  const auditEntry = {
    id: entry.id || makeEventId(),
    ts: entry.ts || new Date().toISOString(),
    severity: entry.severity || 'INFO',
    eventType: entry.eventType || 'SYSTEM',
    username: entry.username || user.username || 'system',
    role: entry.role || user.role || 'System',
    meter: entry.meter || null,
    action: entry.action || '',
    previousValue: entry.previousValue || null,
    newValue: entry.newValue || null,
    ip: entry.ip || null,
  };

  appendAudit(auditEntry);

  try {
    flush();
  } catch (err) {
    console.error('[audit] Failed to persist audit entry:', err.message);
  }

  return auditEntry;
}

module.exports = { log };
