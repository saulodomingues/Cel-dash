// Impressora Bambu Lab (A1) pela nuvem da Bambu: mantém uma conexão MQTT aberta com
// device/<serial>/report e junta os relatórios (a impressora manda só o que mudou). O coletor
// roda a cada 10 s e só devolve o estado atual; a conexão se refaz sozinha quando cai.
import { Mqtt } from './mqtt.js';
import * as cloud from './cloud.js';

export const id = 'printer';
export const intervalMs = () => 10_000;
export const minRetryMs = 30_000;
export const noCache = true; // estado ao vivo: não grava no cache a cada 10 s

const ACTIVE = ['RUNNING', 'PREPARE', 'PAUSE', 'SLICING'];
let conn = null;           // { key, mqtt }
let state = {};            // relatório "print" acumulado
let lastAt = 0;            // hora do último relatório
let doneAt = 0;            // quando terminou (FINISH/FAILED), para mostrar "concluída" por um tempo
let lastError = null;
let retryAt = 0;

function merge(dst, src) {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) dst[k] = merge(dst[k] && typeof dst[k] === 'object' ? dst[k] : {}, v);
    else dst[k] = v;
  }
  return dst;
}

export function applyReport(json, now = Date.now()) {
  const p = json?.print;
  if (!p || typeof p !== 'object') return;
  const before = state.gcode_state;
  merge(state, p);
  lastAt = now;
  if (state.gcode_state !== before && ['FINISH', 'FAILED'].includes(state.gcode_state)) doneAt = now;
  if (ACTIVE.includes(state.gcode_state)) doneAt = 0;
}
export function resetState() { state = {}; lastAt = 0; doneAt = 0; }

const SPEED = { 1: 'Silencioso', 2: 'Normal', 3: 'Esportivo', 4: 'Máximo' };

// Estado pronto para a tela a partir do relatório acumulado.
export function snapshot(dev, now = Date.now()) {
  const s = state;
  const tray = s.vt_tray || s.ams?.ams?.[0]?.tray?.find((t) => String(t.id) === String(s.ams?.tray_now)) || null;
  const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
  return {
    name: dev?.name || '', model: dev?.model || 'A1',
    state: s.gcode_state || null,
    percent: num(s.mc_percent),
    remainingMin: num(s.mc_remaining_time),
    layer: num(s.layer_num), totalLayers: num(s.total_layer_num),
    nozzle: num(s.nozzle_temper), nozzleTarget: num(s.nozzle_target_temper),
    bed: num(s.bed_temper), bedTarget: num(s.bed_target_temper),
    file: s.subtask_name || (s.gcode_file ? String(s.gcode_file).split('/').pop() : ''),
    speed: SPEED[num(s.spd_lvl)] || null,
    filament: tray?.tray_type ? { type: tray.tray_type, color: tray.tray_color ? `#${String(tray.tray_color).slice(0, 6)}` : null } : null,
    error: num(s.print_error) || null,
    reportAt: lastAt || null,
    doneAt: doneAt || null,
    online: Boolean(conn?.mqtt?.ok),
  };
}

async function token(ctx) {
  const b = ctx.secrets.bambu;
  if (!b?.accessToken) return null;
  // renova com folga (o token dura semanas)
  if (b.expiresAt && b.expiresAt - Date.now() < 3 * 86400_000 && b.refreshToken) {
    try {
      const j = await cloud.refresh(ctx.config.printer.region, b.refreshToken);
      const next = { ...b, accessToken: j.accessToken, refreshToken: j.refreshToken || b.refreshToken, expiresAt: Date.now() + (j.expiresIn || 7776000) * 1000 };
      ctx.saveSecrets({ ...ctx.secrets, bambu: next });
      return next;
    } catch { /* segue com o atual até vencer */ }
  }
  return b;
}

function ensure(ctx, b) {
  const cfg = ctx.config.printer;
  const key = `${cfg.region}|${cfg.device}|${b.accessToken.slice(-12)}`;
  if (conn?.key === key && conn.mqtt.sock && !conn.mqtt.sock.destroyed) return;
  if (Date.now() < retryAt) return;
  conn?.mqtt.end();
  resetState();
  const mqtt = new Mqtt({
    host: cloud.hosts(cfg.region).mqtt, port: 8883,
    clientId: `painel-mesa-${Math.random().toString(16).slice(2, 10)}`,
    username: b.mqttUser, password: b.accessToken,
  });
  conn = { key, mqtt };
  mqtt.on('connect', () => {
    lastError = null;
    mqtt.subscribe(`device/${cfg.device}/report`);
    // pede o estado completo uma vez (depois chegam só as mudanças)
    mqtt.publish(`device/${cfg.device}/request`, JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }));
  });
  mqtt.on('message', (_t, payload) => { try { applyReport(JSON.parse(payload.toString('utf8'))); } catch { /* mensagem que não é JSON */ } });
  mqtt.on('error', (e) => { lastError = e.message; });
  mqtt.on('close', () => { retryAt = Date.now() + 30_000; });
  mqtt.connect();
}

export async function collect(ctx) {
  const cfg = ctx.config.printer;
  if (!cfg.enabled || !cfg.device) { conn?.mqtt.end(); conn = null; return { configured: false }; }
  const b = await token(ctx);
  if (!b?.accessToken || !b.mqttUser) throw new Error('Conta Bambu não conectada. Entre pelo /admin → Impressora 3D.');
  ensure(ctx, b);
  const dev = { name: cfg.deviceName, model: cfg.deviceModel };
  if (!lastAt) {
    if (lastError) throw new Error(lastError);
    return { configured: true, waiting: true, ...snapshot(dev) };
  }
  return { configured: true, ...snapshot(dev) };
}

// Dados de exemplo (DEMO=1): impressão em andamento.
export function demo() {
  const now = Date.now();
  return {
    configured: true, name: 'A1 do escritório', model: 'A1', state: 'RUNNING', percent: 64, remainingMin: 72,
    layer: 182, totalLayers: 420, nozzle: 220, nozzleTarget: 220, bed: 65, bedTarget: 65,
    file: 'suporte_monitor_v3', speed: 'Normal', filament: { type: 'PLA', color: '#2F6FDB' },
    error: null, reportAt: now - 4000, doneAt: null, online: true,
  };
}
