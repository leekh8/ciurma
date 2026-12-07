// 봇 판단. 엔진의 view 만 보고 정한다 (사람과 같은 정보).

import { groupHand, WILD } from './cards.js';
import { PHASE } from './game.js';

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
export function choosePlay(view) {
  const hand = view.hand;
  const { groups, wilds } = groupHand(hand);
  const ranks = [...groups.keys()].sort((a, b) => a - b);

  // 한 번에 다 낼 수 있으면 낸다 (서열 하나 + 앵무새)
  if (ranks.length <= 1) {
    const all = hand.map((c) => c.id);
    if (!view.top) return all;
    const r = ranks.length ? ranks[0] : WILD;
    if (all.length === view.top.count && r < view.top.rank) return all;
  }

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

/** 돌려줄 카드: 가장 약한 것부터 */
export function chooseGiveBack(view) {
  const n = view.giveBack.count;
  const weakFirst = view.hand.slice().sort((a, b) => {
    const ka = a.rank === WILD ? -1 : a.rank;
    const kb = b.rank === WILD ? -1 : b.rank;
    return kb - ka || a.id - b.id;
  });
  return weakFirst.slice(0, n).map((c) => c.id);
}

/** 반란: 아래쪽 절반이면 외친다 */
export function chooseRevolt(view) {
  const pos = view.seats.findIndex((s) => s.id === view.me);
  return pos >= view.seats.length / 2;
}

/** 봇 한 번 움직이기. 움직였으면 true */
export function botStep(game) {
  const id = game.actor();
  if (id == null) return false;
  const p = game.players.get(id);
  if (!p || !p.bot) return false;
  return actFor(game, id);
}

/** 그 사람 대신 봇 판단으로 한 번 둔다. 접속이 끊긴 사람 차례에 쓴다 */
export function actFor(game, id) {
  if (game.actor() !== id) return false;
  const v = game.view(id);
  if (game.phase === PHASE.REVOLT) game.declare(id, chooseRevolt(v));
  else if (game.phase === PHASE.TAX) game.giveBack(id, chooseGiveBack(v));
  else if (game.phase === PHASE.PLAY) {
    const pick = choosePlay(v);
    if (pick) game.play(id, pick);
    else game.pass(id);
  } else return false;
  return true;
}
