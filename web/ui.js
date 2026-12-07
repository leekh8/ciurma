// DOM 에 붙이기. 그리는 글자는 view.js 가 만든다.
// table 은 혼자 하기(Table) 또는 온라인 방(NetTable). 둘은 같은 모양이다.

import { Table, seatsHtml, topHtml, handHtml, promptText, rankingHtml, legendHtml, esc } from './view.js';
import { NetTable } from './net.js';
import { PHASE } from '../src/game.js';

const $ = (s) => document.querySelector(s);
let table = null;
let online = false;

$('#legend').innerHTML = legendHtml();

// 링크로 들어왔으면 방 코드를 채운다 (?room=ABCDE)
const linkCode = new URLSearchParams(location.search).get('room');
if (linkCode) $('#setup').code.value = linkCode.toUpperCase().slice(0, 5);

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
  };
  if (mode === 'solo') {
    online = false;
    table = new Table({ ...o, delay: Number(f.delay.value), onChange: draw });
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

function leaveRoom() {
  table?.leave?.();
  table = null;
  online = false;
  $('#resume').hidden = true;
  show('start');
}

$('#hand').addEventListener('click', (e) => {
  const b = e.target.closest('button.card');
  if (b && table) table.toggle(Number(b.dataset.id));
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
  else if (d === 'quit') leaveRoom();
});

$('#result').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b) return;
  if (b.dataset.do === 'next') { $('#result').close(); table.nextRound(); }
  if (b.dataset.do === 'again') {
    $('#result').close();
    if (online) leaveRoom();
    else { table = null; show('start'); }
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
  if (e.key === 'Enter') { e.preventDefault(); table.play(); }
  else if (e.key === ' ' && v.top) { e.preventDefault(); table.pass(); }
});

function actionsHtml(v) {
  const quit = online ? '<button type="button" data-do="quit" class="quiet">나가기</button>' : '';
  if (v.actor !== v.me) return quit;
  if (v.phase === PHASE.REVOLT) {
    return '<button type="button" data-do="revolt" class="go">반란</button>'
      + '<button type="button" data-do="norevolt">그냥 둔다</button>' + quit;
  }
  if (v.phase === PHASE.TAX) return '<button type="button" data-do="give" class="go">돌려주기</button>' + quit;
  if (v.phase === PHASE.PLAY) {
    return '<button type="button" data-do="play" class="go">내기 <kbd>Enter</kbd></button>'
      + (v.top ? '<button type="button" data-do="pass">패스 <kbd>Space</kbd></button>' : '')
      + '<button type="button" data-do="hint" class="quiet">추천</button>' + quit;
  }
  return quit;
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
  $('#lobby-info').textContent = `${r.count}명, ${r.rounds}라운드${r.strip && r.count <= 5 ? ', 약한 카드 빼기' : ''}`;
  const host = r.host === table.me;
  $('#begin').hidden = !host;
  $('#lobby-info').textContent += host ? '' : '. 방장이 시작하기를 기다리는 중';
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
  // 온라인: 접속이 끊긴 사람을 자리판에 표시한다 (그 사람 차례는 20초 뒤 봇이 둔다)
  if (online && table.room) {
    for (const p of table.room.players) {
      if (p.online && !p.left) continue;
      $(`#seats li[data-id="${p.id}"]`)?.classList.add('off');
    }
  }
  $('#top').innerHTML = topHtml(v);
  $('#prompt').textContent = promptText(v, table.selected);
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
  }
  $('#hand').classList.toggle('waiting', v.actor !== v.me);
  if (keep) ($(keep) || $('#actions button') || $('#hand button.card'))?.focus();
  $('#log').innerHTML = v.log.slice(-14).map((l) => `<li>${esc(l)}</li>`).join('');
  // 기록 칸 안에서만 내린다. scrollIntoView 는 화면 전체를 끌어서, 기록이 맨 아래에
  // 있는 휴대폰에서는 봇이 둘 때마다 손패가 화면 밖으로 밀렸다
  const box = $('#log').parentElement;
  box.scrollTop = box.scrollHeight;

  const dlg = $('#result');
  const ended = v.phase === PHASE.ROUND_END || v.phase === PHASE.GAME_END;
  // 온라인에서는 다른 사람이 「다음 라운드」를 누를 수 있다. 그러면 창을 닫는다
  if (!ended && dlg.open) dlg.close();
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
