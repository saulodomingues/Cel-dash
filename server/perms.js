// Teste das permissões do celular, um por vez, pelo /admin → Permissões do celular.
// Cada teste chama o mesmo comando que o painel usa e devolve { ok, detail, hint }.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as display from './display.js';
import { DATA_DIR } from './config.js';

// Resultados guardados: a seção abre com o último estado conhecido, sem precisar testar de novo.
const FILE = path.join(DATA_DIR, 'perms.json');
let store = {};
try { store = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* primeira vez */ }
const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(store)); } catch { /* sem disco */ } };
store.results ||= {};

// Partida automática: se o servidor subiu nos primeiros minutos do celular ligado, foi o Termux:Boot.
export function noteStart() {
  try { if (display.inTermux() && os.uptime() < 600) { store.bootAt = Date.now(); save(); } } catch { /* sem uptime */ }
}
export function confirmBrightness(ok) { store.brightnessOk = ok ? Date.now() : null; delete store.results.brightness; save(); }
const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Estado de cada item: o último teste ou o que o painel já está lendo (o que for mais certo).
export function summary(state = {}) {
  const out = { ...store.results };
  const sys = state.system?.data, w = state.weather?.data;
  if (sys?.battery && out.battery?.ok !== true) out.battery = { ok: true, detail: `${sys.battery.pct}% · ${sys.battery.charging ? 'na tomada' : 'na bateria'} (o painel já está lendo)` };
  if (sys?.wifi?.ssid && !/unknown/i.test(sys.wifi.ssid) && out.wifi?.ok !== true) out.wifi = { ok: true, detail: `${sys.wifi.ssid} · sinal ${sys.wifi.rssi} dBm (o painel já está lendo)` };
  if (w?.location?.source === 'phone' && out.location?.ok !== true) out.location = { ok: true, detail: `${[w.city, w.district].filter(Boolean).join(' – ')} (o painel já está usando)` };
  if (store.brightnessOk) out.brightness = { ok: true, detail: `funcionando (confirmado em ${when(store.brightnessOk)})` };
  if (store.bootAt && fs.existsSync(path.join(os.homedir(), '.termux', 'boot', 'monitor-mesa.sh'))) out.boot = { ok: true, detail: `o painel subiu sozinho quando o celular ligou (${when(store.bootAt)})` };
  return out;
}

function run(cmd, args = [], timeout = 15_000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout }, (err, stdout, stderr) => {
      let json = null;
      try { json = JSON.parse(stdout); } catch { /* não é JSON */ }
      resolve({ err, json, out: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

// Falha comum a todos os comandos do Termux:API.
function apiFail(r) {
  if (r.err?.code === 'ENOENT') return { ok: false, detail: 'comando do Termux:API não encontrado', hint: 'No Termux: pkg install termux-api. E instale o app Termux:API pelo F-Droid (não existe na Play Store).' };
  if (r.err?.killed || r.err?.signal) return { ok: false, detail: 'o app Termux:API não respondeu', hint: 'Confira se o app Termux:API está instalado e veio do F-Droid, como o Termux.' };
  if (r.json?.API_ERROR) return { ok: false, detail: r.json.API_ERROR };
  if (r.err) return { ok: false, detail: (r.stderr || r.err.message).split('\n').pop() };
  return null;
}

const LOC_HINT = 'Configurações → Aplicativos → Termux:API → Permissões → Localização → "Permitir o tempo todo". E deixe a Localização do celular ligada.';

export const CHECKS = {
  battery: async () => {
    const r = await run('termux-battery-status');
    const f = apiFail(r); if (f) return f;
    const j = r.json || {};
    return { ok: true, detail: `${j.percentage}% · ${j.status === 'CHARGING' ? 'carregando' : j.status === 'FULL' ? 'carregada' : (j.plugged && j.plugged !== 'UNPLUGGED') ? 'na tomada' : 'na bateria'} · ${Math.round(j.temperature)}°C` };
  },
  wifi: async () => {
    const r = await run('termux-wifi-connectioninfo');
    const f = apiFail(r); if (f) return { ...f, hint: f.hint || LOC_HINT };
    const j = r.json || {};
    if (!j.ssid || /unknown/i.test(j.ssid)) return { ok: false, detail: `conectado, mas o Android escondeu o nome da rede (sinal ${j.rssi} dBm)`, hint: `O nome do Wi-Fi precisa da Localização. ${LOC_HINT}` };
    return { ok: true, detail: `${j.ssid} · sinal ${j.rssi} dBm` };
  },
  location: async () => {
    let r = await run('termux-location', ['-p', 'network', '-r', 'once'], 30_000);
    if (apiFail(r) || typeof r.json?.latitude !== 'number') r = await run('termux-location', ['-p', 'network', '-r', 'last'], 10_000);
    const f = apiFail(r); if (f) return { ...f, hint: f.hint || LOC_HINT };
    if (typeof r.json?.latitude !== 'number') return { ok: false, detail: 'o Android não devolveu a posição', hint: LOC_HINT };
    const loc = await import('../widgets/weather/location.js');
    loc.retry();
    const p = await loc.name({ lat: r.json.latitude, lon: r.json.longitude });
    const where = p ? [p.city, p.district].filter(Boolean).join(' – ') : 'posição lida (nome do bairro indisponível)';
    return { ok: true, detail: `${where} · precisão ~${Math.round(r.json.accuracy || 0)} m` };
  },
  brightness: async () => {
    if (!display.inTermux()) return { ok: false, detail: 'o servidor não está rodando no Termux' };
    try { await display.test(); } catch (e) { return { ok: false, detail: e.message, hint: BRIGHT_HINT }; }
    return { ok: null, ask: true, detail: 'a tela do celular piscou (escura, clara, escura, clara)?', hint: BRIGHT_HINT };
  },
  boot: async () => {
    const f = path.join(os.homedir(), '.termux', 'boot', 'monitor-mesa.sh');
    if (!fs.existsSync(f)) return { ok: false, detail: 'script de partida não encontrado', hint: 'Rode de novo o instalador (scripts/install-termux.sh) e instale o app Termux:Boot pelo F-Droid; abra-o uma vez.' };
    if (store.bootAt) return { ok: true, detail: `o painel subiu sozinho quando o celular ligou (${when(store.bootAt)})` };
    return { ok: null, detail: 'script de partida instalado; ainda não vi o celular reiniciar.', hint: 'Reinicie o celular uma vez: se o painel voltar sozinho, este item fica verde. Senão, instale o Termux:Boot pelo F-Droid e abra-o uma vez.' };
  },
};

// Abre no celular a tela do Android onde se dá a permissão (pelo `am` do Termux). No Android 10+,
// o Termux só consegue abrir telas em segundo plano com "Aparecer sobre outros apps" ligado.
const API = 'package:com.termux.api';
const OPEN = {
  battery: ['android.settings.APPLICATION_DETAILS_SETTINGS', API],
  wifi: ['android.settings.APPLICATION_DETAILS_SETTINGS', API],
  location: ['android.settings.APPLICATION_DETAILS_SETTINGS', API],
  brightness: ['android.settings.action.MANAGE_WRITE_SETTINGS', API],
  boot: ['android.settings.APPLICATION_DETAILS_SETTINGS', 'package:com.termux.boot'],
  batteryopt: ['android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS', null],
  overlay: ['android.settings.action.MANAGE_OVERLAY_PERMISSION', 'package:com.termux'],
};
const OPEN_MSG = {
  battery: 'Abri as informações do Termux:API no celular: Permissões → libere o que estiver negado.',
  wifi: 'Abri as informações do Termux:API no celular: Permissões → Localização → "Permitir o tempo todo".',
  location: 'Abri as informações do Termux:API no celular: Permissões → Localização → "Permitir o tempo todo".',
  brightness: 'Abri "Alterar configurações do sistema" do Termux:API no celular: ligue a chave.',
  boot: 'Abri as informações do Termux:Boot no celular. Se não abriu, ele não está instalado (F-Droid).',
  batteryopt: 'Pedi para o Termux ficar fora da otimização de bateria: confirme no celular; na lista, Termux → Não otimizar.',
  overlay: 'Abri "Aparecer sobre outros apps" do Termux no celular: ligue a chave. Depois os outros botões "Pedir" passam a abrir as telas.',
};

export async function request(id) {
  const o = OPEN[id];
  if (!o) throw new Error('Pedido desconhecido.');
  if (!display.inTermux()) return { ok: false, detail: 'o servidor não está rodando no Termux' };
  // o Termux pede sozinho a isenção da otimização de bateria quando segura o wake lock
  if (id === 'batteryopt') await run('termux-wake-lock', [], 5000);
  const r = await run('am', ['start', '--user', '0', '-a', o[0], ...(o[1] ? ['-d', o[1]] : [])], 10_000);
  const out = `${r.out}\n${r.stderr}`;
  if (r.err?.code === 'ENOENT') return { ok: false, detail: 'comando am não encontrado no Termux' };
  if (r.err || /Error|Exception/i.test(out)) return { ok: false, detail: `o Android recusou: ${out.trim().split('\n').pop()}`, hint: id === 'overlay' ? MANUAL_OVERLAY : `Se nada abriu, dê antes "Aparecer sobre outros apps" ao Termux. ${MANUAL_OVERLAY}` };
  return { ok: null, detail: OPEN_MSG[id], hint: `Nada apareceu no celular? Falta "Aparecer sobre outros apps" para o Termux. ${MANUAL_OVERLAY}` };
}
const MANUAL_OVERLAY = 'À mão: Configurações → Aplicativos → Termux → Aparecer por cima (ou ⋮ → Acesso especial → Aparecer sobre outros apps).';

const BRIGHT_HINT = 'Samsung: Configurações → Aplicativos → ⋮ → Acesso especial → Alterar configurações do sistema → Termux:API → ligado.';

export async function check(id) {
  const fn = CHECKS[id];
  if (!fn) throw new Error('Teste desconhecido.');
  let r;
  try { r = { ...(await fn()), at: Date.now() }; } catch (e) { r = { ok: false, detail: e.message, at: Date.now() }; }
  if (id === 'brightness' && r.ok === false) store.brightnessOk = null;
  if (!r.ask) { store.results[id] = r; save(); }
  return r;
}
