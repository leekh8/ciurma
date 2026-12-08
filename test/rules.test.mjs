import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, readSet, beats, seeded, WILD, DECK_SIZE } from '../src/cards.js';
import { Game, PHASE, RuleError, seatTitle, cleanLevel, BOT_LEVELS } from '../src/game.js';
import { botStep, choosePlay, chooseGiveBack, chooseRevolt, unseenCounts } from '../src/bot.js';

const c = (rank, id) => ({ id, rank });
const people = (n, bots = true) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: bots }));

function total(g) {
  let n = 0;
  for (const p of g.players.values()) n += p.hand.length;
  return n;
}

// 손패를 직접 정한다. 자리는 p0, p1, ... 순서
function setHands(g, hands) {
  g.seats = hands.map((_, i) => `p${i}`);
  let id = 1000;
  hands.forEach((h, i) => { g.players.get(`p${i}`).hand = h.map((r) => c(r, id++)); });
}

// 손패를 정해 놓고 내기 단계로 둔다
function fixed(hands, rounds = 1) {
  const g = new Game({ players: people(hands.length, false), rounds, rng: seeded(1) });
  setHands(g, hands);
  g.finish = [];
  g.beginPlay();
  return g;
}

// 2라운드에 손패를 정해 놓고 나눈 뒤 처리(반란 -> 세금)를 돌린다
function round2(hands) {
  const g = new Game({ players: people(hands.length, false), rounds: 3, rng: seeded(1) });
  g.round = 2;
  setHands(g, hands);
  g.finish = [];
  g.afterDeal();
  return g;
}

const ids = (g, pid, ranks) => {
  const hand = g.players.get(pid).hand.slice();
  return ranks.map((r) => {
    const i = hand.findIndex((x) => x.rank === r);
    assert.ok(i >= 0, `${pid} 에 ${r} 없음`);
    return hand.splice(i, 1)[0].id;
  });
};
const ranksOf = (g, pid) => g.players.get(pid).hand.map((x) => x.rank).sort((a, b) => a - b);

test('덱: 80장, 서열 n 은 n장, 앵무새 2장', () => {
  const d = makeDeck();
  assert.equal(d.length, 80);
  assert.equal(DECK_SIZE, 80);
  for (let r = 1; r <= 12; r++) assert.equal(d.filter((x) => x.rank === r).length, r);
  assert.equal(d.filter((x) => x.rank === WILD).length, 2);
  assert.equal(new Set(d.map((x) => x.id)).size, 80);
});

test('묶음 판정', () => {
  assert.deepEqual(readSet([c(5, 1), c(5, 2)]), { rank: 5, count: 2 });
  assert.equal(readSet([c(5, 1), c(6, 2)]), null, '섞인 서열');
  assert.deepEqual(readSet([c(5, 1), c(WILD, 2)]), { rank: 5, count: 2 }, '앵무새 대신');
  assert.deepEqual(readSet([c(WILD, 1), c(WILD, 2)]), { rank: WILD, count: 2 }, '앵무새만이면 13');
  assert.equal(readSet([]), null);
  assert.ok(beats({ rank: 4, count: 2 }, { rank: 5, count: 2 }));
  assert.ok(!beats({ rank: 5, count: 2 }, { rank: 5, count: 2 }), '같은 서열');
  assert.ok(!beats({ rank: 6, count: 2 }, { rank: 5, count: 2 }), '더 약함');
  assert.ok(!beats({ rank: 1, count: 1 }, { rank: 5, count: 2 }), '장수 다름');
  assert.ok(beats({ rank: 12, count: 1 }, { rank: WILD, count: 1 }), '12 는 앵무새 혼자를 이긴다');
});

test('인원 4 ~ 8명, 자리마다 덱/n 장, 앞자리가 1장 더', () => {
  assert.throws(() => new Game({ players: people(3) }), RuleError);
  assert.throws(() => new Game({ players: people(9) }), RuleError);
  const SIZE = { 4: 57, 5: 68, 6: 80, 7: 80, 8: 80 };
  for (let n = 4; n <= 8; n++) {
    const g = new Game({ players: people(n), rng: seeded(n) });
    assert.equal(g.deckSize, SIZE[n], `${n}명 덱`);
    const got = g.seats.map((id) => g.players.get(id).hand.length);
    const want = g.seats.map((_, i) => Math.floor(SIZE[n] / n) + (i < SIZE[n] % n ? 1 : 0));
    assert.deepEqual(got, want, `${n}명`);
  }
});

test('적은 인원 덱 줄이기: 5명은 12 를, 4명은 12 와 11 을 뺀다. 끄면 80장', () => {
  const all = (g) => [...g.players.values()].flatMap((p) => p.hand.map((x) => x.rank));
  const g5 = new Game({ players: people(5), rng: seeded(2) });
  assert.equal(all(g5).filter((r) => r === 12).length, 0);
  assert.equal(all(g5).filter((r) => r === 11).length, 11);
  assert.equal(all(g5).filter((r) => r === WILD).length, 2);
  const g4 = new Game({ players: people(4), rng: seeded(2) });
  assert.equal(all(g4).filter((r) => r >= 11 && r <= 12).length, 0);
  assert.equal(all(g4).length, 57);
  const off = new Game({ players: people(4), rng: seeded(2), strip: false });
  assert.equal(all(off).length, 80);
  assert.equal(off.view('p0').deckSize, 80);
  const g6 = new Game({ players: people(6), rng: seeded(2) });
  assert.equal(all(g6).length, 80, '6명은 그대로');
});

test('입력 검사: 빈 id, 같은 id, 라운드 수', () => {
  const ps = people(4);
  assert.throws(() => new Game({ players: [{ ...ps[0], id: '' }, ...ps.slice(1)] }), /빈 글자/);
  assert.throws(() => new Game({ players: [ps[0], ps[0], ps[1], ps[2]] }), /같은 id/);
  for (const r of [0, -1, 1.5, 2147483648, 100, '5']) {
    assert.throws(() => new Game({ players: ps, rounds: r }), /라운드/, String(r));
  }
});

test('따라 내기 거부: 장수, 같은 서열, 약한 서열, 섞인 서열, 남의 차례, 여는 사람 패스', () => {
  const g = fixed([[5, 5, 9], [6, 6, 4, 4, 5, 5, 3], [3, 3, 7], [8, 8, 8]]);
  assert.throws(() => g.pass('p0'), /여는 사람/);
  assert.throws(() => g.play('p1', ids(g, 'p1', [6])), /차례/);
  g.play('p0', ids(g, 'p0', [5, 5]));
  assert.throws(() => g.play('p1', ids(g, 'p1', [4])), /2장/);
  assert.throws(() => g.play('p1', ids(g, 'p1', [5, 5])), /센 서열/, '같은 서열');
  assert.throws(() => g.play('p1', ids(g, 'p1', [6, 6])), /센 서열/, '약한 서열');
  assert.throws(() => g.play('p1', ids(g, 'p1', [4, 3])), /같은 서열/);
  assert.throws(() => g.play('p1', [999, 998]), /손에 없는/);
  const dup = ids(g, 'p1', [4])[0];
  assert.throws(() => g.play('p1', [dup, dup]), /두 번/);
  assert.equal(g.players.get('p1').hand.length, 7, '거부된 내기는 손패를 안 건드린다');
  g.play('p1', ids(g, 'p1', [4, 4]));
  assert.equal(g.turn, 'p2');
});

test('모두 패스하면 마지막에 낸 사람이 연다', () => {
  const g = fixed([[9, 9, 11], [8, 8, 12], [12, 12, 2, 2], [10, 10, 11]]);
  g.play('p0', ids(g, 'p0', [9, 9]));
  g.play('p1', ids(g, 'p1', [8, 8]));
  g.pass('p2');                                   // p2 패스
  g.pass('p3');
  g.pass('p0');
  assert.equal(g.top, null, 'p1 말고 모두 패스');
  assert.equal(g.turn, 'p1');
});

test('패스한 뒤 같은 판에 다시 낼 수 있다', () => {
  const g = fixed([[9, 9, 11], [8, 8, 12], [12, 12, 2, 2], [7, 7, 11]]);
  g.play('p0', ids(g, 'p0', [9, 9]));
  g.pass('p1');
  g.pass('p2');
  g.play('p3', ids(g, 'p3', [7, 7]));
  g.pass('p0');
  g.pass('p1');
  assert.equal(g.turn, 'p2');
  g.play('p2', ids(g, 'p2', [2, 2]));              // 앞에서 패스한 p2 가 낸다
  assert.equal(g.top.by, 'p2');
});

test('마지막에 낸 사람이 손을 비웠으면 다음 자리가 연다', () => {
  const g = fixed([[3, 3], [8, 8, 7], [12, 12, 11], [10, 10, 11]]);
  g.play('p0', ids(g, 'p0', [3, 3]));
  assert.deepEqual(g.finish, ['p0']);
  g.pass('p1'); g.pass('p2');
  assert.notEqual(g.top, null, '아직 p3 가 남았다');
  g.pass('p3');
  assert.equal(g.top, null);
  assert.equal(g.turn, 'p1');
});

test('한 명 남으면 라운드 끝, 점수는 (인원-1) ... 0', () => {
  const g = fixed([[1], [2], [3], [4, 4]], 2);
  g.play('p0', ids(g, 'p0', [1]));
  g.pass('p1'); g.pass('p2'); g.pass('p3');
  g.play('p1', ids(g, 'p1', [2]));
  g.pass('p2'); g.pass('p3');
  g.play('p2', ids(g, 'p2', [3]));
  assert.equal(g.phase, PHASE.ROUND_END);
  assert.deepEqual(g.finish, ['p0', 'p1', 'p2', 'p3']);
  assert.deepEqual(['p0', 'p1', 'p2', 'p3'].map((i) => g.players.get(i).score), [3, 2, 1, 0]);
  g.nextRound();
  assert.equal(g.round, 2);
  assert.deepEqual(g.seats, ['p0', 'p1', 'p2', 'p3'], '비운 순서가 자리');
});

test('세금: 막내 센 2장 -> 함장, 견습 센 1장 -> 부함장, 돌려주면 내기 시작', () => {
  const g = round2([[9, 10, 11], [8, 12, 12], [7, 7, 7], [5, 6, 6, WILD], [3, 4, 2, WILD]]);
  assert.equal(g.phase, PHASE.TAX);
  assert.deepEqual(ranksOf(g, 'p0'), [2, 3, 9, 10, 11], '막내의 2, 3 (앵무새는 안 낸다)');
  assert.deepEqual(ranksOf(g, 'p4'), [4, WILD]);
  assert.deepEqual(ranksOf(g, 'p1'), [5, 8, 12, 12], '견습의 5');
  assert.deepEqual(ranksOf(g, 'p3'), [6, 6, WILD]);
  assert.deepEqual(g.tax.map((t) => [t.from, t.to, t.count]), [['p0', 'p4', 2], ['p1', 'p3', 1]]);
  assert.throws(() => g.giveBack('p0', ids(g, 'p0', [11])), /2장/);
  assert.throws(() => g.giveBack('p2', ids(g, 'p2', [7])), /차례/);
  assert.throws(() => g.play('p0', ids(g, 'p0', [11])), /할 때가 아닙니다/);
  g.giveBack('p0', ids(g, 'p0', [11, 10]));
  assert.deepEqual(ranksOf(g, 'p4'), [4, 10, 11, WILD]);
  assert.equal(g.phase, PHASE.TAX);
  g.giveBack('p1', ids(g, 'p1', [12]));
  assert.deepEqual(ranksOf(g, 'p3'), [6, 6, 12, WILD]);
  assert.equal(g.phase, PHASE.PLAY);
  assert.equal(g.turn, 'p0');
  assert.equal(total(g), 17);
});

test('반란: 앵무새 2장이면 반란 단계. 외치면 세금 없음, 막내가 외치면 자리가 뒤집힌다', () => {
  const H = (who) => {
    const hands = [[9, 10], [8, 12], [7, 7], [5, 6], [3, 4]];
    hands[who] = hands[who].concat([WILD, WILD]);
    return hands;
  };
  let g = round2(H(2));
  assert.equal(g.phase, PHASE.REVOLT);
  assert.equal(g.revoltBy, 'p2');
  assert.throws(() => g.declare('p0', true), /반란을 외칠/);
  const before = ['p0', 'p1', 'p2', 'p3', 'p4'].map((p) => g.players.get(p).hand.map((x) => x.id).sort());
  g.declare('p2', true);
  assert.equal(g.phase, PHASE.PLAY);
  assert.deepEqual(g.seats, ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.equal(g.tax.length, 0);
  assert.deepEqual(['p0', 'p1', 'p2', 'p3', 'p4'].map((p) => g.players.get(p).hand.map((x) => x.id).sort()), before,
    '사람마다 같은 카드 (세금 없음)');

  g = round2(H(4));
  g.declare('p4', true);
  assert.deepEqual(g.seats, ['p4', 'p3', 'p2', 'p1', 'p0']);
  assert.equal(g.turn, 'p4');

  g = round2(H(4));
  g.declare('p4', false);
  assert.equal(g.phase, PHASE.TAX);
  assert.deepEqual(ranksOf(g, 'p0'), [3, 4, 9, 10]);

  g = round2([[9, 10, WILD], [8, 12], [7, 7], [5, 6], [3, 4, WILD]]);
  assert.equal(g.phase, PHASE.TAX, '둘로 나뉘면 반란 없음');
});

test('반란은 첫 라운드에는 없다', () => {
  const g = new Game({ players: people(4, false), rng: seeded(1) });
  setHands(g, [[WILD, WILD, 3], [4], [5], [6]]);
  g.round = 1;
  g.afterDeal();
  assert.equal(g.phase, PHASE.PLAY);
});

test('view: 남의 카드가 안 나간다. 반란 단계에서 누가 정하는지도 안 나간다', () => {
  const g = round2([[9, 10, 11], [8, 12, 12], [7, 7, WILD, WILD], [5, 6, 6], [3, 4, 2]]);
  assert.equal(g.phase, PHASE.REVOLT);
  const keys = ['phase', 'round', 'rounds', 'topRank', 'deckSize', 'turn', 'actor', 'me', 'hand', 'top', 'seats', 'canRevolt', 'giveBack', 'log', 'ranking', 'gone', 'history', 'revolt'];
  for (const pid of ['p0', 'p1', 'p2', 'p3', 'p4']) {
    const v = g.view(pid);
    assert.deepEqual(Object.keys(v).sort(), keys.slice().sort());
    const mine = new Set(g.players.get(pid).hand.map((x) => x.id));
    const seen = [...JSON.stringify(v).matchAll(/"id":(\d+)/g)].map((m) => Number(m[1]));
    assert.ok(seen.every((id) => mine.has(id)), `${pid} 의 view 에 남의 카드`);
    assert.ok(v.seats.every((s) => Object.keys(s).sort().join() === 'bot,count,id,name,place,score,title'));
    assert.equal(v.actor, pid === 'p2' ? 'p2' : null, `${pid} 는 누가 정하는지 모른다`);
    assert.equal(v.canRevolt, pid === 'p2');
  }
  g.declare('p2', false);
  // 세금 단계: 돌려줄 사람만 받은 카드를 안다
  const v0 = g.view('p0');
  assert.equal(v0.giveBack.count, 2);
  assert.equal(g.view('p3').giveBack, null);
  assert.ok(!JSON.stringify(g.view('p3')).includes('"got"'));
});

test('view 의 카드를 고쳐도 엔진은 그대로 (손패, 가운데 묶음)', () => {
  const g = fixed([[5, 5, 9], [4, 4, 7], [3, 3, 7], [8, 8, 8]]);
  const v = g.view('p0');
  const id = v.hand[0].id;
  const before = g.players.get('p0').hand.find((x) => x.id === id).rank;
  v.hand[0].rank = 99;
  assert.equal(g.players.get('p0').hand.find((x) => x.id === id).rank, before);
  g.play('p0', ids(g, 'p0', [5, 5]));
  const w = g.view('p1');
  w.top.cards[0].rank = 1;
  w.top.rank = 1;
  assert.equal(g.top.cards[0].rank, 5);
  assert.equal(g.top.rank, 5);
});

test('자리 이름', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => seatTitle(i, 5)), ['함장', '부함장', '선원', '견습', '막내']);
  assert.deepEqual([0, 1, 2, 3].map((i) => seatTitle(i, 4)), ['함장', '부함장', '견습', '막내']);
});

test('봇: 열 때 가장 약한 묶음, 따라 낼 때 앵무새를 덜 쓰는 것 중 가장 약한 것, 손이 많으면 앵무새와 1, 2 를 아낀다', () => {
  const v = (hand, top) => ({ hand: hand.map((r, i) => c(r, i)), top });
  assert.deepEqual(choosePlay(v([3, 9, 9, 5], null)), [1, 2], '9, 9');
  assert.deepEqual(choosePlay(v([2, 2, 6, 6, 7, 7, 9], { rank: 8, count: 2 })), [4, 5], '7, 7');
  assert.equal(choosePlay(v([9, 9, 10], { rank: 8, count: 2 })), null, '못 이기면 패스');
  assert.deepEqual(choosePlay(v([4, WILD], { rank: 8, count: 2 })), [0, 1], '한 번에 다 내기');
  assert.equal(choosePlay(v([4, WILD, 9, 9, 10, 10, 11, 11, 12, 12], { rank: 8, count: 2 })), null,
    '손이 많을 때는 앵무새를 아낀다');
  assert.deepEqual(choosePlay(v([6, 6, 7, WILD], { rank: 8, count: 2 })), [0, 1], '7+앵무새보다 6, 6 (앵무새 아낌)');
  assert.equal(choosePlay(v([1, 1, 9, 9, 10, 10, 11, 11, 12, 12, 12], { rank: 5, count: 2 })), null, '손이 많으면 1 을 아낀다');
});

// 봇끼리 끝까지. 매 동작 뒤 손패 + 낸 카드 = 80 (라운드를 끝낸 내기 뒤도)
function runBots(seed, n, rounds) {
  const g = new Game({ players: people(n), rounds, rng: seeded(seed) });
  let played = 0;
  const play = g.play.bind(g);
  g.play = (id, cids) => { play(id, cids); played += cids.length; };
  let steps = 0;
  while (g.phase !== PHASE.GAME_END) {
    if (g.phase === PHASE.ROUND_END) { g.nextRound(); played = 0; continue; }
    assert.ok(botStep(g), `씨앗 ${seed}: 봇이 못 움직였다`);
    assert.equal(total(g) + played, g.deckSize, `씨앗 ${seed}: 카드 수`);
    assert.ok(++steps < 20000, `씨앗 ${seed}: 끝나지 않는다`);
  }
  return g;
}

test('봇끼리 1,000판: 카드 보존, 모든 판이 끝난다, 점수 합', () => {
  for (let s = 1; s <= 1000; s++) {
    const n = 4 + (s % 5);
    const g = runBots(s, n, 3);
    assert.equal(g.history.length, 3);
    for (const order of g.history) assert.equal(new Set(order).size, n);
    const sum = [...g.players.values()].reduce((a, p) => a + p.score, 0);
    assert.equal(sum, (3 * n * (n - 1)) / 2);
  }
});

test('봇끼리 판에서 반란과 대반란이 실제로 나온다', () => {
  let revolt = 0;
  let great = 0;
  for (let s = 1; s <= 600; s++) {
    const g = runBots(s, 4 + (s % 5), 3);
    revolt += g.log.filter((l) => l.includes(' 반란!')).length;
    great += g.log.filter((l) => l.includes('대반란!')).length;
  }
  assert.ok(revolt > 0 && great > 0, `반란 ${revolt}, 대반란 ${great}`);
});

// ---------------------------------------------------------------- 봇 수준

test('공개 정보: 낸 카드 수(gone), 지난 라운드 순서(history), 외친 반란(revolt)', () => {
  const g = fixed([[5, 5, 9], [4, 4, 7], [3, 3, 7], [8, 8, 8]]);
  g.play('p0', ids(g, 'p0', [5, 5]));
  g.play('p1', ids(g, 'p1', [4, 4]));
  const v = g.view('p3');
  assert.equal(v.gone.length, WILD + 1);
  assert.equal(v.gone[5], 2);
  assert.equal(v.gone[4], 2);
  assert.equal(v.gone.reduce((a, x) => a + x, 0), 4);
  assert.deepEqual(v.history, []);
  assert.equal(v.revolt, null);
  // 반란은 외친 뒤에만 나간다
  const r = round2([[9, 10, 11], [8, 12, 12], [7, 7, WILD, WILD], [5, 6, 6], [3, 4, 2]]);
  assert.equal(r.view('p0').revolt, null);
  r.declare('p2', true);
  assert.deepEqual(r.view('p0').revolt, { by: 'p2', flip: false });
});

test('봇 수준: 목록 밖의 값은 보통으로', () => {
  assert.deepEqual(BOT_LEVELS, ['easy', 'normal', 'hard']);
  for (const bad of [undefined, null, '', 'HARD', 'hard ', 3, {}, ['hard'], '__proto__', 'toString']) {
    assert.equal(cleanLevel(bad), 'normal', String(bad));
  }
  const g = new Game({ players: people(4).map((p, i) => ({ ...p, level: ['hard', 'x', 'easy', undefined][i] })), rng: seeded(1) });
  assert.deepEqual([...g.players.values()].map((p) => p.level), ['hard', 'normal', 'easy', 'normal']);
  const h = new Game({ players: people(4, false).map((p) => ({ ...p, level: 'hard' })), rng: seeded(1) });
  assert.ok([...h.players.values()].every((p) => p.level === null), '사람에게는 수준이 없다');
});

test('어려움: 남은 카드는 덱 - 내 손 - 낸 카드로만 센다', () => {
  const view = { topRank: 12, hand: [c(1, 0), c(13, 1), c(12, 2)], gone: [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 1] };
  const u = unseenCounts(view);
  assert.equal(u[1], 0);
  assert.equal(u[2], 0);
  assert.equal(u[12], 12 - 1 - 5);
  assert.equal(u[13], 0);
  assert.equal(u[7], 7);
  // 4명 덱(10 까지)에서는 11, 12 가 없다
  assert.equal(unseenCounts({ topRank: 10, hand: [], gone: [] })[11], 0);
});

test('어려움: 끝이 보이면 못 덮이는 것부터 내고, 덮이는 묶음은 깨지 않는다, 세금은 외톨이 약한 카드', () => {
  const seats = (n) => [{ id: 'me', count: 3 }, ...Array.from({ length: 3 }, (_, i) => ({ id: `o${i}`, count: n }))];
  // 1 은 아무도 못 덮는다. 9, 9 는 덮일 수 있다 -> 1 을 먼저 내고 판을 다시 쥔다
  const lead = { me: 'me', topRank: 12, hand: [c(1, 0), c(9, 1), c(9, 2)], top: null, gone: [], seats: seats(10) };
  assert.deepEqual(choosePlay(lead, 'normal'), [1, 2]);
  assert.deepEqual(choosePlay(lead, 'hard'), [0]);
  // 7 세 장을 깨서 한 장 내지 않는다 (보통은 낸다)
  const hand = [7, 7, 7, 11, 12, 12, 10, 10].map((r, i) => c(r, i));
  const follow = { me: 'me', topRank: 12, hand, top: { rank: 8, count: 1, by: 'o0' }, gone: [], seats: seats(10) };
  assert.equal(choosePlay(follow, 'normal').length, 1);
  assert.equal(choosePlay(follow, 'hard'), null);
  // 세금: 보통은 가장 약한 카드(12 짝을 깬다), 어려움은 외톨이 10
  const tax = { me: 'me', topRank: 12, hand: [3, 10, 11, 11, 12, 12].map((r, i) => c(r, i)), gone: [],
                giveBack: { count: 1 }, seats: seats(10) };
  assert.equal(tax.hand.find((x) => x.id === chooseGiveBack(tax, 'normal')[0]).rank, 12);
  assert.equal(tax.hand.find((x) => x.id === chooseGiveBack(tax, 'hard')[0]).rank, 10);
  const wildTax = { ...tax, hand: [WILD, WILD, 1, 12].map((r, i) => c(r, i)), giveBack: { count: 2 } };
  assert.ok(chooseGiveBack(wildTax, 'hard').every((id) => wildTax.hand[id].rank !== WILD), '앵무새는 안 준다');
  // 반란: 어려움은 세금을 내는 두 자리만
  const sixSeats = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}` }));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => chooseRevolt({ me: `s${i}`, seats: sixSeats }, 'hard')),
    [false, false, false, false, true, true]);
});

test('봇 수준을 섞어 150판: 카드 보존, 모든 판이 끝난다', () => {
  for (let s = 1; s <= 150; s++) {
    const n = 4 + (s % 5);
    const g = new Game({ players: people(n).map((p, i) => ({ ...p, level: BOT_LEVELS[(i + s) % 3] })), rounds: 3, rng: seeded(s) });
    let played = 0;
    const play = g.play.bind(g);
    g.play = (id, cids) => { play(id, cids); played += cids.length; };
    let steps = 0;
    while (g.phase !== PHASE.GAME_END) {
      if (g.phase === PHASE.ROUND_END) { g.nextRound(); played = 0; continue; }
      assert.ok(botStep(g), `씨앗 ${s}: 봇이 못 움직였다`);
      assert.equal(total(g) + played, g.deckSize, `씨앗 ${s}: 카드 수`);
      assert.ok(++steps < 20000, `씨앗 ${s}: 끝나지 않는다`);
    }
  }
});

/** 봇끼리 games 판. 수준별 라운드 평균 순위 (1 = 함장) */
function averagePlace(levels, games, seed0) {
  const sum = {};
  const cnt = {};
  for (let s = seed0; s < seed0 + games; s++) {
    const g = new Game({ players: levels.map((level, i) => ({ id: `p${i}`, name: `P${i}`, bot: true, level })), rounds: 5, rng: seeded(s) });
    while (g.phase !== PHASE.GAME_END) {
      if (g.phase === PHASE.ROUND_END) g.nextRound();
      else botStep(g);
    }
    for (const order of g.history) {
      order.forEach((id, i) => {
        const lv = g.players.get(id).level;
        sum[lv] = (sum[lv] || 0) + i + 1;
        cnt[lv] = (cnt[lv] || 0) + 1;
      });
    }
  }
  return Object.fromEntries(Object.keys(sum).map((k) => [k, sum[k] / cnt[k]]));
}

test('봇 수준 시뮬레이션: 6명(쉬움, 보통, 어려움 2명씩) 120게임 600라운드, 평균 순위 어려움 < 보통 < 쉬움', () => {
  const a = averagePlace(['easy', 'normal', 'hard', 'easy', 'normal', 'hard'], 120, 1);
  const msg = JSON.stringify(a);
  // 12-08 실측(씨앗 1 ~ 120): 어려움 2.73, 보통 3.51, 쉬움 4.26. 차이 0.3 미만이면 실패
  assert.ok(a.hard + 0.3 < a.normal, msg);
  assert.ok(a.normal + 0.3 < a.easy, msg);
});
