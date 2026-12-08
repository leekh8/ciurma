// 온라인 방. 서버가 게임을 들고(서버 권위) 사람마다 view(id) 만 보낸다.
// 연결(conn)은 { send(obj), close() } 만 있으면 된다 - 검사는 가짜 연결을 쓴다.

import crypto from 'node:crypto';
import { Game, PHASE, RuleError, MIN_PLAYERS, MAX_PLAYERS, BOT_LEVELS } from '../src/game.js';
import { actFor } from '../src/bot.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0, O, 1, I 뺌
export const CODE_LEN = 5;
const CODE_RE = new RegExp(`^[${CODE_CHARS}]{${CODE_LEN}}$`);
const TOKEN_RE = /^[0-9a-f]{32}$/;
const BOT_NAMES = ['바다표범', '갈매기', '고래', '문어', '해마', '가오리', '펠리컨'];

// 🛑 받는 값은 전부 형식부터 본다. `String(obj)` 은 `{"toString":1}` 같은 JSON 에서
//    예외를 던져 서버가 죽었다 (12-06 codex 지적). 문자열이 아니면 기본값으로.
const str = (v) => (typeof v === 'string' ? v : '');

export function cleanName(s) {
  // 제어 문자와 앞뒤 빈칸을 걷고 12자까지. 화면은 따로 이스케이프한다
  const t = str(s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12);
  return t || '선원';
}

export function cleanCode(s) {
  const c = str(s).trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

/** 빈 자리 봇 수준. 목록에 있는 글자만, 아니면 null (바꾸지 않음) */
export function cleanLevelInput(v) {
  return typeof v === 'string' && BOT_LEVELS.includes(v) ? v : null;
}

/** 대신 두는 판단의 수준. 빈 자리 봇은 방에서 고른 수준, 끊기거나 나간 사람 대신 둘 때는 보통 */
export function botLevel(room, id) {
  if (room.players.some((p) => p.id === id)) return 'normal';
  return room.game?.players.get(id)?.level || 'normal';
}

function clampInt(v, lo, hi, dflt) {
  return Number.isInteger(v) && v >= lo && v <= hi ? v : dflt;
}

/** 카드 id 목록. 정수만, 20개까지. 아니면 null */
export function cleanIds(v) {
  if (!Array.isArray(v) || v.length === 0 || v.length > 20) return null;
  return v.every((x) => Number.isInteger(x) && x >= 0 && x < 1000) ? v.slice() : null;
}

export class Rooms {
  /**
   * @param {object} o
   *   schedule(fn, ms) -> handle, cancel(handle)  타이머. 기본 setTimeout, clearTimeout
   *   now()             시각. 기본 Date.now
   *   botDelay          봇이 두기 전 기다림 (ms)
   *   awayMs            접속이 끊긴 사람 차례를 봇이 대신 두기까지 (ms)
   *   lobbyGraceMs      대기실에서 끊긴 사람 자리를 지켜 주는 시간 (ms)
   *   roundEndMs        라운드가 끝나고 아무도 「다음」을 안 누르면 넘어가기까지 (ms)
   *   maxRooms          방 수 상한
   */
  constructor({ schedule = (fn, ms) => setTimeout(fn, ms), cancel = (h) => clearTimeout(h),
                now = Date.now, rng = Math.random, botDelay = 800, awayMs = 20000,
                lobbyGraceMs = 30000, roundEndMs = 30000, maxRooms = 300,
                idleMs = 30 * 60 * 1000 } = {}) {
    this.rooms = new Map();
    Object.assign(this, { schedule, cancel, now, rng, botDelay, awayMs, lobbyGraceMs, roundEndMs, maxRooms, idleMs });
  }

  // ------------------------------------------------------------ 받기

  handle(conn, msg) {
    try {
      switch (msg.t) {
        case 'create': return this.create(conn, msg);
        case 'join': return this.join(conn, msg);
        case 'resume': return this.resume(conn, msg);
        case 'settings': return this.settings(conn, msg);
        case 'start': return this.start(conn);
        case 'act': return this.act(conn, msg);
        case 'leave': return this.leave(conn);
        default: return this.fail(conn, '모르는 요청입니다');
      }
    } catch (e) {
      if (e instanceof RuleError) return this.fail(conn, e.message);
      throw e;
    }
  }

  /** 연결이 끊겼다. 자리는 지킨다 (대기실은 lobbyGraceMs 동안, 게임은 끝까지) */
  drop(conn) {
    const room = conn.room;
    conn.room = null;
    if (!room || !this.rooms.has(room.code)) return;
    const p = room.players.find((x) => x.conn === conn);
    if (!p) return;
    p.conn = null;
    p.offAt = this.now();
    room.touched = this.now();
    if (!room.game) {
      this.lobby(room);
      this.later(room, 'lobby', () => this.pruneLobby(room), this.lobbyGraceMs);
      return;
    }
    this.broadcast(room);
    this.drive(room);
  }

  // ------------------------------------------------------------ 방

  create(conn, msg) {
    if (conn.room) return this.fail(conn, '이미 방에 있습니다');
    this.sweep();
    if (this.rooms.size >= this.maxRooms) return this.fail(conn, '지금은 방을 더 만들 수 없습니다');
    let code;
    do {
      code = Array.from({ length: CODE_LEN }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = {
      code,
      players: [],
      host: null,
      count: clampInt(msg.count, MIN_PLAYERS, MAX_PLAYERS, 5),
      rounds: clampInt(msg.rounds, 1, 9, 5),
      strip: msg.strip !== false,
      level: cleanLevelInput(msg.level) || 'normal', // 빈 자리 봇. 끊긴 사람 대신 두는 봇은 늘 보통
      game: null,
      gid: null,
      timers: {},   // 이름별 타이머 하나씩: drive, lobby, round
      gen: 0,
      step: 0,     // 게임이 움직인 횟수. 화면이 동작에 실어 보내 지난 화면에서 보낸 것을 거른다
      touched: this.now(),
    };
    this.rooms.set(code, room);
    const p = this.addPlayer(room, conn, msg.name);
    room.host = p.id;
    this.welcome(room, p);
    this.lobby(room);
  }

  join(conn, msg) {
    if (conn.room) return this.fail(conn, '이미 방에 있습니다');
    const code = cleanCode(msg.code);
    const room = code && this.rooms.get(code);
    if (!room) return this.fail(conn, '없는 방입니다. 코드를 확인하세요');
    if (room.game) return this.fail(conn, '이미 시작한 방입니다');
    if (room.players.length >= room.count) return this.fail(conn, '방이 찼습니다');
    const p = this.addPlayer(room, conn, msg.name);
    this.welcome(room, p);
    this.lobby(room);
  }

  resume(conn, msg) {
    if (conn.room) return this.fail(conn, '이미 방에 있습니다');
    const code = cleanCode(msg.code);
    const room = code && this.rooms.get(code);
    const tok = str(msg.token);
    // 🛑 형식부터 본다. 길이 32 인 한글 문자열은 바이트가 더 길어 비교 함수가 예외를 던졌다
    const p = room && TOKEN_RE.test(tok)
      ? room.players.find((x) => !x.left && crypto.timingSafeEqual(Buffer.from(x.token), Buffer.from(tok)))
      : null;
    if (!p) return conn.send({ t: 'gone' });
    if (p.conn && p.conn !== conn) {
      const old = p.conn;
      old.room = null;
      old.send({ t: 'replaced' });
      old.close(4001);
    }
    p.conn = conn;
    p.offAt = null;
    conn.room = room;
    conn.pid = p.id;
    room.touched = this.now();
    this.welcome(room, p);
    if (room.game) { this.broadcast(room); this.drive(room); }
    else this.lobby(room);
  }

  settings(conn, msg) {
    const room = this.mine(conn);
    if (!room) return;
    if (conn.pid !== room.host) return this.fail(conn, '방장만 바꿀 수 있습니다');
    if (room.game) return this.fail(conn, '시작한 뒤에는 바꿀 수 없습니다');
    room.count = Math.max(room.players.length, clampInt(msg.count, MIN_PLAYERS, MAX_PLAYERS, room.count));
    room.rounds = clampInt(msg.rounds, 1, 9, room.rounds);
    if (typeof msg.strip === 'boolean') room.strip = msg.strip;
    room.level = cleanLevelInput(msg.level) || room.level;
    this.lobby(room);
  }

  start(conn) {
    const room = this.mine(conn);
    if (!room) return;
    if (conn.pid !== room.host) return this.fail(conn, '방장만 시작할 수 있습니다');
    if (room.game) return this.fail(conn, '이미 시작했습니다');
    this.stop(room, 'lobby');
    // 대기실에서 끊긴 채인 사람은 빼고 시작한다
    room.players = room.players.filter((p) => p.conn);
    const people = room.players.map((p) => ({ id: p.id, name: p.name }));
    for (let i = 0; people.length < room.count; i++) people.push({ id: `b${i}`, name: BOT_NAMES[i], bot: true, level: room.level });
    // 전적에서 같은 게임을 두 번 세지 않게 붙이는 이름 (다시 붙어도 같은 값)
    room.gid = crypto.randomBytes(8).toString('hex');
    room.game = new Game({ players: people, rounds: room.rounds, rng: this.rng, strip: room.strip });
    room.touched = this.now();
    this.broadcast(room);
    this.drive(room);
  }

  act(conn, msg) {
    const room = this.mine(conn);
    if (!room) return;
    const g = room.game;
    if (!g) return this.fail(conn, '아직 시작하지 않았습니다');
    // 🛑 늦게 온 요청이 같은 자리의 다음 차례 동작으로 처리되지 않게, 화면이 본 횟수와 다르면 거절한다.
    //    step 이 없는 옛 화면(기기에 저장된 판)은 그대로 받는다
    if (msg.step !== undefined && msg.step !== room.step) return this.fail(conn, '이미 지난 차례입니다');
    const id = conn.pid;
    switch (msg.a) {
      case 'play': case 'give': {
        const ids = cleanIds(msg.ids);
        if (!ids) return this.fail(conn, '카드를 고르세요');
        if (msg.a === 'play') g.play(id, ids); else g.giveBack(id, ids);
        break;
      }
      case 'pass': g.pass(id); break;
      case 'revolt':
        if (typeof msg.yes !== 'boolean') return this.fail(conn, '반란 여부가 없습니다');
        g.declare(id, msg.yes);
        break;
      case 'next': g.nextRound(); break; // 사람이면 누구나 (방장이 나가도 멈추지 않게)
      default: return this.fail(conn, '모르는 동작입니다');
    }
    room.step += 1;
    room.touched = this.now();
    this.broadcast(room);
    this.drive(room);
  }

  leave(conn) {
    const room = conn.room;
    if (!room || !this.rooms.has(room.code)) { conn.send({ t: 'left' }); return; }
    const p = room.players.find((x) => x.conn === conn);
    conn.room = null;
    conn.pid = null;
    conn.send({ t: 'left' });
    if (!p) return;
    p.conn = null;
    p.offAt = this.now();
    if (!room.game) {
      // 대기실: 바로 뺀다
      room.players = room.players.filter((x) => x !== p);
      this.afterLobbyChange(room);
      return;
    }
    // 게임 중: 자리는 봇이 맡고, 그 토큰으로는 못 돌아온다
    p.left = true;
    if (room.players.every((x) => x.left)) return this.close(room);
    this.broadcast(room);
    this.drive(room);
  }

  // ------------------------------------------------------------ 진행

  /**
   * 다음 할 일을 예약한다. 부를 때마다 앞 예약을 취소하고 다시 계산한다.
   * 🛑 전에는 예약이 살아 있으면 새로 안 잡아서, 끊겼다 돌아온 사람이 둔 뒤의 봇 차례가
   *    옛 예약 시각(최대 awayMs)까지 밀렸다 (12-06 codex 지적).
   */
  drive(room) {
    this.stop(room, 'drive');
    this.stop(room, 'round');
    const g = room.game;
    if (!g) return;
    if (g.phase === PHASE.ROUND_END) {
      // 아무도 「다음 라운드」를 안 누르면 넘어간다
      return this.later(room, 'round', () => {
        if (g.phase !== PHASE.ROUND_END) return;
        g.nextRound();
        room.step += 1;
        this.broadcast(room);
        this.drive(room);
      }, this.roundEndMs);
    }
    const id = g.actor();
    if (id == null) return;
    const human = room.players.find((x) => x.id === id);
    let wait;
    if (!human) wait = this.botDelay;                       // 봇
    else if (human.left) wait = this.botDelay;              // 나간 사람: 봇처럼
    else if (!human.conn) wait = Math.max(this.botDelay, this.awayMs - (this.now() - human.offAt));
    else return;                                            // 붙어 있는 사람 차례: 기다린다
    this.later(room, 'drive', () => {
      if (g.actor() !== id) return this.drive(room);
      const h = room.players.find((x) => x.id === id);
      if (h && h.conn && !h.left) return;                   // 그새 돌아왔다
      actFor(g, id, botLevel(room, id));
      room.step += 1;
      room.touched = this.now();
      this.broadcast(room);
      this.drive(room);
    }, wait);
  }

  later(room, name, fn, ms) {
    this.stop(room, name);
    const gen = ++room.gen;
    room.timers[name] = { gen, h: this.schedule(() => {
      const t = room.timers[name];
      if (!t || t.gen !== gen || !this.rooms.has(room.code)) return;
      delete room.timers[name];
      fn();
    }, ms) };
  }

  stop(room, name) {
    const t = room.timers[name];
    if (t) { this.cancel(t.h); delete room.timers[name]; }
  }

  close(room) {
    for (const name of Object.keys(room.timers)) this.stop(room, name);
    this.rooms.delete(room.code);
  }

  /** 대기실: 유예가 지나도 안 돌아온 사람을 뺀다 */
  pruneLobby(room) {
    if (room.game) return;
    const t = this.now();
    room.players = room.players.filter((p) => p.conn || t - p.offAt < this.lobbyGraceMs);
    this.afterLobbyChange(room);
    if (room.players.some((p) => !p.conn) && this.rooms.has(room.code)) {
      this.later(room, 'lobby', () => this.pruneLobby(room), this.lobbyGraceMs);
    }
  }

  afterLobbyChange(room) {
    if (room.players.length === 0) return this.close(room);
    if (!room.players.some((p) => p.id === room.host)) room.host = (room.players.find((p) => p.conn) || room.players[0]).id;
    this.lobby(room);
  }

  // ------------------------------------------------------------ 보내기

  broadcast(room) {
    const g = room.game;
    for (const p of room.players) {
      if (!p.conn) continue;
      p.conn.send({ t: 'state', view: g.view(p.id), room: this.roomInfo(room), step: room.step });
    }
  }

  lobby(room) {
    const info = this.roomInfo(room);
    for (const p of room.players) p.conn?.send({ t: 'lobby', room: info, me: p.id });
  }

  welcome(room, p) {
    p.conn.send({ t: 'joined', code: room.code, token: p.token, me: p.id });
  }

  roomInfo(room) {
    return {
      code: room.code,
      host: room.host,
      count: room.count,
      rounds: room.rounds,
      strip: room.strip,
      level: room.level,
      gid: room.gid,
      started: !!room.game,
      players: room.players.map((p) => ({ id: p.id, name: p.name, online: !!p.conn, left: !!p.left })),
    };
  }

  fail(conn, msg) {
    conn.send({ t: 'error', msg });
  }

  // ------------------------------------------------------------ 안쪽

  addPlayer(room, conn, name) {
    const used = new Set(room.players.map((p) => p.id));
    let i = 0;
    while (used.has(`h${i}`)) i++;
    const p = { id: `h${i}`, name: cleanName(name), token: crypto.randomBytes(16).toString('hex'),
                conn, offAt: null, left: false };
    room.players.push(p);
    conn.room = room;
    conn.pid = p.id;
    return p;
  }

  mine(conn) {
    const room = conn.room;
    if (!room || !this.rooms.has(room.code)) {
      this.fail(conn, '방에 들어가 있지 않습니다');
      return null;
    }
    return room;
  }

  /** 오래 아무도 없는 방, 끝난 뒤 아무도 없는 방을 치운다 */
  sweep() {
    const t = this.now();
    for (const room of [...this.rooms.values()]) {
      const anyone = room.players.some((p) => p.conn);
      if (anyone) continue;
      if (t - room.touched > this.idleMs) this.close(room);
      else if (room.game && room.game.phase === PHASE.GAME_END) this.close(room);
    }
  }
}
