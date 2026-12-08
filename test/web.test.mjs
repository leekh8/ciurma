import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Table, ME, esc, cardHtml, seatsHtml, handHtml, promptText, topHtml, rankingHtml, selectionOk, autoPassKey } from '../web/view.js';
import { playableIds, suggestPlay, choosePlay } from '../src/bot.js';
import { PHASE } from '../src/game.js';
import { seeded, WILD } from '../src/cards.js';
import { resolve, makeServer } from '../server/static.mjs';

// 봇 차례를 줄 세워 하나씩 돌린다 (setTimeout 대신)
function queue() {
  const q = [];
  const schedule = (fn) => q.push(fn);
  const run = (limit = 100000) => { let n = 0; while (q.length && n++ < limit) q.shift()(); return n; };
  return { schedule, run, q };
}

test('이름은 HTML 로 새지 않는다', () => {
  assert.equal(esc('<img src=x onerror=1>&"\''), '&lt;img src=x onerror=1&gt;&amp;&quot;&#39;');
  const t = new Table({ name: '<b>x</b>', count: 4, rng: seeded(1), schedule: () => {} });
  const v = t.view();
  const outs = {
    자리: seatsHtml(v),
    점수: rankingHtml(v),
    여는사람: topHtml({ ...v, phase: 'play', top: null, turn: ME }),
    낸사람: topHtml({ ...v, phase: 'play', top: { rank: 5, count: 1, by: ME, cards: [{ id: 1, rank: 5 }] } }),
  };
  for (const [k, html] of Object.entries(outs)) {
    assert.ok(!html.includes('<b>x</b>'), k);
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'), k);
  }
});

test('카드 그림: 13종 모두 있고 서로 다르다, 스크립트와 바깥 주소가 없다', async () => {
  const { ART, artSvg } = await import('../web/art.js');
  const keys = Object.keys(ART).map(Number).sort((a, b) => a - b);
  assert.deepEqual(keys, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.equal(new Set(Object.values(ART)).size, 13);
  for (const k of keys) {
    const s = artSvg(k);
    assert.match(s, /^<svg class="art" viewBox="0 0 60 60"/);
    assert.ok(!/script|href|url\(|on[a-z]+=/i.test(s), `${k} 에 스크립트나 주소`);
    assert.ok(cardHtml({ id: 1, rank: k }).includes('class="art"'), `${k} 카드에 그림`);
  }
  assert.equal(artSvg(99), '');
});

test('카드: 서열 n 은 점 n개, 앵무새는 ★ 와 점 없음', () => {
  const h = cardHtml({ id: 3, rank: 7 });
  assert.equal((h.match(/<i><\/i>/g) || []).length, 7);
  assert.ok(h.includes('data-id="3"'));
  const w = cardHtml({ id: 9, rank: WILD });
  assert.ok(w.includes('★') && w.includes('wild') && !w.includes('<i>'));
  assert.ok(cardHtml({ id: 1, rank: 2 }, { selected: true }).includes('aria-pressed="true"'));
});

test('손패를 그리면 내 카드 수만큼 단추가 나온다. 남의 카드는 안 그린다', () => {
  const t = new Table({ count: 6, rng: seeded(5), schedule: () => {} });
  const v = t.view();
  const html = handHtml(v, new Set());
  assert.equal((html.match(/<button/g) || []).length, v.hand.length);
  const others = [...t.game.players.values()].filter((p) => p.id !== ME).flatMap((p) => p.hand.map((c) => c.id));
  for (const id of others) assert.ok(!html.includes(`data-id="${id}"`));
});

test('사람 차례가 될 때까지 봇이 돌고, 사람이 내면 다시 봇이 돈다', () => {
  for (let s = 1; s <= 30; s++) {
    const qu = queue();
    const t = new Table({ count: 5, rounds: 2, rng: seeded(s), schedule: qu.schedule });
    let guard = 0;
    while (t.game.phase !== PHASE.GAME_END && guard++ < 5000) {
      qu.run();
      const v = t.view();
      if (v.phase === PHASE.ROUND_END) { t.nextRound(); continue; }
      if (v.phase === PHASE.GAME_END) break;
      assert.equal(v.actor, ME, `씨앗 ${s}: 봇이 멈췄는데 사람 차례가 아니다`);
      assert.ok(promptText(v, t.selected).length > 0);
      if (v.phase === PHASE.REVOLT) t.revolt(false);
      else if (v.phase === PHASE.TAX) {
        // 처음에는 틀린 장수로 내 본다 - 오류만 나고 상태는 그대로
        t.toggle(v.hand[0].id);
        if (v.giveBack.count !== 1) {
          t.giveBack();
          assert.match(t.error, /장을 골라야/);
          assert.equal(t.game.phase, PHASE.TAX);
        }
        t.selected = new Set(v.hand.slice(-v.giveBack.count).map((c) => c.id));
        t.giveBack();
      } else {
        t.hint();
        if (t.selected.size) t.play();
        else t.pass();
        assert.equal(t.error, '', `씨앗 ${s}: 추천대로 냈는데 오류 ${t.error}`);
      }
    }
    assert.equal(t.game.phase, PHASE.GAME_END, `씨앗 ${s}`);
  }
});

test('틀린 묶음을 내면 오류 글만 나오고 손패는 그대로', () => {
  const qu = queue();
  let t;
  for (let s = 1; ; s++) {
    t = new Table({ count: 4, rng: seeded(s), schedule: qu.schedule });
    qu.run();
    const v = t.view();
    const ranks = new Set(v.hand.filter((c) => c.rank !== WILD).map((c) => c.rank));
    if (v.actor === ME && v.phase === PHASE.PLAY && ranks.size >= 2) break;
  }
  const v = t.view();
  const a = v.hand.find((c) => c.rank !== WILD);
  const b = v.hand.find((c) => c.rank !== WILD && c.rank !== a.rank);
  t.toggle(a.id); t.toggle(b.id);
  const snap = () => { const w = t.view(); return JSON.stringify([w.hand, w.turn, w.top, w.phase]); };
  const before = snap();
  t.play();
  assert.ok(t.error.length > 0);
  assert.equal(snap(), before, '손패 id, 차례, 가운데 묶음이 그대로');
  t.toggle(a.id);
  assert.equal(t.selected.has(a.id), false, '다시 누르면 풀린다');
});

test('가운데 자리: 판이 비었으면 여는 사람, 묶음이 있으면 카드와 낸 사람', () => {
  const t = new Table({ count: 4, rng: seeded(2), schedule: () => {} });
  const v = t.view();
  const s1 = v.seats[1];
  const open = topHtml({ ...v, phase: PHASE.PLAY, top: null, turn: s1.id });
  assert.ok(open.includes(`새 판: ${s1.name}`), open);
  const top = { rank: 5, count: 2, by: v.seats[0].id, cards: [{ id: 1, rank: 5 }, { id: 2, rank: WILD }] };
  const html = topHtml({ ...v, phase: PHASE.PLAY, top });
  assert.ok(html.includes(`${v.seats[0].name}: 포수(5) 2장`), html);
  assert.equal((html.match(/class="card/g) || []).length, 2);
});

test('경로 판정: web, src 의 html, js, css 만', () => {
  assert.match(resolve('/web/'), /web[\\/]index\.html$/);
  assert.match(resolve('/web/ui.js'), /ui\.js$/);
  assert.match(resolve('/src/game.js'), /game\.js$/);
  assert.equal(resolve('/../serve.mjs'), null);
  assert.equal(resolve('/web/../../x.html'), null);
  assert.equal(resolve('/test/web.test.mjs'), null);
  assert.equal(resolve('/serve.mjs'), null);
  assert.equal(resolve('/test/a.js'), null, '다른 폴더의 js');
  assert.equal(resolve('/node_modules/x/index.js'), null);
  assert.equal(resolve('/%2e%2e/%2e%2e/etc.html'), null);
  assert.equal(resolve('/%E0%A4%A'), null, '깨진 인코딩');
  assert.equal(resolve('/web/../package.json'), null);
});

test('정적 서버 왕복: 화면과 모듈이 열린다', async () => {
  const srv = makeServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.ok(page.url.endsWith('/web/'), '/ 는 /web/ 로 넘긴다');
    const html = await page.text();
    assert.ok(html.includes('src="ui.js"'));
    // 🛑 화면이 쓰는 상대 경로를 페이지 주소 기준으로 풀어 받아 본다. 처음 판은 / 에서
    //    바로 내줘서 style.css 가 /style.css 로 풀려 404 였다 (브라우저에서 발견)
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const r = await fetch(new URL(m[1], page.url));
      assert.equal(r.status, 200, m[1]);
    }
    for (const p of ['/web/ui.js', '/web/view.js', '/web/art.js', '/web/style.css', '/web/icon.svg',
      '/web/manifest.webmanifest', '/src/game.js', '/src/cards.js', '/src/bot.js']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200, p);
    }
    assert.equal((await fetch(base + '/package.json')).status, 404);
    const post = await fetch(base + '/', { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');
    for (const p of ['/test/web.test.mjs', '/serve.mjs', '/PLAN.md', '/web/../package.json', '/%2e%2e/x.html']) {
      assert.equal((await fetch(base + p)).status, 404, p);
    }
  } finally {
    srv.close();
  }
});

test('화면이 부르는 모듈 경로와 id 가 실제로 있다', async () => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../web/ui.js', import.meta.url), 'utf8');
  for (const id of [...ui.matchAll(/\$\('#([a-z]+)'\)/g)].map((m) => m[1])) {
    assert.ok(html.includes(`id="${id}"`), `index.html 에 #${id} 가 없다`);
  }
  for (const m of ui.matchAll(/from '(\.\.?\/[^']+)'/g)) {
    await readFile(new URL(m[1], new URL('../web/ui.js', import.meta.url)));
  }
});

test('GitHub Pages: 맨 위 index.html 이 web/ 로 넘기고, 매니페스트 아이콘이 있다', async () => {
  const root = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(root, /url=web\//);
  const man = JSON.parse(await readFile(new URL('../web/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(man.start_url, './');
  for (const ic of man.icons) await readFile(new URL(`../web/${ic.src}`, import.meta.url));
  // 하위 경로(/ciurma/web/)에서 열려도 맞게, 화면이 쓰는 경로는 전부 상대 경로
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(!m[1].startsWith('/'), m[1]);
  const js = (await readFile(new URL('../web/ui.js', import.meta.url), 'utf8'))
    + (await readFile(new URL('../web/view.js', import.meta.url), 'utf8'));
  for (const m of js.matchAll(/from '([^']+)'/g)) assert.ok(m[1].startsWith('.'), m[1]);
});

test('화면 전체를 끄는 scrollIntoView 를 쓰지 않는다 (휴대폰에서 손패가 밀린다)', async () => {
  const ui = await readFile(new URL('../web/ui.js', import.meta.url), 'utf8');
  assert.ok(!/\.scrollIntoView\(/.test(ui));
});

test('node serve.mjs 를 실제로 띄우면 화면과 healthz 가 열린다', async () => {
  const { spawn } = await import('node:child_process');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['serve.mjs', String(port)], { cwd: new URL('..', import.meta.url) });
  try {
    let ok = false;
    for (let i = 0; i < 50 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { ok = (await fetch(`http://127.0.0.1:${port}/healthz`)).status === 200; } catch { /* 아직 */ }
    }
    assert.ok(ok, '띄운 서버가 응답하지 않는다');
    assert.equal(child.exitCode, null, '띄우자마자 끝났다');
    assert.equal((await fetch(`http://127.0.0.1:${port}/web/`)).status, 200);
  } finally {
    child.kill();
  }
});

test('낼 수 있는 카드 표시: 모든 조합을 직접 내 본 결과와 같다', () => {
  for (let s = 1; s <= 300; s++) {
    const rng = seeded(s);
    const n = 1 + Math.floor(rng() * 9);
    const hand = Array.from({ length: n }, (_, id) => ({ id, rank: 1 + Math.floor(rng() * 13) }));
    const top = { rank: 1 + Math.floor(rng() * 13), count: 1 + Math.floor(rng() * 4) };
    const v = { me: ME, actor: ME, phase: PHASE.PLAY, hand, top };
    const want = new Set();
    for (let m = 1; m < 1 << n; m++) {
      const ids = new Set(hand.filter((c) => m >> c.id & 1).map((c) => c.id));
      if (selectionOk(v, ids)) for (const id of ids) want.add(id);
    }
    assert.deepEqual([...playableIds(v)].sort(), [...want].sort(), `씨앗 ${s}`);
    const pick = suggestPlay(v);
    assert.equal(pick !== null, want.size > 0, `씨앗 ${s}: 추천이 있고 없고`);
    if (pick) assert.ok(selectionOk(v, new Set(pick)), `씨앗 ${s}: 추천을 낼 수 있다`);
  }
});

test('봇은 센 패를 아껴도 추천은 낼 수 있는 패를 알려 준다', () => {
  const hand = [{ id: 0, rank: 2 }, ...Array.from({ length: 10 }, (_, i) => ({ id: i + 1, rank: 11 }))];
  const v = { me: ME, actor: ME, phase: PHASE.PLAY, hand, top: { rank: 10, count: 1 } };
  assert.equal(choosePlay(v), null);
  assert.deepEqual(suggestPlay(v), [0]);
});

test('장수를 못 채우는 카드를 고르면 더 고르라고 하지 않는다', () => {
  const hand = [{ id: 0, rank: 3 }, { id: 1, rank: 7 }, { id: 2, rank: 7 }];
  const v = { me: ME, actor: ME, phase: PHASE.PLAY, hand, top: { rank: 10, count: 2 } };
  assert.match(promptText(v, new Set([0])), /2장을 채울 수 없습니다/);
  assert.equal(promptText(v, new Set([1])), '1장 더 고르세요');
});

test('자동 패스: 덮을 패가 없는 내 차례에만 걸고, 답을 기다리는 동안은 안 건다. 판 이름에 서버 step 이 들어간다', () => {
  const base = { me: ME, actor: ME, phase: PHASE.PLAY, round: 1, log: ['a'], hand: [{ id: 0, rank: 5 }], top: { rank: 1, count: 1 } };
  assert.ok(autoPassKey(base));
  assert.equal(autoPassKey({ ...base, top: { rank: 9, count: 1 } }), null, '낼 수 있으면 안 건다');
  assert.equal(autoPassKey({ ...base, top: null }), null, '여는 차례');
  assert.equal(autoPassKey({ ...base, actor: 'b0' }), null, '남의 차례');
  assert.equal(autoPassKey({ ...base, phase: PHASE.TAX }), null);
  assert.equal(autoPassKey(null), null);
  assert.equal(autoPassKey(base, { inFlight: true }), null);
  assert.notEqual(autoPassKey(base, { step: 3 }), autoPassKey(base, { step: 4 }));
});
