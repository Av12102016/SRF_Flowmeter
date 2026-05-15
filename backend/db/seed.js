'use strict';
const bcrypt = require('bcryptjs');
const { db, upsertUser, upsertDailySummary, saveEmailCfg, flush } = require('./store');

const LOCS  = ['Inlet A','Inlet B','Outlet C','Bypass D','Main E','Return F','Branch G','Feed H','Drain I'];
const MODELS= ['Endress+Hauser E100','Siemens MAG5100W','ABB ProcessMaster','Yokogawa AXF','Krohne OPTIFLUX 4000','Endress+Hauser E100','Siemens MAG5100W','ABB ProcessMaster','Yokogawa AXF'];

function makeDate(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function seedMeters() {
  if (db.meters.length > 0) { console.log('[seed] Meters already exist, skipping.'); return; }
  console.log('[seed] Seeding 9 flow meters...');
  for (let i = 0; i < 9; i++) {
    const base = 75 + i * 7 + Math.random() * 12;
    db.meters.push({
      id: `FM-0${i+1}`,
      tag: `FT-10${i+1}`,
      location: LOCS[i],
      model: MODELS[i],
      serial: `SN-2A${1047+i}`,
      modbusAddr: i + 1,
      baudRate: 9600,
      parity: 'None',
      stopBits: 1,
      fwdReg: 3001 + i * 10,
      revReg: 3003 + i * 10,
      cumReg: 3005 + i * 10,
      dataType: 'FLOAT32',
      wordOrder: 'Big-Endian',
      flowUnit: 'm³/hr',
      maxFlow: 200,
      calibDone: '2024-06-15',
      calibDue: i < 3 ? '2025-03-01' : i < 6 ? '2025-10-01' : '2026-08-01',
      threshFwdHi: 180,
      threshFwdLo: 5,
      threshRevHi: 20,
      threshRevLo: -60,
      threshNetHi: 170,
      threshNetLo: 0,
      baseFlow: +base.toFixed(2),
      // runtime state (not persisted to config, managed by simulator)
      forward: +base.toFixed(2),
      reverse: 0,
      cumulative: +(45000 + i * 4800).toFixed(1),
      netRate: +base.toFixed(2),
      todayNet: +(base * 0.99).toFixed(2),
      yesterdayNet: +(base * 1.02).toFixed(2),
      consumption: +((base * 0.99) - (base * 1.02)).toFixed(2),
      commState: i === 7 ? 'TIMEOUT' : i === 8 ? 'OFFLINE' : 'ONLINE',
      alarmState: 'ok',
      alarmAck: false,
      lastSeen: new Date().toISOString(),
    });
  }
}

function seedDailySummaries() {
  if (db.dailySums.length > 0) { console.log('[seed] Daily summaries already exist, skipping.'); return; }
  console.log('[seed] Seeding 90 days of historical data...');
  for (let mi = 0; mi < 9; mi++) {
    const m = db.meters[mi];
    const base = m.baseFlow;
    let cum = 45000 + mi * 4800;
    let prevNet = base;
    for (let d = 89; d >= 0; d--) {
      const fwd  = Math.max(5, base + (Math.random() - 0.45) * 25);
      const rev  = Math.random() < 0.2 ? -(Math.random() * 5) : 0;
      const net  = +(fwd + rev).toFixed(2);
      cum += net * 0.5;
      upsertDailySummary(m.id, makeDate(d), {
        todayNet:     +net.toFixed(2),
        yesterdayNet: +prevNet.toFixed(2),
        consumption:  +(net - prevNet).toFixed(2),
        fwdAvg:       +fwd.toFixed(2),
        revAvg:       +rev.toFixed(2),
        cumEnd:       +cum.toFixed(1),
      });
      prevNet = net;
    }
  }
}

function seedUsers() {
  if (db.users.length > 0) { console.log('[seed] Users already exist, skipping.'); return; }
  console.log('[seed] Seeding default users...');
  const hash = (pw) => bcrypt.hashSync(pw, 10);
  const now = new Date().toISOString();
  [
    { id: 1, username: 'viewer',   password: hash('view123'),    role: 'Viewer',      name: 'Viewer User',       email: 'viewer@plant.com',   dept: 'Operations',  active: true, created: now, lastLogin: null },
    { id: 2, username: 'engineer', password: hash('eng456'),     role: 'Maintenance', name: 'Eng. Ramesh Kumar', email: 'eng@plant.com',      dept: 'Engineering', active: true, created: now, lastLogin: null },
    { id: 3, username: 'admin',    password: hash('Admin@123'),  role: 'Admin',       name: 'Administrator',     email: 'admin@plant.com',    dept: 'Management',  active: true, created: now, lastLogin: null },
  ].forEach(upsertUser);
}

function seedEmailConfig() {
  if (Object.keys(db.emailCfg).length > 0) return;
  console.log('[seed] Seeding email config...');
  saveEmailCfg({
    recipients: ['ops@plant.com', 'engineer@plant.com'],
    alarmOn: true,
    dailyOn: true,
    dailyTime: '08:00',
    commOn: true,
    calibOn: true,
    smtp: 'smtp.gmail.com',
    port: 587,
    from: 'flowvision@plant.com',
    username: 'flowvision@plant.com',
    password: '',
    encryption: 'TLS/STARTTLS',
  });
}

function seed() {
  seedUsers();
  seedMeters();
  seedDailySummaries();
  seedEmailConfig();
  flush();
  console.log('[seed] Database initialisation complete.');
}

module.exports = { seed };
