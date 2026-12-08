// 화면 그리기 (DOM 없이 HTML 글자만 만든다) 와 진행 (봇 차례 돌리기).
// DOM 에 붙이는 일은 ui.js 가 한다. 이 파일은 Node 검사에서 그대로 돈다.

import { Game, PHASE, RuleError, describe, cleanLevel } from '../src/game.js';
import { botStep, suggestPlay, playableIds } from '../src/bot.js';
import { CREW, WILD, MAX_RANK, readSet, beats } from '../src/cards.js';
import { artSvg } from './art.js';

export const ME = 'me';
const BOT_NAMES = ['바다표범', '갈매기', '고래', '문어', '해마', '가오리', '펠리컨'];

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function cardHtml(card, { selected = false, small = false, button = true, no = false } = {}) {
  const wild = card.rank === WILD;
  const label = wild ? '★' : card.rank;
  // 덱에 그 서열이 몇 장 있나 = 점 개수 (피라미드). 앵무새는 점 없음
  const pips = wild ? '' : '<i></i>'.repeat(card.rank);
  const cls = ['card', `r${card.rank}`, wild ? 'wild' : '', selected ? 'sel' : '', small ? 'small' : '', no ? 'no' : '']
    .filter(Boolean).join(' ');
  const inner = `<b class="num">${label}</b>${artSvg(card.rank)}<span class="crew">${CREW[card.rank]}</span>`
    + `<span class="pips" aria-hidden="true">${pips}</span>`;
  const aria = `${CREW[card.rank]} ${wild ? '만능' : card.rank}${no ? ', 지금은 못 냄' : ''}`;
  return button
    ? `<button type="button" class="${cls}" data-id="${card.id}" aria-pressed="${selected}" aria-label="${aria}">${inner}</button>`
    : `<span class="${cls}" aria-label="${aria}">${inner}</span>`;
}

export function seatsHtml(v) {
  return v.seats.map((s) => {
    const cls = ['seat', s.id === v.actor ? 'turn' : '', s.id === v.me ? 'mine' : '', s.place ? 'out' : '',
      v.top && v.top.by === s.id ? 'last' : ''].filter(Boolean).join(' ');
    const state = s.place ? `${s.place}등` : `${s.count}장`;
    return `<li class="${cls}" data-id="${esc(s.id)}">`
      + `<span class="title">${s.title}</span>`
      + `<span class="who">${esc(s.name)}</span>`
      + `<span class="left">${state}</span>`
      + `<span class="score">${s.score}점</span></li>`;
  }).join('');
}

export function topHtml(v) {
  if (v.phase === PHASE.REVOLT) return '<p class="calm">반란을 외칠지 정하는 중</p>';
  if (v.phase === PHASE.TAX) return '<p class="calm">세금을 주고받는 중</p>';
  if (!v.top) {
    const lead = v.seats.find((s) => s.id === v.turn);
    return `<p class="calm">새 판: ${lead ? esc(lead.name) : ''}</p>`;
  }
  const by = v.seats.find((s) => s.id === v.top.by);
  // 6장부터는 겹쳐 놓는다. 최대 14장(12 열두 장과 앵무새 2장)도 휴대폰 폭에 들어간다
  return `<div class="played${v.top.cards.length > 5 ? ' many' : ''}">${v.top.cards.map((c) => cardHtml(c, { button: false })).join('')}</div>`
    + `<p class="by">${esc(by ? by.name : '')}: ${describe(v.top)}</p>`;
}

export function handHtml(v, selected) {
  const mine = v.actor === v.me && v.phase === PHASE.PLAY;
  const can = mine ? playableIds(v) : null;
  return v.hand.map((c) => cardHtml(c, { selected: selected.has(c.id), no: mine && !can.has(c.id) })).join('');
}

/** 고른 카드로 지금 단추(내기, 돌려주기)를 눌러도 되나 */
export function selectionOk(v, selected) {
  if (v.actor !== v.me) return false;
  if (v.phase === PHASE.TAX) return selected.size === v.giveBack.count;
  return v.phase === PHASE.PLAY && beats(readSet(v.hand.filter((c) => selected.has(c.id))), v.top);
}

/**
 * 자동 패스를 걸 판이면 그 판의 이름, 아니면 null (12-08).
 * 이름이 바뀌면 걸어 둔 것을 버린다. 온라인은 서버 움직임 횟수(step)까지 넣는다.
 * 보낸 동작의 답을 기다리는 중(inFlight)이면 걸지 않는다. 안 그러면 서버가 늦을 때 패스가 겹쳐 갔다
 */
export function autoPassKey(v, { inFlight = false, step = null } = {}) {
  if (inFlight || !v || v.actor !== v.me || v.phase !== PHASE.PLAY || !v.top) return null;
  if (playableIds(v).size > 0) return null;
  return `${step ?? ''}|${v.round}|${v.log.length}|${v.top.rank}|${v.top.count}`;
}

/** 지금 사람이 할 일을 한 줄로 */
export function promptText(v, selected) {
  if (v.phase === PHASE.GAME_END) return '게임 끝';
  if (v.phase === PHASE.ROUND_END) return `${v.round}라운드 끝`;
  if (v.phase === PHASE.REVOLT && v.actor == null) return '앵무새 2장을 가진 사람이 반란을 외칠지 정하는 중';
  if (v.actor !== v.me) {
    const who = v.seats.find((s) => s.id === v.actor);
    return who ? `${who.name} 차례` : '';
  }
  if (v.phase === PHASE.REVOLT) return '앵무새 2장을 다 가졌습니다. 반란을 외치면 이번 라운드 세금이 없어집니다';
  if (v.phase === PHASE.TAX) {
    return `받은 카드를 보고 돌려줄 카드 ${v.giveBack.count}장을 고르세요 (${selected.size}/${v.giveBack.count})`;
  }
  if (selected.size === 0) {
    if (!v.top) return '내 차례. 같은 서열끼리 골라 새 판을 여세요';
    return playableIds(v).size
      ? `내 차례. ${describe(v.top)}보다 센 ${v.top.count}장`
      : '낼 수 있는 묶음이 없어 저절로 패스합니다';
  }
  const set = readSet(v.hand.filter((c) => selected.has(c.id)));
  if (!set) return '같은 서열끼리만 낼 수 있습니다';
  if (v.top && set.rank >= v.top.rank && set.rank !== WILD) return `${v.top.rank}보다 작은 숫자를 고르세요`;
  // 서열은 세지만 장수를 못 채우는 카드 (2장 판에 3 한 장)
  const can = playableIds(v);
  if (v.hand.some((c) => selected.has(c.id) && !can.has(c.id))) return `이 카드로는 ${v.top.count}장을 채울 수 없습니다`;
  if (v.top && set.count < v.top.count) return `${v.top.count - set.count}장 더 고르세요`;
  if (v.top && set.count > v.top.count) return `${v.top.count}장만 고르세요`;
  if (!beats(set, v.top)) return '앵무새는 다른 카드와 함께 내야 합니다';
  return `${describe(set)} 고름`;
}

export function rankingHtml(v) {
  return '<ol class="rank">' + v.ranking.map((r) =>
    `<li${r.id === v.me ? ' class="mine"' : ''}><span>${esc(r.name)}</span><b>${r.score}점</b></li>`).join('') + '</ol>';
}

export function legendHtml() {
  const rows = [];
  for (let r = 1; r <= MAX_RANK; r++) rows.push(`<li>${artSvg(r)}<b>${r}</b> ${CREW[r]} <small>${r}장</small></li>`);
  rows.push(`<li>${artSvg(WILD)}<b>★</b> ${CREW[WILD]} <small>2장, 만능</small></li>`);
  return `<ol class="legend">${rows.join('')}</ol>`;
}

/**
 * 게임 진행. 사람 한 명 + 봇. 봇 차례는 `schedule` 로 늦춰 하나씩 돈다.
 * schedule(fn, ms) 를 주입한다 - 화면은 setTimeout, 검사는 바로 부른다.
 */
export class Table {
  constructor({ name = '나', count = 5, rounds = 5, strip = true, level = 'normal', rng = Math.random, schedule, delay = 650,
                onChange = () => {} }) {
    const players = [{ id: ME, name: String(name).trim().slice(0, 12) || '나' }];
    this.level = cleanLevel(level);
    for (let i = 0; i < count - 1; i++) players.push({ id: `b${i}`, name: BOT_NAMES[i], bot: true, level: this.level });
    this.game = new Game({ players, rounds, rng, strip });
    this.selected = new Set();
    this.error = '';
    this.schedule = schedule || ((fn, ms) => setTimeout(fn, ms));
    this.delay = delay;
    this.onChange = onChange;
    this.pending = false;
    this.kick();
  }

  view() {
    return this.game.view(ME);
  }

  toggle(id) {
    if (this.game.actor() !== ME) return;
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.error = '';
    this.onChange();
  }

  hint() {
    const v = this.view();
    if (v.actor !== ME || v.phase !== PHASE.PLAY) return;
    const pick = suggestPlay(v);
    this.selected = new Set(pick || []);
    this.error = pick ? '' : '낼 수 있는 묶음이 없습니다. 패스하세요';
    this.onChange();
  }

  act(fn) {
    try {
      fn();
      this.selected.clear();
      this.error = '';
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      this.error = e.message;
    }
    this.onChange();
    this.kick();
  }

  play() { this.act(() => this.game.play(ME, [...this.selected])); }
  pass() { this.act(() => this.game.pass(ME)); }
  giveBack() { this.act(() => this.game.giveBack(ME, [...this.selected])); }
  revolt(yes) { this.act(() => this.game.declare(ME, yes)); }
  nextRound() { this.act(() => this.game.nextRound()); }

  /** 봇 차례면 하나 움직이고 다시 부른다 */
  kick() {
    if (this.pending) return;
    const a = this.game.actor();
    if (a == null || a === ME) return;
    this.pending = true;
    this.schedule(() => {
      this.pending = false;
      botStep(this.game);
      this.onChange();
      this.kick();
    }, this.delay);
  }
}
