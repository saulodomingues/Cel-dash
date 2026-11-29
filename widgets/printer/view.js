// Impressora 3D: tela "Impressora" (só na rotação enquanto imprime) e widget ao lado do relógio.
import { esc, hm, pad, SG, LABEL } from '/panel/lib.js';
import { STATES } from './state.shared.js';
import { clockMood } from '/panel/mood.js';

const AMBER = '#F5A524';
const fmtLeft = (min) => (min === null || min === undefined ? '' : min >= 60 ? `${Math.floor(min / 60)} h ${pad(min % 60)}` : `${min} min`);
const fmtLeftLong = (min) => (min === null || min === undefined ? '' : min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);
const endAt = (d) => (typeof d.remainingMin === 'number' && d.reportAt ? d.reportAt + d.remainingMin * 60_000 : null);
const tempTxt = (v, t) => (typeof v === 'number' ? `${Math.round(v)}°${typeof t === 'number' && t > 0 ? ` <span style="color: #6B7078; font-size: 12px">/ ${Math.round(t)}°</span>` : ''}` : '—');

function ringSvg(pct, size, stroke, color, center, sub) {
  const r = (size - stroke) / 2 - 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex: none">
<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#1C1E22" stroke-width="${stroke}"/>
${p > 0.5 ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${((p / 100) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}
${center}${sub || ''}</svg>`;
}

export function printerScreen({ data, now }) {
  const w = data.printer, d = w?.data;
  if (!d?.configured) return '<div style="width: 780px; height: 360px; background: #000000"></div>';
  const [label, color] = STATES[d.state] || ['SEM DADOS', '#9AA0A6'];
  const done = d.state === 'FINISH', failed = d.state === 'FAILED';
  const pct = done ? 100 : d.percent;
  const ringColor = failed ? '#F87171' : done ? '#4ADE80' : d.state === 'PAUSE' ? AMBER : AMBER;
  const end = endAt(d);
  const age = d.reportAt ? Math.round((now - d.reportAt) / 60_000) : null;
  const center = `<text x="110" y="${d.totalLayers ? 122 : 128}" text-anchor="middle" fill="#E8EAED" font-family="'Space Grotesk', sans-serif" font-size="54" font-weight="500">${typeof pct === 'number' ? `${Math.round(pct)}%` : '—'}</text>`;
  const sub = d.totalLayers ? `<text x="110" y="148" text-anchor="middle" fill="#9AA0A6" font-family="Inter, sans-serif" font-size="12">camada ${d.layer ?? '—'} de ${d.totalLayers}</text>` : '';
  const big = done ? `<span style="${SG}; font-size: 34px; color: #4ADE80">Pronta</span><span style="font-size: 13px; color: #9AA0A6">terminou às ${hm(d.doneAt || d.reportAt)}</span>`
    : failed ? `<span style="${SG}; font-size: 30px; color: #F87171">Falhou</span><span style="font-size: 13px; color: #9AA0A6">${d.error ? `erro ${esc(d.error)}` : 'veja no app da Bambu'}</span>`
    : end ? `<span style="${SG}; font-size: 34px; color: ${clockMood(now, data.weather).digits}">${hm(end)}</span><span style="font-size: 13px; color: #9AA0A6">termina · faltam ${fmtLeftLong(d.remainingMin)}</span>`
    : `<span style="font-size: 14px; color: #9AA0A6">${d.state === 'PREPARE' ? 'preparando a impressora…' : 'calculando o tempo…'}</span>`;
  return `
<div style="width: 780px; height: 360px; box-sizing: border-box; padding: 16px 22px 14px; background: #000000; color: #E8EAED; display: flex; flex-direction: column; font-family: Inter, system-ui, sans-serif">
<div style="display: flex; align-items: center; gap: 10px">
<span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; letter-spacing: .12em; color: ${color}"><span style="width: 7px; height: 7px; border-radius: 50%; background: ${color}"></span>${label}</span>
<span style="${LABEL}">${esc(['Bambu Lab', d.model, d.name && d.name !== d.model ? `· ${d.name}` : ''].filter(Boolean).join(' '))}${age !== null ? ` · ${age < 1 ? 'atualizado agora' : `atualizado há ${age} min`}` : ''}${d.online ? '' : ' · reconectando…'}</span>
</div>
<div style="flex: 1; display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 34px; align-items: center; min-height: 0">
${ringSvg(pct, 220, 14, ringColor, center, sub)}
<div style="display: flex; flex-direction: column; gap: 10px; min-width: 0">
<div style="font-size: 22px; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(d.file || 'impressão')}</div>
<div style="display: flex; align-items: baseline; gap: 10px">${big}</div>
<div style="height: 1px; background: #1C1E22; margin: 2px 0"></div>
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px 28px; font-size: 12px">
<div style="display: flex; justify-content: space-between; align-items: baseline"><span style="color: #9AA0A6">Bico</span><b style="${SG}; font-weight: 500; font-size: 16px">${tempTxt(d.nozzle, d.nozzleTarget)}</b></div>
<div style="display: flex; justify-content: space-between; align-items: baseline"><span style="color: #9AA0A6">Mesa</span><b style="${SG}; font-weight: 500; font-size: 16px">${tempTxt(d.bed, d.bedTarget)}</b></div>
<div style="display: flex; justify-content: space-between; align-items: baseline"><span style="color: #9AA0A6">Velocidade</span><b style="${SG}; font-weight: 500; font-size: 16px">${esc(d.speed || '—')}</b></div>
<div style="display: flex; justify-content: space-between; align-items: baseline"><span style="color: #9AA0A6">Filamento</span><b style="${SG}; font-weight: 500; font-size: 16px; display: flex; align-items: center; gap: 6px">${d.filament ? `${d.filament.color ? `<span style="width: 10px; height: 10px; border-radius: 50%; background: ${esc(d.filament.color)}"></span>` : ''}${esc(d.filament.type)}` : '—'}</b></div>
</div>
</div>
</div>
<div style="display: flex; align-items: center; gap: 14px">
<div style="flex: 1; height: 4px; border-radius: 2px; background: #1C1E22; overflow: hidden"><div style="width: ${Math.max(0, Math.min(100, pct || 0))}%; height: 100%; background: ${ringColor}"></div></div>
<span data-clock="hm" style="${SG}; font-size: 22px; color: ${clockMood(now, data.weather).digits}">${hm(now)}</span>
</div>
</div>`;
}

// Ao lado do relógio, na tela principal (no lugar do calendário/cotações/GIF enquanto imprime).
export function printerWidget(w, now, width = 120) {
  const d = w?.data;
  if (!d?.configured) return '';
  const [label, color] = STATES[d.state] || ['SEM DADOS', '#9AA0A6'];
  const done = d.state === 'FINISH', failed = d.state === 'FAILED';
  const pct = done ? 100 : d.percent;
  const ringColor = failed ? '#F87171' : done ? '#4ADE80' : AMBER;
  const end = endAt(d);
  const center = `<text x="37" y="43" text-anchor="middle" fill="#E8EAED" font-family="'Space Grotesk', sans-serif" font-size="19">${typeof pct === 'number' ? `${Math.round(pct)}%` : '—'}</text>`;
  const line = done ? `pronta às ${hm(d.doneAt || d.reportAt)}` : failed ? 'falhou' : end ? `até ${hm(end)} · ${fmtLeft(d.remainingMin)}` : label.toLowerCase();
  return `<div style="width: ${width}px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px">
<div style="${LABEL}; font-size: 10px; align-self: stretch; display: flex; justify-content: space-between"><span>impressora</span><span style="color: ${color}">●</span></div>
${ringSvg(pct, 74, 7, ringColor, center)}
<div style="font-size: 11px; color: ${failed ? '#F87171' : '#C4C7CC'}; white-space: nowrap">${esc(line)}</div>
<div style="font-size: 10px; color: #6B7078; max-width: ${width}px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(d.file || '')}</div>
</div>`;
}
