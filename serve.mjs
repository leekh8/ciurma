// 로컬 실행: 정적 화면 + 온라인 방.
//   node serve.mjs [포트]   ->  http://127.0.0.1:8123/
// 🛑 정적 처리는 server/static.mjs 에 둔다. 여기서 정의하고 server/main.mjs 가
//    여기를 다시 불러오면 서로 기다리다 멈춘다 (12-06 실측: 띄우자마자 종료 코드 13).

import { startServer } from './server/main.mjs';

const port = Number(process.argv[2]) || 8123;
startServer({ port, host: '127.0.0.1' });
