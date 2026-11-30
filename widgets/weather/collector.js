import { nowcast, rainingNow } from './air.shared.js';
import * as location from './location.js';
// Tempo: Open-Meteo, gratuito e sem chave.
export const id = 'weather';
export const intervalMs = (cfg) => cfg.weather.intervalMin * 60_000;

// Código WMO -> [descrição, ícone de dia, ícone de noite]
const WMO = {
  0: ['Céu limpo', 'sun', 'moon'], 1: ['Poucas nuvens', 'partly', 'partly-night'],
  2: ['Parcialmente nublado', 'partly', 'partly-night'], 3: ['Nublado', 'cloud', 'cloud'],
  45: ['Neblina', 'fog', 'fog'], 48: ['Neblina', 'fog', 'fog'],
  51: ['Garoa fraca', 'rain', 'rain'], 53: ['Garoa', 'rain', 'rain'], 55: ['Garoa forte', 'rain', 'rain'],
  56: ['Garoa congelante', 'rain', 'rain'], 57: ['Garoa congelante', 'rain', 'rain'],
  61: ['Chuva fraca', 'rain', 'rain'], 63: ['Chuva', 'rain', 'rain'], 65: ['Chuva forte', 'rain', 'rain'],
  66: ['Chuva congelante', 'rain', 'rain'], 67: ['Chuva congelante', 'rain', 'rain'],
  71: ['Neve fraca', 'snow', 'snow'], 73: ['Neve', 'snow', 'snow'], 75: ['Neve forte', 'snow', 'snow'], 77: ['Neve', 'snow', 'snow'],
  80: ['Pancadas fracas', 'rain', 'rain'], 81: ['Pancadas de chuva', 'rain', 'rain'], 82: ['Pancadas fortes', 'rain', 'rain'],
  85: ['Neve', 'snow', 'snow'], 86: ['Neve', 'snow', 'snow'],
  95: ['Trovoada', 'storm', 'storm'], 96: ['Trovoada com granizo', 'storm', 'storm'], 99: ['Trovoada com granizo', 'storm', 'storm'],
};
const describe = (code, isDay = true) => {
  const w = WMO[code] || ['—', 'cloud', 'cloud'];
  return { text: w[0], icon: isDay ? w[1] : w[2] };
};

// "Agora" com chuva/trovoada só se estiver chovendo de fato: o código do modelo marca pancada
// para a região inteira. Se a previsão de 15 min e a chuva estimada do momento dizem seco,
// o ícone e o texto vêm da cobertura de nuvens.
export function nowCode(code, { rainingNow, precip, cloud }) {
  const wet = code >= 51;
  if (!wet || rainingNow !== false || (typeof precip === 'number' && precip >= 0.1)) return code;
  if (typeof cloud !== 'number') return 3;
  return cloud <= 20 ? 0 : cloud <= 60 ? 2 : 3;
}

// O Open-Meteo devolve horas locais da cidade ("2026-11-25T03:00"); o S20 está no mesmo fuso.
const ts = (s) => new Date(s).getTime();

export function parseAir(j) {
  const c = j?.current;
  if (!c || typeof c.us_aqi !== 'number') return null;
  return { aqi: Math.round(c.us_aqi), pm25: typeof c.pm2_5 === 'number' ? c.pm2_5 : null };
}

export function normalize(j, city, now = Date.now()) {
  const h = j.hourly, d = j.daily, c = j.current;
  const times = h.time.map(ts);
  let i0 = times.findIndex((t) => t + 3600_000 > now);
  if (i0 < 0) i0 = 0;
  const hours = [];
  for (let i = i0; i < Math.min(i0 + 24, times.length); i++) {
    hours.push({ t: times[i], temp: h.temperature_2m[i], rain: h.precipitation_probability?.[i] ?? 0 });
  }
  const today = d.time.findIndex((s) => ts(`${s}T00:00`) + 86400_000 > now);
  const t0 = Math.max(0, today);
  const days = [];
  for (let i = t0 + 1; i < Math.min(t0 + 6, d.time.length); i++) {
    days.push({ t: ts(`${d.time[i]}T12:00`), max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], ...describe(d.weather_code[i]) });
  }
  // hoje: chance máxima de chuva, hora do pico (das horas que ainda faltam), milímetros e UV máximo
  const left = [];
  for (let i = i0; i < times.length && new Date(times[i]).toDateString() === new Date(now).toDateString(); i++) left.push(i);
  const peak = left.reduce((b, i) => ((h.precipitation_probability?.[i] ?? -1) > (h.precipitation_probability?.[b] ?? -1) ? i : b), left[0] ?? i0);
  const week = [];
  for (let i = t0; i < Math.min(t0 + 7, d.time.length); i++) {
    week.push({ t: ts(`${d.time[i]}T12:00`), max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_probability_max?.[i] ?? null, ...describe(d.weather_code[i]) });
  }
  const pick = (arr) => (Array.isArray(arr) && typeof arr[t0] === 'number' ? arr[t0] : null);
  const m = j.minutely_15;
  const slots = m?.time ? m.time.map((t, i) => ({ t: ts(t), mm: m.precipitation?.[i] ?? 0 })) : [];
  return {
    city: city.name,
    nowcast: nowcast(slots, now),
    rainingNow: rainingNow(slots, now), // pela previsão de 15 min; o % da hora é só chance
    today: {
      rainMax: pick(d.precipitation_probability_max),
      rainPeakAt: left.length && (h.precipitation_probability?.[peak] ?? 0) > 0 ? times[peak] : null,
      rainPeak: left.length ? h.precipitation_probability?.[peak] ?? null : null,
      rainMm: pick(d.precipitation_sum),
      uvMax: pick(d.uv_index_max),
    },
    current: {
      temp: c.temperature_2m, feels: c.apparent_temperature, wind: c.wind_speed_10m,
      windDir: typeof c.wind_direction_10m === 'number' ? c.wind_direction_10m : null,
      humidity: typeof c.relative_humidity_2m === 'number' ? c.relative_humidity_2m : null,
      rain: hours[0]?.rain ?? null,
      ...describe(nowCode(c.weather_code, { rainingNow: rainingNow(slots, now), precip: c.precipitation, cloud: c.cloud_cover }), c.is_day !== 0),
    },
    hours, days, week,
    sun: { rises: d.sunrise.map(ts), sets: d.sunset.map(ts) },
  };
}

export async function collect({ config }) {
  const loc = await location.resolve(config.city);
  const lat = loc.lat.toFixed(4), lon = loc.lon.toFixed(4);
  const url = 'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=7&wind_speed_unit=kmh` +
    '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,is_day,relative_humidity_2m,precipitation,cloud_cover' +
    '&hourly=temperature_2m,precipitation_probability' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,precipitation_sum,uv_index_max' +
    '&minutely_15=precipitation&forecast_minutely_15=12';
  // qualidade do ar: outro serviço do Open-Meteo; se falhar, o tempo segue sem ela
  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&timezone=auto&current=us_aqi,pm2_5`;
  const [r, air] = await Promise.all([
    fetch(url, { signal: AbortSignal.timeout(15_000) }),
    fetch(airUrl, { signal: AbortSignal.timeout(15_000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
  ]);
  if (!r.ok) throw new Error(`Open-Meteo respondeu ${r.status}`);
  const out = normalize(await r.json(), { name: loc.name });
  out.air = parseAir(air);
  out.district = loc.district;
  out.location = { source: loc.source, accuracy: loc.accuracy ?? null, error: config.city.auto ? location.status.error : null };
  return out;
}

// Dados de exemplo, iguais aos dos mocks (DEMO=1).
export function demo({ config }) {
  const now = Date.now();
  const hour = Math.floor(now / 3600_000) * 3600_000;
  const temps = [21, 20, 20, 19, 19, 18, 18, 19, 21, 23, 25, 26, 27, 27, 26, 25, 24, 23, 22, 21, 21, 20, 20, 19];
  const rain = [80, 70, 60, 40, 30, 20, 10, 10, 5, 5, 10, 20, 40, 60, 70, 60, 40, 30, 20, 20, 30, 40, 50, 60];
  const mid = new Date(now); mid.setHours(0, 0, 0, 0);
  const day = (i, h, m) => mid.getTime() + i * 86400_000 + (h * 60 + m) * 60_000;
  const fc = [[27, 18, 2], [29, 19, 0], [24, 17, 61], [26, 18, 3], [28, 19, 1]];
  return {
    city: config.city.name,
    district: config.city.auto ? 'Barra Funda' : config.city.district || '',
    // o modelo diz "chuva fraca" (61), mas a previsão de 15 min diz seco: aparece pela nuvem (45%)
    current: { temp: 21, feels: 22, wind: 12, windDir: 45, rain: 82, humidity: 78, ...describe(nowCode(61, { rainingNow: false, precip: 0, cloud: 45 })) },
    nowcast: { kind: 'starts', at: Date.now() + 30 * 60_000 },
    rainingNow: false,
    air: { aqi: 38, pm25: 9.2 },
    today: { rainMax: 80, rainPeak: 70, rainPeakAt: hour + 2 * 3600_000, rainMm: 6.4, uvMax: 7.2 },
    hours: temps.map((temp, i) => ({ t: hour + i * 3600_000, temp, rain: rain[i] })),
    days: fc.map(([max, min, code], i) => ({ t: day(i + 1, 12, 0), max, min, ...describe(code) })),
    week: [[27, 18, 61, 80], [27, 18, 2, 20], [29, 19, 0, 10], [24, 17, 61, 70], [26, 18, 3, 30], [28, 19, 1, 10], [30, 20, 0, 5]]
      .map(([max, min, code, rain], i) => ({ t: day(i, 12, 0), max, min, rain, ...describe(code) })),
    sun: { rises: [0, 1, 2].map((i) => day(i, 5, 12)), sets: [0, 1, 2].map((i) => day(i, 18, 34)) },
  };
}
