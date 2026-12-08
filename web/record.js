// 전적. 이 기기 localStorage 에만 둔다 (서버로 안 보낸다).
// 🛑 저장된 값은 믿지 않는다. 다른 탭, 옛 판, 손으로 고친 값이 들어 있을 수 있어
//    읽을 때 형식과 범위를 다 보고 틀린 게임은 버린다. 화면에 낼 때는 이스케이프한다.

import { seatTitle, BOT_LEVELS, LEVEL_NAME, MIN_PLAYERS, MAX_PLAYERS } from '../src/game.js';
import { esc } from './view.js';

export const RECORD_KEY = 'ciurma.record';
export const RECORD_VERSION = 1;
export const MAX_GAMES = 200;          // 넘으면 오래된 것부터 버린다
const MAX_BYTES = 256 * 1024;          // 이보다 긴 저장 값은 읽지 않는다
const ID_RE = /^[A-Za-z0-9:_-]{1,48}$/;
const MAX_ROUNDS = 99;

const isInt = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;

/** 게임 하나를 검사한다. 맞으면 새 객체(알려진 필드만), 틀리면 null */
export function cleanGame(g) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
  const { id, at, n, bots, level, online, place, score, rounds } = g;
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (!isInt(at, 0, 8.64e15)) return null;
  if (!isInt(n, MIN_PLAYERS, MAX_PLAYERS)) return null;
  if (!isInt(bots, 0, n - 1)) return null;
  if (!(level === null || BOT_LEVELS.includes(level))) return null;
  if (typeof online !== 'boolean') return null;
  if (!isInt(place, 1, n)) return null;
  if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > MAX_ROUNDS) return null;
  const rs = [];
  for (const r of rounds) {
    if (!r || typeof r !== 'object' || !isInt(r.place, 1, n)) return null;
    // 자리 이름과 점수는 순위에서 정해진다. 어긋나면 고친 값이다
    if (r.title !== seatTitle(r.place - 1, n) || r.score !== n - r.place) return null;
    rs.push({ place: r.place, title: r.title, score: r.score });
  }
  if (score !== rs.reduce((a, r) => a + r.score, 0)) return null;
  return { id, at, n, bots, level, online, place, score, rounds: rs };
}

/**
 * 저장된 전적. 무엇이 들어 있어도 예외 없이 { v, games } 를 돌려준다.
 * 더 새 판이 쓴 전적(v 가 이 판보다 큰 정수)이면 newer: true 를 붙이고 games 는 빈 목록이다.
 * 🛑 그때 저장하면 새 판의 전적을 이 판의 빈 목록으로 덮어쓴다 (12-08 codex 지적). saveGame 이 막는다
 */
export function loadRecord(store) {
  const empty = { v: RECORD_VERSION, games: [] };
  let raw;
  try { raw = store?.getItem(RECORD_KEY); } catch { return empty; }
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_BYTES) return empty;
  let data;
  try { data = JSON.parse(raw); } catch { return empty; }
  if (!data || typeof data !== 'object') return empty;
  if (Number.isSafeInteger(data.v) && data.v > RECORD_VERSION) return { ...empty, newer: true };
  if (data.v !== RECORD_VERSION || !Array.isArray(data.games)) return empty;
  const seen = new Set();
  const games = [];
  for (const g of data.games.slice(-MAX_GAMES)) {
    const c = cleanGame(g);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    games.push(c);
  }
  return { v: RECORD_VERSION, games };
}

/**
 * 게임 하나를 더한다. 같은 id 는 한 번만. 저장했으면 true.
 * 쓰기 바로 앞에서 다시 읽어 합치므로, 다른 탭이 먼저 저장한 게임도 남는다
 */
export function saveGame(store, game) {
  const g = cleanGame(game);
  if (!g || !store) return false;
  const rec = loadRecord(store);
  if (rec.newer) return false; // 더 새 판의 전적은 건드리지 않는다
  if (rec.games.some((x) => x.id === g.id)) return false;
  rec.games.push(g);
  rec.games = rec.games.slice(-MAX_GAMES);
  try {
    store.setItem(RECORD_KEY, JSON.stringify(rec));
    return true;
  } catch {
    return false; // 저장 공간이 없거나 막혀 있으면 기록만 못 한다
  }
}

export function clearRecord(store) {
  try { store?.removeItem(RECORD_KEY); } catch { /* */ }
}

/**
 * 끝난 게임의 view 로 전적 한 줄을 만든다. 온라인도 같은 view 를 받는다.
 * meta: { id, at, level, online }
 */
export function gameFromView(v, { id, at = Date.now(), level = null, online = false }) {
  if (!v || !Array.isArray(v.history) || !Array.isArray(v.seats) || !Array.isArray(v.ranking)) return null;
  const n = v.seats.length;
  const rounds = v.history.map((order) => {
    const i = order.indexOf(v.me);
    return { place: i + 1, title: seatTitle(i, n), score: n - 1 - i };
  });
  const mine = v.ranking.find((r) => r.id === v.me);
  if (!mine) return null;
  const place = 1 + v.ranking.filter((r) => r.score > mine.score).length; // 같은 점수는 같은 순위
  const bots = v.seats.filter((s) => s.bot).length;
  return cleanGame({ id, at, n, bots, level: bots > 0 ? level : null, online, place, score: mine.score, rounds });
}

/** 홈 화면 숫자 */
export function summarize(games, recent = 10) {
  const count = games.length;
  const wins = games.filter((g) => g.place === 1).length;
  const avgPlace = count ? games.reduce((a, g) => a + g.place, 0) / count : null;
  return { count, wins, avgPlace, recent: games.slice(-recent).reverse() };
}

function day(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function recordHtml(s) {
  if (s.count === 0) return '<p class="calm">아직 끝낸 게임이 없습니다. 정한 라운드를 다 하면 여기에 쌓입니다</p>';
  const head = `<p class="stat"><span><b>${s.count}</b>게임</span><span>1등 <b>${s.wins}</b>회</span>`
    + `<span>평균 순위 <b>${s.avgPlace.toFixed(2)}</b></span></p>`;
  const rows = s.recent.map((g) => {
    const who = g.bots ? `봇 ${g.bots} (${LEVEL_NAME[g.level] || '보통'})` : '사람만';
    const seats = g.rounds.map((r) => esc(r.title)).join(', ');
    return `<tr${g.place === 1 ? ' class="win"' : ''}><td>${day(g.at)}</td><td>${g.n}명${g.online ? ' 온라인' : ''}</td>`
      + `<td>${esc(who)}</td><td>${g.place}등</td><td>${g.score}점</td><td class="seats-col">${seats}</td></tr>`;
  }).join('');
  return head + `<div class="recent"><table><caption>최근 ${s.recent.length}게임</caption>`
    + '<thead><tr><th>날짜</th><th>인원</th><th>상대</th><th>순위</th><th>점수</th><th>라운드별 자리</th></tr></thead>'
    + `<tbody>${rows}</tbody></table></div>`;
}
