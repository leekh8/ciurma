// 온라인 방 연결. Table(혼자 하기)과 같은 모양이라 ui.js 는 둘을 같은 식으로 다룬다.
//   view()  selected  error  toggle  hint  play  pass  giveBack  revolt  nextRound
// 상태는 서버가 들고 있고, 여기는 받은 view 를 들고 있다가 동작만 보낸다.

import { PHASE } from '../src/game.js';
import { suggestPlay } from '../src/bot.js';

// GitHub Pages 처럼 서버가 없는 주소에서 열면 이 서버에 붙는다
// 🛑 btbe 가 없는 ciurma.onrender.com 은 이 프로젝트의 서비스가 아니다
export const REMOTE_WS = 'wss://ciurma-btbe.onrender.com/ws';
const SAVE = 'ciurma.room';

export function wsUrl(loc = location) {
  if (/\.github\.io$/.test(loc.hostname)) return REMOTE_WS;
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}

export class NetTable {
  /**
   * @param {object} o
   *   socket   () => WebSocket 비슷한 것 (검사용으로 바꿔 끼운다)
   *   store    localStorage 비슷한 것
   *   onChange 다시 그리기
   */
  constructor({ socket, store = globalThis.localStorage, onChange = () => {} } = {}) {
    this.makeSocket = socket || (() => new WebSocket(wsUrl()));
    this.store = store;
    this.onChange = onChange;
    this.selected = new Set();
    this.error = '';
    this.state = null;   // 게임 view
    this.room = null;    // 방 정보 (대기실, 게임 공통)
    this.me = null;
    this.status = 'connecting';
    this.tries = 0;
    this.closedByMe = false;
    this.step = null;     // 서버가 붙인 게임 움직임 횟수. 동작에 실어 보낸다
    this.inFlight = false; // 보낸 동작의 답(새 state, error)을 기다리는 중
  }

  // ---------------------------------------------------------- 연결

  connect(first) {
    if (this.closedByMe) return;
    this.status = 'connecting';
    this.inFlight = false;
    const ws = this.makeSocket();
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.status = 'open';
      // 저장해 둔 방이 있으면 그 자리로, 없으면 처음 하려던 일(만들기, 들어가기)
      const saved = this.saved();
      if (saved) this.raw({ t: 'resume', code: saved.code, token: saved.token });
      else if (first) { this.raw(first); first = null; }
      else { this.status = 'gone'; this.error = '돌아갈 방이 없습니다'; }
      this.onChange();
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.receive(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.inFlight = false; // 끊기면 답이 안 온다. 다시 붙은 뒤의 state 로 새로 정한다
      if (this.status === 'gone' || this.status === 'left' || this.status === 'replaced') return this.onChange();
      // 다른 탭이 같은 자리를 가져갔다: 다시 붙으면 서로 끊는다
      if (ev && ev.code === 4001) { this.status = 'replaced'; return this.onChange(); }
      this.status = 'closed';
      this.onChange();
      if (this.closedByMe) return;
      // 끊기면 다시 붙는다 (Render 무료 서버는 처음 깨울 때 수십 초 걸린다)
      const ms = Math.min(15000, 1000 * 2 ** this.tries++);
      this.retry = setTimeout(() => { this.retry = null; this.connect(first); }, ms);
    };
  }

  receive(m) {
    if (m.t === 'joined') {
      this.me = m.me;
      this.tries = 0;
      this.store?.setItem(SAVE, JSON.stringify({ code: m.code, token: m.token }));
    } else if (m.t === 'lobby') {
      this.room = m.room;
      this.me = m.me ?? this.me;
      this.state = null;
    } else if (m.t === 'state') {
      const old = this.state;
      // 남이 끊겨서 다시 보낸 state 는 움직임 횟수가 같다. 그때는 계속 답을 기다린다
      const step = Number.isInteger(m.step) ? m.step : null;
      if (step === null || step !== this.step) this.inFlight = false;
      this.step = step;
      this.room = m.room;
      this.state = m.view;
      const v = m.view;
      // 라운드, 단계가 바뀌었거나 내 차례가 아니면 고른 것을 비운다 (다음 라운드에
      // 같은 id 를 다시 받으면 옛 선택이 남았다). 손에 없는 카드도 뺀다
      if (!old || old.round !== v.round || old.phase !== v.phase || v.actor !== v.me) this.selected.clear();
      const have = new Set(v.hand.map((c) => c.id));
      for (const id of [...this.selected]) if (!have.has(id)) this.selected.delete(id);
    } else if (m.t === 'error') {
      this.inFlight = false;
      this.error = m.msg;
    } else if (m.t === 'gone') {
      // 저장해 둔 방이 없어졌다. 새 방을 만들지 않고 알린다
      this.store?.removeItem(SAVE);
      this.status = 'gone';
      this.inFlight = false;
      this.state = null;
      this.room = null;
      this.selected.clear();
      this.error = '방이 사라졌습니다. 처음 화면에서 다시 시작하세요';
    } else if (m.t === 'replaced') {
      this.status = 'replaced';
      this.error = '다른 창에서 이 자리로 들어왔습니다. 이 창은 멈춥니다';
    } else if (m.t === 'left') {
      this.store?.removeItem(SAVE);
      this.status = 'left';
    }
    this.onChange();
  }

  saved() {
    try { return JSON.parse(this.store?.getItem(SAVE) || 'null'); } catch { return null; }
  }

  raw(m) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  // 새로 만들거나 들어갈 때는 저장해 둔 옛 방을 버린다. 안 버리면 붙자마자 옛 방으로 돌아간다
  create(o) {
    this.store?.removeItem(SAVE);
    this.connect({ t: 'create', name: o.name, count: o.count, rounds: o.rounds, strip: o.strip, level: o.level });
  }
  join(o) {
    this.store?.removeItem(SAVE);
    this.connect({ t: 'join', code: o.code, name: o.name });
  }
  resume() { this.connect(null); }
  start() { this.error = ''; if (!this.raw({ t: 'start' })) this.error = '아직 서버에 붙지 않았습니다'; this.onChange(); }
  settings(o) { this.raw({ t: 'settings', ...o }); }
  leave() {
    this.raw({ t: 'leave' });
    this.store?.removeItem(SAVE);
    this.closedByMe = true;
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    try { this.ws?.close(); } catch { /* */ }
  }

  // ---------------------------------------------------------- Table 과 같은 모양

  view() { return this.state; }

  toggle(id) {
    const v = this.state;
    if (!v || v.actor !== v.me) return;
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.error = '';
    this.onChange();
  }

  hint() {
    const v = this.state;
    if (!v || v.actor !== v.me || v.phase !== PHASE.PLAY) return;
    const pick = suggestPlay(v);
    this.selected = new Set(pick || []);
    this.error = pick ? '' : '낼 수 있는 묶음이 없습니다. 패스하세요';
    this.onChange();
  }

  send(a, extra = {}) {
    // 🛑 답을 기다리는 동안 누른 것은 버린다. 서버가 늦으면 자동 패스와 손 패스가 겹쳐
    //    같은 패스가 여러 번 갔다 (12-08 codex 지적)
    if (this.inFlight) return;
    const step = this.step === null ? {} : { step: this.step };
    // 끊긴 동안 누른 것은 쌓지 않는다. 다시 붙은 뒤의 상황과 안 맞을 수 있다
    if (!this.raw({ t: 'act', a, ...extra, ...step })) {
      this.error = '연결이 끊겨 보내지 못했습니다. 다시 붙는 중';
      return this.onChange();
    }
    this.inFlight = true;
    this.error = '';
    // 고른 카드는 그대로 둔다. 서버가 거절하면 다시 고를 필요가 없고,
    // 받아들이면 다음 state 에서 손에 없는 카드가 빠진다
    if (a !== 'play' && a !== 'give') this.selected.clear();
    this.onChange();
  }

  play() { this.send('play', { ids: [...this.selected] }); }
  pass() { this.send('pass'); }
  giveBack() { this.send('give', { ids: [...this.selected] }); }
  revolt(yes) { this.send('revolt', { yes }); }
  nextRound() { this.send('next'); }
}
