'use strict';
const { v4: uuidv4 } = require('uuid');
const { appendAudit } = require('../db/store');

let seq = 1;

function log({ severity = 'INFO', eventType, user, action, previousValue, newValue, meter, ip }) {
  const now   = new Date();
  const dateStr = now.toISOString().slice(0,10).replace(/-/g,'');
  const id    = `AUD-${dateStr}-${String(seq++).padStart(6,'0')}`;
  const entry = {
    id,
    ts:         now.toLocaleString('en-GB'),
    tsISO:      now.toISOString(),
    severity,
    eventType,
    username:   user?.username || 'SYSTEM',
    role:       user?.role     || 'SYSTEM',
    action,
    previousValue: previousValue ?? null,
    newValue:       newValue       ?? null,
    meter:      meter || null,
    ip:         ip    || null,
  };
  appendAudit(entry);
  return entry;
}

module.exports = { log };
