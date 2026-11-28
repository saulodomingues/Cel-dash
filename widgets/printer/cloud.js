// Nuvem da Bambu Lab (a mesma que o app Bambu Handy usa). Não oficial para terceiros: pode mudar
// sem aviso. Login com e-mail e senha (a senha não é guardada; só o token), código por e-mail
// quando a conta pede, lista de impressoras e dados para o MQTT da nuvem.
const HOSTS = {
  global: { api: 'https://api.bambulab.com', mqtt: 'us.mqtt.bambulab.com' },
  china: { api: 'https://api.bambulab.cn', mqtt: 'cn.mqtt.bambulab.com' },
};
export const hosts = (region) => HOSTS[region] || HOSTS.global;

async function call(region, path, { method = 'GET', body, token } = {}) {
  const r = await fetch(hosts(region).api + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'bambu_network_agent/01.09.05.01', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  let j = {}; try { j = JSON.parse(text); } catch { /* corpo vazio */ }
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `a Bambu respondeu ${r.status}`), { status: r.status });
  return j;
}

// Devolve { token } ou { need: 'code' } (código enviado por e-mail) ou lança erro.
export async function login(region, { email, password, code }) {
  if (code) {
    const j = await call(region, '/v1/user-service/user/login', { method: 'POST', body: { account: email, code: String(code).trim() } });
    if (!j.accessToken) throw new Error('A Bambu não aceitou o código. Peça outro e tente de novo.');
    return { token: j };
  }
  const j = await call(region, '/v1/user-service/user/login', { method: 'POST', body: { account: email, password } });
  if (j.accessToken) return { token: j };
  if (j.loginType === 'verifyCode') {
    await call(region, '/v1/user-service/user/sendemail/code', { method: 'POST', body: { email, type: 'codeLogin' } });
    return { need: 'code' };
  }
  if (j.loginType === 'tfa') throw new Error('A conta usa verificação em duas etapas por aplicativo, que o painel ainda não suporta. Desligue-a para o login ou use a verificação por e-mail.');
  throw new Error('A Bambu não devolveu o acesso. Confira e-mail e senha.');
}

export async function refresh(region, refreshToken) {
  const j = await call(region, '/v1/user-service/user/refreshtoken', { method: 'POST', body: { refreshToken } });
  if (!j.accessToken) throw new Error('não renovou');
  return j;
}

export async function devices(region, token) {
  const j = await call(region, '/v1/iot-service/api/user/bind', { token });
  return (j.devices || []).map((d) => ({ id: d.dev_id, name: d.name, model: d.dev_product_name || d.dev_model_name || '', online: d.online }));
}

// Usuário do MQTT da nuvem: "u_<uid>". O uid vem das preferências da conta; se falhar, do próprio token (JWT).
export async function mqttUser(region, token) {
  try {
    const j = await call(region, '/v1/design-user-service/my/preference', { token });
    if (j.uid) return `u_${j.uid}`;
  } catch { /* tenta pelo token */ }
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (p.username) return p.username.startsWith('u_') ? p.username : `u_${p.username}`;
  } catch { /* token não é JWT */ }
  throw new Error('Não consegui descobrir o usuário da conta Bambu para a conexão.');
}
