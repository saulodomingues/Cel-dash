// Teste das permissões do celular, um por vez, pelo /admin → Permissões do celular.
// Cada teste chama o mesmo comando que o painel usa e devolve { ok, detail, hint }.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as display from './display.js';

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
    return { ok: null, detail: 'brilho no máximo por 3 s. Se a tela não clareou, falta a permissão.', hint: BRIGHT_HINT };
  },
  boot: async () => {
    const f = path.join(os.homedir(), '.termux', 'boot', 'monitor-mesa.sh');
    if (!fs.existsSync(f)) return { ok: false, detail: 'script de partida não encontrado', hint: 'Rode de novo o instalador (scripts/install-termux.sh) e instale o app Termux:Boot pelo F-Droid; abra-o uma vez.' };
    return { ok: null, detail: 'script de partida instalado. Confira se o app Termux:Boot está instalado e foi aberto uma vez.', hint: 'O teste de verdade é reiniciar o celular e ver o painel voltar sozinho.' };
  },
};

const BRIGHT_HINT = 'Samsung: Configurações → Aplicativos → ⋮ → Acesso especial → Alterar configurações do sistema → Termux:API → ligado.';

export async function check(id) {
  const fn = CHECKS[id];
  if (!fn) throw new Error('Teste desconhecido.');
  try { return { ...(await fn()), at: Date.now() }; } catch (e) { return { ok: false, detail: e.message, at: Date.now() }; }
}
