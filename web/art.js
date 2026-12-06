// 카드 그림. 선원마다 하나씩 직접 그린 컬러 삽화 (60 x 60).
// 상용 게임 그림을 쓰지 않는다. 바깥 파일 없이 SVG 글자로 카드 안에 넣는다.
// 공통 틀(배경 원, 어깨, 얼굴) 위에 선원마다 모자, 옷, 도구를 얹는다.

const SKIN = ['#f2cda9', '#e0ab82', '#b77b52', '#8a5636'];
const INK = '#26313a';

// 배경 원: 서열 무리마다 색 (1~3 장교 남색, 4~8 갑판 초록, 9~12 막일 갈색)
const bg = (c) => `<circle cx="30" cy="30" r="29" fill="${c}"/>`;
const NAVY = '#cfdcef';
const GREEN = '#d6e6c8';
const BROWN = '#ecdcc4';

function body(shirt, collar = null) {
  return `<path d="M8 60 Q9 45 30 43 Q51 45 52 60 Z" fill="${shirt}"/>`
    + (collar ? `<path d="M24 44 L30 51 L36 44" fill="none" stroke="${collar}" stroke-width="2.4" stroke-linejoin="round"/>` : '')
    + '<rect x="26" y="37" width="8" height="7" rx="2" fill="SKIN"/>';
}

function face(skin, { smile = true, brows = false } = {}) {
  return `<circle cx="30" cy="28" r="11.5" fill="${skin}"/>`
    + `<circle cx="25.8" cy="28" r="1.5" fill="${INK}"/><circle cx="34.2" cy="28" r="1.5" fill="${INK}"/>`
    + (brows ? `<path d="M23 24.5 L28 25.5 M37 24.5 L32 25.5" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>` : '')
    + (smile ? `<path d="M26.5 33 Q30 35.8 33.5 33" fill="none" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>`
             : `<path d="M27 33.5 H33" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>`);
}

function person({ back = '', bgColor, shirt, collar, skin, smile, brows, top = '', front = '' }) {
  return bg(bgColor) + back + body(shirt, collar).replace('SKIN', skin) + face(skin, { smile, brows }) + top + front;
}

export const ART = {
  // 1 선장: 흰 모자, 검은 챙, 금 휘장, 흰 수염, 금단추 남색 외투
  1: person({
    bgColor: NAVY, shirt: '#1f3b66', collar: '#e0aa3e', skin: SKIN[0], brows: true,
    top: '<path d="M17 21 Q30 9 43 21 L42 24 H18 Z" fill="#f7f5ef" stroke="' + INK + '" stroke-width="1"/>'
      + '<path d="M16 24 H44 Q44 27 40 27 H20 Q16 27 16 24 Z" fill="' + INK + '"/>'
      + '<circle cx="30" cy="18.5" r="2.6" fill="#e0aa3e"/>',
    front: '<path d="M20 31 Q22 41 30 42 Q38 41 40 31 Q36 37 30 37 Q24 37 20 31 Z" fill="#e9e6df"/>'
      + '<circle cx="30" cy="52" r="1.4" fill="#e0aa3e"/><circle cx="30" cy="57" r="1.4" fill="#e0aa3e"/>',
  }),
  // 2 항해사: 검은 삼각모, 파란 외투, 나침반
  2: person({
    bgColor: NAVY, shirt: '#2f5d8c', collar: '#f7f5ef', skin: SKIN[2],
    top: '<path d="M14 22 Q30 6 46 22 Q30 17 14 22 Z" fill="' + INK + '"/><path d="M18 21 Q30 18 42 21" stroke="#e0aa3e" stroke-width="1.2" fill="none"/>',
    front: '<circle cx="45" cy="49" r="7" fill="#e0aa3e" stroke="' + INK + '" stroke-width="1"/>'
      + '<circle cx="45" cy="49" r="5" fill="#f7f5ef"/><path d="M45 45 L46.5 49 L45 53 L43.5 49 Z" fill="#c8372d"/>',
  }),
  // 3 갑판장: 빨간 두건, 줄무늬 옷, 호루라기
  3: person({
    bgColor: NAVY, shirt: '#f7f5ef', skin: SKIN[1], brows: true, smile: false,
    top: '<path d="M18 25 Q19 13 30 13 Q41 13 42 25 Q30 21 18 25 Z" fill="#c8372d"/><path d="M41 22 L47 27 L42 28 Z" fill="#c8372d"/>',
    front: '<path d="M10 52 H50 M9 57 H51" stroke="#2f5d8c" stroke-width="2.4"/>'
      + '<path d="M28 43 Q31 47 35 48" fill="none" stroke="#8a6a45" stroke-width="1.2"/>'
      + '<rect x="34" y="46" width="8" height="4" rx="2" fill="#9aa5ad" stroke="' + INK + '" stroke-width="0.8"/>',
  }),
  // 4 조타수: 뒤에 조타륜, 짙은 모자
  4: person({
    bgColor: GREEN, shirt: '#3c6e4f', collar: '#f7f5ef', skin: SKIN[3],
    back: (() => {
      let s = '<circle cx="30" cy="28" r="20" fill="none" stroke="#8a5a2b" stroke-width="3.2"/>';
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const x2 = 30 + Math.cos(a) * 26, y2 = 28 + Math.sin(a) * 26;
        s += `<path d="M30 28 L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/>`;
      }
      return s;
    })(),
    top: '<path d="M18 22 Q30 11 42 22 Z" fill="#26313a"/><rect x="17" y="21" width="26" height="3" rx="1.5" fill="#26313a"/>',
  }),
  // 5 포수: 검은 털모자, 그을음, 포탄
  5: person({
    bgColor: GREEN, shirt: '#6b4a2e', skin: SKIN[0], brows: true, smile: false,
    top: '<path d="M18 24 Q18 12 30 12 Q42 12 42 24 Z" fill="' + INK + '"/><circle cx="30" cy="11" r="2.5" fill="#c8372d"/>',
    front: '<circle cx="23" cy="31" r="2.2" fill="#7c8790" opacity="0.6"/>'
      + '<circle cx="45" cy="50" r="6.5" fill="' + INK + '"/><circle cx="43" cy="48" r="1.6" fill="#7c8790"/>',
  }),
  // 6 목수: 머리띠, 앞치마, 망치
  6: person({
    bgColor: GREEN, shirt: '#b7894f', skin: SKIN[2],
    top: '<path d="M18.5 23 Q30 17 41.5 23 V25.5 Q30 20 18.5 25.5 Z" fill="#2f5d8c"/>'
      + '<path d="M19 23 Q20 14 30 14 Q40 14 41 23" fill="#5a3b22"/>',
    front: '<path d="M20 47 H40 V60 H20 Z" fill="#8a5a2b"/>'
      + '<path d="M44 58 L48 44" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/>'
      + '<rect x="42" y="40" width="12" height="5" rx="1.5" fill="#9aa5ad" stroke="' + INK + '" stroke-width="0.8" transform="rotate(15 48 42)"/>',
  }),
  // 7 요리사: 흰 요리사 모자, 흰 옷, 국자
  7: person({
    bgColor: GREEN, shirt: '#f7f5ef', collar: '#c8372d', skin: SKIN[1],
    top: '<path d="M19 22 Q15 12 22 10 Q25 4 31 7 Q37 4 40 10 Q46 12 41 22 Z" fill="#ffffff" stroke="#c9c1ad" stroke-width="1"/>'
      + '<rect x="19" y="20" width="22" height="4" fill="#ffffff" stroke="#c9c1ad" stroke-width="1"/>',
    front: '<path d="M46 40 L46 54" stroke="#9aa5ad" stroke-width="2.2" stroke-linecap="round"/>'
      + '<path d="M41 54 Q46 61 51 54 Z" fill="#9aa5ad"/>',
  }),
  // 8 돛잡이: 줄무늬 옷, 뒤에 돛, 밧줄
  8: person({
    bgColor: GREEN, shirt: '#f7f5ef', skin: SKIN[0],
    back: '<path d="M48 6 V40" stroke="#8a5a2b" stroke-width="2"/><path d="M47 8 Q34 22 47 38 Z" fill="#f7f5ef" stroke="#c9c1ad"/>',
    top: '<path d="M19 24 Q19 14 30 14 Q40 14 41 22 Q35 18 28 19 Q22 20 19 24 Z" fill="#c58b3c"/>',
    front: '<path d="M10 50 H50 M9 55 H51 M10 59 H50" stroke="#2f5d8c" stroke-width="2"/>'
      + '<circle cx="16" cy="50" r="5" fill="none" stroke="#b7894f" stroke-width="2.2"/>',
  }),
  // 9 망꾼: 망원경을 눈에 댐
  9: person({
    bgColor: BROWN, shirt: '#4f6b78', skin: SKIN[1],
    top: '<path d="M18.5 24 Q18 13 30 13 Q42 13 41.5 24 Q36 19 30 19 Q24 19 18.5 24 Z" fill="#3d2b1f"/>',
    front: '<path d="M33 27 L54 19 L56 25 L35 33 Z" fill="#e0aa3e" stroke="' + INK + '" stroke-width="0.8"/>'
      + '<path d="M44 22 L46 28" stroke="' + INK + '" stroke-width="0.8"/><circle cx="34.2" cy="30" r="3.2" fill="#c08a2a"/>',
  }),
  // 10 노잡이: 털모자, 노를 가로로
  10: person({
    bgColor: BROWN, shirt: '#8c3b2f', skin: SKIN[3],
    top: '<path d="M18 24 Q18 11 30 11 Q42 11 42 24 Z" fill="#2f5d8c"/><rect x="17.5" y="21" width="25" height="4" rx="2" fill="#24496e"/>',
    front: '<path d="M4 56 L50 40" stroke="#b7894f" stroke-width="3" stroke-linecap="round"/>'
      + '<path d="M48 41 Q58 33 59 39 Q58 45 51 45 Z" fill="#b7894f"/>',
  }),
  // 11 수습선원: 흰 수병 모자, 주근깨, 대걸레
  11: person({
    bgColor: BROWN, shirt: '#f7f5ef', collar: '#2f5d8c', skin: SKIN[0],
    top: '<path d="M19 20 Q30 13 41 20 L40 23 H20 Z" fill="#ffffff" stroke="#c9c1ad"/><rect x="19.5" y="21" width="21" height="3" fill="#2f5d8c"/>',
    front: '<circle cx="24" cy="31.5" r="0.7" fill="#b77b52"/><circle cx="22.5" cy="30" r="0.7" fill="#b77b52"/>'
      + '<circle cx="36" cy="31.5" r="0.7" fill="#b77b52"/><circle cx="37.5" cy="30" r="0.7" fill="#b77b52"/>'
      + '<path d="M48 10 L45 50" stroke="#8a5a2b" stroke-width="2.4" stroke-linecap="round"/>'
      + '<path d="M39 50 Q45 47 51 50 L52 59 H38 Z" fill="#d8d2c2"/>',
  }),
  // 12 쥐잡이: 줄무늬 고양이
  12: bg(BROWN)
    + '<path d="M10 60 Q11 46 30 44 Q49 46 50 60 Z" fill="#e39a45"/>'
    + '<path d="M16 22 L18 8 L27 17 Z M44 22 L42 8 L33 17 Z" fill="#e39a45"/>'
    + '<path d="M19 18 L19.5 12 L24 16 Z M41 18 L40.5 12 L36 16 Z" fill="#f2c3b0"/>'
    + '<ellipse cx="30" cy="29" rx="15" ry="13" fill="#e39a45"/>'
    + '<path d="M30 16 V21 M25 17 L26 21 M35 17 L34 21" stroke="#b86a24" stroke-width="1.6" stroke-linecap="round"/>'
    + '<ellipse cx="24.5" cy="28" rx="2.2" ry="3" fill="#3d8b4a"/><ellipse cx="35.5" cy="28" rx="2.2" ry="3" fill="#3d8b4a"/>'
    + '<ellipse cx="24.5" cy="28" rx="0.8" ry="2.4" fill="' + INK + '"/><ellipse cx="35.5" cy="28" rx="0.8" ry="2.4" fill="' + INK + '"/>'
    + '<path d="M28.5 32 H31.5 L30 33.6 Z" fill="#d46a7e"/>'
    + '<path d="M30 33.6 Q28 36 26 35 M30 33.6 Q32 36 34 35" fill="none" stroke="' + INK + '" stroke-width="1" stroke-linecap="round"/>'
    + '<path d="M22 33 L12 31 M22 35 L12 36 M38 33 L48 31 M38 35 L48 36" stroke="' + INK + '" stroke-width="0.7"/>'
    + '<path d="M22 50 Q30 47 38 50" fill="none" stroke="#c8372d" stroke-width="2.4"/><circle cx="30" cy="51.5" r="2" fill="#e0aa3e"/>',
  // 13 앵무새 (만능): 녹색 몸, 빨간 머리, 노란 날개
  13: bg('#fbe3c7')
    + '<path d="M22 58 Q14 40 20 26 Q24 14 34 14 Q42 15 44 23 L50 27 L43 30 Q42 44 34 58 Z" fill="#3e9b52"/>'
    + '<path d="M24 20 Q28 12 36 14 Q42 16 43 22 Q35 19 24 20 Z" fill="#c8372d"/>'
    + '<path d="M44 23 Q53 23 51 31 Q48 29 43 30 Z" fill="#f1c232"/><path d="M44 23 Q49 24 48 27" fill="none" stroke="' + INK + '" stroke-width="1"/>'
    + '<circle cx="37.5" cy="22" r="3.2" fill="#ffffff"/><circle cx="38" cy="22" r="1.6" fill="' + INK + '"/>'
    + '<path d="M24 34 Q31 31 36 40 Q33 49 26 47 Q22 41 24 34 Z" fill="#f1c232"/>'
    + '<path d="M27 37 Q31 37 33 41 M26 41 Q29 41 31 45" fill="none" stroke="#d9a21a" stroke-width="1"/>'
    + '<path d="M24 56 L20 60 M28 57 L27 60 M32 57 L34 60" stroke="#2c6e3a" stroke-width="2" stroke-linecap="round"/>',
};

export function artSvg(rank) {
  const body = ART[rank];
  if (!body) return '';
  return '<svg class="art" viewBox="0 0 60 60" aria-hidden="true" focusable="false">' + body + '</svg>';
}
