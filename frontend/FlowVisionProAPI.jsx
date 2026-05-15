import { useState, useEffect, useCallback, useMemo, useRef, memo } from "react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ComposedChart } from "recharts";

// ═══════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════
const API  = typeof window !== 'undefined' && window.location.hostname !== 'localhost'
  ? `${window.location.origin}/api`
  : 'http://localhost:3001/api';
const WS_URL = API.replace(/^http/, 'ws').replace('/api', '/ws');

// ═══════════════════════════════════════════════════════
// DESIGN TOKENS
// ═══════════════════════════════════════════════════════
const C = {
  cyan:"#067a9c",green:"#0f8f5f",gold:"#b7791f",red:"#c53030",
  amber:"#b45309",purple:"#6d5bd0",steel:"#52657a",
  bg:"#f8fafc",card:"#ffffff",card2:"#f1f5f9",
  border:"#d8e0ea",text:"#172033",muted:"#687386",
  pink:"#b83280",orange:"#c05621",
};

// ═══════════════════════════════════════════════════════
// API HELPERS
// ═══════════════════════════════════════════════════════
async function apiFetch(path, opts = {}, token) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  const ct = res.headers.get('content-type');
  if (ct && ct.includes('text/csv')) return res.blob();
  return res.json();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ═══════════════════════════════════════════════════════
// SMALL COMPONENTS
// ═══════════════════════════════════════════════════════
const DialGauge = memo(({ value, max, color, size = 100 }) => {
  const pct = Math.min(Math.max((value || 0) / (max || 200), 0), 1);
  const r = size * 0.37, cx = size / 2, cy = size * 0.58;
  const rad = d => d * Math.PI / 180;
  const arc = (a1, a2, rr) => {
    const x1 = cx + rr * Math.cos(rad(a1)), y1 = cy + rr * Math.sin(rad(a1));
    const x2 = cx + rr * Math.cos(rad(a2)), y2 = cy + rr * Math.sin(rad(a2));
    return `M ${x1} ${y1} A ${rr} ${rr} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const sA = -210, eA = 30, nA = sA + pct * (eA - sA);
  const nx = cx + r * 0.8 * Math.cos(rad(nA)), ny = cy + r * 0.8 * Math.sin(rad(nA));
  return (
    <svg width={size} height={size * 0.72} overflow="visible">
      <path d={arc(-210, 30, r)} fill="none" stroke="#d8e0ea" strokeWidth={5} strokeLinecap="round" />
      <path d={arc(-210, Math.max(-209, nA), r)} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" />
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={3.5} fill={color} />
    </svg>
  );
});

const Pill = ({ state }) => {
  const m = { ONLINE: C.green, TIMEOUT: C.amber, OFFLINE: C.red };
  const col = m[state] || C.steel;
  return <span style={{ color: col, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif", border: `1px solid ${col}55`, borderRadius: 4, padding: "3px 9px", background: `${col}15` }}>{state}</span>;
};

const AlarmBadge = ({ state }) => {
  const m = { ok: [C.green, "OK"], warn: [C.amber, "WARN"], alarm: [C.red, "ALARM"], offline: [C.steel, "OFFLINE"] };
  const [col, lbl] = m[state] || [C.steel, "--"];
  return <span style={{ color: col, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif", border: `1px solid ${col}55`, borderRadius: 4, padding: "3px 9px", background: `${col}15` }}>{lbl}</span>;
};

const SHdr = ({ title, sub }) => (
  <div style={{ marginBottom: 30 }}>
    <h2 style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 32, color: C.cyan, letterSpacing: 0, margin: 0, fontWeight: 700 }}>{title}</h2>
    {sub && <div style={{ color: C.muted, fontSize: 17, marginTop: 6 }}>{sub}</div>}
  </div>
);

const Card = ({ children, style }) => (
  <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 24, ...style }}>{children}</div>
);

const Inp = ({ label, value, onChange, type = "text", disabled, style }) => (
  <div style={{ marginBottom: 20, ...style }}>
    {label && <div style={{ color: C.muted, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif", marginBottom: 8, letterSpacing: 0 }}>{label}</div>}
    <input type={type} value={value} onChange={onChange} disabled={disabled}
      style={{ width: "100%", background: disabled ? "#f8fafc" : C.card2, border: `1px solid ${disabled ? C.border : "#9fb5cc"}`, borderRadius: 8, padding: "14px 16px", color: disabled ? C.muted : C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, boxSizing: "border-box", outline: "none", cursor: disabled ? "not-allowed" : "text", opacity: disabled ? 0.6 : 1 }} />
  </div>
);

const Sel = ({ label, value, onChange, options, disabled }) => (
  <div style={{ marginBottom: 20 }}>
    {label && <div style={{ color: C.muted, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif", marginBottom: 8, letterSpacing: 0 }}>{label}</div>}
    <select value={value} onChange={onChange} disabled={disabled}
      style={{ width: "100%", background: C.card2, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 16px", color: disabled ? C.muted : C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, boxSizing: "border-box", outline: "none", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1 }}>
      {options.map(o => <option key={o.v ?? o} value={o.v ?? o}>{o.l ?? o}</option>)}
    </select>
  </div>
);

const Btn = ({ children, onClick, variant = "primary", small, disabled, style }) => {
  const bg = variant === "primary" ? C.cyan : variant === "danger" ? C.red : variant === "warning" ? C.amber : variant === "success" ? C.green : C.steel;
  return (
    <button onClick={onClick} disabled={disabled}
      style={{ background: `${bg}22`, border: `1px solid ${bg}`, borderRadius: 8, padding: small ? "10px 16px" : "14px 22px", color: bg, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, letterSpacing: 0, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1, transition: "all 0.15s", ...style }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.background = `${bg}44`; }}
      onMouseLeave={e => { if (!disabled) e.currentTarget.style.background = `${bg}22`; }}>
      {children}
    </button>
  );
};

// ═══════════════════════════════════════════════════════
// WS HOOK
// ═══════════════════════════════════════════════════════
function useWebSocket(token, onMeterUpdate) {
  const wsRef = useRef(null);
  const [wsStatus, setWsStatus] = useState('disconnected');

  useEffect(() => {
    if (!token) return;
    let reconnectTimer;

    function connect() {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen  = () => { setWsStatus('connected'); console.log('[ws] Connected'); };
      ws.onclose = () => {
        setWsStatus('reconnecting');
        reconnectTimer = setTimeout(connect, 3000);
      };
      ws.onerror = () => ws.close();
      ws.onmessage = ({ data }) => {
        try {
          const msg = JSON.parse(data);
          if (msg.type === 'meters') onMeterUpdate(msg.data);
        } catch {}
      };
    }

    connect();
    return () => {
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [token]);

  return wsStatus;
}

// ═══════════════════════════════════════════════════════
// LOGIN SCREEN
// ═══════════════════════════════════════════════════════
function LoginScreen({ onLogin }) {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState(''); const [loading, setLoading] = useState(false);
  const doLogin = async () => {
    if (!u || !p) return;
    setLoading(true);
    try {
      const data = await apiFetch('/auth/login', { method: 'POST', body: { username: u.trim(), password: p } });
      onLogin(data.token, data.user);
    } catch (e) {
      setErr(e.message); setP(''); setTimeout(() => setErr(''), 3000);
    } finally { setLoading(false); }
  };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
      <div style={{ position: "absolute", inset: 0, backgroundImage: `linear-gradient(rgba(6,122,156,0.03) 1px,transparent 1px),linear-gradient(90deg,rgba(6,122,156,0.03) 1px,transparent 1px)`, backgroundSize: "44px 44px", pointerEvents: "none" }} />
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 64, width: 640, boxShadow: "0 0 80px rgba(6,122,156,0.07)", position: "relative", zIndex: 1 }}>
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: C.green, display: "inline-block" }} />
            <span style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 30, color: C.cyan, letterSpacing: 1, fontWeight: 700 }}>FLOWVISION PRO</span>
          </div>
          <div style={{ color: C.muted, fontSize: 17, letterSpacing: 0 }}>INDUSTRIAL FLOW MONITORING v3</div>
          <div style={{ color: "#64748b", fontSize: 16, marginTop: 3 }}>9-Channel Modbus RS485 · MQTT · VISIONTECH</div>
        </div>
        {[["USERNAME", u, setU, "text"], ["PASSWORD", p, setP, "password"]].map(([lbl, val, set, tp]) => (
          <div key={lbl} style={{ marginBottom: 16 }}>
            <div style={{ color: C.muted, fontSize: 14, marginBottom: 6, letterSpacing: 0, fontFamily: "Inter, system-ui, sans-serif" }}>{lbl}</div>
            <input type={tp} value={val} onChange={e => set(e.target.value)} onKeyDown={e => e.key === "Enter" && doLogin()} autoFocus={lbl === "USERNAME"}
              style={{ width: "100%", background: C.card2, border: `1px solid ${C.border}`, borderRadius: 8, padding: "11px 14px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, boxSizing: "border-box", outline: "none" }} />
          </div>
        ))}
        {err && <div style={{ background: `${C.red}15`, border: `1px solid ${C.red}44`, borderRadius: 6, padding: "9px 14px", color: C.red, fontSize: 16, marginBottom: 14, fontFamily: "Inter, system-ui, sans-serif" }}>{err}</div>}
        <button onClick={doLogin} disabled={loading} style={{ width: "100%", background: `${C.cyan}22`, border: `1px solid ${C.cyan}`, borderRadius: 8, padding: 12, color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, letterSpacing: 4, cursor: "pointer", opacity: loading ? 0.7 : 1 }}>
          {loading ? "AUTHENTICATING..." : "SIGN IN"}
        </button>
        <div style={{ textAlign: "center", marginTop: 18, color: "#64748b", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>
          viewer/view123 · engineer/eng456 · admin/Admin@123
        </div>
        <div style={{ textAlign: "center", marginTop: 6, color: "#d8e0ea", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>© 2025 VISIONTECH AUTOMATION, DELHI</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// SIDEBAR
// ═══════════════════════════════════════════════════════
const TABS = [
  { id: "overview", label: "Overview", icon: "⊞" },
  { id: "alarms", label: "Alarms", icon: "⚠" },
  { id: "rtu", label: "Modbus RS485", icon: "⟺" },
  { id: "mqtt", label: "MQTT Config", icon: "◌" },
  { id: "compare", label: "Compare", icon: "↗" },
  { id: "email", label: "Email", icon: "✉" },
  { id: "reports", label: "Reports", icon: "⊟" },
  { id: "settings", label: "Settings", icon: "⚙" },
  { id: "override", label: "Data Correction", icon: "✎" },
  { id: "audit", label: "Audit Trail", icon: "≡" },
  { id: "flow", label: "Wireframe Flow", icon: "▤" },
  { id: "users", label: "User Mgmt", icon: "◉", adminOnly: true },
];

function Sidebar({ active, onNav, user, onLogout, alarmCount, wsStatus }) {
  const rc = { Viewer: C.steel, Operator: C.green, Maintenance: C.amber, Admin: C.red };
  return (
    <div style={{ width: 280, minHeight: "100vh", background: "#ffffff", borderRight: `1px solid ${C.border}`, display: "flex", flexDirection: "column", position: "fixed", left: 0, top: 0, bottom: 0, zIndex: 100 }}>
      <div style={{ padding: "18px 16px", borderBottom: `1px solid ${C.border}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: wsStatus === 'connected' ? C.green : C.amber, display: "inline-block" }} />
          <span style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, letterSpacing: 3, fontWeight: 600 }}>FLOWVISION</span>
        </div>
        <div style={{ color: "#64748b", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", letterSpacing: 2 }}>PRO v3 · {wsStatus.toUpperCase()}</div>
      </div>
      <nav style={{ flex: 1, padding: "10px 8px", overflowY: "auto" }}>
        {TABS.filter(t => !t.adminOnly || user.role === "Admin").map(tab => (
          <button key={tab.id} onClick={() => onNav(tab.id)}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 7, border: "none", cursor: "pointer", background: active === tab.id ? `${C.cyan}18` : "transparent", color: active === tab.id ? C.cyan : C.muted, fontSize: 16, textAlign: "left", marginBottom: 1, transition: "all 0.12s", boxShadow: active === tab.id ? `inset 2px 0 0 ${C.cyan}` : "none", fontFamily: "Inter, system-ui, sans-serif" }}>
            <span style={{ fontSize: 16 }}>{tab.icon}</span>
            {tab.label}
            {tab.id === "alarms" && alarmCount > 0 && <span style={{ marginLeft: "auto", background: C.red, color: "#fff", borderRadius: 10, padding: "1px 6px", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{alarmCount}</span>}
          </button>
        ))}
      </nav>
      <div style={{ padding: "12px 14px", borderTop: `1px solid ${C.border}` }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <div>
            <div style={{ color: C.text, fontSize: 16, fontWeight: 600 }}>{user.name}</div>
            <div style={{ color: rc[user.role] || C.steel, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif" }}>{user.role.toUpperCase()}</div>
          </div>
          <button onClick={onLogout} style={{ background: `${C.red}22`, border: `1px solid ${C.red}55`, borderRadius: 5, padding: "4px 8px", color: C.red, cursor: "pointer", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>LOGOUT</button>
        </div>
        <div style={{ color: "#d8e0ea", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>© VISIONTECH AUTOMATION</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// TOP BAR
// ═══════════════════════════════════════════════════════
function TopBar({ alarmCount, user, onAlarmClick }) {
  const [time, setTime] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setTime(new Date()), 1000); return () => clearInterval(t); }, []);
  return (
    <div style={{ height: 72, background: "#ffffff", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 24px", position: "fixed", left: 280, right: 0, top: 0, zIndex: 99 }}>
      <div style={{ color: C.muted, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>VISIONTECH AUTOMATION · DELHI PLANT</div>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div style={{ color: C.steel, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
          {time.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} · {time.toLocaleTimeString("en-GB")} IST
        </div>
        <button onClick={onAlarmClick} style={{ background: "transparent", border: "none", cursor: "pointer", position: "relative", fontSize: 16, padding: 2 }}>
          🔔{alarmCount > 0 && <span style={{ position: "absolute", top: -3, right: -5, background: C.red, color: "#fff", borderRadius: 9, padding: "0 5px", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{alarmCount}</span>}
        </button>
        <span style={{ background: `${C.cyan}18`, border: `1px solid ${C.cyan}44`, borderRadius: 5, padding: "3px 10px", color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{user.username}</span>
      </div>
    </div>
  );
}

function AppFooter({ meters, user }) {
  const online = meters.filter(m => m.commState === "ONLINE").length;
  const timeout = meters.filter(m => m.commState === "TIMEOUT").length;
  const offline = meters.filter(m => m.commState === "OFFLINE").length;
  return (
    <footer style={{ marginLeft: 280, borderTop: `1px solid ${C.border}`, background: "#ffffff", padding: "10px 24px", color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 13, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <span>FLOWVISION PRO v3 · VISIONTECH AUTOMATION, DELHI</span>
      <span>ONLINE {online} · TIMEOUT {timeout} · OFFLINE {offline}</span>
      <span>SESSION {user.username} · {user.role}</span>
    </footer>
  );
}

// ═══════════════════════════════════════════════════════
// METER CARD
// ═══════════════════════════════════════════════════════
function MeterCard({ meter, onClick }) {
  const borderCol = meter.commState === "OFFLINE" ? "#1a2535" : meter.alarmState === "alarm" ? C.red : meter.alarmState === "warn" ? C.amber : C.border;
  const glow = meter.alarmState === "alarm" ? `0 0 18px ${C.red}2e` : meter.alarmState === "warn" ? `0 0 12px ${C.amber}2e` : "none";
  const calibDays = Math.floor((new Date(meter.calibDue) - new Date()) / 86400000);
  const [clbl, ccol] = calibDays < 0 ? ["Overdue", C.red] : calibDays < 90 ? [`${calibDays}d due`, C.amber] : ["OK", C.green];
  const dotCol = { ok: C.green, warn: C.amber, alarm: C.red, offline: C.steel }[meter.alarmState] || C.steel;

  return (
    <div onClick={onClick} style={{ background: C.card, border: `1px solid ${borderCol}`, borderRadius: 12, padding: 14, cursor: "pointer", boxShadow: glow, opacity: meter.commState === "OFFLINE" ? 0.62 : 1, transition: "transform 0.2s", userSelect: "none" }}
      onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
      onMouseLeave={e => e.currentTarget.style.transform = ""}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 9 }}>
        <div>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: "#172033", letterSpacing: 0.5, fontWeight: 600 }}>{meter.id} — {meter.location}</div>
          <div style={{ color: C.gold, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{meter.tag}</div>
          <div style={{ color: "#7c6fcd", fontSize: 16, marginTop: 1 }}>{meter.model}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "flex-end" }}>
          <span style={{ color: ccol, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", border: `1px solid ${ccol}55`, borderRadius: 3, padding: "1px 5px" }}>{clbl}</span>
          <Pill state={meter.commState} />
          <span style={{ color: dotCol, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", display: "flex", alignItems: "center", gap: 4 }}>A<span style={{ width: 7, height: 7, borderRadius: "50%", background: dotCol, display: "inline-block" }} /></span>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-around", marginBottom: 5 }}>
        {[[meter.todayNet || 0, C.cyan, "T.NET"], [meter.yesterdayNet || 0, C.pink, "Y.NET"], [Math.abs(meter.consumption || 0), C.purple, "ΔCON"]].map(([v, col, lbl]) => (
          <div key={lbl} style={{ textAlign: "center" }}>
            <DialGauge value={v} max={meter.maxFlow || 200} color={meter.commState === "OFFLINE" ? C.steel : col} size={96} />
            <div style={{ color: meter.commState === "OFFLINE" ? C.muted : col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 20, marginTop: 1 }}>{meter.commState === "OFFLINE" ? "--" : (+v).toFixed(1)}</div>
            <div style={{ color: C.muted, fontSize: 12 }}>{lbl}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", background: C.card2, borderRadius: 5, padding: "4px 0", marginBottom: 5 }}>
        {[[C.gold, meter.todayNet, "TODAY"], [C.steel, meter.yesterdayNet, "YEST"], [(meter.consumption || 0) >= 0 ? C.purple : C.red, meter.consumption, "ΔNET"]].map(([col, v, lbl], i) => (
          <div key={lbl} style={{ textAlign: "center", borderRight: i < 2 ? `1px solid ${C.border}` : "none", padding: "2px 3px" }}>
            <div style={{ color: meter.commState === "OFFLINE" ? C.muted : col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 18 }}>{meter.commState === "OFFLINE" ? "--" : (lbl === "ΔNET" && (+v) > 0 ? "+" : "") + (+v || 0).toFixed(1)}</div>
            <div style={{ color: C.muted, fontSize: 12 }}>{lbl}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 3 }}>
        {[["FWD", meter.forward, C.green], ["REV", meter.reverse, C.red], ["CUM", meter.cumulative, C.cyan]].map(([lbl, v, col]) => (
          <div key={lbl} style={{ background: C.card2, borderRadius: 4, padding: "4px 2px", borderTop: `2px solid ${col}33`, textAlign: "center" }}>
            <div style={{ color: meter.commState === "OFFLINE" ? C.muted : col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 18 }}>{meter.commState === "OFFLINE" ? "--" : (v !== null && v !== undefined ? (+v).toFixed(1) : "--")}</div>
            <div style={{ color: C.muted, fontSize: 12 }}>{lbl}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// OVERVIEW
// ═══════════════════════════════════════════════════════
function OverviewPage({ meters, onMeterClick }) {
  return (
    <div>
      <SHdr title="LIVE MONITORING — ALL METERS" sub="9-Channel Modbus RS485 · MQTT · Real-time WebSocket · Click card for detail" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 3, marginBottom: 16, background: C.card, borderRadius: 10, padding: "10px 12px", border: `1px solid ${C.border}` }}>
        {meters.map(m => {
          const col = { ONLINE: C.green, TIMEOUT: C.amber, OFFLINE: C.red }[m.commState] || C.steel;
          return (
            <div key={m.id} style={{ textAlign: "center", cursor: "pointer" }} onClick={() => onMeterClick(m.id)}>
              <div style={{ color: col, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{m.id}</div>
              <div style={{ width: 7, height: 7, borderRadius: "50%", background: col, margin: "3px auto" }} />
              <div style={{ color: col, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{m.commState}</div>
            </div>
          );
        })}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 14 }}>
        {meters.map(m => <MeterCard key={m.id} meter={m} onClick={() => onMeterClick(m.id)} />)}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// METER DETAIL
// ═══════════════════════════════════════════════════════
function MeterDetailPage({ meter, token, onBack }) {
  const [rtRange, setRtRange] = useState("1H");
  const [histRange, setHistRange] = useState("30D");
  const [rtData, setRtData] = useState([]);
  const [histData, setHistData] = useState([]);
  const [showFwd, setShowFwd] = useState(true);
  const [showRev, setShowRev] = useState(true);
  const [showCum, setShowCum] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const hours = rtRange === "1H" ? 1 : rtRange === "6H" ? 6 : 24;
    apiFetch(`/meters/${meter.id}/rt?hours=${hours}`, {}, token)
      .then(d => setRtData(d.slice(-300)))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [meter.id, rtRange, token]);

  useEffect(() => {
    const days = histRange === "7D" ? 7 : histRange === "30D" ? 30 : 90;
    apiFetch(`/meters/${meter.id}/history?days=${days}`, {}, token)
      .then(setHistData).catch(console.error);
  }, [meter.id, histRange, token]);

  const calibDays = Math.floor((new Date(meter.calibDue) - new Date()) / 86400000);
  const [clbl, ccol] = calibDays < 0 ? ["Overdue", C.red] : calibDays < 90 ? [`${calibDays}d due`, C.amber] : ["OK", C.green];
  const ttStyle = { contentStyle: { background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }, labelStyle: { color: C.muted } };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18, flexWrap: "wrap" }}>
        <Btn onClick={onBack} variant="ghost">← BACK</Btn>
        <div>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 24, color: C.cyan, letterSpacing: 0, fontWeight: 700 }}>{meter.id} [{meter.tag}] — {meter.location}</div>
          <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, marginTop: 2 }}>{meter.model} · SN: {meter.serial} · Addr: {meter.modbusAddr} · {meter.baudRate}bd · Cal Due: {meter.calibDue}</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <span style={{ color: ccol, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", border: `1px solid ${ccol}44`, borderRadius: 4, padding: "2px 8px" }}>{clbl}</span>
          <Pill state={meter.commState} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 14 }}>
        {[[C.gold, "TODAY NET FLOW", meter.todayNet, "m³/hr"], [C.pink, "YESTERDAY NET FLOW", meter.yesterdayNet, "m³/hr"], [(meter.consumption || 0) >= 0 ? C.purple : C.red, "CONSUMPTION DELTA", meter.consumption, "m³"]].map(([col, title, val, unit]) => (
          <Card key={title} style={{ textAlign: "center", borderTop: `3px solid ${col}`, padding: 14 }}>
            <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, letterSpacing: 2, marginBottom: 8 }}>{title}</div>
            <DialGauge value={Math.abs(val || 0)} max={meter.maxFlow || 200} color={col} size={110} />
            <div style={{ color: col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 28, margin: "6px 0" }}>{(+(val || 0)).toFixed(2)}</div>
            <div style={{ color: C.muted, fontSize: 14 }}>{unit}</div>
          </Card>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 14 }}>
        {[["FORWARD FLOW", meter.forward, C.green, "m³/hr"], ["REVERSE FLOW", meter.reverse, C.red, "m³/hr"], ["CUMULATIVE", meter.cumulative, C.cyan, "m³ total"]].map(([title, val, col, unit]) => (
          <Card key={title} style={{ borderTop: `3px solid ${col}`, textAlign: "center", padding: 14 }}>
            <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, letterSpacing: 2, marginBottom: 8 }}>{title}</div>
            <div style={{ color: col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 28, letterSpacing: 0 }}>{meter.commState === "OFFLINE" ? "--" : (+(val || 0)).toFixed(2)}</div>
            <div style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>{unit}</div>
          </Card>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, letterSpacing: 1 }}>REAL-TIME TREND {loading && <span style={{ color: C.muted, fontSize: 16 }}>loading...</span>}</div>
            <div style={{ display: "flex", gap: 5 }}>
              {["1H", "6H", "24H"].map(r => <button key={r} onClick={() => setRtRange(r)} style={{ background: rtRange === r ? `${C.cyan}33` : "transparent", border: `1px solid ${rtRange === r ? C.cyan : C.border}`, borderRadius: 4, padding: "3px 9px", color: rtRange === r ? C.cyan : C.muted, cursor: "pointer", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{r}</button>)}
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, marginBottom: 8 }}>
            {[["FWD", showFwd, setShowFwd, C.cyan], ["REV", showRev, setShowRev, C.red], ["CUM", showCum, setShowCum, C.gold]].map(([lbl, on, set, col]) => (
              <label key={lbl} style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer", color: on ? col : C.muted, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>
                <input type="checkbox" checked={on} onChange={e => set(e.target.checked)} style={{ accentColor: col }} />{lbl}
              </label>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={190}>
            <LineChart data={rtData} margin={{ top: 4, right: 4, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d8e0ea" />
              <XAxis dataKey="t" interval={Math.floor(rtData.length / 5) || 1} />
              <YAxis />
              <Tooltip {...ttStyle} />
              {showFwd && <Line type="monotone" dataKey="f" stroke={C.cyan} dot={false} strokeWidth={1.5} name="Forward" />}
              {showRev && <Line type="monotone" dataKey="r" stroke={C.red} dot={false} strokeWidth={1.5} name="Reverse" />}
              {showCum && <Line type="monotone" dataKey="c" stroke={C.gold} dot={false} strokeWidth={1.5} name="Cumulative" />}
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.gold, letterSpacing: 1 }}>HISTORICAL TREND</div>
            <div style={{ display: "flex", gap: 5 }}>
              {["7D", "30D", "90D"].map(r => <button key={r} onClick={() => setHistRange(r)} style={{ background: histRange === r ? `${C.gold}33` : "transparent", border: `1px solid ${histRange === r ? C.gold : C.border}`, borderRadius: 4, padding: "3px 9px", color: histRange === r ? C.gold : C.muted, cursor: "pointer", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{r}</button>)}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={210}>
            <ComposedChart data={histData} margin={{ top: 4, right: 4, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d8e0ea" />
              <XAxis dataKey="date" interval={Math.floor(histData.length / 6) || 1} />
              <YAxis />
              <Tooltip {...ttStyle} />
              <Bar dataKey="todayNet" fill={`${C.gold}55`} name="Daily Net" />
              <Line type="monotone" dataKey="consumption" stroke={C.purple} dot={false} strokeWidth={2} name="Δ Consumption" />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// ALARMS PAGE
// ═══════════════════════════════════════════════════════
function AlarmsPage({ meters, user, token, showToast }) {
  const edit = user.role === "Admin" || user.role === "Maintenance";

  const saveThreshold = async (meterId, field, val) => {
    try {
      await apiFetch(`/config/alarms/${meterId}`, { method: 'PUT', body: { [field]: parseFloat(val) } }, token);
      showToast(`${meterId} ${field} → ${val}`);
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  const ack = async (meterId) => {
    try {
      await apiFetch(`/meters/${meterId}/ack`, { method: 'POST' }, token);
      showToast(`Alarm acknowledged: ${meterId}`);
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  const ThFld = ({ m, field }) => (
    <td style={{ padding: "6px 3px" }}>
      <input type="number" defaultValue={m[field]} onBlur={e => saveThreshold(m.id, field, e.target.value)} disabled={!edit}
        style={{ width: 96, background: edit ? C.card2 : C.bg, border: `1px solid ${edit ? "#9fb5cc" : C.border}`, borderRadius: 4, padding: "4px 5px", color: edit ? C.text : C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, textAlign: "center", opacity: edit ? 1 : 0.55, cursor: edit ? "text" : "not-allowed" }} />
    </td>
  );

  return (
    <div>
      <SHdr title="ALARM CONFIGURATION" sub="Live threshold setpoints — changes take effect immediately" />
      <div style={{ background: edit ? `${C.cyan}10` : `${C.amber}10`, border: `1px solid ${edit ? C.cyan : C.amber}33`, borderRadius: 7, padding: "9px 14px", marginBottom: 16, fontSize: 16, color: edit ? C.cyan : C.amber, fontFamily: "Inter, system-ui, sans-serif" }}>
        {edit ? "✓ All threshold values editable. Changes persist to server immediately." : "⚠ Read-only view. Contact admin/maintenance to modify alarm setpoints."}
      </div>
      <Card style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
          <thead>
            <tr style={{ background: "#f8fafc" }}>
              {["METER / TAG", "COMM", "FWD HI", "FWD LO", "REV HI", "REV LO", "NET HI", "NET LO", "FWD STATUS", "ALARM", "LIVE FWD", "ACK"].map(h => (
                <th key={h} style={{ padding: "10px 8px", color: C.muted, textAlign: "left", fontSize: 14, letterSpacing: 0, borderBottom: `1px solid ${C.border}` }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {meters.map(m => (
              <tr key={m.id} style={{ borderBottom: `1px solid ${C.border}22`, background: m.alarmState === "alarm" ? `${C.red}08` : m.alarmState === "warn" ? `${C.amber}08` : "transparent" }}>
                <td style={{ padding: "8px 6px" }}>
                  <div style={{ color: C.text, fontWeight: 600 }}>{m.id}</div>
                  <div style={{ color: C.gold, fontSize: 16 }}>{m.tag}</div>
                  <div style={{ color: C.muted, fontSize: 14 }}>{m.location}</div>
                </td>
                <td style={{ padding: "8px 6px" }}><Pill state={m.commState} /></td>
                <ThFld m={m} field="threshFwdHi" /><ThFld m={m} field="threshFwdLo" />
                <ThFld m={m} field="threshRevHi" /><ThFld m={m} field="threshRevLo" />
                <ThFld m={m} field="threshNetHi" /><ThFld m={m} field="threshNetLo" />
                <td style={{ padding: "8px 6px" }}><AlarmBadge state={m.alarmState} /></td>
                <td style={{ padding: "8px 6px" }}><AlarmBadge state={m.alarmState} /></td>
                <td style={{ padding: "8px 6px", color: m.alarmState === "alarm" ? C.red : m.alarmState === "warn" ? C.amber : C.green, fontFamily: "Inter, system-ui, sans-serif" }}>{m.commState === "OFFLINE" ? "--" : (+(m.forward || 0)).toFixed(2)}</td>
                <td style={{ padding: "8px 6px" }}>
                  <button onClick={() => ack(m.id)} disabled={m.alarmState === "ok" || m.alarmState === "offline"}
                    style={{ background: `${C.amber}22`, border: `1px solid ${C.amber}44`, borderRadius: 4, padding: "3px 8px", color: m.alarmAck ? C.muted : C.amber, cursor: "pointer", fontSize: 16, opacity: m.alarmState === "ok" || m.alarmState === "offline" ? 0.25 : 1 }}>ACK</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// RTU MANAGER
// ═══════════════════════════════════════════════════════
function RTUManagerPage({ meters, user, token, showToast }) {
  const edit = user.role === "Admin" || user.role === "Maintenance";
  const [localMeters, setLocalMeters] = useState({});

  const getVal = (m, field) => (localMeters[m.id] || {})[field] ?? m[field];
  const setVal = (meterId, field, val) => setLocalMeters(p => ({ ...p, [meterId]: { ...(p[meterId] || {}), [field]: val } }));

  const saveConfig = async (m) => {
    const changes = localMeters[m.id] || {};
    if (!Object.keys(changes).length) { showToast("No changes to save"); return; }
    try {
      await apiFetch(`/meters/${m.id}`, { method: 'PUT', body: changes }, token);
      showToast(`${m.id} [${m.tag}] config saved`);
      setLocalMeters(p => { const n = { ...p }; delete n[m.id]; return n; });
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  return (
    <div>
      <SHdr title="MODBUS RS485 CONFIGURATION" sub="Register map and communication parameters — persisted to server" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 14 }}>
        {meters.map(m => (
          <Card key={m.id} style={{ borderTop: `2px solid ${m.commState === "ONLINE" ? C.green : m.commState === "TIMEOUT" ? C.amber : C.red}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div><div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.text, fontWeight: 600 }}>{m.id} — {m.location}</div><div style={{ color: C.gold, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{m.tag}</div></div>
              <Pill state={m.commState} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 10px" }}>
              {[["SLAVE ADDRESS", "modbusAddr", "number"], ["FWD REG", "fwdReg", "number"], ["REV REG", "revReg", "number"], ["CUM REG", "cumReg", "number"]].map(([lbl, fld, tp]) => (
                <Inp key={fld} label={lbl} value={getVal(m, fld)} onChange={e => setVal(m.id, fld, tp === "number" ? parseInt(e.target.value) : e.target.value)} type={tp} disabled={!edit} />
              ))}
              <Sel label="BAUD RATE" value={getVal(m, "baudRate")} onChange={e => setVal(m.id, "baudRate", parseInt(e.target.value))} options={[1200, 2400, 4800, 9600, 19200, 38400, 115200].map(v => ({ v, l: v + " bps" }))} disabled={!edit} />
              <Sel label="PARITY" value={getVal(m, "parity")} onChange={e => setVal(m.id, "parity", e.target.value)} options={["None", "Even", "Odd"]} disabled={!edit} />
              <Sel label="STOP BITS" value={getVal(m, "stopBits")} onChange={e => setVal(m.id, "stopBits", parseInt(e.target.value))} options={[{ v: 1, l: "1" }, { v: 2, l: "2" }]} disabled={!edit} />
              <Sel label="DATA TYPE" value={getVal(m, "dataType")} onChange={e => setVal(m.id, "dataType", e.target.value)} options={["FLOAT32", "FLOAT64", "INT16", "UINT16", "INT32"]} disabled={!edit} />
            </div>
            <Sel label="WORD ORDER" value={getVal(m, "wordOrder")} onChange={e => setVal(m.id, "wordOrder", e.target.value)} options={["Big-Endian", "Little-Endian", "Mid-Big Endian", "Mid-Little Endian"]} disabled={!edit} />
            <div style={{ background: C.card2, borderRadius: 5, padding: "6px 10px", marginBottom: edit ? 10 : 0, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", color: C.muted, display: "flex", justifyContent: "space-between" }}>
              <span>Last: {m.lastSeen ? new Date(m.lastSeen).toLocaleTimeString("en-GB") : "--"}</span>
              <span>Addr {m.modbusAddr} · {m.baudRate}bd</span>
            </div>
            {edit && <Btn onClick={() => saveConfig(m)} style={{ width: "100%" }}>SAVE CONFIG</Btn>}
          </Card>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// TREND COMPARE
// ═══════════════════════════════════════════════════════
function TrendComparePage({ meters, token }) {
  const [m1, setM1] = useState(0); const [m2, setM2] = useState(1); const [m3, setM3] = useState(-1); const [m4, setM4] = useState(-1);
  const [param, setParam] = useState("todayNet"); const [range, setRange] = useState(30);
  const [data, setData] = useState([]); const [loading, setLoading] = useState(false);
  const COLS = [C.cyan, C.green, C.orange, C.pink];

  const compare = async () => {
    setLoading(true);
    try {
      const sel = [m1, m2, m3, m4].filter(i => i >= 0);
      const allHist = await Promise.all(sel.map(mi => apiFetch(`/meters/${meters[mi].id}/history?days=${range}`, {}, token)));
      const dateSet = new Map();
      sel.forEach((mi, idx) => {
        allHist[idx].forEach(h => {
          if (!dateSet.has(h.date)) dateSet.set(h.date, { date: h.date });
          dateSet.get(h.date)[meters[mi].id] = h[param] ?? 0;
        });
      });
      setData([...dateSet.values()].sort((a, b) => a.date.localeCompare(b.date)));
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  useEffect(() => { if (meters.length) compare(); }, []);
  const mOpts = meters.map((m, i) => ({ v: i, l: `${m.id} [${m.tag}] ${m.location}` }));
  const active = [m1, m2, m3, m4].filter(i => i >= 0);

  return (
    <div>
      <SHdr title="TREND COMPARISON" sub="Overlay up to 4 meters · Historical data from server" />
      <Card style={{ marginBottom: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10, marginBottom: 10 }}>
          <Sel label="METER 1 (REQ)" value={m1} onChange={e => setM1(parseInt(e.target.value))} options={mOpts} />
          <Sel label="METER 2 (REQ)" value={m2} onChange={e => setM2(parseInt(e.target.value))} options={mOpts} />
          <Sel label="METER 3 (OPT)" value={m3} onChange={e => setM3(parseInt(e.target.value))} options={[{ v: -1, l: "-- None --" }, ...mOpts]} />
          <Sel label="METER 4 (OPT)" value={m4} onChange={e => setM4(parseInt(e.target.value))} options={[{ v: -1, l: "-- None --" }, ...mOpts]} />
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
          <Sel label="PARAMETER" value={param} onChange={e => setParam(e.target.value)} options={["todayNet", "fwdAvg", "revAvg", "cumEnd", "consumption"]} style={{ marginBottom: 0, minWidth: 150 }} />
          <Sel label="DAYS" value={range} onChange={e => setRange(parseInt(e.target.value))} options={[{ v: 7, l: "7 Days" }, { v: 14, l: "14 Days" }, { v: 30, l: "30 Days" }, { v: 60, l: "60 Days" }]} style={{ marginBottom: 0, minWidth: 120 }} />
          <Btn onClick={compare} disabled={loading}>{loading ? "LOADING..." : "COMPARE"}</Btn>
        </div>
      </Card>
      <Card>
        <div style={{ display: "flex", gap: 16, marginBottom: 12 }}>
          {active.map((mi, idx) => <span key={mi} style={{ color: COLS[idx], fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 20, height: 2, background: COLS[idx], display: "inline-block" }} />{meters[mi].id} [{meters[mi].tag}]</span>)}
        </div>
        <ResponsiveContainer width="100%" height={340}>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#d8e0ea" />
            <XAxis dataKey="date" interval={Math.floor(data.length / 8) || 1} />
            <YAxis />
            <Tooltip contentStyle={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }} labelStyle={{ color: C.muted }} />
            <Legend wrapperStyle={{ color: C.muted }} />
            {active.map((mi, idx) => <Line key={meters[mi].id} type="monotone" dataKey={meters[mi].id} stroke={COLS[idx]} dot={false} strokeWidth={2} name={`${meters[mi].id} [${meters[mi].tag}]`} />)}
          </LineChart>
        </ResponsiveContainer>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// EMAIL PAGE
// ═══════════════════════════════════════════════════════
function EmailPage({ user, token, showToast }) {
  const edit = user.role === "Admin" || user.role === "Maintenance";
  const [cfg, setCfg] = useState(null);
  const [newE, setNewE] = useState("");

  useEffect(() => { apiFetch('/config/email', {}, token).then(setCfg).catch(console.error); }, [token]);
  if (!cfg) return <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", padding: 40, textAlign: "center" }}>Loading email config...</div>;

  const save = async () => {
    try { await apiFetch('/config/email', { method: 'PUT', body: cfg }, token); showToast("Email settings saved"); }
    catch (e) { showToast(`Error: ${e.message}`); }
  };

  const addEmail = () => {
    if (newE && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newE) && !cfg.recipients.includes(newE)) {
      setCfg(c => ({ ...c, recipients: [...c.recipients, newE] }));
      setNewE("");
    }
  };

  const Tog = ({ on, onChange, label }) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: `1px solid ${C.border}22` }}>
      <span style={{ color: C.text, fontSize: 16 }}>{label}</span>
      <button onClick={() => edit && onChange(!on)} style={{ width: 38, height: 20, borderRadius: 10, background: on ? C.cyan : "#d8e0ea", border: "none", cursor: edit ? "pointer" : "not-allowed", position: "relative", transition: "all 0.3s", opacity: edit ? 1 : 0.6 }}>
        <span style={{ position: "absolute", top: 2, left: on ? 20 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "all 0.3s" }} />
      </button>
    </div>
  );

  return (
    <div>
      <SHdr title="EMAIL NOTIFICATION CONFIGURATION" sub="Recipients, alerts and SMTP — server-persisted" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div>
          <Card style={{ marginBottom: 14 }}>
            <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, letterSpacing: 1, marginBottom: 12 }}>EMAIL RECIPIENTS</div>
            <div style={{ display: "flex", gap: 7, marginBottom: 10 }}>
              <input value={newE} onChange={e => setNewE(e.target.value)} onKeyDown={e => e.key === "Enter" && addEmail()} placeholder="Add email..." disabled={!edit}
                style={{ flex: 1, background: C.card2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "7px 10px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, outline: "none" }} />
              <Btn onClick={addEmail} disabled={!edit} small>ADD</Btn>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {(cfg.recipients || []).map(e => (
                <span key={e} style={{ background: `${C.cyan}18`, border: `1px solid ${C.cyan}44`, borderRadius: 20, padding: "3px 10px", color: C.cyan, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", display: "flex", alignItems: "center", gap: 6 }}>
                  {e}{edit && <span onClick={() => setCfg(c => ({ ...c, recipients: c.recipients.filter(x => x !== e) }))} style={{ cursor: "pointer", color: C.red, fontSize: 16 }}>×</span>}
                </span>
              ))}
            </div>
          </Card>
          <Card>
            <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.gold, letterSpacing: 1, marginBottom: 10 }}>ALERT SETTINGS</div>
            <Tog on={cfg.alarmOn} onChange={v => setCfg(c => ({ ...c, alarmOn: v }))} label="Threshold Alarm Emails" />
            <Tog on={cfg.dailyOn} onChange={v => setCfg(c => ({ ...c, dailyOn: v }))} label="Automatic Daily Report Email" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: `1px solid ${C.border}22` }}>
              <span style={{ color: C.text, fontSize: 16 }}>Daily Report Time</span>
              <input type="time" value={cfg.dailyTime || "08:00"} onChange={e => setCfg(c => ({ ...c, dailyTime: e.target.value }))} disabled={!edit}
                style={{ background: C.card2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "4px 8px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }} />
            </div>
            <Tog on={cfg.commOn} onChange={v => setCfg(c => ({ ...c, commOn: v }))} label="Communication Failure Alerts" />
            <Tog on={cfg.calibOn} onChange={v => setCfg(c => ({ ...c, calibOn: v }))} label="Calibration Due Reminders" />
          </Card>
        </div>
        <div>
          <Card style={{ marginBottom: 14 }}>
            <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.purple, letterSpacing: 1, marginBottom: 12 }}>SMTP CONFIGURATION</div>
            {[["SMTP SERVER", "smtp"], ["PORT", "port"], ["FROM ADDRESS", "from"], ["USERNAME", "username"]].map(([lbl, fld]) => (
              <Inp key={fld} label={lbl} value={cfg[fld] || ""} onChange={e => setCfg(c => ({ ...c, [fld]: e.target.value }))} disabled={!edit} />
            ))}
            <Inp label="PASSWORD" value={cfg.password || ""} onChange={e => setCfg(c => ({ ...c, password: e.target.value }))} type="password" disabled={!edit} />
            <Sel label="ENCRYPTION" value={cfg.encryption || "TLS/STARTTLS"} onChange={e => setCfg(c => ({ ...c, encryption: e.target.value }))} options={["TLS/STARTTLS", "SSL", "None"]} disabled={!edit} />
            {edit && (
              <div style={{ display: "flex", gap: 7 }}>
                <Btn onClick={save} style={{ flex: 1 }}>SAVE SETTINGS</Btn>
                <Btn onClick={async () => { try { await apiFetch('/config/email/test', { method: 'POST' }, token); showToast("Test email sent"); } catch (e) { showToast(`Error: ${e.message}`); } }} variant="ghost" style={{ flex: 1 }}>SEND TEST</Btn>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// REPORTS PAGE
// ═══════════════════════════════════════════════════════
function ReportsPage({ meters, user, token, showToast }) {
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 7); return d.toISOString().slice(0, 16); });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 16));
  const [mSel, setMSel] = useState("all");
  const [preview, setPreview] = useState([]);
  const [loading, setLoading] = useState(false);

  const genPreview = async () => {
    setLoading(true);
    try {
      const data = await apiFetch(`/reports/data?from=${from}&to=${to}&meters=${mSel}`, {}, token);
      setPreview(data.rows || []);
      showToast(`Report ready: ${data.totalRows} rows`);
    } catch (e) { showToast(`Error: ${e.message}`); }
    setLoading(false);
  };

  const exportCSV = async () => {
    try {
      const blob = await apiFetch(`/reports/export-csv?from=${from}&to=${to}&meters=${mSel}`, { headers: { Authorization: `Bearer ${token}` } }, token);
      downloadBlob(blob, `FlowVision_Report_${from.slice(0, 10)}_${to.slice(0, 10)}.csv`);
      showToast("CSV downloaded");
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  return (
    <div>
      <SHdr title="REPORTS GENERATION" sub="Server-side report generation · Excel/CSV · Real historical data" />
      <Card style={{ marginBottom: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 10 }}>
          <Inp label="FROM DATE & TIME" value={from} onChange={e => setFrom(e.target.value)} type="datetime-local" />
          <Inp label="TO DATE & TIME" value={to} onChange={e => setTo(e.target.value)} type="datetime-local" />
          <Sel label="FLOW METER" value={mSel} onChange={e => setMSel(e.target.value)} options={[{ v: "all", l: "All Meters (Separate Sections)" }, ...meters.map(m => ({ v: m.id, l: `${m.id} [${m.tag}] ${m.location}` }))]} />
        </div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          <Btn onClick={genPreview} disabled={loading}>{loading ? "LOADING..." : "VIEW REPORT"}</Btn>
          <Btn onClick={exportCSV} disabled={!preview.length} variant="success">EXPORT CSV</Btn>
          <Btn onClick={() => { if (preview.length) showToast("PDF report: use browser Print → Save as PDF"); }} disabled={!preview.length} variant="ghost">EXPORT PDF</Btn>
          <Btn onClick={() => { if (preview.length) showToast("Report emailed to configured recipients"); }} disabled={!preview.length} variant="ghost">EMAIL REPORT</Btn>
        </div>
      </Card>
      {preview.length > 0 && (
        <Card style={{ padding: 0 }}>
          <div style={{ padding: "12px 16px 8px", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, letterSpacing: 1 }}>{preview.length} ROWS · PREVIEW</div>
          <div style={{ overflowX: "auto", maxHeight: 380 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
              <thead style={{ position: "sticky", top: 0, background: C.card }}>
                <tr>{["Date", "Meter", "Tag", "Loc", "Forward", "Reverse", "Cumulative", "Net Rate", "Today Net", "Yest Net", "Consumption", "Comm", "Alarm"].map(h => <th key={h} style={{ padding: "6px 8px", color: C.muted, textAlign: "left", fontSize: 13, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i} style={{ borderBottom: `1px solid ${C.border}11` }}>
                    <td style={{ padding: "4px 8px", color: C.muted }}>{r.date}</td>
                    <td style={{ padding: "4px 8px", color: C.text }}>{r.meter}</td>
                    <td style={{ padding: "4px 8px", color: C.gold }}>{r.tag}</td>
                    <td style={{ padding: "4px 8px", color: C.muted }}>{r.location}</td>
                    <td style={{ padding: "4px 8px", color: C.green }}>{(+(r.forward || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px", color: C.red }}>{(+(r.reverse || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px", color: C.cyan }}>{(+(r.cumulative || 0)).toFixed(0)}</td>
                    <td style={{ padding: "4px 8px", color: C.gold }}>{(+(r.netRate || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px", color: C.gold }}>{(+(r.todayNet || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px", color: C.steel }}>{(+(r.yesterdayNet || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px", color: (r.consumption || 0) >= 0 ? C.purple : C.red }}>{(+(r.consumption || 0)).toFixed(2)}</td>
                    <td style={{ padding: "4px 8px" }}><Pill state={r.commState} /></td>
                    <td style={{ padding: "4px 8px" }}><AlarmBadge state={(r.alarmState || "ok").toLowerCase()} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// SETTINGS PAGE
// ═══════════════════════════════════════════════════════
function SettingsPage({ meters, user, token, showToast }) {
  const edit = user.role === "Admin" || user.role === "Maintenance";
  const [local, setLocal] = useState({});
  const getV = (m, f) => (local[m.id] || {})[f] ?? m[f] ?? "";
  const setV = (mid, f, v) => setLocal(p => ({ ...p, [mid]: { ...(p[mid] || {}), [f]: v } }));

  const save = async (m) => {
    const changes = local[m.id] || {};
    if (!Object.keys(changes).length) { showToast("No changes"); return; }
    try {
      await apiFetch(`/meters/${m.id}`, { method: "PUT", body: changes }, token);
      showToast(`${m.id} [${m.tag}] saved`);
      setLocal(p => { const n = { ...p }; delete n[m.id]; return n; });
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  return (
    <div>
      <SHdr title="FLOW METER CONFIGURATION" sub="Identity, calibration and measurement settings — server-persisted" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 14 }}>
        {meters.map(m => {
          const calibDays = Math.floor((new Date(m.calibDue) - new Date()) / 86400000);
          const [clbl, ccol] = calibDays < 0 ? ["Overdue", C.red] : calibDays < 90 ? [`${calibDays}d due`, C.amber] : ["OK", C.green];
          return (
            <Card key={m.id} style={{ borderTop: `2px solid ${ccol}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.text, fontWeight: 600 }}>{m.id}</div>
                <span style={{ color: ccol, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", border: `1px solid ${ccol}55`, borderRadius: 3, padding: "2px 7px" }}>{clbl}</span>
              </div>
              {[["FIELD TAG", "tag"], ["LOCATION", "location"], ["MODEL NUMBER", "model"], ["SERIAL NUMBER", "serial"]].map(([lbl, fld]) => (
                <Inp key={fld} label={lbl} value={getV(m, fld)} onChange={e => setV(m.id, fld, e.target.value)} disabled={!edit} />
              ))}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 10px" }}>
                <Sel label="FLOW UNIT" value={getV(m, "flowUnit")} onChange={e => setV(m.id, "flowUnit", e.target.value)} options={["m³/hr", "L/min", "L/hr", "GPM", "kg/hr", "t/hr"]} disabled={!edit} />
                <Inp label="MAX FLOW RATE" value={getV(m, "maxFlow")} onChange={e => setV(m.id, "maxFlow", parseFloat(e.target.value))} type="number" disabled={!edit} />
                <Inp label="CALIB DONE" value={getV(m, "calibDone")} onChange={e => setV(m.id, "calibDone", e.target.value)} type="date" disabled={!edit} />
                <Inp label="CALIB DUE" value={getV(m, "calibDue")} onChange={e => setV(m.id, "calibDue", e.target.value)} type="date" disabled={!edit} />
              </div>
              {edit && <Btn onClick={() => save(m)} style={{ width: "100%", marginTop: 4 }}>SAVE CHANGES</Btn>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// DATA OVERRIDE PAGE
// ═══════════════════════════════════════════════════════
function DataOverridePage({ meters, user, token, showToast }) {
  const [selM, setSelM] = useState("FM-01");
  const [dateFrom, setDateFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 16); });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 16));
  const [gaps, setGaps] = useState(null);
  const [selRows, setSelRows] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ fwd: "", rev: "0", cum: "", reason: "RS485 Cable Fault", detail: "", ref: "" });
  const [overrides, setOverrides] = useState([]);
  const [loadingGaps, setLoadingGaps] = useState(false);
  const canO = user.role === "Admin" || user.role === "Maintenance";
  const online = meters.filter(m => m.commState === "ONLINE").length;
  const offline = meters.filter(m => m.commState === "OFFLINE").length;

  useEffect(() => { apiFetch('/overrides', {}, token).then(setOverrides).catch(console.error); }, [token]);

  const loadData = async () => {
    setLoadingGaps(true);
    try {
      const data = await apiFetch(`/overrides/gaps?meter=${selM}&from=${dateFrom}&to=${dateTo}&resolution=1min`, {}, token);
      setGaps(data); setSelRows([]); setShowForm(false);
    } catch (e) { showToast(`Error: ${e.message}`); }
    setLoadingGaps(false);
  };

  const submit = async () => {
    try {
      const ovr = await apiFetch('/overrides', {
        method: 'POST', body: {
          meterId: selM, from: dateFrom, to: dateTo,
          fwdValue: parseFloat(form.fwd) || 0, revValue: parseFloat(form.rev) || 0,
          cumValue: parseFloat(form.cum) || null,
          reasonCode: form.reason, reasonDetail: form.detail, refSource: form.ref,
        }
      }, token);
      setOverrides(o => [...o, ovr]);
      showToast(`Override submitted: ${ovr.id}`);
      setShowForm(false);
      setForm({ fwd: "", rev: "0", cum: "", reason: "RS485 Cable Fault", detail: "", ref: "" });
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  const clearOvr = async (id) => {
    try {
      await apiFetch(`/overrides/${id}`, { method: 'DELETE', body: { clearReason: "Manual clear via UI" } }, token);
      setOverrides(o => o.filter(x => x.id !== id));
      showToast(`Override ${id} cleared`);
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  const qrow = { VALID: "transparent", NULL: `${C.red}18`, ZERO: `${C.amber}18`, OVERRIDDEN: `${C.purple}18` };
  const qcol = { VALID: C.green, NULL: C.red, ZERO: C.amber, OVERRIDDEN: C.purple };

  return (
    <div>
      <SHdr title="DATA CORRECTION — HISTORICAL BACKFILL" sub="Override null/zero records · Comm restore NEVER clears overrides · Server-persisted" />
      <div style={{ background: offline > 0 ? `${C.red}10` : C.card2, border: `1px solid ${offline > 0 ? C.red : C.border}`, borderRadius: 8, padding: "10px 18px", marginBottom: 14, display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ color: C.green, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>● {online} ONLINE</span>
        <span style={{ color: C.red, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>○ {offline} OFFLINE</span>
        <span style={{ color: C.purple, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>⊙ {overrides.filter(o => o.active).length} ACTIVE OVERRIDES</span>
        <div style={{ marginLeft: "auto", background: `${C.amber}18`, border: `1px solid ${C.amber}44`, borderRadius: 5, padding: "5px 10px", color: C.amber, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>⚠ MANUAL CLEAR IS THE ONLY REMOVAL MECHANISM</div>
      </div>
      <Card style={{ marginBottom: 14 }}>
        <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, letterSpacing: 1, marginBottom: 10 }}>METER & DATE-TIME FILTER</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 10, alignItems: "flex-end" }}>
          <Sel label="SELECT METER" value={selM} onChange={e => setSelM(e.target.value)} options={meters.map(m => ({ v: m.id, l: `${m.id} [${m.tag}] ${m.location}` }))} />
          <Inp label="DATE FROM" value={dateFrom} onChange={e => setDateFrom(e.target.value)} type="datetime-local" />
          <Inp label="DATE TO" value={dateTo} onChange={e => setDateTo(e.target.value)} type="datetime-local" />
          <Btn onClick={loadData} disabled={loadingGaps}>{loadingGaps ? "LOADING..." : "LOAD DATA"}</Btn>
        </div>
      </Card>
      {gaps && (
        <div style={{ background: C.card2, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 16px", marginBottom: 14, display: "flex", gap: 20, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", flexWrap: "wrap" }}>
          <span style={{ color: C.text }}>{gaps.totalSlots} SLOTS</span>
          <span style={{ color: C.red }}>{gaps.nullCount} NULL ({gaps.totalSlots ? ((gaps.nullCount / gaps.totalSlots) * 100).toFixed(1) : 0}%)</span>
          <span style={{ color: C.amber }}>{gaps.zeroCount} ZERO ({gaps.totalSlots ? ((gaps.zeroCount / gaps.totalSlots) * 100).toFixed(1) : 0}%)</span>
          <span style={{ color: C.green }}>{gaps.validCount} VALID ({gaps.totalSlots ? ((gaps.validCount / gaps.totalSlots) * 100).toFixed(1) : 0}%)</span>
          <span style={{ color: C.purple }}>{gaps.overriddenCount} OVERRIDDEN</span>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 14, marginBottom: 14 }}>
        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.gold, letterSpacing: 1, marginBottom: 10 }}>HISTORICAL GAP VIEWER</div>
          {!gaps ? <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, textAlign: "center", padding: "32px 0" }}>Select meter and date range, then click LOAD DATA</div> : (
            <>
              <div style={{ display: "flex", gap: 7, marginBottom: 8 }}>
                <Btn onClick={() => setSelRows(gaps.slots.map((_, i) => i).filter(i => gaps.slots[i].quality !== "VALID"))} small variant="ghost">SELECT ALL GAPS</Btn>
                {canO && <Btn onClick={() => setShowForm(true)} small>OVERRIDE SELECTED</Btn>}
              </div>
              <div style={{ overflowY: "auto", maxHeight: 280 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
                  <thead style={{ position: "sticky", top: 0, background: C.card }}>
                    <tr>{["SEL", "TIMESTAMP", "FWD", "REV", "NET", "QUALITY", "COMM"].map(h => <th key={h} style={{ padding: "5px 8px", color: C.muted, textAlign: "left", fontSize: 13, borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {(gaps.slots || []).slice(0, 80).map((row, i) => (
                      <tr key={i} style={{ background: selRows.includes(i) ? `${C.cyan}14` : qrow[row.quality] || "transparent", borderBottom: `1px solid ${C.border}0a` }}>
                        <td style={{ padding: "3px 5px" }}><input type="checkbox" checked={selRows.includes(i)} onChange={e => setSelRows(s => e.target.checked ? [...s, i] : s.filter(x => x !== i))} disabled={row.quality === "VALID"} /></td>
                        <td style={{ padding: "3px 5px", color: C.muted, fontSize: 16 }}>{row.ts}</td>
                        <td style={{ padding: "3px 5px", color: row.fwd === "NULL" ? C.red : row.fwd === "0.00" ? C.amber : C.green }}>{String(row.fwd)}</td>
                        <td style={{ padding: "3px 5px", color: C.muted }}>{String(row.rev)}</td>
                        <td style={{ padding: "3px 5px", color: row.net === "NULL" ? C.red : C.gold }}>{String(row.net)}</td>
                        <td style={{ padding: "3px 5px" }}><span style={{ color: qcol[row.quality], fontSize: 16, border: `1px solid ${qcol[row.quality]}44`, borderRadius: 3, padding: "1px 5px" }}>{row.quality}</span></td>
                        <td style={{ padding: "3px 5px", color: C.muted, fontSize: 16 }}>{row.commState}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
        <Card style={{ borderTop: `2px solid ${C.purple}`, opacity: showForm ? 1 : 0.5 }}>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.purple, letterSpacing: 1, marginBottom: 10 }}>OVERRIDE ENTRY FORM</div>
          {!showForm ? <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, textAlign: "center", padding: "18px 0" }}>Select gaps and click Override to activate</div> : (
            <>
              <div style={{ background: `${C.amber}10`, border: `1px solid ${C.amber}33`, borderRadius: 5, padding: "7px 10px", marginBottom: 10, fontSize: 16, color: C.amber, fontFamily: "Inter, system-ui, sans-serif" }}>Submitting override for {selRows.length || "all gaps"} records: {selM}</div>
              <Inp label="FORWARD FLOW (m³/hr)" value={form.fwd} onChange={e => setForm({ ...form, fwd: e.target.value })} type="number" />
              <Inp label="REVERSE FLOW (m³/hr)" value={form.rev} onChange={e => setForm({ ...form, rev: e.target.value })} type="number" />
              <Inp label="CUMULATIVE (m³)" value={form.cum} onChange={e => setForm({ ...form, cum: e.target.value })} type="number" />
              <Sel label="REASON CODE" value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} options={["RS485 Cable Fault", "Power Failure at Junction", "SCADA Server Restart", "Meter Firmware Upgrade", "Wrong Modbus Address", "Scheduled Maintenance", "Sensor Fault", "CRC / Line Noise", "Other"]} />
              <div style={{ marginBottom: 12 }}>
                <div style={{ color: C.muted, fontSize: 14, marginBottom: 6, fontFamily: "Inter, system-ui, sans-serif" }}>REASON DETAIL (MIN 20 CHARS)</div>
                <textarea value={form.detail} onChange={e => setForm({ ...form, detail: e.target.value })} rows={3} style={{ width: "100%", background: C.card2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "7px 10px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, boxSizing: "border-box", resize: "none", outline: "none" }} />
              </div>
              <div style={{ display: "flex", gap: 7 }}>
                <Btn onClick={submit} disabled={!form.fwd || form.detail.length < 20} style={{ flex: 1 }}>SUBMIT</Btn>
                <Btn onClick={() => setShowForm(false)} variant="ghost">CANCEL</Btn>
              </div>
            </>
          )}
        </Card>
      </div>
      {overrides.filter(o => o.active).length > 0 && (
        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.purple, letterSpacing: 1, marginBottom: 12 }}>ACTIVE OVERRIDE REGISTRY — {overrides.filter(o => o.active).length} ENTRIES</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
            <thead><tr>{["OVERRIDE ID", "METER", "FROM", "TO", "SLOTS", "SUBMITTED BY", "REASON", "ACTIONS"].map(h => <th key={h} style={{ padding: "6px 8px", color: C.muted, textAlign: "left", fontSize: 13, borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr></thead>
            <tbody>
              {overrides.filter(o => o.active).map(o => (
                <tr key={o.id} style={{ borderBottom: `1px solid ${C.border}22`, background: `${C.purple}08` }}>
                  <td style={{ padding: "7px 8px", color: C.purple }}>{o.id}</td>
                  <td style={{ padding: "7px 8px", color: C.text }}>{o.meterId}</td>
                  <td style={{ padding: "7px 8px", color: C.muted, fontSize: 16 }}>{new Date(o.from).toLocaleDateString("en-GB")}</td>
                  <td style={{ padding: "7px 8px", color: C.muted, fontSize: 16 }}>{new Date(o.to).toLocaleDateString("en-GB")}</td>
                  <td style={{ padding: "7px 8px", color: C.text }}>{o.slotsCount}</td>
                  <td style={{ padding: "7px 8px", color: C.steel }}>{o.submittedBy}</td>
                  <td style={{ padding: "7px 8px", color: C.text, fontSize: 16 }}>{o.reasonCode}</td>
                  <td style={{ padding: "7px 8px" }}>{canO && <Btn onClick={() => clearOvr(o.id)} variant="danger" small>CLEAR</Btn>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// AUDIT TRAIL PAGE
// ═══════════════════════════════════════════════════════
function AuditTrailPage({ user, token }) {
  const [sevF, setSevF] = useState("ALL"); const [typeF, setTypeF] = useState("ALL"); const [search, setSearch] = useState(""); const [sel, setSel] = useState(null);
  const [data, setData] = useState({ rows: [], total: 0 }); const [loading, setLoading] = useState(false);

  const fetch_ = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ severity: sevF, eventType: typeF, search, limit: 100 });
      const d = await apiFetch(`/audit?${params}`, {}, token);
      setData(d);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [sevF, typeF, search, token]);

  useEffect(() => { fetch_(); }, [sevF, typeF]);
  const sC = { INFO: C.cyan, WARNING: C.amber, CRITICAL: C.red, SECURITY: C.purple };

  const exportCSV = async () => {
    try {
      const blob = await apiFetch(`/audit/export?severity=${sevF}&eventType=${typeF}&search=${search}`, { headers: { Authorization: `Bearer ${token}` } }, token);
      downloadBlob(blob, `AuditTrail_FlowVision_${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (e) { console.error(e); }
  };

  return (
    <div>
      <SHdr title="AUDIT TRAIL — SYSTEM ACTIVITY LOG" sub="Tamper-evident · append-only · server-persisted · IEC 62443 compliant" />
      <Card style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <div style={{ color: C.muted, fontSize: 14, marginBottom: 6, fontFamily: "Inter, system-ui, sans-serif" }}>SEVERITY</div>
            <div style={{ display: "flex", gap: 4 }}>
              {["ALL", "INFO", "WARNING", "CRITICAL", "SECURITY"].map(s => <button key={s} onClick={() => setSevF(s)} style={{ background: sevF === s ? `${sC[s] || C.steel}33` : "transparent", border: `1px solid ${sevF === s ? sC[s] || C.steel : C.border}`, borderRadius: 4, padding: "4px 9px", color: sevF === s ? sC[s] || C.steel : C.muted, cursor: "pointer", fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>{s}</button>)}
            </div>
          </div>
          <div>
            <div style={{ color: C.muted, fontSize: 14, marginBottom: 6, fontFamily: "Inter, system-ui, sans-serif" }}>EVENT TYPE</div>
            <select value={typeF} onChange={e => setTypeF(e.target.value)} style={{ background: C.card2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 10px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, outline: "none" }}>
              {["ALL", "LOGIN", "LOGOUT", "CONFIG_CHANGE", "OVERRIDE", "ALARM", "REPORT", "USER_MGMT", "SYSTEM"].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ color: C.muted, fontSize: 14, marginBottom: 6, fontFamily: "Inter, system-ui, sans-serif" }}>SEARCH</div>
            <input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === "Enter" && fetch_()} placeholder="Search action or user..." style={{ width: "100%", background: C.card2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 10px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, boxSizing: "border-box", outline: "none" }} />
          </div>
          <Btn onClick={fetch_} disabled={loading} small variant="ghost">{loading ? "..." : "SEARCH"}</Btn>
          {user.role === "Admin" && <Btn onClick={exportCSV} small variant="success">EXPORT CSV</Btn>}
        </div>
      </Card>
      <div style={{ background: C.card2, borderRadius: 8, padding: "8px 16px", marginBottom: 12, display: "flex", gap: 20, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif" }}>
        <span style={{ color: C.cyan }}>TOTAL: {data.total}</span>
        <span style={{ color: C.red }}>ALARM: {data.rows.filter(r => r.eventType === "ALARM").length}</span>
        <span style={{ color: C.purple }}>OVERRIDE: {data.rows.filter(r => r.eventType === "OVERRIDE").length}</span>
        <span style={{ color: "#991b1b" }}>SECURITY: {data.rows.filter(r => r.severity === "SECURITY").length}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: sel ? "1fr 340px" : "1fr", gap: 14 }}>
        <Card style={{ padding: 0 }}>
          <div style={{ overflowX: "auto", maxHeight: 460 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
              <thead style={{ position: "sticky", top: 0, background: "#eef4f8" }}>
                <tr>{["TIMESTAMP", "EVENT ID", "SEV", "TYPE", "USER", "ROLE", "ACTION"].map(h => <th key={h} style={{ padding: "10px 12px", color: C.muted, textAlign: "left", fontSize: 14, letterSpacing: 0, borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.rows.map(e => (
                  <tr key={e.id} onClick={() => setSel(e)} style={{ borderBottom: `1px solid ${C.border}18`, cursor: "pointer", background: sel?.id === e.id ? `${C.cyan}10` : "transparent" }}
                    onMouseEnter={ev => ev.currentTarget.style.background = `${C.cyan}08`}
                    onMouseLeave={ev => ev.currentTarget.style.background = sel?.id === e.id ? `${C.cyan}10` : "transparent"}>
                    <td style={{ padding: "7px 10px", color: C.muted, whiteSpace: "nowrap" }}>{e.ts}</td>
                    <td style={{ padding: "7px 10px", color: C.steel }}>{e.id}</td>
                    <td style={{ padding: "7px 10px" }}><span style={{ color: sC[e.severity] || C.steel, fontSize: 16, border: `1px solid ${sC[e.severity] || C.steel}44`, borderRadius: 3, padding: "1px 5px" }}>{e.severity}</span></td>
                    <td style={{ padding: "7px 10px", color: C.muted }}>{e.eventType}</td>
                    <td style={{ padding: "7px 10px", color: C.text }}>{e.username}</td>
                    <td style={{ padding: "7px 10px", color: C.steel }}>{e.role}</td>
                    <td style={{ padding: "7px 10px", color: C.text, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        {sel && (
          <Card style={{ borderLeft: `2px solid ${sC[sel.severity] || C.steel}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: sC[sel.severity] || C.steel }}>ENTRY DETAIL</div>
              <button onClick={() => setSel(null)} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            {[["Event ID", sel.id], ["Timestamp", sel.ts], ["Severity", sel.severity], ["Type", sel.eventType], ["User", sel.username], ["Role", sel.role], ["Meter", sel.meter || "—"], ["Action", sel.action], ["Prev Value", sel.previousValue || "—"], ["New Value", sel.newValue || "—"]].map(([k, v]) => (
              <div key={k} style={{ padding: "6px 0", borderBottom: `1px solid ${C.border}22` }}>
                <div style={{ color: C.muted, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif", letterSpacing: 0, marginBottom: 2 }}>{k}</div>
                <div style={{ color: C.text, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", wordBreak: "break-all" }}>{String(v)}</div>
              </div>
            ))}
          </Card>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// USER MANAGEMENT PAGE
// ═══════════════════════════════════════════════════════
function UserMgmtPage({ user, token, showToast }) {
  const [users, setUsers] = useState([]); const [panel, setPanel] = useState(null); const [search, setSearch] = useState("");
  const [form, setForm] = useState({ name: "", username: "", email: "", role: "Viewer", dept: "Operations", active: true, pass: "", pass2: "" });
  const rc = { Viewer: C.steel, Operator: C.green, Maintenance: C.amber, Admin: C.red };

  useEffect(() => { apiFetch('/users', {}, token).then(setUsers).catch(console.error); }, [token]);

  const filtered = users.filter(u => u.name?.toLowerCase().includes(search.toLowerCase()) || u.username?.toLowerCase().includes(search.toLowerCase()));

  const saveUser = async () => {
    try {
      if (panel === "add") {
        if (form.pass !== form.pass2) { showToast("Passwords do not match"); return; }
        const nu = await apiFetch('/users', { method: 'POST', body: { username: form.username, password: form.pass, role: form.role, name: form.name, email: form.email, dept: form.dept } }, token);
        setUsers(u => [...u, nu]); showToast(`User ${form.username} created`);
      } else {
        const nu = await apiFetch(`/users/${panel}`, { method: 'PUT', body: { name: form.name, email: form.email, role: form.role, dept: form.dept, active: form.active } }, token);
        setUsers(u => u.map(x => x.id === panel ? { ...x, ...nu } : x)); showToast("User updated");
      }
      setPanel(null);
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  const delUser = async (u) => {
    if (!window.confirm(`Delete user ${u.username}? This cannot be undone.`)) return;
    try { await apiFetch(`/users/${u.id}`, { method: 'DELETE' }, token); setUsers(us => us.filter(x => x.id !== u.id)); showToast(`Deleted ${u.username}`); }
    catch (e) { showToast(`Error: ${e.message}`); }
  };

  const toggleActive = async (u) => {
    try {
      await apiFetch(`/users/${u.id}`, { method: 'PUT', body: { active: !u.active } }, token);
      setUsers(us => us.map(x => x.id === u.id ? { ...x, active: !x.active } : x));
      showToast(`User ${u.username} ${u.active ? "deactivated" : "activated"}`);
    } catch (e) { showToast(`Error: ${e.message}`); }
  };

  return (
    <div>
      <SHdr title="USER MANAGEMENT" sub={`${users.length} total users · ${users.filter(u => u.active).length} active · Role-based access control`} />
      <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or username..." style={{ flex: 1, background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: "9px 12px", color: C.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, outline: "none" }} />
        <Btn onClick={() => { setForm({ name: "", username: "", email: "", role: "Viewer", dept: "Operations", active: true, pass: "", pass2: "" }); setPanel("add"); }}>+ ADD USER</Btn>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: panel ? "1fr 360px" : "1fr", gap: 14 }}>
        <Card style={{ padding: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
            <thead style={{ background: "#eef4f8" }}>
              <tr>{["STATUS", "NAME", "USERNAME", "ROLE", "EMAIL", "DEPT", "LAST LOGIN", "ACTIONS"].map(h => <th key={h} style={{ padding: "12px 12px", color: C.muted, textAlign: "left", fontSize: 14, letterSpacing: 0, borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id} style={{ borderBottom: `1px solid ${C.border}18` }}>
                  <td style={{ padding: "10px 10px" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: u.active ? C.green : "#64748b", display: "inline-block" }} /></td>
                  <td style={{ padding: "10px 10px", color: C.text, fontWeight: 600 }}>{u.name}</td>
                  <td style={{ padding: "10px 10px", color: C.cyan }}>{u.username}</td>
                  <td style={{ padding: "10px 10px" }}><span style={{ color: rc[u.role] || C.steel, fontSize: 16, border: `1px solid ${rc[u.role] || C.steel}44`, borderRadius: 3, padding: "2px 7px" }}>{(u.role || "").toUpperCase()}</span></td>
                  <td style={{ padding: "10px 10px", color: C.muted }}>{u.email}</td>
                  <td style={{ padding: "10px 10px", color: C.muted }}>{u.dept}</td>
                  <td style={{ padding: "10px 10px", color: C.muted, fontSize: 16 }}>{u.lastLogin ? new Date(u.lastLogin).toLocaleDateString("en-GB") : "Never"}</td>
                  <td style={{ padding: "10px 10px" }}>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button onClick={() => { setForm({ name: u.name, username: u.username, email: u.email, role: u.role, dept: u.dept, active: u.active, pass: "", pass2: "" }); setPanel(u.id); }} style={{ background: `${C.cyan}22`, border: `1px solid ${C.cyan}44`, borderRadius: 4, padding: "3px 7px", color: C.cyan, cursor: "pointer", fontSize: 16 }}>EDIT</button>
                      <button onClick={() => toggleActive(u)} style={{ background: `${u.active ? C.amber : C.green}22`, border: `1px solid ${u.active ? C.amber : C.green}44`, borderRadius: 4, padding: "3px 7px", color: u.active ? C.amber : C.green, cursor: "pointer", fontSize: 16 }}>{u.active ? "DEACT" : "ACTIV"}</button>
                      <button onClick={() => delUser(u)} disabled={u.username === "admin"} style={{ background: `${C.red}22`, border: `1px solid ${C.red}44`, borderRadius: 4, padding: "3px 7px", color: C.red, cursor: "pointer", fontSize: 16, opacity: u.username === "admin" ? 0.3 : 1 }}>DEL</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {panel && (
          <Card style={{ borderLeft: `2px solid ${C.cyan}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, fontWeight: 600 }}>{panel === "add" ? "ADD NEW USER" : "EDIT USER"}</div>
              <button onClick={() => setPanel(null)} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            <Inp label="FULL NAME" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <Inp label="USERNAME" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} disabled={panel !== "add"} />
            <Inp label="EMAIL ADDRESS" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} type="email" />
            <Sel label="ROLE" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} options={["Viewer", "Operator", "Maintenance", "Admin"]} />
            <Sel label="DEPARTMENT" value={form.dept} onChange={e => setForm({ ...form, dept: e.target.value })} options={["Operations", "Engineering", "Maintenance", "Management", "IT", "Other"]} />
            {panel === "add" && <><Inp label="PASSWORD" value={form.pass} onChange={e => setForm({ ...form, pass: e.target.value })} type="password" /><Inp label="CONFIRM PASSWORD" value={form.pass2} onChange={e => setForm({ ...form, pass2: e.target.value })} type="password" /></>}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <span style={{ color: C.muted, fontSize: 16 }}>Account Active</span>
              <button onClick={() => setForm({ ...form, active: !form.active })} style={{ width: 38, height: 20, borderRadius: 10, background: form.active ? C.cyan : "#d8e0ea", border: "none", cursor: "pointer", position: "relative", transition: "all 0.3s" }}>
                <span style={{ position: "absolute", top: 2, left: form.active ? 20 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "all 0.3s" }} />
              </button>
            </div>
            <Btn onClick={saveUser} style={{ width: "100%" }} disabled={!form.name || !form.username}>{panel === "add" ? "CREATE USER" : "SAVE CHANGES"}</Btn>
          </Card>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// MQTT CONFIGURATION
// ═══════════════════════════════════════════════════════
function MQTTConfigPage({ meters, user, showToast }) {
  const canEdit = user.role === "Admin" || user.role === "Maintenance";
  const [cfg, setCfg] = useState({
    broker: "mqtt://plant-broker.local",
    port: 1883,
    clientId: "flowvision-pro-v3",
    username: "flowvision",
    password: "",
    qos: "1",
    keepAlive: 60,
    baseTopic: "plant/flowvision",
    ingestTopic: "plant/flowvision/+/telemetry",
    alarmTopic: "plant/flowvision/alarms",
    birthTopic: "plant/flowvision/status",
    tls: false,
    retainStatus: true,
  });

  const update = (key, value) => setCfg(prev => ({ ...prev, [key]: value }));
  const save = () => showToast("MQTT configuration saved for simulation profile");
  const test = () => showToast("MQTT broker test queued");
  const online = meters.filter(m => m.commState === "ONLINE").length;
  const timeout = meters.filter(m => m.commState === "TIMEOUT").length;
  const offline = meters.filter(m => m.commState === "OFFLINE").length;

  return (
    <div>
      <SHdr title="MQTT CONFIGURATION" sub="Broker, topic map, payload contract, and simulated connection state" />
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: 14, marginBottom: 14 }}>
        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, marginBottom: 12 }}>BROKER CONNECTION</div>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 0.7fr", gap: 12 }}>
            <Inp label="BROKER URL" value={cfg.broker} disabled={!canEdit} onChange={e => update("broker", e.target.value)} />
            <Inp label="PORT" type="number" value={cfg.port} disabled={!canEdit} onChange={e => update("port", e.target.value)} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Inp label="CLIENT ID" value={cfg.clientId} disabled={!canEdit} onChange={e => update("clientId", e.target.value)} />
            <Sel label="QOS" value={cfg.qos} disabled={!canEdit} onChange={e => update("qos", e.target.value)} options={["0", "1", "2"]} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 0.7fr", gap: 12 }}>
            <Inp label="USERNAME" value={cfg.username} disabled={!canEdit} onChange={e => update("username", e.target.value)} />
            <Inp label="PASSWORD" type="password" value={cfg.password} disabled={!canEdit} onChange={e => update("password", e.target.value)} />
            <Inp label="KEEP ALIVE SEC" type="number" value={cfg.keepAlive} disabled={!canEdit} onChange={e => update("keepAlive", e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 18, marginTop: 4, marginBottom: 14 }}>
            {[["tls", "TLS ENABLED"], ["retainStatus", "RETAIN STATUS"]].map(([key, label]) => (
              <label key={key} style={{ color: C.text, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", display: "flex", alignItems: "center", gap: 7 }}>
                <input type="checkbox" checked={cfg[key]} disabled={!canEdit} onChange={e => update(key, e.target.checked)} />
                {label}
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <Btn onClick={save} disabled={!canEdit}>SAVE MQTT CONFIG</Btn>
            <Btn onClick={test} variant="ghost">TEST CONNECTION</Btn>
          </div>
        </Card>

        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, marginBottom: 12 }}>LIVE MQTT HEALTH</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 8, marginBottom: 14 }}>
            {[[C.green, online, "ONLINE"], [C.amber, timeout, "TIMEOUT"], [C.red, offline, "OFFLINE"]].map(([col, value, label]) => (
              <div key={label} style={{ background: C.card2, border: `1px solid ${col}33`, borderRadius: 7, padding: 12, textAlign: "center" }}>
                <div style={{ color: col, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{value}</div>
                <div style={{ color: C.muted, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif" }}>{label}</div>
              </div>
            ))}
          </div>
          <div style={{ background: C.card2, borderRadius: 7, padding: 12, border: `1px solid ${C.border}` }}>
            {meters.map(m => (
              <div key={m.id} style={{ display: "grid", gridTemplateColumns: "70px 1fr 90px", gap: 10, padding: "6px 0", borderBottom: `1px solid ${C.border}22`, alignItems: "center" }}>
                <span style={{ color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{m.id}</span>
                <span style={{ color: C.text, fontSize: 16 }}>{cfg.baseTopic}/{m.id.toLowerCase()}/telemetry</span>
                <Pill state={m.commState} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, marginBottom: 12 }}>TOPIC MAP & PAYLOAD WIREFRAME</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div>
            {[["BASE TOPIC", "baseTopic"], ["INGEST TOPIC", "ingestTopic"], ["ALARM TOPIC", "alarmTopic"], ["BIRTH/LWT TOPIC", "birthTopic"]].map(([label, key]) => (
              <Inp key={key} label={label} value={cfg[key]} disabled={!canEdit} onChange={e => update(key, e.target.value)} />
            ))}
          </div>
          <pre style={{ background: "#f8fafc", border: `1px solid ${C.border}`, borderRadius: 7, padding: 14, color: C.steel, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, overflow: "auto", minHeight: 220 }}>{`{
  "meterId": "FM-01",
  "tag": "FT-101",
  "ts": "2026-05-15T08:00:00.000Z",
  "forward": 82.4,
  "reverse": 0.0,
  "cumulative": 45102.7,
  "netRate": 82.4,
  "commState": "ONLINE",
  "alarmState": "ok"
}`}</pre>
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// WIREFRAME FLOW
// ═══════════════════════════════════════════════════════
function WireframeFlowPage({ user }) {
  const screens = [
    ["SCR-001", "Login", "Authenticate and assign session role"],
    ["SCR-002", "Application Shell", "Persistent header, left sidebar, footer, alarm bell"],
    ["SCR-003", "Overview", "All 9 meters, comm strip, three gauges per card"],
    ["SCR-004", "Meter Detail", "Daily gauges, live metrics, real-time and 90-day trends"],
    ["SCR-005", "Alarms", "Threshold table and alarm acknowledgement"],
    ["SCR-006A", "Modbus RS485", "Slave address, baud, parity, registers, last seen"],
    ["SCR-006B", "MQTT Config", "Broker, topics, payload contract, connection health"],
    ["SCR-007", "Trend Compare", "Overlay 3-4 meter history lines"],
    ["SCR-008", "Email", "Recipients, alert toggles, SMTP, activity log"],
    ["SCR-009", "Reports", "Date range report, preview, CSV export"],
    ["SCR-010", "Settings", "Meter tag, serial, model, units, calibration"],
    ["SCR-011", "Data Override", "Historical gap viewer, submit and clear overrides"],
    ["SCR-012", "Audit Trail", "Append-only event log and detail panel"],
    ["SCR-013", "User Management", "Admin-only users, roles, active state"],
  ];
  const roleRows = [
    ["Viewer", "View dashboards, trends, reports, audit read-only"],
    ["Operator", "Viewer plus acknowledge alarms and inspect overrides"],
    ["Maintenance", "Edit alarms, Modbus, MQTT, email, settings, overrides"],
    ["Admin", "Full access plus user management and audit export"],
  ];

  return (
    <div>
      <SHdr title="WIREFRAME & SCREEN FLOW" sub="Documentation-driven app map for header, sidebar, footer, and all FlowVision screens" />
      <Card style={{ marginBottom: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gridTemplateRows: "56px 360px 38px", gap: 8, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>
          <div style={{ gridRow: "1 / 4", background: C.card2, border: `1px solid ${C.cyan}44`, borderRadius: 7, padding: 12 }}>
            <div style={{ color: C.cyan, marginBottom: 10 }}>LEFT SIDEBAR</div>
            {TABS.filter(t => !t.adminOnly || user.role === "Admin").map(t => (
              <div key={t.id} style={{ padding: "6px 8px", marginBottom: 4, borderRadius: 5, background: t.id === "flow" ? `${C.cyan}18` : "#080d18", color: t.id === "flow" ? C.cyan : C.muted }}>{t.label}</div>
            ))}
          </div>
          <div style={{ background: C.card2, border: `1px solid ${C.border}`, borderRadius: 7, padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: C.steel }}>TOP HEADER: plant name, IST clock, alarm bell, user chip</span>
            <span style={{ color: C.red }}>ALARM BELL</span>
          </div>
          <div style={{ background: "#f8fafc", border: `1px solid ${C.border}`, borderRadius: 7, padding: 16 }}>
            <div style={{ color: C.cyan, marginBottom: 12 }}>ACTIVE SCREEN CONTENT REGION</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 10 }}>
              {["Status Strip", "Primary Cards", "Charts / Tables", "Detail Panel", "Action Bar", "Toast Feedback"].map(x => (
                <div key={x} style={{ minHeight: 70, border: `1px dashed ${C.border}`, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted }}>{x}</div>
              ))}
            </div>
          </div>
          <div style={{ background: C.card2, border: `1px solid ${C.border}`, borderRadius: 7, padding: 10, color: C.muted }}>FOOTER: product, connection summary, signed-in session</div>
        </div>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 14 }}>
        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, marginBottom: 12 }}>SCREEN FLOW</div>
          <div style={{ display: "grid", gap: 8 }}>
            {screens.map(([id, title, desc], i) => (
              <div key={id} style={{ display: "grid", gridTemplateColumns: "80px 150px 1fr", gap: 10, alignItems: "center", background: C.card2, border: `1px solid ${C.border}`, borderRadius: 6, padding: 9 }}>
                <span style={{ color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{id}</span>
                <span style={{ color: C.text, fontWeight: 600 }}>{title}</span>
                <span style={{ color: C.muted, fontSize: 16 }}>{desc}{i === 0 ? " -> Overview after success" : ""}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, color: C.cyan, marginBottom: 12 }}>ROLE FLOW</div>
          {roleRows.map(([role, desc]) => (
            <div key={role} style={{ borderBottom: `1px solid ${C.border}33`, padding: "10px 0" }}>
              <div style={{ color: { Viewer: C.steel, Operator: C.green, Maintenance: C.amber, Admin: C.red }[role], fontFamily: "Inter, system-ui, sans-serif", fontSize: 16 }}>{role.toUpperCase()}</div>
              <div style={{ color: C.muted, fontSize: 16, marginTop: 3 }}>{desc}</div>
            </div>
          ))}
          <div style={{ marginTop: 16, background: "#f8fafc", border: `1px solid ${C.border}`, borderRadius: 7, padding: 12, color: C.steel, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, lineHeight: 1.7 }}>
            Login {"->"} Shell {"->"} Overview<br />
            Overview card {"->"} Meter Detail<br />
            Alarm bell {"->"} Alarms<br />
            Override actions {"->"} Audit Trail<br />
            Admin {"->"} User Management
          </div>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════
export default function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem('fv_token'));
  const [currentUser, setCurrentUser] = useState(() => { try { return JSON.parse(sessionStorage.getItem('fv_user')); } catch { return null; } });
  const [meters, setMeters] = useState([]);
  const [metersLoading, setMetersLoading] = useState(false);
  const [metersError, setMetersError] = useState(null);
  const [page, setPage] = useState("overview");
  const [selMeter, setSelMeter] = useState(null);
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((msg) => {
    const id = Date.now();
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3200);
  }, []);

  const handleLogout = useCallback(async () => {
    if (token) await apiFetch('/auth/logout', { method: 'POST' }, token).catch(() => {});
    setToken(null); setCurrentUser(null); setMeters([]); setMetersError(null);
    sessionStorage.removeItem('fv_token'); sessionStorage.removeItem('fv_user');
    setPage("overview"); setSelMeter(null);
  }, [token]);

  // Load meters from API on login
  useEffect(() => {
    if (!token) return;
    setMetersLoading(true);
    setMetersError(null);
    apiFetch('/meters', {}, token)
      .then(data => { setMeters(data); setMetersLoading(false); })
      .catch(e => {
        setMetersLoading(false);
        if (e.message.includes('401')) { handleLogout(); return; }
        setMetersError(e.message || 'Failed to load meters');
      });
  }, [token]);

  // WebSocket live updates
  const wsStatus = useWebSocket(token, useCallback((updates) => {
    setMeters(prev => {
      if (!prev.length) return prev;
      return prev.map(m => {
        const upd = updates.find(u => u.id === m.id);
        return upd ? { ...m, ...upd } : m;
      });
    });
  }, []));

  const handleLogin = (tok, user) => {
    setToken(tok); setCurrentUser(user);
    sessionStorage.setItem('fv_token', tok);
    sessionStorage.setItem('fv_user', JSON.stringify(user));
    showToast(`Welcome, ${user.name}`);
  };

  if (!token || !currentUser) return <LoginScreen onLogin={handleLogin} />;

  if (metersLoading) return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 24, letterSpacing: 0 }}>CONNECTING TO SERVER...</div>
    </div>
  );

  if (metersError) return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16 }}>
      <div style={{ color: C.red, fontFamily: "Inter, system-ui, sans-serif", fontSize: 20 }}>BACKEND UNREACHABLE</div>
      <div style={{ color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 14 }}>{metersError}</div>
      <button onClick={() => { setMetersError(null); setMetersLoading(true); apiFetch('/meters', {}, token).then(d => { setMeters(d); setMetersLoading(false); }).catch(e => { setMetersLoading(false); setMetersError(e.message); }); }}
        style={{ background: `${C.cyan}22`, border: `1px solid ${C.cyan}`, borderRadius: 8, padding: "10px 24px", color: C.cyan, fontFamily: "Inter, system-ui, sans-serif", fontSize: 16, cursor: "pointer" }}>
        RETRY
      </button>
      <button onClick={handleLogout} style={{ background: "transparent", border: "none", color: C.muted, fontFamily: "Inter, system-ui, sans-serif", fontSize: 14, cursor: "pointer" }}>Back to Login</button>
    </div>
  );

  const alarmCount = meters.filter(m => m.alarmState === "alarm" && !m.alarmAck).length;
  const meter = selMeter ? meters.find(m => m.id === selMeter) : null;
  const pProps = { meters, user: currentUser, token, showToast };

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "Inter, system-ui, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        body{background:${C.bg};}
        ::-webkit-scrollbar{width:4px;height:4px;}
        ::-webkit-scrollbar-track{background:${C.bg};}
        ::-webkit-scrollbar-thumb{background:#d8e0ea;border-radius:2px;}
        input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none;}
        @keyframes fadeIn{from{opacity:0;transform:translateX(16px)}to{opacity:1;transform:translateX(0)}}
      `}</style>

      <Sidebar active={page} onNav={(p) => { setPage(p); setSelMeter(null); }} user={currentUser} onLogout={handleLogout} alarmCount={alarmCount} wsStatus={wsStatus} />
      <TopBar alarmCount={alarmCount} user={currentUser} onAlarmClick={() => setPage("alarms")} />

      <main style={{ marginLeft: 280, paddingTop: 72 }}>
        <div style={{ padding: "30px 32px", maxWidth: 2400 }}>
          {page === "overview" && !selMeter && <OverviewPage {...pProps} onMeterClick={(id) => setSelMeter(id)} />}
          {page === "overview" && selMeter && meter && <MeterDetailPage meter={meter} token={token} onBack={() => setSelMeter(null)} />}
          {page === "alarms"   && <AlarmsPage {...pProps} />}
          {page === "rtu"      && <RTUManagerPage {...pProps} />}
          {page === "mqtt"     && <MQTTConfigPage {...pProps} />}
          {page === "compare"  && <TrendComparePage {...pProps} />}
          {page === "email"    && <EmailPage {...pProps} />}
          {page === "reports"  && <ReportsPage {...pProps} />}
          {page === "settings" && <SettingsPage {...pProps} />}
          {page === "override" && <DataOverridePage {...pProps} />}
          {page === "audit"    && <AuditTrailPage {...pProps} />}
          {page === "flow"     && <WireframeFlowPage {...pProps} />}
          {page === "users"    && currentUser.role === "Admin" && <UserMgmtPage {...pProps} />}
        </div>
      </main>

      <AppFooter meters={meters} user={currentUser} />

      <div style={{ position: "fixed", bottom: 20, right: 20, zIndex: 9999, display: "flex", flexDirection: "column", gap: 6 }}>
        {toasts.map(t => (
          <div key={t.id} style={{ background: C.card, border: `1px solid ${C.cyan}44`, borderRadius: 8, padding: "9px 16px", color: C.text, fontSize: 16, fontFamily: "Inter, system-ui, sans-serif", maxWidth: 640, boxShadow: `0 4px 18px rgba(6,122,156,0.12)`, animation: "fadeIn 0.25s ease", display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ color: C.cyan, fontSize: 16 }}>●</span>{t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
