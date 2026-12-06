// WebSocket (RFC 6455) 중 쓰는 부분만. 의존성 없이 node:http 의 upgrade 위에 얹는다.
// 받는 것: 마스킹된 텍스트 프레임, ping, pong, close. 보내는 것: 텍스트, ping, pong, close.
// 나눠 보내기(fragmentation)는 안 받는다. 브라우저는 이 크기의 메시지를 나누지 않는다.

import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_FRAME = 8 * 1024;          // 한 메시지 상한. 게임 동작은 수백 바이트면 된다
export const MAX_BUFFERED_OUT = 1024 * 1024; // 못 받아 가는 상대에게 쌓인 보낼 양 상한
export const PING_MS = 25 * 1000;            // 살아 있나 묻기. 답이 두 번 없으면 끊는다

export function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

export function encodeFrame(payload, opcode = 0x1) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const n = body.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, body]);
}

/**
 * 버퍼에서 프레임 하나를 읽는다.
 * 돌려주는 값: null(더 받아야 함) | { opcode, data, used } | { error }
 */
export function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const fin = (buf[0] & 0x80) !== 0;
  if (buf[0] & 0x70) return { error: 'rsv' };      // 확장을 맺지 않았다
  const opcode = buf[0] & 0x0f;
  if (![0x1, 0x2, 0x8, 0x9, 0xA].includes(opcode)) return { error: 'opcode' };
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let i = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2); i = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    const big = buf.readBigUInt64BE(2);
    if (big > BigInt(MAX_FRAME)) return { error: 'too big' };
    len = Number(big); i = 10;
  }
  if (!masked) return { error: 'unmasked' };          // 클라이언트 프레임은 마스킹 (5.1)
  if (!fin) return { error: 'fragmented' };
  if (opcode >= 0x8 && len > 125) return { error: 'control too big' };
  if (len > MAX_FRAME) return { error: 'too big' };
  if (buf.length < i + 4 + len) return null;
  const mask = buf.subarray(i, i + 4);
  const data = Buffer.alloc(len);
  for (let k = 0; k < len; k++) data[k] = buf[i + 4 + k] ^ mask[k & 3];
  return { opcode, data, used: i + 4 + len };
}

/**
 * http 서버의 upgrade 를 받아 연결 하나를 만든다. 실패하면 null.
 * head: Node 가 upgrade 와 함께 넘긴 첫 바이트. 버리면 첫 메시지가 사라진다.
 */
export function upgrade(req, socket, head, { onMessage, onClose, allowOrigin, pingMs = PING_MS }) {
  const key = req.headers['sec-websocket-key'];
  const ver = req.headers['sec-websocket-version'];
  const origin = req.headers.origin;
  if (typeof key !== 'string' || ver !== '13' || (allowOrigin && !allowOrigin(origin, req))) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return null;
  }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
  socket.setNoDelay(true);

  let buf = Buffer.alloc(0);
  let closed = false;
  let missed = 0;
  const write = (frame) => {
    if (closed) return false;
    // 받아 가지 않는 상대에게 계속 쌓지 않는다
    if (socket.writableLength > MAX_BUFFERED_OUT) { conn.close(1008); return false; }
    try { socket.write(frame); return true; } catch { return false; }
  };
  const conn = {
    send(obj) { return write(encodeFrame(JSON.stringify(obj))); },
    close(code = 1000) {
      if (closed) return;
      const b = Buffer.alloc(2); b.writeUInt16BE(code, 0);
      try { socket.end(encodeFrame(b, 0x8)); } catch { /* 이미 끊김 */ }
      // 상대가 닫는 답을 안 주면 3초 뒤 끊는다
      setTimeout(() => socket.destroy(), 3000).unref();
      finish();
    },
    get closed() { return closed; },
  };
  function finish() {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    onClose?.(conn);
  }

  const beat = setInterval(() => {
    if (++missed > 2) return conn.close(1001);
    write(encodeFrame(Buffer.alloc(0), 0x9));
  }, pingMs);
  beat.unref();

  function feed(chunk) {
    if (closed) return;
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (closed) return;
      const f = decodeFrame(buf);
      if (!f) break;
      if (f.error) return conn.close(f.error.includes('big') ? 1009 : 1002);
      buf = buf.subarray(f.used);
      missed = 0;
      if (f.opcode === 0x8) return conn.close(1000);
      if (f.opcode === 0x9) { write(encodeFrame(f.data, 0xA)); continue; }
      if (f.opcode !== 0x1) continue;
      let msg;
      try { msg = JSON.parse(f.data.toString('utf8')); } catch { continue; }
      if (msg && typeof msg === 'object' && !Array.isArray(msg)) onMessage?.(conn, msg);
    }
    // 덜 온 프레임 하나보다 많이 쌓이면 이상한 상대다
    if (buf.length > MAX_FRAME + 14) conn.close(1009);
  }

  socket.on('data', feed);
  socket.on('close', finish);
  socket.on('error', finish);
  if (head && head.length) feed(head);
  return conn;
}
