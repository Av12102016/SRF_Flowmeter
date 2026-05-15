'use strict';
/**
 * FlowVision Pro v3 — Simulation Engine
 * Simulates Modbus RS485 polling + MQTT ingestion.
 * Replace this file with real mqtt/modbus-serial integration for production.
 */

const { getAllMeters, updateMeter, pushReading, upsertDailySummary, upsertAlarm, resolveAlarm } = require('../db/store');
const audit = require('./audit');

let wss = null;   // WebSocket server reference
let clients = new Set();

// ─────────────────────────────────────────────────────────────
// WebSocket broadcast
// ─────────────────────────────────────────────────────────────
function broadcast(type, data) {
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  clients.forEach(ws => {
    if (ws.readyState === 1) ws.send(msg);
  });
}

// ─────────────────────────────────────────────────────────────
// Alarm engine — evaluates all meters against thresholds
// ─────────────────────────────────────────────────────────────
function evaluateAlarm(meter) {
  if (meter.commState === 'OFFLINE') return 'offline';
  const { forward: fwd, netRate: net, threshFwdHi, threshFwdLo, threshNetHi } = meter;
  if (fwd > threshFwdHi || fwd < threshFwdLo || net > threshNetHi) return 'alarm';
  if (fwd > threshFwdHi * 0.87) return 'warn';
  return 'ok';
}

// ─────────────────────────────────────────────────────────────
// Main simulation tick — runs every 1000ms
// ─────────────────────────────────────────────────────────────
let tickCount = 0;

function tick() {
  tickCount++;
  const now      = Date.now();
  const todayStr = new Date().toISOString().slice(0, 10);
  const meters   = getAllMeters();
  const updates  = [];

  meters.forEach(m => {
    if (m.commState === 'OFFLINE') {
      // Push null reading for offline meters
      pushReading(m.id, { ms: now, f: null, r: null, c: null, n: null, st: 'OFFLINE', al: 'offline' });
      updates.push({
        id: m.id, forward: null, reverse: null, cumulative: m.cumulative,
        netRate: null, commState: 'OFFLINE', alarmState: 'offline',
        todayNet: m.todayNet, yesterdayNet: m.yesterdayNet, consumption: m.consumption,
        lastSeen: m.lastSeen,
      });
      return;
    }

    // Simulate realistic flow variation
    const noise    = (Math.random() - 0.49) * 4;
    const fwd      = Math.max(0, m.forward + noise);
    const rev      = Math.random() < 0.07 ? -(Math.random() * 3) : 0;
    const cum      = m.cumulative + fwd / 3600;           // m³/s → m³
    const net      = +(fwd + rev).toFixed(2);

    // Comm state drift
    let commState = m.commState;
    if (commState === 'ONLINE'   && Math.random() < 0.0008) commState = 'TIMEOUT';
    if (commState === 'TIMEOUT'  && Math.random() < 0.3)    commState = 'ONLINE';

    const alarmState = evaluateAlarm({ ...m, forward: fwd, netRate: net, commState });

    // Handle alarm state changes
    if (alarmState !== m.alarmState) {
      if (alarmState === 'alarm') {
        upsertAlarm({ meterId: m.id, active: true, triggeredAt: new Date().toISOString(), state: 'alarm', acked: false });
        audit.log({ severity: 'CRITICAL', eventType: 'ALARM', action: `Alarm triggered: ${m.id} fwd=${fwd.toFixed(2)} threshold=${m.threshFwdHi}`, meter: m.id });
      } else if (m.alarmState === 'alarm') {
        resolveAlarm(m.id);
        audit.log({ severity: 'INFO', eventType: 'ALARM', action: `Alarm resolved: ${m.id}`, meter: m.id });
      }
    }

    // Today net — update rolling average every minute
    let todayNet = m.todayNet;
    if (tickCount % 60 === 0) {
      todayNet = +fwd.toFixed(2);
      const ynet = m.yesterdayNet;
      const consumption = +(todayNet - ynet).toFixed(2);
      upsertDailySummary(m.id, todayStr, { todayNet, yesterdayNet: ynet, consumption, fwdAvg: fwd, revAvg: rev, cumEnd: cum });
      updateMeter(m.id, { todayNet, consumption });
    }

    const updated = {
      forward:      +fwd.toFixed(2),
      reverse:      +rev.toFixed(2),
      cumulative:   +cum.toFixed(1),
      netRate:      net,
      commState,
      alarmState,
      alarmAck:     alarmState === 'ok' ? false : m.alarmAck,
      lastSeen:     new Date().toISOString(),
    };
    updateMeter(m.id, updated);

    pushReading(m.id, {
      ms: now, t: new Date().toLocaleTimeString('en-GB'),
      f: +fwd.toFixed(2), r: +rev.toFixed(2),
      c: +cum.toFixed(1), n: net,
      st: commState, al: alarmState,
    });

    updates.push({ id: m.id, ...updated, todayNet: m.todayNet, yesterdayNet: m.yesterdayNet, consumption: m.consumption });
  });

  // Broadcast live data to all connected WebSocket clients
  if (clients.size > 0) broadcast('meters', updates);

  // Every midnight, roll yesterday/today
  if (tickCount % 86400 === 0) rollDailySummary();
}

function rollDailySummary() {
  const yest = new Date(); yest.setDate(yest.getDate() - 1);
  const yestStr = yest.toISOString().slice(0, 10);
  getAllMeters().forEach(m => {
    const summary = require('../db/store').getHistoryForMeter(m.id, 1)[0];
    if (summary) updateMeter(m.id, { yesterdayNet: summary.todayNet, consumption: m.todayNet - summary.todayNet });
  });
}

// ─────────────────────────────────────────────────────────────
// Start
// ─────────────────────────────────────────────────────────────
function start(wsServer) {
  wss = wsServer;

  wsServer.on('connection', (ws, req) => {
    clients.add(ws);
    console.log(`[ws] Client connected (total: ${clients.size})`);

    // Send initial meter snapshot immediately
    const snap = getAllMeters().map(m => ({
      id: m.id, forward: m.forward, reverse: m.reverse,
      cumulative: m.cumulative, netRate: m.netRate,
      todayNet: m.todayNet, yesterdayNet: m.yesterdayNet,
      consumption: m.consumption, commState: m.commState,
      alarmState: m.alarmState, alarmAck: m.alarmAck,
      lastSeen: m.lastSeen,
    }));
    ws.send(JSON.stringify({ type: 'meters', data: snap, ts: Date.now() }));

    ws.on('close', () => {
      clients.delete(ws);
      console.log(`[ws] Client disconnected (total: ${clients.size})`);
    });

    ws.on('message', msg => {
      try {
        const { type } = JSON.parse(msg);
        if (type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      } catch {}
    });
  });

  // Start 1-second tick
  setInterval(tick, 1000);
  console.log('[simulator] Modbus/MQTT simulation engine started (1s tick)');
}

module.exports = { start, broadcast };
