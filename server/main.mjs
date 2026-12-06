// 서버 진입점. 정적 화면 + /ws 온라인 방 + /healthz.
//   로컬   node serve.mjs            -> 127.0.0.1:8123
//   Render node server/main.mjs      -> 0.0.0.0:$PORT
//
// 환경 변수
//   PORT            Render 가 넣는다
//   ALLOW_ORIGINS   다른 주소의 화면(GitHub Pages)이 붙게 허용할 Origin, 쉼표로 구분
//                   예: https://leekh8.github.io

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticHandler } from './static.mjs';
import { upgrade } from './ws.mjs';
import { Rooms } from './rooms.mjs';

export const MSG_PER_SEC = 20;   // 연결 하나가 1초에 보낼 수 있는 메시지
export const MAX_CONNS = 600;    // 동시에 열린 WebSocket 상한

/**
 * Origin 검사. 같은 주소(Host 기준)와 ALLOW_ORIGINS 만.
 * 🛑 브라우저는 Origin 과 Host 를 바꿀 수 없으니 다른 사이트의 페이지는 여기서 막힌다.
 *    브라우저가 아닌 도구는 둘 다 꾸밀 수 있다 - 자리 권한은 Origin 이 아니라 토큰이 지킨다.
 */
export function originChecker(extra = []) {
  const allow = new Set(extra.map((s) => s.trim()).filter(Boolean));
  return (origin, req) => {
    if (typeof origin !== 'string' || !origin) return false;
    const host = req.headers.host;
    if (origin === `https://${host}` || origin === `http://${host}`) return true;
    return allow.has(origin);
  };
}

export function startServer({ port = 8123, host = '127.0.0.1', rooms = new Rooms(), allowOrigins = [],
                              maxConns = MAX_CONNS, log = console.error } = {}) {
  const server = http.createServer((req, res) => {
    if ((req.url || '').split('?')[0] === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`ok ${rooms.rooms.size}`);
      return;
    }
    staticHandler(req, res);
  });
  const allowOrigin = originChecker(allowOrigins);
  let conns = 0;

  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    if (conns >= maxConns) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    let windowStart = Date.now();
    let count = 0;
    const conn = upgrade(req, socket, head, {
      allowOrigin,
      onMessage(c, msg) {
        const t = Date.now();
        if (t - windowStart > 1000) { windowStart = t; count = 0; }
        if (++count > MSG_PER_SEC) return c.close(1008);
        try {
          rooms.handle(c, msg);
        } catch (e) {
          // 한 연결의 이상한 요청이 서버 전체를 죽이지 않게
          log('요청 처리 실패', e?.message);
          c.close(1011);
        }
      },
      onClose(c) {
        conns -= 1;
        try { rooms.drop(c); } catch (e) { log('끊김 처리 실패', e?.message); }
      },
    });
    if (conn) conns += 1;
  });

  // 아무도 없는 방 치우기
  const sweep = setInterval(() => rooms.sweep(), 60 * 1000);
  sweep.unref();
  server.on('close', () => clearInterval(sweep));

  server.listen(port, host, () => {
    const a = server.address();
    console.log(`Ciurma  http://${host}:${a.port}/  (온라인 방 /ws)`);
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8123;
  const host = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
  startServer({ port, host, allowOrigins: (process.env.ALLOW_ORIGINS || '').split(',') });
}
