// DOM 에 붙이기. 그리는 글자는 view.js 가 만든다.

import { Table, ME, seatsHtml, topHtml, handHtml, promptText, rankingHtml, legendHtml, esc } from './view.js';
import { PHASE } from '../src/game.js';

const $ = (s) => document.querySelector(s);
let table = null;

$('#legend').innerHTML = legendHtml();

$('#setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  table = new Table({
    name: f.get('name'),
    count: Number(f.get('count')),
    rounds: Number(f.get('rounds')),
    delay: Number(f.get('delay')),
    onChange: draw,
  });
  $('#start').hidden = true;
  $('#table').hidden = false;
  draw();
  $('#prompt').focus();
});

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
});

$('#result').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b) return;
  if (b.dataset.do === 'next') { $('#result').close(); table.nextRound(); }
  if (b.dataset.do === 'again') {
    $('#result').close(); $('#table').hidden = true; $('#start').hidden = false; table = null;
    $('#setup button[type="submit"]').focus();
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
  if (v.actor !== ME || v.phase !== PHASE.PLAY) return;
  if (e.key === 'Enter') { e.preventDefault(); table.play(); }
  else if (e.key === ' ' && v.top) { e.preventDefault(); table.pass(); }
});

function actionsHtml(v) {
  if (v.actor !== ME) return '';
  if (v.phase === PHASE.REVOLT) {
    return '<button type="button" data-do="revolt" class="go">반란</button>'
      + '<button type="button" data-do="norevolt">그냥 둔다</button>';
  }
  if (v.phase === PHASE.TAX) return '<button type="button" data-do="give" class="go">돌려주기</button>';
  if (v.phase === PHASE.PLAY) {
    return '<button type="button" data-do="play" class="go">내기 <kbd>Enter</kbd></button>'
      + (v.top ? '<button type="button" data-do="pass">패스 <kbd>Space</kbd></button>' : '')
      + '<button type="button" data-do="hint" class="quiet">추천</button>';
  }
  return '';
}

function draw() {
  if (!table) return;
  const v = table.view();
  $('#round').textContent = `${v.round} / ${v.rounds} 라운드`;
  $('#seats').innerHTML = seatsHtml(v);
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
  $('#hand').classList.toggle('waiting', v.actor !== ME);
  if (keep) ($(keep) || $('#actions button') || $('#hand button.card'))?.focus();
  $('#log').innerHTML = v.log.slice(-14).map((l) => `<li>${esc(l)}</li>`).join('');
  // 기록 칸 안에서만 내린다. scrollIntoView 는 화면 전체를 끌어서, 기록이 맨 아래에
  // 있는 휴대폰에서는 봇이 둘 때마다 손패가 화면 밖으로 밀렸다
  const box = $('#log').parentElement;
  box.scrollTop = box.scrollHeight;

  const dlg = $('#result');
  if ((v.phase === PHASE.ROUND_END || v.phase === PHASE.GAME_END) && !dlg.open) {
    const end = v.phase === PHASE.GAME_END;
    const order = v.seats.slice().sort((a, b) => a.place - b.place)
      .map((s) => `<li>${esc(s.name)}</li>`).join('');
    dlg.innerHTML = `<h2 id="result-title">${end ? '항해 끝' : `${v.round}라운드 끝`}</h2>`
      + `<h3>이번 라운드 순서</h3><ol class="order">${order}</ol>`
      + `<h3>점수</h3>${rankingHtml(v)}`
      + (end ? '<button type="button" data-do="again" class="go">다시 하기</button>'
             : '<button type="button" data-do="next" class="go">다음 라운드</button>');
    dlg.showModal();
  }
}
