import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Rooms, cleanName, CODE_LEN, botLevel } from '../server/rooms.mjs';
import { encodeFrame, decodeFrame, MAX_FRAME, upgrade } from '../server/ws.mjs';
import { EventEmitter } from 'node:events';
import { startServer, originChecker } from '../server/main.mjs';
import { PHASE } from '../src/game.js';
import { choosePlay, chooseGiveBack } from '../src/bot.js';
import { NetTable, wsUrl, REMOTE_WS } from '../web/net.js';
import { autoPassKey } from '../web/view.js';

// ---------------------------------------------------------------- 가짜 연결, 시계

function conn() {
  const c = { got: [], closed: false };
  c.send = (m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; };
  c.close = () => { c.closed = true; };
  c.last = (t) => [...c.got].reverse().find((m) => m.t === t);
  return c;
}

function clock() {
  let t = 1_000_000;
  const q = [];
  return {
    now: () => t,
    schedule: (fn, ms) => { const job = { at: t + ms, fn }; q.push(job); return job; },
    cancel: (job) => { const i = q.indexOf(job); if (i >= 0) q.splice(i, 1); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        q.sort((a, b) => a.at - b.at);
        if (!q.length || q[0].at > end) break;
        const job = q.shift();
        t = job.at;
        job.fn();
      }
      t = end;
    },
    pending: () => q.length,
  };
}

function setup(o = {}) {
  const k = clock();
  const rooms = new Rooms({ schedule: k.schedule, cancel: k.cancel, now: k.now, botDelay: 100, awayMs: 5000,
                           lobbyGraceMs: 3000, roundEndMs: 10000, ...o });
  return { k, rooms };
}

// 사람 차례면 봇 판단으로 둔다 (사람 흉내)
function humanMove(rooms, c, extra = {}) {
  const v = c.last('state')?.view;
  if (!v || v.actor !== v.me) return false;
  if (v.phase === PHASE.REVOLT) rooms.handle(c, { t: 'act', a: 'revolt', yes: false, ...extra });
  else if (v.phase === PHASE.TAX) rooms.handle(c, { t: 'act', a: 'give', ids: chooseGiveBack(v), ...extra });
  else if (v.phase === PHASE.PLAY) {
    const pick = choosePlay(v);
    rooms.handle(c, pick ? { t: 'act', a: 'play', ids: pick, ...extra } : { t: 'act', a: 'pass', ...extra });
  } else return false;
  return true;
}

// ---------------------------------------------------------------- 방

test('방 만들기, 들어가기, 대기실 정보', () => {
  const { rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: '  가<b>\u0007  ', count: 6, rounds: 3 });
  const j = a.last('joined');
  assert.equal(j.code.length, CODE_LEN);
  assert.match(j.code, /^[A-HJ-NP-Z2-9]+$/, '헷갈리는 글자 없음');
  assert.equal(j.token.length, 32);
  rooms.handle(b, { t: 'join', code: j.code.toLowerCase(), name: '나' });
  const info = b.last('lobby').room;
  assert.deepEqual(info.players.map((p) => p.name), ['가<b>', '나'], '제어 문자를 걷는다 (HTML 은 화면이 이스케이프)');
  assert.equal(info.host, 'h0');
  assert.equal(info.count, 6);
  assert.equal(a.last('lobby').room.players.length, 2, '방장도 새 사람을 본다');
  assert.ok(!JSON.stringify(a.last('lobby')).includes(b.last('joined').token), '남의 토큰은 안 나간다');
});

test('들어가기 거절: 없는 방, 찬 방, 시작한 방, 이미 방에 있음', () => {
  const { rooms } = setup();
  const a = conn();
  rooms.handle(a, { t: 'join', code: 'ZZZZZ', name: 'x' });
  assert.match(a.last('error').msg, /없는 방/);
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  const code = a.last('joined').code;
  rooms.handle(a, { t: 'create', name: 'a' });
  assert.match(a.last('error').msg, /이미 방에/);
  const cs = [conn(), conn(), conn()];
  for (const c of cs) rooms.handle(c, { t: 'join', code, name: 'c' });
  const extra = conn();
  rooms.handle(extra, { t: 'join', code, name: 'e' });
  assert.match(extra.last('error').msg, /찼습니다/);
  rooms.handle(a, { t: 'start' });
  const late = conn();
  rooms.handle(late, { t: 'join', code, name: 'l' });
  assert.match(late.last('error').msg, /시작한 방/);
});

test('방장만 설정을 바꾸고 시작한다. 빈 자리는 봇', () => {
  const { rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  rooms.handle(b, { t: 'join', code: a.last('joined').code, name: 'b' });
  rooms.handle(b, { t: 'settings', count: 8 });
  assert.match(b.last('error').msg, /방장만/);
  rooms.handle(b, { t: 'start' });
  assert.match(b.last('error').msg, /방장만/);
  rooms.handle(a, { t: 'settings', count: 6, rounds: 2, strip: false });
  assert.deepEqual([a.last('lobby').room.count, a.last('lobby').room.rounds, a.last('lobby').room.strip], [6, 2, false]);
  rooms.handle(a, { t: 'settings', count: 99 });
  assert.equal(a.last('lobby').room.count, 6, '범위 밖은 무시');
  rooms.handle(a, { t: 'start' });
  const v = a.last('state').view;
  assert.equal(v.seats.length, 6);
  assert.equal(v.seats.filter((s) => s.bot).length, 4);
  assert.equal(v.deckSize, 80);
});

test('사람마다 자기 view 만 받는다. 남의 차례에 두면 거절', () => {
  const { rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  rooms.handle(b, { t: 'join', code: a.last('joined').code, name: 'b' });
  rooms.handle(a, { t: 'start' });
  const va = a.last('state').view; const vb = b.last('state').view;
  assert.equal(va.me, 'h0'); assert.equal(vb.me, 'h1');
  const ida = new Set(va.hand.map((c) => c.id));
  assert.ok(vb.hand.every((c) => !ida.has(c.id)));
  assert.ok(!JSON.stringify(b.got).includes(`"hand":${JSON.stringify(va.hand)}`));
  const notTurn = va.actor === 'h0' ? b : a;
  const v = notTurn.last('state').view;
  rooms.handle(notTurn, { t: 'act', a: 'play', ids: [v.hand[0].id] });
  assert.match(notTurn.last('error').msg, /차례/);
  rooms.handle(notTurn, { t: 'act', a: 'hack' });
  assert.match(notTurn.last('error').msg, /모르는 동작/);
});

test('봇끼리 + 사람 둘: 끝까지 간다 (가짜 시계)', () => {
  for (let s = 0; s < 20; s++) {
    const { k, rooms } = setup();
    const a = conn(); const b = conn();
    rooms.handle(a, { t: 'create', name: 'a', count: 4 + (s % 5), rounds: 2 });
    rooms.handle(b, { t: 'join', code: a.last('joined').code, name: 'b' });
    rooms.handle(a, { t: 'start' });
    let guard = 0;
    for (;;) {
      const v = a.last('state').view;
      if (v.phase === PHASE.GAME_END) break;
      if (v.phase === PHASE.ROUND_END) rooms.handle(b, { t: 'act', a: 'next' });
      else if (!humanMove(rooms, a) && !humanMove(rooms, b)) k.advance(100);
      assert.ok(guard++ < 5000, '끝나지 않는다');
    }
    assert.equal(b.last('state').view.phase, PHASE.GAME_END);
    assert.equal(a.got.filter((m) => m.t === 'error').length, 0);
    assert.equal(b.got.filter((m) => m.t === 'error').length, 0);
  }
});

test('끊긴 사람 차례는 기다렸다가 봇이 대신 둔다. 다시 붙으면 이어서 한다', () => {
  const { k, rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, rounds: 1 });
  const ja = a.last('joined');
  rooms.handle(b, { t: 'join', code: ja.code, name: 'b' });
  rooms.handle(a, { t: 'start' });
  // a 차례가 올 때까지 b 와 봇을 돌린다
  let guard = 0;
  while (a.last('state').view.actor !== 'h0') {
    if (!humanMove(rooms, b)) k.advance(100);
    assert.ok(guard++ < 500);
  }
  const logBefore = b.last('state').view.log.length;
  const actedByA = () => b.last('state').view.log.slice(logBefore).some((l) => l.startsWith('a:') || l.startsWith('a 패스'));
  rooms.drop(a);
  assert.equal(b.last('state').room.players.find((p) => p.id === 'h0').online, false);
  k.advance(4000);
  assert.equal(actedByA(), false, '5초 전에는 안 둔다');
  assert.equal(b.last('state').view.actor, 'h0');
  k.advance(1200);
  assert.equal(actedByA(), true, '5초 뒤 봇이 a 대신 뒀다');
  const handAfter = b.last('state').view.seats.find((s) => s.id === 'h0').count;
  // 다시 붙는다
  const a2 = conn();
  rooms.handle(a2, { t: 'resume', code: ja.code, token: ja.token });
  assert.equal(a2.last('joined').me, 'h0');
  assert.equal(a2.last('state').view.hand.length, handAfter, '대신 둔 뒤의 손패를 받는다');
  const bad = conn();
  rooms.handle(bad, { t: 'resume', code: ja.code, token: 'x'.repeat(32) });
  assert.equal(bad.last('gone').t, 'gone');
  rooms.handle(bad, { t: 'resume', code: ja.code, token: ja.token.slice(0, 31) });
  rooms.handle(bad, { t: 'resume', code: ja.code, token: '가'.repeat(32) });
  rooms.handle(bad, { t: 'resume', code: ja.code, token: { toString: 1 } });
  rooms.handle(bad, { t: 'resume', code: ja.code.toLowerCase(), token: ja.token.toUpperCase() });
  assert.equal(bad.got.filter((m) => m.t === 'gone').length, 5, '형식이 틀리면 예외 없이 gone');
});

test('같은 토큰으로 두 번 붙으면 앞 연결을 끊는다', () => {
  const { rooms } = setup();
  const a = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  const j = a.last('joined');
  rooms.handle(a, { t: 'start' });
  const a2 = conn();
  rooms.handle(a2, { t: 'resume', code: j.code, token: j.token });
  assert.equal(a.closed, true);
  assert.equal(a.room, null);
  assert.equal(a.last('replaced').t, 'replaced', '앞 연결에 알린다');
});

test('게임 중 나가면 봇이 맡고 그 토큰으로는 못 돌아온다', () => {
  const { k, rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, rounds: 1 });
  const ja = a.last('joined');
  rooms.handle(b, { t: 'join', code: ja.code, name: 'b' });
  rooms.handle(a, { t: 'start' });
  rooms.handle(a, { t: 'leave' });
  assert.equal(a.last('left').t, 'left');
  const back = conn();
  rooms.handle(back, { t: 'resume', code: ja.code, token: ja.token });
  assert.equal(back.last('gone').t, 'gone');
  let guard = 0;
  while (b.last('state').view.phase !== PHASE.GAME_END) {
    if (!humanMove(rooms, b)) k.advance(200);
    assert.ok(guard++ < 3000, 'a 자리가 멈추지 않는다');
  }
});

test('대기실: 나가기는 바로 빠지고, 끊김은 유예 뒤 빠진다. 방장이 넘어가고 다 나가면 방이 없어진다', () => {
  const { k, rooms } = setup();
  const a = conn(); const b = conn(); const c = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 5 });
  const ja = a.last('joined');
  rooms.handle(b, { t: 'join', code: ja.code, name: 'b' });
  rooms.handle(c, { t: 'join', code: ja.code, name: 'c' });
  rooms.handle(c, { t: 'leave' });
  assert.equal(b.last('lobby').room.players.length, 2, '나가기는 바로 빠진다');
  rooms.drop(a);
  assert.equal(b.last('lobby').room.players.length, 2, '끊김은 자리를 지킨다');
  assert.equal(b.last('lobby').room.players.find((p) => p.id === 'h0').online, false);
  k.advance(2000);
  const a2 = conn();
  rooms.handle(a2, { t: 'resume', code: ja.code, token: ja.token });
  assert.equal(a2.last('lobby').room.host, 'h0', '유예 안에 돌아오면 방장 그대로');
  rooms.drop(a2);
  k.advance(3100);
  assert.equal(b.last('lobby').room.players.length, 1, '유예가 지나면 빠진다');
  assert.equal(b.last('lobby').room.host, 'h1', '방장이 넘어간다');
  rooms.handle(b, { t: 'leave' });
  assert.equal(rooms.rooms.has(ja.code), false);
});

test('대기실에서 끊긴 채인 사람은 시작할 때 빠지고 봇이 채운다', () => {
  const { rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  rooms.handle(b, { t: 'join', code: a.last('joined').code, name: 'b' });
  rooms.drop(b);
  rooms.handle(a, { t: 'start' });
  const v = a.last('state').view;
  assert.equal(v.seats.filter((s) => s.bot).length, 3);
});

test('방 수 상한, 오래 빈 방 치우기, 이름 정리', () => {
  const { k, rooms } = setup({ maxRooms: 2, idleMs: 1000 });
  const cs = [conn(), conn(), conn()];
  rooms.handle(cs[0], { t: 'create', name: 'a' });
  rooms.handle(cs[1], { t: 'create', name: 'b' });
  rooms.handle(cs[2], { t: 'create', name: 'c' });
  assert.match(cs[2].last('error').msg, /더 만들 수 없/);
  rooms.handle(cs[0], { t: 'start' });
  rooms.drop(cs[0]);
  k.advance(2000);
  rooms.sweep();
  assert.equal(rooms.rooms.size, 1, '아무도 없는 방만 치운다');
  assert.equal(cleanName(''), '선원');
  assert.equal(cleanName('x'.repeat(30)).length, 12);
  assert.equal(cleanName(null), '선원');
});

test('모르는 요청, 방 밖의 동작', () => {
  const { rooms } = setup();
  const a = conn();
  rooms.handle(a, { t: 'what' });
  assert.match(a.last('error').msg, /모르는 요청/);
  rooms.handle(a, { t: 'act', a: 'pass' });
  assert.match(a.last('error').msg, /방에 들어가 있지/);
});

// ---------------------------------------------------------------- 프레임

test('WebSocket 프레임: 마스킹 안 된 것, 큰 것, 나눠 보낸 것은 거절. 덜 온 것은 기다림', () => {
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = (payload, first = 0x81) => {
    const b = Buffer.from(payload);
    return Buffer.concat([Buffer.from([first, 0x80 | b.length]), mask, Buffer.from(b.map((x, i) => x ^ mask[i & 3]))]);
  };
  const f = decodeFrame(masked('{"t":"x"}'));
  assert.equal(f.data.toString(), '{"t":"x"}');
  assert.equal(decodeFrame(masked('abc').subarray(0, 5)), null);
  assert.equal(decodeFrame(encodeFrame('abc')).error, 'unmasked');
  assert.equal(decodeFrame(masked('abc', 0x01)).error, 'fragmented');
  const big = Buffer.alloc(14); big[0] = 0x81; big[1] = 0x80 | 127; big.writeBigUInt64BE(BigInt(MAX_FRAME + 1), 2);
  assert.equal(decodeFrame(big).error, 'too big');
  assert.equal(encodeFrame('x'.repeat(300))[1], 126);
});

test('Origin: 같은 주소와 허용한 주소만', () => {
  const ok = originChecker(['https://leekh8.github.io']);
  const req = { headers: { host: 'ciurma.onrender.com' } };
  assert.equal(ok('https://ciurma.onrender.com', req), true);
  assert.equal(ok('https://leekh8.github.io', req), true);
  assert.equal(ok('https://evil.example', req), false);
  assert.equal(ok(undefined, req), false);
});

// ---------------------------------------------------------------- 실제 서버 왕복

async function serve(o) {
  const server = startServer({ port: 0, host: '127.0.0.1', rooms: new Rooms({ botDelay: 5, awayMs: 200, ...o }) });
  await new Promise((r) => server.once('listening', r));
  return { server, base: `127.0.0.1:${server.address().port}` };
}

function client(base) {
  const ws = new WebSocket(`ws://${base}/ws`, { headers: { Origin: `http://${base}` } });
  const got = [];
  const waiters = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    got.push(m);
    for (const w of waiters.splice(0)) w();
  };
  const opened = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const next = (pred, ms = 5000) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const check = () => {
      const m = [...got].reverse().find(pred);
      if (m) return resolve(m);
      if (Date.now() - t0 > ms) return reject(new Error('기다림 초과'));
      waiters.push(check);
      setTimeout(check, 50);
    };
    check();
  });
  return { ws, got, opened, next, send: (m) => ws.send(JSON.stringify(m)) };
}

test('실제 서버: 화면, healthz, 다른 Origin 거절', async () => {
  const { server, base } = await serve();
  try {
    assert.equal((await fetch(`http://${base}/healthz`)).status, 200);
    assert.equal((await fetch(`http://${base}/web/`)).status, 200);
    const status = await new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: server.address().port, path: '/ws',
        headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
                   'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: 'https://evil.example' } });
      req.on('upgrade', () => resolve(101));
      req.on('response', (res) => resolve(res.statusCode));
      req.on('error', () => resolve(-1));
      req.end();
    });
    assert.equal(status, 403);
  } finally {
    server.close();
  }
});

test('실제 서버: 두 사람이 소켓으로 붙어 한 판을 끝까지 둔다', async () => {
  const { server, base } = await serve();
  const a = client(base); const b = client(base);
  try {
    await a.opened; await b.opened;
    a.send({ t: 'create', name: '가', count: 4, rounds: 1 });
    const j = await a.next((m) => m.t === 'joined');
    b.send({ t: 'join', code: j.code, name: '나' });
    await a.next((m) => m.t === 'lobby' && m.room.players.length === 2);
    a.send({ t: 'start' });
    let guard = 0;
    for (;;) {
      const sa = await a.next((m) => m.t === 'state');
      if (sa.view.phase === PHASE.GAME_END) break;
      let acted = false;
      for (const c of [a, b]) {
        const st = [...c.got].reverse().find((m) => m.t === 'state');
        if (!st) continue;
        const v = st.view;
        if (v.actor !== v.me) continue;
        const before = c.got.length;
        if (v.phase === PHASE.REVOLT) c.send({ t: 'act', a: 'revolt', yes: false });
        else if (v.phase === PHASE.TAX) c.send({ t: 'act', a: 'give', ids: chooseGiveBack(v) });
        else { const p = choosePlay(v); c.send(p ? { t: 'act', a: 'play', ids: p } : { t: 'act', a: 'pass' }); }
        await c.next((m, i) => c.got.length > before);
        acted = true;
      }
      if (!acted) await new Promise((r) => setTimeout(r, 20));
      assert.ok(guard++ < 3000, '끝나지 않는다');
    }
    assert.equal(a.got.filter((m) => m.t === 'error').length, 0);
    assert.equal(b.got.filter((m) => m.t === 'error').length, 0);
  } finally {
    a.ws.close(); b.ws.close();
    server.close();
  }
});

test('실제 서버: 1초에 너무 많이 보내면 끊는다', async () => {
  const { server, base } = await serve();
  const a = client(base);
  try {
    await a.opened;
    const closed = new Promise((r) => { a.ws.onclose = (e) => r(e.code); });
    for (let i = 0; i < 40; i++) a.send({ t: 'what' });
    assert.equal(await closed, 1008);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------- 화면 쪽 연결

function fakeSocket() {
  const s = { sent: [], readyState: 0 };
  s.send = (x) => s.sent.push(JSON.parse(x));
  s.close = () => {};
  s.open = () => { s.readyState = 1; s.onopen(); };
  s.recv = (m) => s.onmessage({ data: JSON.stringify(m) });
  return s;
}
function memStore() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('NetTable: 만들기는 옛 방을 버리고, 받은 토큰을 저장하고, 새로 열 때 resume', () => {
  const store = memStore();
  store.setItem('ciurma.room', JSON.stringify({ code: 'OLD11', token: 't'.repeat(32) }));
  let sock = fakeSocket();
  const t = new NetTable({ socket: () => sock, store });
  t.create({ name: 'a', count: 4, rounds: 1, strip: true });
  sock.open();
  assert.equal(sock.sent[0].t, 'create', '옛 방으로 가지 않는다');
  sock.recv({ t: 'joined', code: 'NEW22', token: 'k'.repeat(32), me: 'h0' });
  assert.equal(JSON.parse(store.getItem('ciurma.room')).code, 'NEW22');
  const t2 = new NetTable({ socket: () => (sock = fakeSocket()), store });
  t2.resume();
  sock.open();
  assert.deepEqual(sock.sent[0], { t: 'resume', code: 'NEW22', token: 'k'.repeat(32) });
  sock.recv({ t: 'gone' });
  assert.equal(store.getItem('ciurma.room'), null);
  assert.equal(t2.status, 'gone');
});

test('NetTable: 거절돼도 고른 카드는 남고, 손에서 빠진 카드는 지운다', () => {
  const sock = fakeSocket();
  const t = new NetTable({ socket: () => sock, store: memStore() });
  t.join({ code: 'ABCDE', name: 'b' });
  sock.open();
  const view = { me: 'h1', actor: 'h1', phase: PHASE.PLAY, top: null, hand: [{ id: 1, rank: 3 }, { id: 2, rank: 3 }] };
  sock.recv({ t: 'state', view, room: { code: 'ABCDE' } });
  t.toggle(1); t.toggle(2);
  t.play();
  assert.deepEqual(sock.sent.at(-1), { t: 'act', a: 'play', ids: [1, 2] });
  sock.recv({ t: 'error', msg: '차례가 아닙니다' });
  assert.equal(t.selected.size, 2);
  assert.equal(t.error, '차례가 아닙니다');
  sock.recv({ t: 'state', view: { ...view, hand: [{ id: 5, rank: 9 }] }, room: {} });
  assert.equal(t.selected.size, 0);
});

test('온라인 서버 주소: Pages 에서 열면 Render 로, 그 밖은 같은 주소', () => {
  assert.equal(wsUrl({ hostname: 'leekh8.github.io', host: 'leekh8.github.io', protocol: 'https:' }), REMOTE_WS);
  assert.equal(wsUrl({ hostname: 'ciurma.onrender.com', host: 'ciurma.onrender.com', protocol: 'https:' }), 'wss://ciurma.onrender.com/ws');
  assert.equal(wsUrl({ hostname: '127.0.0.1', host: '127.0.0.1:8123', protocol: 'http:' }), 'ws://127.0.0.1:8123/ws');
});

test('이상한 필드 형식으로 서버가 죽지 않는다', () => {
  const { rooms } = setup();
  const a = conn();
  const evil = { toString: 1, valueOf: 1 };
  rooms.handle(a, { t: 'create', name: evil, count: evil, rounds: '3', strip: 'no' });
  const j = a.last('joined');
  assert.equal(a.last('lobby').room.players[0].name, '선원');
  assert.equal(a.last('lobby').room.count, 5, '숫자가 아니면 기본값');
  const b = conn();
  rooms.handle(b, { t: 'join', code: evil, name: 'b' });
  assert.match(b.last('error').msg, /없는 방/);
  rooms.handle(a, { t: 'start' });
  for (const ids of [['1', '2'], [1.5], [-1], [evil], 'x', [], Array(30).fill(1)]) {
    rooms.handle(a, { t: 'act', a: 'play', ids });
    assert.match(a.last('error').msg, /카드를 고르세요/, JSON.stringify(ids));
  }
  rooms.handle(a, { t: 'act', a: 'revolt' });
  assert.ok(a.last('error'));
});

test('끊겼다 금방 돌아와 두면, 다음 봇은 botDelay 뒤에 둔다 (옛 예약에 안 막힘)', () => {
  const { k, rooms } = setup();
  const a = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, rounds: 1 });
  const j = a.last('joined');
  rooms.handle(a, { t: 'start' });
  let guard = 0;
  while (a.last('state').view.actor !== 'h0' || a.last('state').view.phase !== PHASE.PLAY) {
    if (!humanMove(rooms, a)) k.advance(100);
    assert.ok(guard++ < 500);
  }
  rooms.drop(a);
  k.advance(1000);
  const a2 = conn();
  rooms.handle(a2, { t: 'resume', code: j.code, token: j.token });
  const before = a2.last('state').view.log.length;
  humanMove(rooms, a2);
  const after = a2.got.length;
  k.advance(150);
  assert.ok(a2.got.length > after, 'botDelay(100) 안에 다음 봇이 움직였다');
  assert.ok(a2.last('state').view.log.length > before + 1);
});

test('게임 중 나간 자리는 봇처럼 바로 둔다. 사람이 다 나가면 방이 없어진다', () => {
  const { k, rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, rounds: 1 });
  const code = a.last('joined').code;
  rooms.handle(b, { t: 'join', code, name: 'b' });
  rooms.handle(a, { t: 'start' });
  rooms.handle(a, { t: 'leave' });
  let guard = 0;
  while (b.last('state').view.actor !== 'h0' && guard++ < 200) {
    if (!humanMove(rooms, b)) k.advance(100);
  }
  const n = b.got.length;
  k.advance(150);
  assert.ok(b.got.length > n, '나간 자리는 awayMs 를 안 기다린다');
  rooms.handle(b, { t: 'leave' });
  assert.equal(rooms.rooms.has(code), false);
  assert.equal(k.pending(), 0, '남은 타이머 없음');
});

test('라운드가 끝나고 아무도 안 누르면 roundEndMs 뒤 다음 라운드', () => {
  const { k, rooms } = setup();
  const a = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, rounds: 2 });
  rooms.handle(a, { t: 'start' });
  let guard = 0;
  while (a.last('state').view.phase !== PHASE.ROUND_END) {
    if (!humanMove(rooms, a)) k.advance(100);
    assert.ok(guard++ < 3000);
  }
  k.advance(9000);
  assert.equal(a.last('state').view.phase, PHASE.ROUND_END);
  k.advance(1100);
  assert.equal(a.last('state').view.round, 2);
});

test('WebSocket 프레임: 예약 비트, 모르는 opcode, 큰 제어 프레임은 거절', () => {
  const mk = (b0, len) => Buffer.concat([Buffer.from([b0, 0x80 | len]), Buffer.from([1, 2, 3, 4]), Buffer.alloc(len)]);
  assert.equal(decodeFrame(mk(0xC1, 1)).error, 'rsv');
  assert.equal(decodeFrame(mk(0x83, 1)).error, 'opcode');
  const ping = Buffer.concat([Buffer.from([0x89, 0x80 | 126, 0, 126]), Buffer.from([1, 2, 3, 4]), Buffer.alloc(126)]);
  assert.equal(decodeFrame(ping).error, 'control too big');
});

function rawUpgrade(port, extra = {}, body = null) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/ws',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
                 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...extra } });
    req.on('upgrade', (res, socket) => resolve({ status: 101, socket }));
    req.on('response', (res) => resolve({ status: res.statusCode }));
    req.on('error', () => resolve({ status: -1 }));
    if (body) req.write(body);
    req.end();
  });
}

test('실제 서버: Origin 없음과 다른 Origin 은 403, 연결 수 상한은 503', async () => {
  const server = startServer({ port: 0, host: '127.0.0.1', rooms: new Rooms(), maxConns: 1 });
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  try {
    assert.equal((await rawUpgrade(port)).status, 403, 'Origin 없음');
    assert.equal((await rawUpgrade(port, { Origin: 'https://evil.example' })).status, 403);
    const one = await rawUpgrade(port, { Origin: `http://127.0.0.1:${port}` });
    assert.equal(one.status, 101);
    assert.equal((await rawUpgrade(port, { Origin: `http://127.0.0.1:${port}` })).status, 503);
    one.socket.destroy();
  } finally {
    server.close();
  }
});

test('실제 서버: 닫힌 뒤 같은 덩어리에 온 메시지는 처리하지 않는다', async () => {
  const rooms = new Rooms();
  const server = startServer({ port: 0, host: '127.0.0.1', rooms });
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  try {
    const { socket } = await rawUpgrade(port, { Origin: `http://127.0.0.1:${port}` });
    const frame = (obj) => {
      const b = Buffer.from(JSON.stringify(obj));
      const m = Buffer.from([9, 8, 7, 6]);
      return Buffer.concat([Buffer.from([0x81, 0x80 | b.length]), m, Buffer.from(b.map((x, i) => x ^ m[i & 3]))]);
    };
    // 21번째에서 끊기고, 그 뒤 create 는 무시돼야 한다
    const chunk = Buffer.concat([...Array(21).fill(frame({ t: 'what' })), frame({ t: 'create', name: 'x' })]);
    socket.write(chunk);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(rooms.rooms.size, 0);
    socket.destroy();
  } finally {
    server.close();
  }
});

test('NetTable: 다른 창이 자리를 가져가면(4001) 다시 붙지 않는다. 나가면 재시도 취소', async () => {
  let made = 0;
  let sock;
  const t = new NetTable({ socket: () => { made++; sock = fakeSocket(); return sock; }, store: memStore() });
  t.create({ name: 'a', count: 4, rounds: 1 });
  sock.open();
  sock.onclose({ code: 4001 });   // replaced 메시지가 못 왔어도
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(made, 1);
  assert.equal(t.status, 'replaced');

  const u = new NetTable({ socket: () => { made++; sock = fakeSocket(); return sock; }, store: memStore() });
  made = 0;
  u.create({ name: 'a', count: 4, rounds: 1 });
  sock.open();
  sock.onclose({ code: 1006 });
  assert.equal(u.status, 'closed');
  u.leave();
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(made, 1, '나간 뒤에는 다시 붙지 않는다');
});

test('NetTable: 끊긴 동안 누른 동작은 쌓지 않고, 라운드가 바뀌면 고른 것을 비운다', () => {
  const sock = fakeSocket();
  const t = new NetTable({ socket: () => sock, store: memStore() });
  t.join({ code: 'ABCDE', name: 'b' });
  sock.open();
  const view = { me: 'h1', actor: 'h1', round: 1, phase: PHASE.PLAY, top: null, hand: [{ id: 1, rank: 3 }, { id: 2, rank: 3 }] };
  sock.recv({ t: 'state', view, room: {} });
  t.toggle(1);
  sock.readyState = 3;
  const n = sock.sent.length;
  t.play();
  assert.equal(sock.sent.length, n, '보내지 않았다');
  assert.match(t.error, /끊겨/);
  sock.readyState = 1;
  sock.recv({ t: 'state', view: { ...view, round: 2 }, room: {} });
  assert.equal(t.selected.size, 0, '같은 id 가 있어도 라운드가 바뀌면 비운다');
});

test('WebSocket: 한 덩어리에 온 메시지 중 닫힌 뒤의 것은 처리하지 않는다. upgrade 와 같이 온 첫 프레임도 읽는다', () => {
  const sock = Object.assign(new EventEmitter(), {
    out: [], writableLength: 0,
    write(b) { this.out.push(b); return true; }, end() {}, destroy() {}, setNoDelay() {},
  });
  const frame = (obj) => {
    const b = Buffer.from(JSON.stringify(obj));
    const m = Buffer.from([9, 8, 7, 6]);
    return Buffer.concat([Buffer.from([0x81, 0x80 | b.length]), m, Buffer.from(b.map((x, i) => x ^ m[i & 3]))]);
  };
  const seen = [];
  const req = { headers: { 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } };
  upgrade(req, sock, frame({ t: 'first' }), {
    pingMs: 60000,
    onMessage(c, m) { seen.push(m.t); if (m.t === 'stop') c.close(1008); },
  });
  assert.deepEqual(seen, ['first'], 'upgrade 와 같이 온 첫 프레임');
  sock.emit('data', Buffer.concat([frame({ t: 'stop' }), frame({ t: 'after' })]));
  assert.deepEqual(seen, ['first', 'stop'], '닫은 뒤의 after 는 안 읽는다');
});

test('봇 수준: 서버는 목록에 있는 값만 받는다. 빈 자리 봇에 붙고, 끊긴 사람 대신 두는 봇은 보통', () => {
  const { rooms, k } = setup();
  const a = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4, level: 'hard' });
  assert.equal(a.last('lobby').room.level, 'hard');
  assert.equal(a.last('lobby').room.gid, null, '시작 전에는 게임 이름이 없다');
  for (const bad of ['HARD', 'hard ', '<b>', { toString: 1 }, ['easy'], 7, '__proto__']) {
    rooms.handle(a, { t: 'settings', level: bad });
    assert.equal(a.last('lobby').room.level, 'hard', JSON.stringify(bad));
  }
  rooms.handle(a, { t: 'settings', level: 'easy' });
  assert.equal(a.last('lobby').room.level, 'easy');
  const b = conn();
  rooms.handle(b, { t: 'create', name: 'b', level: { evil: 1 } });
  assert.equal(b.last('lobby').room.level, 'normal', '이상한 값이면 보통');

  rooms.handle(a, { t: 'start' });
  const room = [...rooms.rooms.values()].find((r) => r.code === a.last('joined').code);
  const levels = [...room.game.players.values()].map((p) => [p.id, p.level]);
  assert.deepEqual(levels.filter(([id]) => id.startsWith('b')).map(([, l]) => l), ['easy', 'easy', 'easy']);
  assert.equal(room.game.players.get('h0').level, null);
  assert.match(a.last('state').room.gid, /^[0-9a-f]{16}$/);

  // 끊긴 사람 차례에 대신 두는 판단은 보통, 빈 자리 봇은 방 수준
  assert.equal(botLevel(room, 'h0'), 'normal');
  assert.equal(botLevel(room, 'b0'), 'easy');
  // 그 판단으로 끝까지 간다
  rooms.drop(a);
  k.advance(10 * 60 * 1000);
  assert.ok([PHASE.ROUND_END, PHASE.GAME_END].includes(room.game.phase));
});

test('서버 움직임 횟수(step): state 에 실리고, 지난 횟수로 보낸 동작은 거절, 없으면 받는다', () => {
  const { k, rooms } = setup();
  const a = conn(); const b = conn();
  rooms.handle(a, { t: 'create', name: 'a', count: 4 });
  rooms.handle(b, { t: 'join', code: a.last('joined').code, name: 'b' });
  rooms.handle(a, { t: 'start' });
  const room = [...rooms.rooms.values()][0];
  assert.equal(a.last('state').step, 0);
  const mine = () => [a, b].find((x) => { const v = x.last('state').view; return v.actor === v.me; });
  // 사람 차례가 올 때까지 봇을 돌린다. 봇이 둘 때마다 1씩 는다
  for (let i = 0; i < 50 && !mine(); i++) k.advance(100);
  const c = mine();
  assert.ok(c, '사람 차례가 온다');
  const st = c.last('state');
  assert.equal(st.step, room.step);
  const log = room.game.log.length;
  humanMove(rooms, c, { step: st.step - 1 });
  assert.equal(c.last('error').msg, '이미 지난 차례입니다');
  assert.equal(room.step, st.step, '지난 요청은 게임을 안 움직인다');
  assert.equal(room.game.log.length, log);
  humanMove(rooms, c, { step: st.step });
  assert.equal(room.step, st.step + 1);
  assert.equal(c.last('state').step, st.step + 1);
  // 늦게 온 같은 요청을 다시 보내도 다음 차례로 처리되지 않는다
  const n = room.game.log.length;
  rooms.handle(c, { t: 'act', a: 'pass', step: st.step });
  assert.equal(c.last('error').msg, '이미 지난 차례입니다');
  assert.equal(room.game.log.length, n);
});

test('NetTable: 답을 기다리는 동안은 다시 안 보내고 자동 패스도 안 건다. 같은 step 의 state 로는 안 풀린다', () => {
  const sock = fakeSocket();
  const t = new NetTable({ socket: () => sock, store: memStore() });
  t.join({ code: 'ABCDE', name: 'b' });
  sock.open();
  const view = { me: 'h1', actor: 'h1', round: 1, phase: PHASE.PLAY, log: ['x'],
                 top: { rank: 1, count: 1, by: 'h0', cards: [] }, hand: [{ id: 1, rank: 3 }] };
  sock.recv({ t: 'state', view, room: {}, step: 7 });
  assert.notEqual(autoPassKey(t.view(), t), null, '덮을 패가 없으면 자동 패스 대상');
  const n = sock.sent.length;
  t.pass();
  assert.deepEqual(sock.sent.at(-1), { t: 'act', a: 'pass', step: 7 });
  // 서버가 늦는다: 손 패스와 자동 패스가 다시 눌러도 안 간다 (12-08 codex 재현: 900ms 마다 다시 갔다)
  t.pass(); t.pass();
  assert.equal(sock.sent.length, n + 1);
  assert.equal(autoPassKey(t.view(), t), null, '기다리는 동안 자동 패스를 다시 걸지 않는다');
  // 다른 사람이 끊겨 같은 step 으로 다시 온 state 는 답이 아니다
  sock.recv({ t: 'state', view, room: {}, step: 7 });
  assert.equal(t.inFlight, true);
  t.pass();
  assert.equal(sock.sent.length, n + 1);
  // 답이 오면 풀린다
  sock.recv({ t: 'state', view: { ...view, actor: 'h2' }, room: {}, step: 8 });
  assert.equal(t.inFlight, false);
  // 거절도 답이다
  sock.recv({ t: 'state', view, room: {}, step: 9 });
  t.pass();
  assert.equal(t.inFlight, true);
  sock.recv({ t: 'error', msg: '이미 지난 차례입니다' });
  assert.equal(t.inFlight, false);
  // 끊기면 답이 안 오니 푼다
  t.pass();
  assert.equal(t.inFlight, true);
  sock.onclose({ code: 1006 });
  assert.equal(t.inFlight, false);
  t.leave();
});
