// 봇 판단. 엔진의 view 만 보고 정한다 (사람과 같은 정보).
// 수준 셋: easy 는 가끔 일부러 약한 수, normal 은 처음부터 있던 판단,
// hard 는 공개 정보(낸 카드, 남의 장수)로 남은 카드를 세고 손을 비우는 순서를 짠다.
// 🛑 hard 도 남의 손패는 안 본다. view 에 없는 것은 쓰지 않는다

import { groupHand, WILD, WILD_COUNT, MAX_RANK } from './cards.js';
import { PHASE, cleanLevel } from './game.js';

/** 앞 묶음을 덮을 수 있는 묶음 전부. 서열마다 하나, 아까운 것이 뒤로 */
function answers(view) {
  const { groups, wilds } = groupHand(view.hand);
  const { count: need, rank: topRank } = view.top;
  const options = [];
  for (const [r, g] of groups) {
    if (r >= topRank) continue;
    const useW = Math.max(0, need - g.length);
    if (useW > wilds.length) continue;
    options.push({ r, useW, split: g.length > need, ids: [...g.slice(0, need - useW), ...wilds.slice(0, useW)].map((c) => c.id) });
  }
  // 앵무새를 덜 쓰고, 더 약한 서열을, 묶음을 안 깨는 쪽을 먼저
  return options.sort((a, b) => a.useW - b.useW || b.r - a.r || Number(a.split) - Number(b.split));
}

/** 지금 낼 수 있는 묶음에 들어가는 카드 id. 화면이 손패에 표시한다 */
export function playableIds(view) {
  if (!view.top) return new Set(view.hand.map((c) => c.id));
  const ranks = new Set(answers(view).map((o) => o.r));
  // 앵무새는 다른 카드와 함께 낼 때만 덮을 수 있다
  return new Set(view.hand.filter((c) => (c.rank === WILD ? ranks.size > 0 && view.top.count > 1 : ranks.has(c.rank)))
    .map((c) => c.id));
}

/** 사람에게 보여 줄 추천. 봇은 센 패를 아끼느라 패스하지만, 추천은 낼 수 있으면 고른다 */
export function suggestPlay(view) {
  return choosePlay(view) || (view.top && answers(view)[0]?.ids) || null;
}

/** 낼 카드 id 목록, 또는 null(패스) */
export function choosePlay(view, level = 'normal', rng = Math.random) {
  const lv = cleanLevel(level);
  if (lv === 'hard') return hardPlay(view);
  if (lv === 'easy') return easyPlay(view, rng);
  return normalPlay(view);
}

/** 한 번에 다 낼 수 있으면 그 id 들 (서열 하나 + 앵무새) */
function allAtOnce(view) {
  const { groups } = groupHand(view.hand);
  const ranks = [...groups.keys()];
  if (ranks.length > 1) return null;
  const all = view.hand.map((c) => c.id);
  if (!view.top) return all;
  const r = ranks.length ? ranks[0] : WILD;
  return all.length === view.top.count && r < view.top.rank ? all : null;
}

function normalPlay(view) {
  const hand = view.hand;
  const { groups, wilds } = groupHand(hand);
  const ranks = [...groups.keys()].sort((a, b) => a - b);

  const out = allAtOnce(view);
  if (out) return out;

  if (!view.top) {
    // 연다: 가장 약한 서열 묶음을 통째로
    if (ranks.length === 0) return wilds.map((c) => c.id);
    const r = ranks[ranks.length - 1];
    return groups.get(r).map((c) => c.id);
  }

  const best = answers(view)[0];
  if (!best) return null;
  const need = view.top.count;

  // 아끼기: 손이 많이 남았는데 앵무새나 1, 2 서열을 써야 하면 패스
  if (best.useW > 0 && hand.length > 2 * need + 2) return null;
  if (best.r <= 2 && hand.length > 10) return null;
  return best.ids;
}

// ---------------------------------------------------------------- 쉬움

const EASY_SLIP = 0.35; // 이 비율로 일부러 약한 수를 둔다

function easyPlay(view, rng) {
  const out = allAtOnce(view);
  if (out) return out;
  if (rng() >= EASY_SLIP) return normalPlay(view);
  const { groups, wilds } = groupHand(view.hand);
  if (!view.top) {
    // 아무 묶음이나 연다. 센 카드를 일찍 써 버리기도 한다
    const ranks = [...groups.keys()];
    if (ranks.length === 0) return wilds.map((c) => c.id);
    const r = ranks[Math.floor(rng() * ranks.length)];
    return groups.get(r).map((c) => c.id);
  }
  const opts = answers(view);
  if (opts.length === 0 || rng() < 0.5) return null; // 낼 수 있어도 패스
  return opts[opts.length - 1].ids; // 가장 아까운 것을 쓴다
}

// ---------------------------------------------------------------- 어려움

/** 남이 들고 있는 카드 수, 서열별. 덱 - 내 손 - 이번 라운드에 낸 카드 (공개 정보만) */
export function unseenCounts(view) {
  const top = view.topRank || MAX_RANK;
  const u = new Array(WILD + 1).fill(0);
  for (let r = 1; r <= top; r++) u[r] = r;
  u[WILD] = WILD_COUNT;
  for (const c of view.hand) u[c.rank] -= 1;
  const gone = Array.isArray(view.gone) ? view.gone : [];
  for (let r = 1; r <= WILD; r++) u[r] -= Number(gone[r]) || 0;
  return u.map((x) => Math.max(0, x));
}

/** 아직 남은 상대 중 가장 많이 든 장수. 자리 정보가 없으면 모른다(제한 없음) */
function maxOther(view) {
  if (!Array.isArray(view.seats)) return Infinity;
  const others = view.seats.filter((s) => s.id !== view.me && !s.place);
  return others.length ? Math.max(...others.map((s) => s.count)) : 0;
}

/** 서열 r, k장 묶음을 누가 덮을 수 있나. 남은 카드로 셀 때 한 사람이라도 가능하면 true */
function beatable(u, most, r, k) {
  if (most < k) return false;
  for (let s = 1; s < Math.min(r, WILD); s++) if (u[s] > 0 && u[s] + u[WILD] >= k) return true;
  return false;
}

/** 손을 묶음으로 나누고 못 덮이는 것(safe)과 덮일 수 있는 것(open)으로 가른다 */
function planOf(hand, u, most) {
  const { groups, wilds } = groupHand(hand);
  const sets = [...groups.entries()].map(([r, g]) => ({ r, cards: g }));
  const safe = sets.filter((s) => !beatable(u, most, s.r, s.cards.length));
  const open = sets.filter((s) => beatable(u, most, s.r, s.cards.length));
  return { sets, safe, open, wilds };
}

function hardPlay(view) {
  const out = allAtOnce(view);
  if (out) return out;
  const u = unseenCounts(view);
  const most = maxOther(view);
  const plan = planOf(view.hand, u, most);
  const ids = (cards) => cards.map((c) => c.id);

  if (!view.top) {
    if (plan.sets.length === 0) return ids(plan.wilds);
    // 덮이는 묶음이 하나 이하: 못 덮이는 것부터 내며 판을 쥐고, 마지막에 남은 것과 앵무새를 같이
    if (plan.open.length <= 1 && plan.safe.length) {
      const s = plan.safe.sort((a, b) => b.r - a.r)[0];
      return ids(s.cards);
    }
    // 덮이는 묶음 중 가장 약한 것을 연다. 판을 쥔 김에 버린다
    const weak = plan.open.sort((a, b) => b.r - a.r)[0];
    return ids(weak.cards);
  }

  const need = view.top.count;
  const opts = answers(view);
  if (opts.length === 0) return null;
  const safeRanks = new Set(plan.safe.map((s) => s.r));
  // 끝낼 때 필요한 못 덮이는 묶음은 (덮이는 묶음 수 - 1) 개. 그보다 2개 이상 많으면 판을 따러 써도 된다
  const spare = plan.safe.length - Math.max(0, plan.open.length - 1);
  const ending = view.hand.length <= need + 2;

  for (const o of opts) {
    const rest = view.hand.filter((c) => !o.ids.includes(c.id));
    const after = planOf(rest, u, most);
    const wins = !beatable(u, most, o.r, need); // 이걸 내면 아무도 못 덮는다 -> 내가 연다
    // 앵무새는 끝낼 길이 보일 때만 쓴다
    if (o.useW > 0 && !(ending || (wins && after.open.length <= 1 + after.safe.length))) continue;
    if (safeRanks.has(o.r)) {
      // 못 덮이는 묶음을 깨거나 쓰는 것은 남을 때만, 또는 끝이 보일 때만
      if (spare > 1 || (wins && after.open.length <= after.safe.length + 1) || ending) return o.ids;
      continue;
    }
    // 덮이는 묶음은 깨지 않고 통째로 버린다. 깨면 장수만 줄고 낼 횟수는 그대로다
    // (봇끼리 시뮬레이션: 깨기를 허용하면 보통과의 평균 순위 차이가 3분의 1 로 준다)
    if (o.split && !ending) continue;
    return o.ids;
  }
  return null;
}

/** 돌려줄 카드 */
export function chooseGiveBack(view, level = 'normal', rng = Math.random) {
  const lv = cleanLevel(level);
  const n = view.giveBack.count;
  if (lv === 'easy' && rng() < 0.5) {
    // 아무 카드나 돌려준다 (센 카드를 주기도 한다)
    const pool = view.hand.slice();
    const out = [];
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0].id);
    return out;
  }
  if (lv === 'hard') return hardGiveBack(view, n);
  const weakFirst = view.hand.slice().sort((a, b) => {
    const ka = a.rank === WILD ? -1 : a.rank;
    const kb = b.rank === WILD ? -1 : b.rank;
    return kb - ka || a.id - b.id;
  });
  return weakFirst.slice(0, n).map((c) => c.id);
}

/** 어려움: 남는 손의 묶음 수가 가장 적고, 덮이는 묶음이 가장 적은 조합. 앵무새와 센 카드는 안 준다 */
function hardGiveBack(view, n) {
  const u = unseenCounts(view);
  const most = maxOther(view);
  const hand = view.hand;
  const cost = (pick) => {
    const set = new Set(pick);
    const rest = hand.filter((c) => !set.has(c.id));
    const p = planOf(rest, u, most);
    const keep = hand.filter((c) => set.has(c.id)).reduce((a, c) => a + (c.rank === WILD ? 0 : c.rank), 0);
    return p.open.length * 10 + p.sets.length - keep * 0.05;
  };
  let best = null;
  let bestCost = Infinity;
  const tryPick = (pick) => {
    const k = cost(pick);
    if (k < bestCost) { bestCost = k; best = pick; }
  };
  if (n === 1) for (const c of hand) tryPick([c.id]);
  else if (n === 2) for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) tryPick([hand[i].id, hand[j].id]);
  return best || chooseGiveBack(view, 'normal');
}

/** 반란을 외치나 */
export function chooseRevolt(view, level = 'normal', rng = Math.random) {
  const lv = cleanLevel(level);
  const pos = view.seats.findIndex((s) => s.id === view.me);
  const n = view.seats.length;
  if (lv === 'easy') return rng() < 0.5;
  // 어려움: 세금을 내는 자리(견습, 막내)만 외친다. 가운데 자리가 외치면 앵무새가 드러나기만 한다
  if (lv === 'hard') return pos >= n - 2;
  return pos >= n / 2;
}

/** 봇 한 번 움직이기. 움직였으면 true */
export function botStep(game) {
  const id = game.actor();
  if (id == null) return false;
  const p = game.players.get(id);
  if (!p || !p.bot) return false;
  return actFor(game, id, p.level);
}

/**
 * 그 사람 대신 봇 판단으로 한 번 둔다. 접속이 끊긴 사람 차례에도 쓴다 (그때는 보통).
 * 쉬움이 쓰는 난수는 게임의 난수라 씨앗을 고정하면 같은 판이 다시 나온다
 */
export function actFor(game, id, level = 'normal') {
  if (game.actor() !== id) return false;
  const v = game.view(id);
  const rng = game.rng || Math.random;
  if (game.phase === PHASE.REVOLT) game.declare(id, chooseRevolt(v, level, rng));
  else if (game.phase === PHASE.TAX) game.giveBack(id, chooseGiveBack(v, level, rng));
  else if (game.phase === PHASE.PLAY) {
    const pick = choosePlay(v, level, rng);
    if (pick) game.play(id, pick);
    else game.pass(id);
  } else return false;
  return true;
}
