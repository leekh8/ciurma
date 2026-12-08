// DOM 에 붙이기. 그리는 글자는 view.js 가 만든다.
// table 은 혼자 하기(Table) 또는 온라인 방(NetTable). 둘은 같은 모양이다.

import { Table, seatsHtml, topHtml, handHtml, promptText, rankingHtml, legendHtml, selectionOk, cardHtml, esc, autoPassKey } from './view.js';
import { NetTable } from './net.js';
import { PHASE, cleanLevel, LEVEL_NAME } from '../src/game.js';
import { loadRecord, saveGame, clearRecord, gameFromView, summarize, recordHtml } from './record.js';
import { diffTable, flyIn, sweepAway, revoltBanner } from './motion.js';

const $ = (s) => document.querySelector(s);
let table = null;
let online = false;
let snap = null;       // 연출: 지난번 그린 가운데, 반란 (diffTable)
let motionFor = null;  // snap 을 만든 table. 새 게임이면 처음부터

$('#legend').innerHTML = legendHtml();
$('#crew').innerHTML = [1, 7, 12, 13].map((rank) => cardHtml({ id: 0, rank }, { button: false })).join('');

// 같은 내용을 다시 쓰면 스크린리더가 또 읽는다. 바뀐 것만 쓴다
const last = new WeakMap();
function put(el, html) {
  if (last.get(el) === html) return;
  last.set(el, html);
  el.innerHTML = html;
}

// 링크로 들어왔으면 방 코드를 채운다 (?room=ABCDE)
const linkCode = new URLSearchParams(location.search).get('room');
if (linkCode) $('#setup').code.value = linkCode.toUpperCase().slice(0, 5);

// 사생활 보호 모드 등에서는 localStorage 를 부르기만 해도 예외가 난다. 그때는 전적 없이 한다
const store = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();

function drawRecord() {
  const rec = loadRecord(store);
  const s = summarize(rec.games);
  $('#tally').textContent = s.count ? `${s.count}게임, 1등 ${s.wins}회` : '';
  // 더 새 판이 쓴 전적은 못 읽고, 덮어쓰지도 않는다 (record.js saveGame)
  $('#stats').innerHTML = rec.newer
    ? '<p class="calm">더 새 판에서 저장한 전적이라 이 화면에서는 읽지 못합니다. 지우지 않고 그대로 둡니다</p>'
    : recordHtml(s);
  $('#wipe').hidden = s.count === 0 && !rec.newer;
}
drawRecord();
$('#wipe').addEventListener('click', () => {
  if (!confirm('이 기기에 저장한 전적을 모두 지울까요?')) return;
  clearRecord(store);
  drawRecord();
});

/** 게임이 끝나면 한 번 저장한다. 온라인은 서버가 붙인 게임 이름으로 다시 붙어도 한 번만 */
function recordEnd(v) {
  if (table.recorded) return;
  table.recorded = true;
  let meta;
  if (online) {
    const r = table.room || {};
    const id = typeof r.gid === 'string' && /^[0-9a-f]{16}$/.test(r.gid)
      ? `on:${r.gid}` : `on:${String(r.code || '').slice(0, 5)}:${v.ranking.map((x) => x.score).join('-')}`;
    meta = { id, level: cleanLevel(r.level), online: true };
  } else {
    meta = { id: table.recordId, level: table.level, online: false };
  }
  saveGame(store, gameFromView(v, meta));
  drawRecord();
}

function randomId() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

let savedRoom = null;
try { savedRoom = JSON.parse(localStorage.getItem('ciurma.room') || 'null'); } catch { /* */ }
$('#resume').hidden = !savedRoom;

// 오프라인: 한 번 열면 화면 파일을 기기에 저장한다 (sw.js)
// 로컬 개발에서는 고친 것이 안 보이게 되니 끈다. 시험할 때만 ?sw 를 붙인다
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => { /* 저장 못 해도 게임은 된다 */ });
  navigator.serviceWorker.ready.then(() => {
    $('#offline').textContent = '이 기기에 저장됨. 인터넷이 없어도 혼자 하기를 할 수 있습니다';
  });
}

function show(which) {
  for (const id of ['start', 'lobby', 'table']) $(`#${id}`).hidden = id !== which;
}

function goOnline(start) {
  online = true;
  table = new NetTable({ onChange: draw });
  start(table);
  show('lobby');
  draw();
}

$('#setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const mode = e.submitter?.value || 'solo';
  const o = {
    name: f.name.value,
    count: Number(f.count.value),
    rounds: Number(f.rounds.value),
    strip: f.strip.checked,
    level: cleanLevel(f.level.value),
  };
  if (mode === 'solo') {
    online = false;
    table = new Table({ ...o, delay: Number(f.delay.value), onChange: draw });
    table.recordId = `solo:${randomId()}`;
    show('table');
    draw();
    $('#prompt').focus();
  } else if (mode === 'create') {
    goOnline((t) => t.create(o));
  } else {
    const code = f.code.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) { f.code.focus(); f.code.setCustomValidity('5자리 코드'); f.code.reportValidity(); return; }
    goOnline((t) => t.join({ code, name: o.name }));
  }
});
$('#setup').code.addEventListener('input', (e) => e.target.setCustomValidity(''));
// 폼의 첫 단추가 「혼자 하기」라 방 코드에서 Enter 를 누르면 그쪽이 눌린다. 들어가기로 잇는다
$('#setup').code.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  $('#setup button[value="join"]').click();
});

$('#resume-go').addEventListener('click', () => goOnline((t) => t.resume()));
$('#resume-drop').addEventListener('click', () => { localStorage.removeItem('ciurma.room'); $('#resume').hidden = true; });

$('#begin').addEventListener('click', () => table?.start());
$('#quit').addEventListener('click', () => leaveRoom());
$('#copy').addEventListener('click', async () => {
  const code = table?.room?.code;
  if (!code) return;
  const url = `${location.origin}${location.pathname}?room=${code}`;
  try { await navigator.clipboard.writeText(url); $('#copied').textContent = '링크를 복사했습니다'; }
  catch { $('#copied').textContent = url; }
});

/** 게임에서 나갈 때 공통. 걸어 둔 자동 패스와 연출이 붙잡은 옛 테이블을 놓는다 */
function dropTable() {
  cancelAutoPass();
  table = null;
  online = false;
  motionFor = null;
  snap = null;
}

function leaveRoom() {
  table?.leave?.();
  dropTable();
  $('#resume').hidden = true;
  show('start');
}

$('#hand').addEventListener('click', (e) => {
  const b = e.target.closest('button.card');
  if (!b || !table) return;
  table.toggle(Number(b.dataset.id));
  // 마우스로 고른 뒤 Enter 가 「내기」가 되게 카드에서 초점을 뺀다. 키보드와 터치는 그대로 둔다
  if (e.pointerType === 'mouse') $('#prompt').focus({ preventScroll: true });
});

// 작은 화면에서는 기록을 접어 둔다. 누르면 갑판 자리에 펼친다
$('#logs').addEventListener('click', (e) => {
  const on = $('#table').classList.toggle('showlog');
  e.target.setAttribute('aria-expanded', on);
  const box = $('#log').parentElement;
  box.scrollTop = box.scrollHeight;
});

$('#exit').addEventListener('click', () => {
  if (!confirm(online ? '방에서 나갈까요?' : '게임을 그만둘까요?')) return;
  if (online) return leaveRoom();
  dropTable();
  drawRecord();
  show('start');
});

$('#actions').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b || !table) return;
  const d = b.dataset.do;
  if (d === 'play') table.play();
  else if (d === 'pass') table.pass();
  else if (d === 'hint') table.hint();
  else if (d === 'give') table.giveBack();
  else if (d === 'revolt') table.revolt(true);
  else if (d === 'norevolt') table.revolt(false);
});

$('#result').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b) return;
  if (b.dataset.do === 'next') { $('#result').close(); table.nextRound(); }
  if (b.dataset.do === 'again') {
    $('#result').close();
    if (online) leaveRoom();
    else { dropTable(); show('start'); }
    drawRecord();
    $('#setup button[value="solo"]').focus();
  }
});

// Esc 로 결과 창을 닫으면 다음 라운드 단추가 사라진다. 닫지 않는다
$('#result').addEventListener('cancel', (e) => e.preventDefault());

// 키보드: Enter 내기, Space 패스(내 차례일 때만)
document.addEventListener('keydown', (e) => {
  if (!table || $('#table').hidden || e.target.closest('input, select, dialog')) return;
  // 단추 위에서는 브라우저 기본 동작(누르기)을 둔다. 한글 조합 중, 누르고 있는 키, 조합 키는 건너뛴다
  if (e.target.closest('button') || e.isComposing || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const v = table.view();
  if (!v || v.actor !== v.me || v.phase !== PHASE.PLAY) return;
  if (e.key === 'Enter') { e.preventDefault(); if (selectionOk(v, table.selected)) table.play(); }
  else if (e.key === ' ' && v.top) { e.preventDefault(); table.pass(); }
});

function actionsHtml(v) {
  if (v.actor !== v.me) return '';
  const off = selectionOk(v, table.selected) ? '' : ' disabled';
  if (v.phase === PHASE.REVOLT) {
    return '<button type="button" data-do="revolt" class="go">반란</button>'
      + '<button type="button" data-do="norevolt">그냥 둔다</button>';
  }
  if (v.phase === PHASE.TAX) return `<button type="button" data-do="give" class="go"${off}>돌려주기</button>`;
  if (v.phase === PHASE.PLAY) {
    return `<button type="button" data-do="play" class="go"${off}>내기 <kbd>Enter</kbd></button>`
      + (v.top ? '<button type="button" data-do="pass">패스 <kbd>Space</kbd></button>' : '')
      + '<button type="button" data-do="hint" class="quiet">추천</button>';
  }
  return '';
}

const NET_TEXT = {
  connecting: '서버에 붙는 중 (처음 깨울 때 30초쯤 걸릴 수 있습니다)',
  closed: '연결이 끊겼습니다. 다시 붙는 중',
  gone: '방이 사라졌습니다',
  replaced: '다른 창에서 이 자리로 들어왔습니다. 이 창은 멈춥니다',
  open: '',
};

const netText = () => (!navigator.onLine && ['connecting', 'closed'].includes(table.status)
  ? '인터넷 연결이 없습니다. 혼자 하기는 인터넷 없이도 됩니다' : NET_TEXT[table.status] || '');

function drawLobby() {
  const r = table.room;
  $('#code').textContent = r ? r.code : '…';
  $('#copy').disabled = !r;
  $('#lobby-error').textContent = table.error || netText();
  if (!r) { $('#members').innerHTML = ''; $('#begin').hidden = true; return; }
  const bots = r.count - r.players.length;
  $('#members').innerHTML = r.players.map((p) =>
    `<li>${esc(p.name)}${p.id === r.host ? ' <small>방장</small>' : ''}${p.id === table.me ? ' <small>나</small>' : ''}`
    + `${p.online ? '' : ' <small>끊김</small>'}</li>`).join('')
    + (bots > 0 ? `<li class="calm">봇 ${bots}명이 채움</li>` : '');
  $('#lobby-info').textContent = `${r.count}명, ${r.rounds}라운드${r.strip && r.count <= 5 ? ', 약한 카드 빼기' : ''}`
    + (bots > 0 ? `, 봇 ${LEVEL_NAME[cleanLevel(r.level)]}` : '');
  const host = r.host === table.me;
  $('#begin').hidden = !host;
  $('#lobby-info').textContent += host ? '' : '. 방장이 시작하기를 기다리는 중';
}

// 낼 묶음이 하나도 없으면 패스를 저절로 누른다 (12-08).
// 누가 1 을 내면 아무도 못 덮는데 매번 패스를 눌러야 넘어갔다.
// 바로 넘기면 무엇에 막혔는지 못 보니 잠깐 보여 주고 넘긴다.
// 🛑 그 사이 판이 바뀌면(온라인에서 다른 사람이 움직이면) 걸어 둔 것을 버린다.
//    온라인에서 보낸 동작의 답을 기다리는 동안(table.inFlight)은 걸지 않는다. 손으로 누른 패스도
//    같은 대기 상태를 쓰므로, 누르면 걸어 둔 것이 풀리고 겹쳐 가지 않는다 (12-08 codex 지적)
const AUTO_PASS_MS = 900;
let autoPass = null;
function cancelAutoPass() {
  if (autoPass) clearTimeout(autoPass.timer);
  autoPass = null;
}
function scheduleAutoPass(v) {
  const key = autoPassKey(v, table);
  if (autoPass && autoPass.key === key) return;
  cancelAutoPass();
  if (key === null) return;
  const t = table;
  autoPass = {
    key,
    timer: setTimeout(() => {
      autoPass = null;
      if (table === t && autoPassKey(t.view(), t) === key) t.pass();
    }, AUTO_PASS_MS),
  };
}

function draw() {
  if (!table) return;
  if (online && table.status === 'left') return;
  const v = table.view();
  if (!v) {
    // 온라인 대기실
    show('lobby');
    drawLobby();
    return;
  }
  show('table');
  $('#net').textContent = online ? netText() : '';
  $('#round').textContent = `${v.round} / ${v.rounds} 라운드${online && table.room ? `, 방 ${table.room.code}` : ''}`;
  $('#seats').innerHTML = seatsHtml(v);
  $('#seats').style.setProperty('--cols', v.seats.length > 4 ? Math.ceil(v.seats.length / 2) : v.seats.length);
  // 온라인: 접속이 끊긴 사람을 자리판에 표시한다 (그 사람 차례는 20초 뒤 봇이 둔다)
  if (online && table.room) {
    for (const p of table.room.players) {
      if (p.online && !p.left) continue;
      $(`#seats li[data-id="${p.id}"]`)?.classList.add('off');
    }
  }
  // 연출: 가운데가 바뀌기 전에 출발 자리(내 손패, 낸 사람 자리)와 옛 묶음을 잡아 둔다
  if (motionFor !== table) { motionFor = table; snap = null; }
  const ev = diffTable(snap, v);
  snap = ev.next;
  const from = new Map();
  if (ev.play && ev.play.by === v.me) {
    for (const b of $('#hand').querySelectorAll('button.card')) from.set(Number(b.dataset.id), b.getBoundingClientRect());
  }
  if (ev.clear) sweepAway($('#top .played'));
  put($('#top'), topHtml(v));
  if (ev.play) {
    const seat = [...$('#seats').children].find((li) => li.dataset.id === ev.play.by);
    const seatBox = seat ? seat.getBoundingClientRect() : null;
    flyIn([...$('#top').querySelectorAll('.played .card')], (el, i) => from.get(ev.play.ids[i]) || seatBox);
  }
  if (ev.revolt) {
    const who = v.seats.find((s) => s.id === ev.revolt.by);
    const name = who ? who.name : '';
    revoltBanner($('#table'), ev.revolt.flip ? `${name} 대반란! 자리가 뒤집혔다` : `${name} 반란! 이번 라운드 세금 없음`);
    if (ev.revolt.flip) {
      $('#seats').classList.add('flip');
      setTimeout(() => $('#seats').classList.remove('flip'), 800);
    }
  }
  put($('#prompt'), esc(promptText(v, table.selected)));
  $('#error').textContent = table.error;
  // 다시 그리면 단추가 새로 생겨 키보드 초점이 사라진다. 같은 카드나 같은 단추로 돌려놓는다
  const was = document.activeElement;
  const keep = was && was.closest('#hand, #actions')
    ? (was.dataset.id != null ? `#hand button[data-id="${was.dataset.id}"]` : `#actions button[data-do="${was.dataset.do}"]`)
    : null;
  $('#actions').innerHTML = actionsHtml(v);
  const got = new Set(v.giveBack ? v.giveBack.got : []);
  $('#hand').innerHTML = handHtml(v, table.selected);
  for (const b of $('#hand').querySelectorAll('button.card')) {
    if (got.has(Number(b.dataset.id))) b.classList.add('got');
    if (v.actor !== v.me) b.setAttribute('aria-disabled', 'true');
  }
  $('#hand').classList.toggle('waiting', v.actor !== v.me);
  if (keep) ($(`${keep}:not(:disabled)`) || $('#prompt')).focus({ preventScroll: true });
  $('#log').innerHTML = v.log.slice(-14).map((l) => `<li>${esc(l)}</li>`).join('');
  // 기록 칸 안에서만 내린다. scrollIntoView 는 화면 전체를 끌어서, 기록이 맨 아래에
  // 있는 휴대폰에서는 봇이 둘 때마다 손패가 화면 밖으로 밀렸다
  const box = $('#log').parentElement;
  box.scrollTop = box.scrollHeight;
  scheduleAutoPass(v);

  const dlg = $('#result');
  const ended = v.phase === PHASE.ROUND_END || v.phase === PHASE.GAME_END;
  // 온라인에서는 다른 사람이 「다음 라운드」를 누를 수 있다. 그러면 창을 닫는다
  if (!ended && dlg.open) dlg.close();
  if (v.phase === PHASE.GAME_END) recordEnd(v);
  if (ended && !dlg.open) {
    const end = v.phase === PHASE.GAME_END;
    const order = v.seats.slice().sort((a, b) => a.place - b.place)
      .map((s) => `<li>${esc(s.name)}</li>`).join('');
    dlg.innerHTML = `<h2 id="result-title">${end ? '항해 끝' : `${v.round}라운드 끝`}</h2>`
      + `<h3>이번 라운드 순서</h3><ol class="order">${order}</ol>`
      + `<h3>점수</h3>${rankingHtml(v)}`
      + (end ? `<button type="button" data-do="again" class="go">${online ? '방 나가기' : '다시 하기'}</button>`
             : '<button type="button" data-do="next" class="go">다음 라운드</button>');
    dlg.showModal();
  }
}
