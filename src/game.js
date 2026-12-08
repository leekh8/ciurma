// 게임 상태 기계. 반란 -> 세금 -> 내기 -> 라운드 끝.
// 화면은 view(id) 로만 본다. 남의 손패는 장수만 나간다.

import { makeDeck, shuffle, readSet, beats, strongFirst, WILD, WILD_COUNT, CREW, topRankFor, deckSize } from './cards.js';

export const PHASE = {
  REVOLT: 'revolt',
  TAX: 'tax',
  PLAY: 'play',
  ROUND_END: 'roundEnd',
  GAME_END: 'gameEnd',
};

export const MIN_PLAYERS = 4;

// 봇 수준. 화면, 서버가 받는 값은 이 목록으로만 거른다 (cleanLevel)
export const BOT_LEVELS = ['easy', 'normal', 'hard'];
export const LEVEL_NAME = { easy: '쉬움', normal: '보통', hard: '어려움' };
export function cleanLevel(v) {
  return typeof v === 'string' && BOT_LEVELS.includes(v) ? v : 'normal';
}
export const MAX_PLAYERS = 8;

export class RuleError extends Error {}

export function seatTitle(pos, n) {
  if (pos === 0) return '함장';
  if (pos === 1) return '부함장';
  if (pos === n - 1) return '막내';
  if (pos === n - 2) return '견습';
  return '선원';
}

export function describe(set) {
  return `${CREW[set.rank]}(${set.rank === WILD ? '만능' : set.rank}) ${set.count}장`;
}

export class Game {
  /**
   * @param {{players: {id:string,name:string,bot?:boolean}[], rounds?: number, rng?: () => number}} o
   */
  constructor({ players, rounds = 5, rng = Math.random, strip = true }) {
    if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
      throw new RuleError(`인원은 ${MIN_PLAYERS} ~ ${MAX_PLAYERS}명입니다`);
    }
    if (players.some((p) => typeof p.id !== 'string' || p.id === '')) throw new RuleError('id 는 빈 글자가 아니어야 합니다');
    const ids = new Set(players.map((p) => p.id));
    if (ids.size !== players.length) throw new RuleError('같은 id 가 둘입니다');
    if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 99) throw new RuleError('라운드는 1 ~ 99 입니다');
    this.players = new Map(players.map((p) => [p.id, { id: p.id, name: p.name, bot: !!p.bot,
      level: p.bot ? cleanLevel(p.level) : null, hand: [], score: 0 }]));
    this.rounds = rounds;
    // 4, 5명이면 약한 서열을 빼고 한다 (cards.js topRankFor)
    this.topRank = topRankFor(players.length, strip !== false);
    this.deckSize = deckSize(this.topRank);
    this.rng = rng;
    this.round = 0;
    this.seats = [];
    this.finish = [];
    this.log = [];
    this.history = []; // 라운드별 순위
    this.startRound();
  }

  // ---------------------------------------------------------------- 라운드

  startRound() {
    this.round += 1;
    const ids = [...this.players.keys()];
    this.seats = this.round === 1 ? shuffle(ids, this.rng) : this.finish.slice();
    this.finish = [];
    this.top = null;
    this.lastPlayer = null;
    this.passes = 0;
    this.turn = null;
    this.tax = [];
    this.revoltBy = null;
    this.revolt = null; // 이번 라운드에 외친 반란 (모두에게 알린 것)
    this.gone = new Array(WILD + 1).fill(0); // 이번 라운드에 낸 카드 수, 서열별 (모두가 본 것)
    for (const p of this.players.values()) p.hand = [];
    const deck = shuffle(makeDeck(this.topRank), this.rng);
    deck.forEach((c, i) => this.p(this.seats[i % this.seats.length]).hand.push(c));
    this.say(`${this.round}라운드 시작`);
    this.afterDeal();
  }

  /** 나눈 뒤: 첫 라운드는 바로 내기, 그 뒤는 반란 -> 세금 */
  afterDeal() {
    this.tax = [];
    this.revoltBy = null;
    if (this.round === 1) return this.beginPlay();
    const rebel = this.seats.find((id) => this.p(id).hand.filter((c) => c.rank === WILD).length === WILD_COUNT);
    if (rebel !== undefined) {
      this.revoltBy = rebel;
      this.phase = PHASE.REVOLT;
      return;
    }
    this.beginTax();
  }

  declare(id, yes) {
    this.need(PHASE.REVOLT);
    if (id !== this.revoltBy) throw new RuleError('반란을 외칠 수 있는 사람이 아닙니다');
    this.revoltBy = null;
    if (!yes) return this.beginTax();
    const n = this.seats.length;
    this.revolt = { by: id, flip: this.seats.indexOf(id) === n - 1 };
    if (this.revolt.flip) {
      this.seats.reverse();
      this.say(`${this.name(id)} 대반란! 자리가 뒤집혔다. 세금 없음`);
    } else {
      this.say(`${this.name(id)} 반란! 이번 라운드 세금 없음`);
    }
    this.beginPlay();
  }

  beginTax() {
    const n = this.seats.length;
    const pairs = [
      [this.seats[n - 1], this.seats[0], 2],
      [this.seats[n - 2], this.seats[1], 1],
    ];
    this.tax = [];
    for (const [poor, rich, k] of pairs) {
      const give = strongFirst(this.p(poor).hand.filter((c) => c.rank !== WILD)).slice(0, k);
      this.move(poor, rich, give);
      // 줄 카드가 없으면(앵무새뿐) 돌려받을 것도 없다
      this.tax.push({ from: rich, to: poor, count: give.length, got: give.map((c) => c.id), done: give.length === 0 });
      this.say(`${this.name(poor)} -> ${this.name(rich)} 세금 ${give.length}장`);
    }
    this.phase = PHASE.TAX;
    if (this.tax.every((x) => x.done)) this.beginPlay();
  }

  giveBack(id, cardIds) {
    this.need(PHASE.TAX);
    const t = this.tax.find((x) => x.from === id && !x.done);
    if (!t) throw new RuleError('돌려줄 차례가 아닙니다');
    const cards = this.take(id, cardIds);
    if (cards.length !== t.count) throw new RuleError(`${t.count}장을 골라야 합니다`);
    this.move(id, t.to, cards);
    t.done = true;
    this.say(`${this.name(id)} -> ${this.name(t.to)} ${cards.length}장 돌려줌`);
    if (this.tax.every((x) => x.done)) this.beginPlay();
  }

  beginPlay() {
    this.phase = PHASE.PLAY;
    this.top = null;
    this.lastPlayer = null;
    this.passes = 0;
    this.turn = this.seats[0];
  }

  // ---------------------------------------------------------------- 내기

  active() {
    return this.seats.filter((id) => !this.finish.includes(id));
  }

  isActive(id) {
    return id != null && !this.finish.includes(id);
  }

  nextActive(id) {
    const n = this.seats.length;
    const i = this.seats.indexOf(id);
    for (let k = 1; k <= n; k++) {
      const c = this.seats[(i + k) % n];
      if (this.isActive(c)) return c;
    }
    return null;
  }

  play(id, cardIds) {
    this.need(PHASE.PLAY);
    if (id !== this.turn) throw new RuleError('차례가 아닙니다');
    const cards = this.take(id, cardIds);
    const set = readSet(cards);
    if (!set) throw new RuleError('같은 서열끼리만 낼 수 있습니다 (앵무새는 아무 서열)');
    if (this.top && set.count !== this.top.count) throw new RuleError(`${this.top.count}장을 내야 합니다`);
    if (!beats(set, this.top)) throw new RuleError('앞 묶음보다 센 서열(작은 숫자)을 내야 합니다');

    const hand = this.p(id).hand;
    const ids = new Set(cards.map((c) => c.id));
    this.p(id).hand = hand.filter((c) => !ids.has(c.id));
    for (const c of cards) this.gone[c.rank] += 1;
    this.top = { ...set, cards, by: id };
    this.lastPlayer = id;
    this.passes = 0;
    this.say(`${this.name(id)}: ${describe(set)}`);

    if (this.p(id).hand.length === 0) {
      this.finish.push(id);
      this.say(`${this.name(id)} ${this.finish.length}등으로 손패를 비움`);
    }
    const left = this.active();
    if (left.length === 1) {
      this.finish.push(left[0]);
      return this.endRound();
    }
    this.turn = this.nextActive(id);
  }

  pass(id) {
    this.need(PHASE.PLAY);
    if (id !== this.turn) throw new RuleError('차례가 아닙니다');
    if (!this.top) throw new RuleError('여는 사람은 패스할 수 없습니다');
    this.passes += 1;
    this.say(`${this.name(id)} 패스`);
    const a = this.active().length;
    const needed = this.isActive(this.lastPlayer) ? a - 1 : a;
    if (this.passes >= needed) {
      const lead = this.isActive(this.lastPlayer) ? this.lastPlayer : this.nextActive(this.lastPlayer);
      this.top = null;
      this.passes = 0;
      this.turn = lead;
      this.say(`판이 넘어감. 새 판: ${this.name(lead)}`);
      return;
    }
    this.turn = this.nextActive(id);
  }

  endRound() {
    const n = this.finish.length;
    this.finish.forEach((id, i) => { this.p(id).score += n - 1 - i; });
    this.history.push(this.finish.slice());
    this.turn = null;
    this.top = null;
    this.phase = this.round >= this.rounds ? PHASE.GAME_END : PHASE.ROUND_END;
    this.say(`${this.round}라운드 끝: ${this.finish.map((id) => this.name(id)).join(' > ')}`);
  }

  nextRound() {
    this.need(PHASE.ROUND_END);
    this.startRound();
  }

  // ---------------------------------------------------------------- 보기

  /** 지금 움직여야 하는 사람 */
  actor() {
    if (this.phase === PHASE.REVOLT) return this.revoltBy;
    if (this.phase === PHASE.TAX) return (this.tax.find((x) => !x.done) || {}).from ?? null;
    if (this.phase === PHASE.PLAY) return this.turn;
    return null;
  }

  ranking() {
    return [...this.players.values()]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({ id: p.id, name: p.name, score: p.score }));
  }

  view(id) {
    const n = this.seats.length;
    const me = this.players.get(id);
    const myTax = this.tax.find((x) => x.from === id && !x.done) || null;
    // 반란을 정하는 동안 누가 정하는지 알려 주면 앵무새 2장이 어디 있는지 드러난다.
    // 외치면 그때 알린다 (로그)
    const hidden = this.phase === PHASE.REVOLT && id !== this.revoltBy;
    const actor = hidden ? null : this.actor();
    return {
      phase: this.phase,
      round: this.round,
      rounds: this.rounds,
      topRank: this.topRank,
      deckSize: this.deckSize,
      turn: this.turn,
      actor,
      me: id,
      hand: me ? strongFirst(me.hand).map((c) => ({ ...c })) : [],
      top: this.top ? { rank: this.top.rank, count: this.top.count, by: this.top.by,
                        cards: this.top.cards.map((c) => ({ ...c })) } : null,
      seats: this.seats.map((pid, pos) => {
        const p = this.p(pid);
        const place = this.finish.indexOf(pid);
        return { id: pid, name: p.name, bot: p.bot, count: p.hand.length, score: p.score,
                 title: seatTitle(pos, n), place: place < 0 ? null : place + 1 };
      }),
      canRevolt: this.phase === PHASE.REVOLT && this.revoltBy === id,
      giveBack: myTax ? { count: myTax.count, got: myTax.got.slice(), to: myTax.to } : null,
      log: this.log.slice(-40),
      // 모두가 본 것만: 이번 라운드에 낸 카드 수, 지난 라운드 순서, 외친 반란
      gone: this.gone.slice(),
      history: this.history.map((order) => order.slice()),
      revolt: this.revolt ? { ...this.revolt } : null,
      ranking: this.ranking(),
    };
  }

  // ---------------------------------------------------------------- 안쪽

  p(id) {
    const p = this.players.get(id);
    if (!p) throw new RuleError('없는 사람입니다');
    return p;
  }

  name(id) {
    return this.players.get(id)?.name ?? String(id);
  }

  need(phase) {
    if (this.phase !== phase) throw new RuleError(`지금은 그 일을 할 때가 아닙니다 (${this.phase})`);
  }

  /** 손패에서 고른 카드를 찾는다. 빼지는 않는다 */
  take(id, cardIds) {
    if (!Array.isArray(cardIds) || cardIds.length === 0) throw new RuleError('카드를 고르세요');
    if (new Set(cardIds).size !== cardIds.length) throw new RuleError('같은 카드를 두 번 골랐습니다');
    const hand = this.p(id).hand;
    return cardIds.map((cid) => {
      const c = hand.find((x) => x.id === cid);
      if (!c) throw new RuleError('손에 없는 카드입니다');
      return c;
    });
  }

  move(from, to, cards) {
    const ids = new Set(cards.map((c) => c.id));
    this.p(from).hand = this.p(from).hand.filter((c) => !ids.has(c.id));
    this.p(to).hand.push(...cards);
  }

  say(s) {
    this.log.push(s);
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
  }
}
