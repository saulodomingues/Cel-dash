// Cliente MQTT 3.1.1 mínimo sobre TLS, sem dependências: CONNECT, SUBSCRIBE, PUBLISH (QoS 0 e 1
// recebidos), PINGREQ. Suficiente para assinar o relatório da impressora na nuvem da Bambu.
import tls from 'node:tls';
import { EventEmitter } from 'node:events';

const str = (s) => { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };

export function encodeLength(n) {
  const out = [];
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 0x80; out.push(d); } while (n > 0);
  return Buffer.from(out);
}

const packet = (type, body) => Buffer.concat([Buffer.from([type]), encodeLength(body.length), body]);

export function connectPacket({ clientId, username, password, keepalive = 60 }) {
  const flags = 0x02 | (username ? 0x80 : 0) | (password ? 0x40 : 0); // clean session
  const vh = Buffer.concat([str('MQTT'), Buffer.from([4, flags, keepalive >> 8, keepalive & 0xff])]);
  return packet(0x10, Buffer.concat([vh, str(clientId), ...(username ? [str(username)] : []), ...(password ? [str(password)] : [])]));
}
export const subscribePacket = (id, topic) => packet(0x82, Buffer.concat([Buffer.from([id >> 8, id & 0xff]), str(topic), Buffer.from([0])]));
export const publishPacket = (topic, payload) => packet(0x30, Buffer.concat([str(topic), Buffer.from(payload)]));

// Lê pacotes completos de um buffer acumulado; devolve { packets, rest }.
export function parsePackets(buf) {
  const packets = [];
  let i = 0;
  while (i + 2 <= buf.length) {
    let mult = 1, len = 0, j = i + 1, byte;
    do {
      if (j >= buf.length) return { packets, rest: buf.subarray(i) };
      byte = buf[j++]; len += (byte & 0x7f) * mult; mult *= 128;
    } while (byte & 0x80);
    if (j + len > buf.length) break;
    packets.push({ type: buf[i] >> 4, flags: buf[i] & 0x0f, body: buf.subarray(j, j + len) });
    i = j + len;
  }
  return { packets, rest: buf.subarray(i) };
}

export class Mqtt extends EventEmitter {
  constructor(opts) { super(); this.opts = opts; this.buf = Buffer.alloc(0); this.sock = null; this.ping = null; this.ok = false; }

  connect() {
    const { host, port = 8883 } = this.opts;
    this.sock = tls.connect({ host, port, servername: host, rejectUnauthorized: this.opts.rejectUnauthorized !== false });
    this.sock.setTimeout(90_000, () => this.sock.destroy(new Error('sem resposta do servidor MQTT')));
    this.sock.once('secureConnect', () => this.sock.write(connectPacket(this.opts)));
    this.sock.on('data', (d) => this.onData(d));
    this.sock.on('error', (e) => this.emit('error', e));
    this.sock.on('close', () => { clearInterval(this.ping); this.ok = false; this.emit('close'); });
  }

  onData(d) {
    const { packets, rest } = parsePackets(Buffer.concat([this.buf, d]));
    this.buf = rest;
    for (const p of packets) {
      if (p.type === 2) { // CONNACK
        if (p.body[1] !== 0) { this.emit('error', new Error(p.body[1] === 4 || p.body[1] === 5 ? 'MQTT recusou o login (token vencido ou inválido)' : `MQTT recusou a conexão (código ${p.body[1]})`)); this.sock.destroy(); return; }
        this.ok = true;
        this.ping = setInterval(() => this.sock.write(Buffer.from([0xc0, 0])), 30_000);
        this.emit('connect');
      } else if (p.type === 3) { // PUBLISH
        const tl = p.body.readUInt16BE(0);
        const topic = p.body.subarray(2, 2 + tl).toString('utf8');
        let off = 2 + tl;
        const qos = (p.flags >> 1) & 3;
        if (qos > 0) { const id = p.body.readUInt16BE(off); off += 2; this.sock.write(Buffer.from([0x40, 2, id >> 8, id & 0xff])); }
        this.emit('message', topic, p.body.subarray(off));
      } else if (p.type === 9) { // SUBACK: 0x80 = assinatura recusada
        if (p.body[2] === 0x80) this.emit('error', new Error('a nuvem recusou a assinatura do relatório da impressora'));
        else this.emit('subscribed');
      }
    }
  }

  subscribe(topic) { this.sock.write(subscribePacket(1, topic)); }
  publish(topic, payload) { this.sock.write(publishPacket(topic, payload)); }
  end() { clearInterval(this.ping); try { this.sock?.write(Buffer.from([0xe0, 0])); } catch { /* fechando */ } this.sock?.destroy(); }
}
