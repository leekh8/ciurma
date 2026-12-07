import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const sw = await read('sw.js');
const FILES = vm.runInNewContext(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1]);

test('오프라인 저장 목록: web, src 파일이 다 있고 VERSION 이 내용과 맞다', async () => {
  const want = [];
  for (const d of ['web', 'src']) for (const f of await readdir(new URL(`${d}/`, root))) want.push(f === 'index.html' ? `${d}/` : `${d}/${f}`);
  assert.deepEqual([...FILES].sort(), want.sort());
  const h = createHash('sha256');
  // 줄바꿈은 git 설정에 따라 바뀌니 LF 로 맞춰 센다
  for (const f of want) h.update(f).update((await read(f.endsWith('/') ? `${f}index.html` : f)).replace(/\r\n/g, '\n'));
  const now = h.digest('hex').slice(0, 12);
  assert.equal(sw.match(/const VERSION = '(\w+)'/)[1], now, `sw.js 의 VERSION 을 '${now}' 로 바꾸세요`);
});

test('서비스 워커: 설치 뒤 인터넷 없이 화면이 나오고, 남의 저장소는 안 지운다', async () => {
  const scope = 'https://leekh8.github.io/ciurma/';
  const stores = new Map([['ciurma-old', new Map()], ['other-project', new Map()]]);
  const on = {};
  const ctx = {
    URL, Request, Response,
    fetch: async () => { throw new Error('오프라인'); },
    caches: {
      open: async (k) => {
        if (!stores.has(k)) stores.set(k, new Map());
        const m = stores.get(k);
        return { addAll: async (rs) => { for (const r of rs) m.set(r.url, `본문 ${r.url}`); }, match: async (u) => m.get(u) };
      },
      keys: async () => [...stores.keys()],
      delete: async (k) => stores.delete(k),
    },
    self: { registration: { scope }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
  };
  vm.runInNewContext(sw, ctx);
  const life = async (t) => { let p; on[t]({ waitUntil: (x) => { p = x; } }); await p; };
  await life('install');
  await life('activate');
  assert.ok(!stores.has('ciurma-old'));
  assert.ok(stores.has('other-project'));

  const get = (url, mode = 'no-cors', method = 'GET') => {
    let r;
    on.fetch({ request: { url, mode, method }, respondWith: (x) => { r = x; } });
    return r;
  };
  const top = await get(`${scope}?room=ABCDE`, 'navigate');
  assert.equal(top.headers.get('location'), `${scope}web/?room=ABCDE`);
  assert.equal(await get(`${scope}web/?room=ABCDE`, 'navigate'), `본문 ${scope}web/`);
  assert.equal(await get(`${scope}web/index.html`, 'navigate'), `본문 ${scope}web/`);
  assert.equal(await get(`${scope}src/game.js`), `본문 ${scope}src/game.js`);
  assert.equal(get(`${scope}healthz`), undefined);
  assert.equal(get(`${scope}web/`, 'cors', 'POST'), undefined);
});
