// Localização do celular para o tempo: posição pelo Termux:API (termux-location, pela rede) e
// nome do bairro pelo OpenStreetMap (Nominatim, gratuito e sem chave). Lida a cada coleta do tempo;
// o bairro só é buscado de novo quando a posição muda mais de 500 m.
import { execFile } from 'node:child_process';

let place = null;        // { lat, lon, city, district } do último nome encontrado
let pausedUntil = 0;     // depois de uma falha do Termux:API, espera (cada falha pode mostrar aviso do Android)
export const status = { error: null, at: null, accuracy: null };

function run(args, timeout) {
  return new Promise((resolve) => {
    execFile('termux-location', args, { timeout }, (err, stdout) => {
      let j = null;
      if (!err) { try { j = JSON.parse(stdout); } catch { /* saída vazia */ } }
      resolve({ err, j });
    });
  });
}

// Posição atual { lat, lon, accuracy } ou null (com status.error explicando).
export async function position() {
  if (Date.now() < pausedUntil) return null;
  // primeiro uma leitura nova pela rede; se demorar, a última conhecida pelo Android
  let { err, j } = await run(['-p', 'network', '-r', 'once'], 30_000);
  if (err || !j || j.API_ERROR || typeof j.latitude !== 'number') ({ err, j } = await run(['-p', 'network', '-r', 'last'], 10_000));
  if (err || !j || j.API_ERROR || typeof j.latitude !== 'number') {
    pausedUntil = Date.now() + 10 * 60_000;
    status.error = err?.code === 'ENOENT' ? 'Termux:API não instalado (ou o painel não está rodando no celular)'
      : j?.API_ERROR || (err?.killed ? 'o Android não devolveu a localização a tempo' : 'sem permissão de Localização para o Termux:API');
    return null;
  }
  status.error = null; status.at = Date.now(); status.accuracy = typeof j.accuracy === 'number' ? Math.round(j.accuracy) : null;
  return { lat: j.latitude, lon: j.longitude, accuracy: status.accuracy };
}

// Distância aproximada em metros (suficiente para "mudou mais de 500 m").
export function meters(a, b) {
  const k = 111_320, dy = (a.lat - b.lat) * k, dx = (a.lon - b.lon) * k * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

// Bairro e cidade a partir do endereço do Nominatim.
export function placeFrom(addr = {}) {
  return {
    city: addr.city || addr.town || addr.municipality || addr.village || addr.county || '',
    district: addr.suburb || addr.neighbourhood || addr.quarter || addr.city_district || addr.borough || '',
  };
}

export async function name(pos) {
  if (place && meters(place, pos) < 500) return place;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=pt-BR&lat=${pos.lat.toFixed(5)}&lon=${pos.lon.toFixed(5)}`, {
      headers: { 'User-Agent': 'painel-mesa/1.0 (monitor de mesa pessoal)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Nominatim respondeu ${r.status}`);
    const j = await r.json();
    place = { lat: pos.lat, lon: pos.lon, ...placeFrom(j.address) };
  } catch {
    // sem nome novo: mantém o anterior se a posição for parecida; senão, fica sem bairro
    if (!place || meters(place, pos) > 5000) return null;
  }
  return place;
}

// Local usado pelo tempo: { lat, lon, name, district, source }.
export async function resolve(city) {
  const manual = { lat: city.lat, lon: city.lon, name: city.name, district: city.district || '', source: 'config' };
  if (!city.auto) return manual;
  const pos = await position();
  if (!pos) return manual;
  const p = await name(pos);
  return { lat: pos.lat, lon: pos.lon, name: p?.city || city.name, district: p?.district || '', source: 'phone', accuracy: pos.accuracy };
}

export function retry() { pausedUntil = 0; }
