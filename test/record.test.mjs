import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRecord, saveGame, clearRecord, cleanGame, gameFromView, summarize, recordHtml,
  RECORD_KEY, MAX_GAMES } from '../web/record.js';
import { diffTable, flyIn, sweepAway, revoltBanner } from '../web/motion.js';
import { Game, PHASE } from '../src/game.js';
import { botStep } from '../src/bot.js';
import { seeded } from '../src/cards.js';

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

// 4명 3라운드: 1등, 3등, 4등 -> 3 + 1 + 0 = 4점
const good = (o = {}) => ({
  id: 'solo:abc', at: Date.UTC(2026, 11, 8), n: 4, bots: 3, level: 'hard', online: false, place: 2, score: 4,
  rounds: [{ place: 1, title: '함장', score: 3 }, { place: 3, title: '견습', score: 1 }, { place: 4, title: '막내', score: 0 }],
  ...o,
});

// ---------------------------------------------------------------- 전적

test('전적: 깨진 저장 값은 예외 없이 빈 전적', () => {
  const bad = [null, '', 'not json', '[]', '{}', '{"v":"2","games":[]}', '{"v":1.5,"games":[]}', '{"v":1,"games":{}}', 'null', '1',
    JSON.stringify({ v: 1, games: [good()] }).replace('"v":1', '"v":"1"'), 'x'.repeat(300 * 1024)];
  for (const raw of bad) {
    const s = memStore();
    if (raw !== null) s.setItem(RECORD_KEY, raw);
    assert.deepEqual(loadRecord(s), { v: 1, games: [] }, String(raw).slice(0, 30));
  }
  // getItem 이 예외를 던지는 저장소 (사생활 보호 모드), 저장소 없음
  assert.deepEqual(loadRecord({ getItem() { throw new Error('막힘'); } }).games, []);
  assert.deepEqual(loadRecord(null).games, []);
});

test('전적: 틀린 게임만 버리고 맞는 것은 남긴다. 같은 id 는 한 번', () => {
  const wrong = [
    good({ id: '<img src=x onerror=alert(1)>' }), good({ id: '' }), good({ id: 7 }),
    good({ n: 9 }), good({ n: 3 }), good({ bots: 4 }), good({ level: 'god' }), good({ level: undefined }),
    good({ online: 'yes' }), good({ place: 0 }), good({ place: 5 }), good({ at: -1 }), good({ at: 1.5 }),
    good({ score: 99 }), good({ rounds: [] }), good({ rounds: 'x' }),
    good({ rounds: [{ place: 1, title: '<b>함장</b>', score: 3 }] }),
    good({ rounds: [{ place: 1, title: '막내', score: 3 }] }),
    good({ rounds: [{ place: 2, title: '부함장', score: 3 }] }),
    good({ __proto__: { id: 'x' }, id: undefined }),
    null, 'game', [good()],
  ];
  const s = memStore();
  s.setItem(RECORD_KEY, JSON.stringify({ v: 1, games: [...wrong, good(), good(), good({ id: 'solo:def', level: null, bots: 0 })] }));
  const { games } = loadRecord(s);
  assert.deepEqual(games.map((g) => g.id), ['solo:abc', 'solo:def']);
  // 모르는 필드는 버린다
  const extra = cleanGame({ ...good(), html: '<script>', rounds: good().rounds.map((r) => ({ ...r, x: 1 })) });
  assert.deepEqual(Object.keys(extra).sort(), ['at', 'bots', 'id', 'level', 'n', 'online', 'place', 'rounds', 'score']);
  assert.deepEqual(Object.keys(extra.rounds[0]).sort(), ['place', 'score', 'title']);
});

test('전적: 저장, 중복 무시, 상한, 저장 실패, 지우기', () => {
  const s = memStore();
  assert.equal(saveGame(s, good()), true);
  assert.equal(saveGame(s, good()), false, '같은 게임');
  assert.equal(saveGame(s, good({ id: 'bad id' })), false, '틀린 게임');
  assert.equal(JSON.parse(s.getItem(RECORD_KEY)).v, 1);
  for (let i = 0; i < MAX_GAMES + 20; i++) saveGame(s, good({ id: `g${i}` }));
  const { games } = loadRecord(s);
  assert.equal(games.length, MAX_GAMES);
  assert.equal(games.at(-1).id, `g${MAX_GAMES + 19}`, '오래된 것부터 버린다');
  const full = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
  assert.equal(saveGame(full, good()), false);
  clearRecord(s);
  assert.equal(s.getItem(RECORD_KEY), null);
  clearRecord({ removeItem() { throw new Error('막힘'); } });
});

test('전적: 끝난 게임 view 로 만든 줄이 엔진 점수, 순위와 맞는다', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const n = 4 + (seed % 5);
    const g = new Game({ players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: i > 0, level: 'hard' })),
      rounds: 3, rng: seeded(seed) });
    // p0 도 봇 판단으로 둔다
    g.players.get('p0').bot = true;
    while (g.phase !== PHASE.GAME_END) { if (g.phase === PHASE.ROUND_END) g.nextRound(); else botStep(g); }
    g.players.get('p0').bot = false;
    const v = g.view('p0');
    const row = gameFromView(v, { id: `solo:${seed}`, at: 1, level: 'hard', online: false });
    assert.ok(row, `씨앗 ${seed}`);
    assert.equal(row.score, g.players.get('p0').score);
    assert.equal(row.rounds.length, 3);
    assert.deepEqual(row.rounds.map((r) => r.place), g.history.map((o) => o.indexOf('p0') + 1));
    const higher = [...g.players.values()].filter((p) => p.score > row.score).length;
    assert.equal(row.place, higher + 1);
    assert.equal(row.bots, n - 1);
    assert.ok(saveGame(memStore(), row));
  }
  // 사람만 있는 게임은 봇 수준을 적지 않는다
  const v = { me: 'a', seats: ['a', 'b', 'c', 'd'].map((id) => ({ id, bot: false })), history: [['a', 'b', 'c', 'd']],
    ranking: [{ id: 'a', score: 3 }, { id: 'b', score: 2 }, { id: 'c', score: 1 }, { id: 'd', score: 0 }] };
  assert.equal(gameFromView(v, { id: 'on:0123456789abcdef', level: 'hard', online: true }).level, null);
});

test('전적 요약과 화면: 게임 수, 1등 횟수, 평균 순위, 최근 N게임', () => {
  const games = [good({ id: 'a', place: 1, score: 7, rounds: [{ place: 1, title: '함장', score: 3 }, { place: 1, title: '함장', score: 3 }, { place: 3, title: '견습', score: 1 }] }),
    good({ id: 'b' }), good({ id: 'c', place: 4 })].map(cleanGame);
  assert.ok(games.every(Boolean));
  const s = summarize(games, 2);
  assert.equal(s.count, 3);
  assert.equal(s.wins, 1);
  assert.equal(s.avgPlace, (1 + 2 + 4) / 3);
  assert.deepEqual(s.recent.map((g) => g.id), ['c', 'b'], '최근 것이 위');
  const html = recordHtml(s);
  assert.match(html, /<b>3<\/b>게임/);
  assert.match(html, /1등 <b>1<\/b>회/);
  assert.match(html, /평균 순위 <b>2\.33<\/b>/);
  assert.match(html, /함장, 견습, 막내/);
  assert.match(html, /어려움/);
  assert.match(recordHtml(summarize([])), /아직 끝낸 게임이 없습니다/);
});

// ---------------------------------------------------------------- 연출 (가짜 DOM)

const box = (left, top, width = 60, height = 90) => ({ left, top, width, height });
function fakeEl(rect = box(0, 0)) {
  const el = {
    calls: [], style: {}, attrs: {}, classes: new Set(), removed: false, children: [],
    getBoundingClientRect: () => rect,
    animate(frames, opts) { const a = { frames, opts }; el.calls.push(a); return a; },
    cloneNode: () => fakeEl(rect),
    setAttribute(k, v) { el.attrs[k] = v; },
    remove() { el.removed = true; },
    classList: { add: (c) => el.classes.add(c) },
    querySelectorAll: () => el.children.filter((x) => !x.removed),
    appendChild(x) { el.children.push(x); return x; },
  };
  return el;
}
const motionWin = (reduce) => ({ matchMedia: (q) => ({ matches: reduce && q.includes('reduce') }) });

test('연출 판단: 처음 그릴 때는 없음, 새 묶음이면 날리기, 판이 비면 쓸어 내기, 반란은 한 번', () => {
  const v = (o) => ({ round: 1, top: null, revolt: null, ...o });
  const top = (by, ...ids) => ({ by, cards: ids.map((id) => ({ id, rank: 5 })) });
  let d = diffTable(null, v({ top: top('b0', 1, 2) }));
  assert.equal(d.play, null, '처음 그림');
  d = diffTable(d.next, v({ top: top('b0', 1, 2) }));
  assert.equal(d.play, null, '같은 묶음을 다시 그림');
  d = diffTable(d.next, v({ top: top('me', 3, 4) }));
  assert.deepEqual(d.play, { by: 'me', ids: [3, 4] });
  d = diffTable(d.next, v({ top: null }));
  assert.equal(d.clear, true);
  d = diffTable(d.next, v({ top: null }));
  assert.equal(d.clear, false, '빈 판을 다시 그림');
  d = diffTable(d.next, v({ round: 2, revolt: { by: 'b1', flip: true } }));
  assert.deepEqual(d.revolt, { by: 'b1', flip: true });
  d = diffTable(d.next, v({ round: 2, revolt: { by: 'b1', flip: true } }));
  assert.equal(d.revolt, null, '같은 반란은 한 번만');
  // 라운드가 바뀌어 가운데가 비면 쓸지 않는다 (새 라운드 화면)
  d = diffTable({ round: 2, top: 'b0:1', revolt: '' }, v({ round: 3 }));
  assert.equal(d.clear, false);
});

test('연출: 카드는 출발 자리에서 날아오고, 움직임 줄이기면 아무것도 안 움직인다', () => {
  const cards = [fakeEl(box(100, 50)), fakeEl(box(160, 50))];
  const from = [box(10, 400), null];
  assert.equal(flyIn(cards, (el, i) => from[i], { win: motionWin(false) }), 1);
  const [a] = cards[0].calls;
  assert.match(a.frames[0].transform, /^translate\(-90px, 350px\)/);
  assert.equal(a.frames[1].transform, 'none');
  assert.equal(cards[1].calls.length, 0, '출발 자리가 없으면 그냥 놓는다');
  const still = [fakeEl(box(100, 50))];
  assert.equal(flyIn(still, () => box(0, 0), { win: motionWin(true) }), 0);
  assert.equal(still[0].calls.length, 0);
  // 숨겨진 가운데(폭 0)는 건너뛴다
  assert.equal(flyIn([fakeEl(box(0, 0, 0, 0))], () => box(0, 0), { win: motionWin(false) }), 0);
});

test('연출: 판 끝 쓸어 내기는 복사본만 움직이고 끝나면 지운다. 반란 깃발 글자는 HTML 로 안 읽힌다', () => {
  const body = fakeEl();
  const doc = { body, createElement: () => fakeEl() };
  const played = fakeEl(box(30, 40, 200, 90));
  assert.equal(sweepAway(played, { doc, win: motionWin(false) }), true);
  const ghost = body.children[0];
  assert.ok(ghost.classes.has('ghost'));
  assert.equal(ghost.attrs['aria-hidden'], 'true');
  assert.equal(ghost.style.left, '30px');
  assert.equal(played.calls.length, 0, '진짜 묶음은 그대로');
  ghost.calls[0].onfinish();
  assert.ok(ghost.removed);
  assert.equal(sweepAway(played, { doc, win: motionWin(true) }), false);
  assert.equal(sweepAway(null, { doc, win: motionWin(false) }), false);

  const host = fakeEl();
  const jobs = [];
  const el = revoltBanner(host, '<img src=x onerror=1> 반란!', { doc, later: (fn) => jobs.push(fn) });
  assert.equal(el.textContent, '<img src=x onerror=1> 반란!');
  assert.equal(el.innerHTML, undefined, 'innerHTML 을 쓰지 않는다');
  assert.equal(el.attrs.role, 'status');
  revoltBanner(host, '두 번째', { doc, later: (fn) => jobs.push(fn) });
  assert.ok(el.removed, '앞 깃발은 치운다');
  jobs.forEach((f) => f());
  assert.equal(host.querySelectorAll().length, 0);
});

test('전적: 더 새 판의 전적(v 가 큰 정수)은 빈 저장소와 구분하고 덮어쓰지 않는다', () => {
  const s = memStore();
  const newer = JSON.stringify({ v: 2, games: [{ id: 'x', 새필드: 1 }] });
  s.setItem(RECORD_KEY, newer);
  const rec = loadRecord(s);
  assert.equal(rec.newer, true);
  assert.deepEqual(rec.games, []);
  assert.equal(saveGame(s, good()), false);
  assert.equal(s.getItem(RECORD_KEY), newer, '그대로 남는다');
  assert.equal(loadRecord(memStore()).newer, undefined, '빈 저장소는 newer 가 아니다');
});

test('전적: 두 탭이 차례로 저장해도 쓰기 직전에 다시 읽어 둘 다 남는다', () => {
  const s = memStore();
  // 탭 A 가 화면을 그린 뒤 탭 B 가 먼저 저장한다
  const seenByA = loadRecord(s);
  assert.equal(saveGame(s, good({ id: 'tabB' })), true);
  assert.equal(seenByA.games.length, 0);
  assert.equal(saveGame(s, good({ id: 'tabA' })), true);
  assert.deepEqual(loadRecord(s).games.map((g) => g.id), ['tabB', 'tabA']);
});
