// 오프라인용. 화면 파일을 기기에 저장해 두고 거기서 먼저 꺼낸다.
// 인터넷이 없어도, Render 서버가 잠들어 있어도 혼자 하기가 바로 열린다.
// 온라인 방(WebSocket)은 여기를 거치지 않는다.
//
// VERSION 은 FILES 내용의 해시다. 파일을 고치고 안 바꾸면 이미 저장한 기기에
// 새 화면이 안 간다. node --test 가 어긋남을 잡고 새 값을 알려 준다.
const VERSION = 'bc65a1ef04a0';
const PREFIX = 'ciurma-';   // github.io 는 다른 프로젝트와 저장소를 같이 쓴다. 내 것만 지운다
const CACHE = PREFIX + VERSION;
const FILES = [
  'web/', 'web/style.css', 'web/ui.js', 'web/view.js', 'web/net.js', 'web/art.js', 'web/record.js', 'web/motion.js',
  'web/icon.svg', 'web/manifest.webmanifest',
  'src/cards.js', 'src/game.js', 'src/bot.js',
];
const at = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map((f) => new Request(at(f), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const search = url.search;
  url.search = '';
  url.hash = '';
  // 맨 위 주소는 web/ 로 넘긴다 (방 코드 ?room= 은 그대로)
  if (e.request.mode === 'navigate' && (url.href === at('./') || url.href === at('index.html'))) {
    e.respondWith(Response.redirect(at('web/') + search, 302));
    return;
  }
  const key = url.href === at('web/index.html') ? at('web/') : url.href;
  if (!FILES.some((f) => at(f) === key)) return;
  e.respondWith((async () => (await (await caches.open(CACHE)).match(key)) || fetch(e.request))());
});
