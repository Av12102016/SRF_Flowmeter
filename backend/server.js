'use strict';
/**
 * FlowVision Pro v3 — Main Server
 * Port: 3001 (change via PORT env var)
 * WebSocket: ws://localhost:3001/ws
 * API:       http://localhost:3001/api
 * Frontend:  http://localhost:3001 (serves /frontend/dist or /frontend)
 */

const express    = require('express');
const cors       = require('cors');
const http       = require('http');
const path       = require('path');
const { WebSocketServer } = require('ws');

const app    = express();
const server = http.createServer(app);
const wss    = new WebSocketServer({ server, path: '/ws' });

const PORT = process.env.PORT || 3001;

// ─────────────────────────────────────────────────────────────
// Bootstrap DB
// ─────────────────────────────────────────────────────────────
const { seed } = require('./db/seed');
seed();

// ─────────────────────────────────────────────────────────────
// Middleware
// ─────────────────────────────────────────────────────────────
app.use(cors({
  origin: ['http://localhost:3000', 'http://localhost:5173', 'http://localhost:4173', '*'],
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
}));
app.use(express.json({ limit: '2mb' }));

// Serve frontend static files (Vite build output or raw)
const FRONTEND_DIR = path.join(__dirname, '../frontend/dist');
const FRONTEND_RAW = path.join(__dirname, '../frontend');
const fs = require('fs');
const frontendDir = fs.existsSync(FRONTEND_DIR) ? FRONTEND_DIR : null;
if (frontendDir) {
  app.use(express.static(frontendDir));
  console.log('[server] Serving frontend from:', frontendDir);
}

// ─────────────────────────────────────────────────────────────
// API Routes
// ─────────────────────────────────────────────────────────────
const { usersRouter, auditRouter, reportsRouter, configRouter } = require('./routes/combined');

app.use('/api/auth',      require('./routes/auth'));
app.use('/api/meters',    require('./routes/meters'));
app.use('/api/overrides', require('./routes/overrides'));
app.use('/api/users',     usersRouter);
app.use('/api/audit',     auditRouter);
app.use('/api/reports',   reportsRouter);
app.use('/api/config',    configRouter);

// Health check
app.get('/api/health', (req, res) => {
  const { getAllMeters } = require('./db/store');
  res.json({
    status: 'ok',
    version: 'v3.0.0',
    uptime:  process.uptime(),
    meters:  getAllMeters().length,
    ts:      new Date().toISOString(),
  });
});

// Catch-all → SPA
if (frontendDir) {
  app.get('*', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
}

// ─────────────────────────────────────────────────────────────
// Start simulation engine
// ─────────────────────────────────────────────────────────────
require('./services/simulator').start(wss);

// ─────────────────────────────────────────────────────────────
// Error handler
// ─────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// ─────────────────────────────────────────────────────────────
// Listen
// ─────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log('');
  console.log('╔════════════════════════════════════════════════════╗');
  console.log('║   FlowVision Pro v3 — Industrial Flow Monitoring   ║');
  console.log('║   VISIONTECH AUTOMATION, DELHI                     ║');
  console.log('╚════════════════════════════════════════════════════╝');
  console.log(`   API:       http://localhost:${PORT}/api`);
  console.log(`   WebSocket: ws://localhost:${PORT}/ws`);
  console.log(`   Health:    http://localhost:${PORT}/api/health`);
  console.log('');
});

module.exports = { app, server };
