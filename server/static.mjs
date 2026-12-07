// 정적 파일. web/, src/ 의 html, js, css 등만 내준다. Node 내장 http 만 쓴다.
// ES 모듈은 file:// 로 열면 브라우저가 막아서 서버가 필요하다.

import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// 저장소 맨 위 (이 파일은 server/ 안에 있다)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 밖에 내줄 것은 폴더 둘과 서비스 워커(맨 위에 있어야 / 까지 맡는다)뿐이다
const ALLOW = ['web', 'src', 'sw.js'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
};

export function resolve(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p.endsWith('/')) p += 'index.html';
  const full = path.resolve(ROOT, '.' + p);
  const rel = path.relative(ROOT, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const top = rel.split(path.sep)[0];
  if (!ALLOW.includes(top)) return null;
  if (!MIME[path.extname(full)]) return null;
  return full;
}

export function makeServer() {
  return http.createServer(staticHandler);
}

export async function staticHandler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  // 화면은 /web/ 아래에서 열어야 상대 경로(style.css, ui.js)가 맞게 풀린다
  if ((req.url || '/').split('?')[0] === '/') {
    res.writeHead(302, { Location: '/web/' }).end();
    return;
  }
  const file = resolve(req.url || '/');
  if (!file) { res.writeHead(404).end('없음'); return; }
  try {
    // 링크(정션)가 허용 폴더 밖을 가리키면 거부한다. 글자 경로만 보면 못 막는다
    const real = await realpath(file);
    const top = path.relative(await realpath(ROOT), real).split(path.sep)[0];
    if (!ALLOW.includes(top)) { res.writeHead(404).end('없음'); return; }
    const body = await readFile(real);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)],
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'",
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('없음');
  }
}
