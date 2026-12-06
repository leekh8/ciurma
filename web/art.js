// 카드 그림. 선원마다 하나씩, 직접 그린 선 그림(48 x 48).
// 상용 게임 그림을 쓰지 않는다. 바깥 파일 없이 SVG 글자로 카드 안에 넣는다.

const wheel = () => {
  // 조타륜: 바퀴 둘 + 손잡이 8개
  let s = '<circle cx="24" cy="24" r="11"/><circle cx="24" cy="24" r="3.5"/>';
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i;
    const x1 = 24 + Math.cos(a) * 3.5, y1 = 24 + Math.sin(a) * 3.5;
    const x2 = 24 + Math.cos(a) * 19, y2 = 24 + Math.sin(a) * 19;
    s += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
  }
  return s;
};

export const ART = {
  // 1 선장: 챙 모자와 휘장
  1: '<path d="M7 31 Q24 38 41 31"/><path d="M11 30 L9 18 Q24 9 39 18 L37 30"/>'
   + '<circle cx="24" cy="21" r="3.5"/><path d="M12 25 Q24 28 36 25"/>',
  // 2 항해사: 나침반
  2: '<circle cx="24" cy="24" r="17"/><path d="M24 9 L28.5 24 L24 39 L19.5 24 Z"/>'
   + '<path d="M24 4 V7 M24 41 V44 M4 24 H7 M41 24 H44"/>',
  // 3 갑판장: 호루라기와 줄
  3: '<rect x="5" y="19" width="20" height="8" rx="3"/><circle cx="30" cy="27" r="8"/>'
   + '<path d="M8 23 H14"/><path d="M37 21 Q44 12 37 6 Q31 3 29 9"/>',
  // 4 조타수: 조타륜
  4: wheel(),
  // 5 포수: 대포와 포탄
  5: '<path d="M7 27 L33 18 L35.5 25 L9.5 34 Z"/><circle cx="18" cy="35" r="6"/>'
   + '<circle cx="18" cy="35" r="1.5"/><circle cx="41" cy="15" r="3"/>',
  // 6 목수: 망치
  6: '<path d="M22 11 L36 20 L32 26 L18 17 Z"/><path d="M27 21.5 L11 41"/><path d="M36 20 L40 17"/>',
  // 7 요리사: 냄비와 김
  7: '<path d="M10 24 H38 V33 A6 6 0 0 1 32 39 H16 A6 6 0 0 1 10 33 Z"/><path d="M5 26 H10 M38 26 H43"/>'
   + '<path d="M18 19 Q15 15 18 11 M24 19 Q21 15 24 11 M30 19 Q27 15 30 11"/>',
  // 8 돛잡이: 돛대와 돛
  8: '<path d="M18 6 V40"/><path d="M20 9 Q38 22 20 35 Z"/><path d="M8 40 H40"/><path d="M18 6 L26 9 L18 12"/>',
  // 9 망꾼: 망원경
  9: '<path d="M6 31 L12 39 L41 20 L36 12 Z"/><path d="M17 23 L23 31 M27 17 L32 25"/><circle cx="8" cy="40" r="1.5"/>',
  // 10 노잡이: 노
  10: '<path d="M8 42 L31 15"/><path d="M29 17 Q33 4 42 6 Q44 15 33 20 Z"/><path d="M12 33 L17 38"/>',
  // 11 수습선원: 양동이와 대걸레
  11: '<path d="M8 24 H28 L25 41 H11 Z"/><path d="M8 24 Q18 11 28 24"/><path d="M38 5 L34 33"/>'
    + '<path d="M29 33 Q34 31 39 33 L40 41 M31 34 L30 41 M35 34 L35 41"/>',
  // 12 쥐잡이: 쥐
  12: '<ellipse cx="21" cy="29" rx="12" ry="8"/><path d="M31 24 L43 29 L31 34"/><circle cx="31" cy="21.5" r="3.5"/>'
    + '<circle cx="37" cy="28" r="1" fill="currentColor"/><path d="M9 30 Q2 38 9 42 Q13 44 16 41"/>',
  // 13 앵무새 (만능)
  13: '<path d="M19 41 Q10 27 18 16 Q26 7 33 12 L39 17 L32 20 Q31 31 26 41 Z"/>'
    + '<path d="M33 12 Q41 12 39 19"/><circle cx="29" cy="15" r="1.6" fill="currentColor"/>'
    + '<path d="M21 41 L17 47 M24 41 L23 47"/><path d="M20 25 Q26 24 29 30"/>',
};

export function artSvg(rank) {
  const body = ART[rank];
  if (!body) return '';
  return '<svg class="art" viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="none" '
    + 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
    + body + '</svg>';
}
