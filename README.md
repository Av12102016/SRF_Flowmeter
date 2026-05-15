# FlowVision Pro v3 — Industrial Flow Monitoring Dashboard
### VISIONTECH AUTOMATION, DELHI
**9-Channel Modbus RS485 · MQTT · Cloud Dashboard · Real-time WebSocket**

---

## Table of Contents
1. [Architecture Overview](#architecture-overview)
2. [Quick Start (Local Dev)](#quick-start-local-dev)
3. [Docker Deployment](#docker-deployment)
4. [API Reference](#api-reference)
5. [WebSocket Protocol](#websocket-protocol)
6. [Database / Persistence](#database--persistence)
7. [User Roles & Permissions](#user-roles--permissions)
8. [Production MQTT/Modbus Integration](#production-mqttmodbus-integration)
9. [PostgreSQL Migration](#postgresql-migration)
10. [Environment Variables](#environment-variables)
11. [Project Structure](#project-structure)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│  Browser (React + Recharts + Vite)                          │
│  ┌─────────────┐   ┌──────────────────────────────────────┐ │
│  │ REST Calls  │   │ WebSocket ws://host:3001/ws           │ │
│  │ /api/*      │   │ ← meters push every 1 second         │ │
│  └──────┬──────┘   └──────────────────┬───────────────────┘ │
└─────────┼──────────────────────────────┼────────────────────┘
          │ HTTP + JWT Bearer            │ WS
┌─────────▼──────────────────────────────▼────────────────────┐
│  Node.js Express Backend  (port 3001)                       │
│  ┌──────────┐ ┌──────────┐ ┌────────────┐ ┌─────────────┐  │
│  │  /auth   │ │ /meters  │ │ /overrides │ │ /audit/users│  │
│  └──────────┘ └──────────┘ └────────────┘ └─────────────┘  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  Simulator Engine (1s tick) — Modbus/MQTT              │  │
│  │  → In-memory readings → WebSocket broadcast            │  │
│  └────────────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  In-Memory Store + JSON Persistence (/data/*.json)     │  │
│  │  Flushes every 30s + on SIGINT/SIGTERM                 │  │
│  └────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

**Tech Stack**
| Layer | Technology |
|---|---|
| Frontend | React 18, Recharts, Vite 5 |
| Backend | Node.js 22, Express 4, WS |
| Auth | JWT (jsonwebtoken), bcryptjs |
| Database | In-memory + JSON files (swap to PostgreSQL — see below) |
| Real-time | WebSocket (ws library) |
| Email | Nodemailer |

---

## Quick Start (Local Dev)

### Prerequisites
- Node.js v18+ (v22 recommended)
- npm v9+

### 1. Start the Backend
```bash
cd backend
npm install --ignore-scripts
node server.js
# → API ready at http://localhost:3001/api
# → WebSocket at ws://localhost:3001/ws
```

### 2. Start the Frontend (Vite Dev Server)
```bash
cd frontend
npm install
npm run dev
# → App at http://localhost:5173
```

### 3. Login
| Role | Username | Password | Access |
|------|----------|----------|--------|
| Viewer | `viewer` | `view123` | Read-only |
| Maintenance | `engineer` | `eng456` | Edit thresholds, settings, overrides |
| Admin | `admin` | `Admin@123` | Full access incl. user management |

---

## Docker Deployment

```bash
# Build and start all services
docker-compose up -d --build

# View logs
docker-compose logs -f backend

# Stop everything
docker-compose down

# Stop and wipe data
docker-compose down -v
```

**Ports:**
- Frontend: http://localhost:5173
- Backend API: http://localhost:3001/api
- Health check: http://localhost:3001/api/health

---

## API Reference

All endpoints except `/api/auth/login` and `/api/health` require:
```
Authorization: Bearer <JWT_TOKEN>
```

### Authentication

| Method | Endpoint | Body | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/login` | `{username, password}` | Login, returns JWT + user |
| POST | `/api/auth/logout` | — | Logout (audit logged) |
| GET | `/api/auth/me` | — | Current user info |

**Login Response:**
```json
{
  "token": "eyJhbGciOiJIUzI1...",
  "user": { "id": 3, "username": "admin", "role": "Admin", "name": "Administrator" }
}
```

### Meters

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/api/meters` | All | All 9 meters with live state |
| GET | `/api/meters/:id` | All | Single meter full object |
| GET | `/api/meters/:id/rt?hours=1` | All | RT readings (1H/6H/24H) |
| GET | `/api/meters/:id/history?days=30` | All | Daily summaries (7/30/90 days) |
| PUT | `/api/meters/:id` | Maint/Admin | Update config fields |
| POST | `/api/meters/:id/ack` | All | Acknowledge alarm |

**Meter Object (key fields):**
```json
{
  "id": "FM-01", "tag": "FT-101", "location": "Inlet A",
  "model": "Endress+Hauser E100", "serial": "SN-2A1047",
  "forward": 82.45, "reverse": 0, "cumulative": 51284.3, "netRate": 82.45,
  "todayNet": 79.8, "yesterdayNet": 81.2, "consumption": -1.4,
  "commState": "ONLINE", "alarmState": "ok", "alarmAck": false,
  "threshFwdHi": 180, "threshFwdLo": 5, "threshNetHi": 170
}
```

**RT Reading Object:**
```json
{ "ms": 1715700000000, "t": "14:23:45", "f": 82.4, "r": 0, "c": 51284.3, "n": 82.4, "st": "ONLINE", "al": "ok" }
```

**Daily Summary Object:**
```json
{ "meterId": "FM-01", "date": "2025-05-14", "todayNet": 79.8, "yesterdayNet": 81.2, "consumption": -1.4, "fwdAvg": 82.1, "revAvg": 0, "cumEnd": 51284.3 }
```

### Alarms

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| PUT | `/api/config/alarms/:meterId` | Maint/Admin | Update threshold setpoints |

**Body:** `{ "threshFwdHi": 185, "threshFwdLo": 5, "threshNetHi": 175 }`

### Data Overrides

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/api/overrides` | All | Active overrides (add `?all=1` for history) |
| GET | `/api/overrides/gaps` | All | Gap analysis for a meter+timerange |
| POST | `/api/overrides` | Maint/Admin | Submit override |
| DELETE | `/api/overrides/:id` | Maint/Admin | Clear override |

**Gap Query Params:** `?meter=FM-01&from=2025-05-14T23:00&to=2025-05-15T06:30&resolution=1min`

**Submit Override Body:**
```json
{
  "meterId": "FM-03",
  "from": "2025-05-14T23:00:00",
  "to": "2025-05-15T06:30:00",
  "fwdValue": 119.5, "revValue": 0, "cumValue": 95000,
  "reasonCode": "RS485 Cable Fault",
  "reasonDetail": "Cable cut at junction box JB-07 discovered at 06:15. Process running at normal duty confirmed by VFD logs.",
  "refSource": "Night shift log page 47"
}
```

**Override ID format:** `OVR-20250514-FM03-001`

### Audit Trail

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/api/audit` | All | Query audit log |
| GET | `/api/audit/export` | Admin | Download CSV |

**Query Params:** `?severity=CRITICAL&eventType=OVERRIDE&username=engineer&search=FM-03&limit=100&offset=0`

**Severity levels:** `INFO` `WARNING` `CRITICAL` `SECURITY`
**Event types:** `LOGIN` `LOGOUT` `CONFIG_CHANGE` `OVERRIDE` `ALARM` `REPORT` `USER_MGMT` `SYSTEM`

### Users (Admin Only)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/users` | All users (passwords omitted) |
| POST | `/api/users` | Create user |
| PUT | `/api/users/:id` | Update user |
| DELETE | `/api/users/:id` | Delete user |

**Create User Body:** `{ "username": "ops1", "password": "Secure@123", "role": "Viewer", "name": "Ops User", "email": "ops1@plant.com", "dept": "Operations" }`

### Reports

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/reports/data` | Report JSON (preview) |
| GET | `/api/reports/export-csv` | Download CSV |

**Query Params:** `?from=2025-05-01T00:00&to=2025-05-14T23:59&meters=all`

### Email Config

| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/api/config/email` | All | Current email config |
| PUT | `/api/config/email` | Maint/Admin | Save config |
| POST | `/api/config/email/test` | Maint/Admin | Send test email |

### Health Check

```bash
curl http://localhost:3001/api/health
# → {"status":"ok","version":"v3.0.0","uptime":143.2,"meters":9,"ts":"2025-05-14T..."}
```

---

## WebSocket Protocol

Connect to `ws://localhost:3001/ws` (no auth on WS connect; data is non-sensitive live metrics).

### Server → Client Messages

**`meters` (every 1 second):**
```json
{
  "type": "meters",
  "ts": 1715700000000,
  "data": [
    { "id": "FM-01", "forward": 82.4, "reverse": 0, "cumulative": 51284.3, "netRate": 82.4,
      "todayNet": 79.8, "yesterdayNet": 81.2, "consumption": -1.4,
      "commState": "ONLINE", "alarmState": "ok", "alarmAck": false, "lastSeen": "..." },
    ...9 meters total
  ]
}
```

### Client → Server Messages

| Message | Description |
|---------|-------------|
| `{"type":"ping"}` | Keepalive; server replies `{"type":"pong"}` |

**JavaScript Example:**
```javascript
const ws = new WebSocket('ws://localhost:3001/ws');
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data);
  if (msg.type === 'meters') {
    // Update your state with msg.data (array of 9 meter updates)
  }
};
```

---

## Database / Persistence

The backend uses an **in-memory store with JSON file persistence** (zero native dependencies).

**Data files written to `/backend/data/`:**

| File | Contents | Write Frequency |
|------|----------|-----------------|
| `users.json` | User accounts (bcrypt hashed passwords) | On change |
| `meters.json` | Meter config + live state | Every 30s |
| `daily_summaries.json` | 90-day daily history per meter | Every 30s |
| `overrides.json` | Data override records | On change |
| `audit.json` | Last 10,000 audit entries | Every 30s |
| `alarms.json` | Active alarm records | Every 30s |
| `email_config.json` | SMTP + alert settings | On change |
| `readings.json` | Last 2h of RT readings | Every 30s |

**Data safety:** On `SIGINT`/`SIGTERM`, all data is flushed synchronously before exit.

---

## PostgreSQL Migration

The `db/store.js` module is the only file that needs changing. Replace the in-memory arrays with `pg` pool queries:

```javascript
// Install: npm install pg
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Replace: db.meters.find(m => m.id === id)
// With:    (await pool.query('SELECT * FROM meters WHERE id=$1', [id])).rows[0]

// Replace: db.meters.push(meter)
// With:    await pool.query('INSERT INTO meters (...) VALUES (...)', [...values])
```

SQL schema: run `psql $DATABASE_URL < schema.sql` (create `schema.sql` from the table definitions in `db/store.js` comments).

---

## Production MQTT/Modbus Integration

Replace `services/simulator.js` with real polling:

```javascript
// npm install mqtt modbus-serial
const mqtt   = require('mqtt');
const ModbusRTU = require('modbus-serial');

// MQTT subscriber
const mqttClient = mqtt.connect('mqtt://broker.plant.local');
mqttClient.subscribe('flowvision/+/readings');
mqttClient.on('message', (topic, payload) => {
  const meterId = topic.split('/')[1];   // e.g. FM-01
  const data    = JSON.parse(payload);
  updateMeter(meterId, { forward: data.fwd, reverse: data.rev, cumulative: data.cum });
  pushReading(meterId, { ms: Date.now(), ...data });
  broadcast('meters', [getMeter(meterId)]);
});

// Modbus RTU direct polling (if no MQTT broker)
const client = new ModbusRTU();
await client.connectRTUBuffered('/dev/ttyUSB0', { baudRate: 9600 });
// Poll each meter every 1s using meter.modbusAddr and meter.fwdReg
```

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP/WebSocket listen port |
| `JWT_SECRET` | `flowvision_pro_v3_secret_2025` | **Change in production!** |
| `NODE_ENV` | `development` | Set to `production` for optimised behaviour |
| `DATABASE_URL` | — | PostgreSQL connection string (if migrating) |
| `MQTT_BROKER` | — | MQTT broker URL (if using real hardware) |
| `MODBUS_PORT` | — | Serial port for Modbus RTU (e.g. `/dev/ttyUSB0`) |

---

## Project Structure

```
flowvision-pro/
├── backend/
│   ├── server.js                   ← Express + WebSocket entry point
│   ├── package.json
│   ├── Dockerfile
│   ├── data/                       ← JSON persistence (auto-created)
│   │   ├── users.json
│   │   ├── meters.json
│   │   ├── daily_summaries.json
│   │   ├── overrides.json
│   │   ├── audit.json
│   │   ├── alarms.json
│   │   ├── email_config.json
│   │   └── readings.json
│   ├── db/
│   │   ├── store.js                ← In-memory store + JSON persistence
│   │   └── seed.js                 ← Initial data seeding
│   ├── middleware/
│   │   └── auth.js                 ← JWT sign/verify middleware
│   ├── routes/
│   │   ├── auth.js                 ← POST /api/auth/login|logout
│   │   ├── meters.js               ← GET|PUT /api/meters/*
│   │   ├── overrides.js            ← GET|POST|DELETE /api/overrides/*
│   │   └── combined.js             ← Users, Audit, Reports, Config routes
│   └── services/
│       ├── simulator.js            ← 1s Modbus/MQTT simulation + WS broadcast
│       └── audit.js                ← Centralised audit logging
│
├── frontend/
│   ├── FlowVisionProAPI.jsx        ← Full React app (API-connected)
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── src/
│       └── main.jsx
│
├── docker-compose.yml
└── README.md
```

---

## Screens Implemented

| Screen | ID | Description |
|--------|----|-------------|
| Login | SCR-001 | Role-based auth via backend JWT |
| Navigation | SCR-002 | Persistent sidebar, top bar, IST clock, alarm bell |
| Overview | SCR-003 | 9-meter live grid, WebSocket updates, dial gauges |
| Meter Detail | SCR-004 | RT trend, 90-day historical chart, live metrics |
| Alarms | SCR-005 | Threshold edit (server-persisted), ACK via API |
| RTU Manager | SCR-006 | Modbus config cards, save to server |
| Compare | SCR-007 | 4-meter trend comparison, server history |
| Email | SCR-008 | SMTP config, recipients, toggles — server-persisted |
| Reports | SCR-009 | Server-generated reports, CSV download |
| Settings | SCR-010 | Meter config cards — server-persisted |
| Data Correction | SCR-011 | Gap viewer from real readings, server override API |
| Audit Trail | SCR-012 | Real server audit log, filter, export CSV |
| User Management | SCR-013 | Full CRUD via server API (Admin only) |

---

## Security Notes

1. **Change `JWT_SECRET`** before production deployment
2. Set `NODE_ENV=production`
3. Use HTTPS (nginx reverse proxy recommended in production)
4. The default passwords (`view123`, `eng456`, `Admin@123`) **must be changed** via User Management
5. Audit trail is append-only — no user role can delete entries
6. Passwords are bcrypt-hashed (salt rounds: 10)

---

*CONFIDENTIAL — For Internal Use Only | VISIONTECH AUTOMATION, DELHI | FlowVision Pro v3.0.0*
# SRF_Flowmeter
