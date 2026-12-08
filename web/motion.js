// 연출: 낸 묶음이 손이나 자리에서 갑판으로 날아온다, 판이 끝나면 쓸어 낸다, 반란 깃발.
// 움직임 줄이기(prefers-reduced-motion)를 켠 기기에서는 움직이지 않는다.
// DOM 은 인자로 받는다. 검사는 가짜 요소로 돌린다.

const FLY_MS = 340;
const SWEEP_MS = 420;
export const BANNER_MS = 1800;

export function reduced(win = globalThis) {
  try { return !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** 지난번 그린 상태와 비교해 무엇을 보여 줄지 정한다. 처음 그릴 때는 아무것도 안 한다 */
export function diffTable(prev, v) {
  const next = {
    round: v.round,
    top: v.top ? `${v.top.by}:${v.top.cards.map((c) => c.id).join(',')}` : '',
    revolt: v.revolt ? `${v.round}:${v.revolt.by}` : '',
  };
  const out = { next, play: null, clear: false, revolt: null };
  if (!prev) return out;
  if (v.top && next.top !== prev.top) out.play = { by: v.top.by, ids: v.top.cards.map((c) => c.id) };
  // 같은 라운드에서 가운데가 비었다: 모두 패스해 판이 넘어갔거나 마지막 사람이 나가 라운드가 끝났다
  if (!v.top && prev.top && prev.round === v.round) out.clear = true;
  if (v.revolt && next.revolt !== prev.revolt) out.revolt = { ...v.revolt };
  return out;
}

const center = (r) => [r.left + r.width / 2, r.top + r.height / 2];

/**
 * 카드 요소들을 출발 상자에서 지금 자리로 날린다 (FLIP: 끝 자리에 그려 두고 처음 자리에서 출발).
 * sourceFor(el, i) 는 출발 상자 { left, top, width, height } 또는 null. 날린 장수를 돌려준다
 */
export function flyIn(cards, sourceFor, { win = globalThis } = {}) {
  if (reduced(win)) return 0;
  let n = 0;
  cards.forEach((el, i) => {
    const from = sourceFor(el, i);
    const to = el.getBoundingClientRect();
    if (!from || !to.width || typeof el.animate !== 'function') return;
    const [fx, fy] = center(from);
    const [tx, ty] = center(to);
    const s = Math.max(0.4, Math.min(1.2, (from.width || to.width) / to.width));
    el.animate([
      { transform: `translate(${fx - tx}px, ${fy - ty}px) scale(${s}) rotate(${i % 2 ? 8 : -8}deg)`, opacity: 0.7 },
      { transform: 'none', opacity: 1 },
    ], { duration: FLY_MS, delay: i * 40, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    n += 1;
  });
  return n;
}

/** 판 끝: 지금 놓인 묶음을 복사해 그 자리에 띄우고 옆으로 쓸어 낸 뒤 지운다 */
export function sweepAway(el, { doc = globalThis.document, win = globalThis } = {}) {
  if (!el || reduced(win)) return false;
  const r = el.getBoundingClientRect();
  if (!r.width) return false;
  const ghost = el.cloneNode(true);
  ghost.classList.add('ghost');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
  doc.body.appendChild(ghost);
  if (typeof ghost.animate !== 'function') { ghost.remove(); return false; }
  const a = ghost.animate([
    { transform: 'none', opacity: 1 },
    { transform: 'translate(64px, -28px) rotate(7deg) scale(0.85)', opacity: 0 },
  ], { duration: SWEEP_MS, easing: 'ease-in', fill: 'forwards' });
  a.onfinish = () => ghost.remove();
  a.oncancel = () => ghost.remove();
  return true;
}

/** 반란 깃발. 글자는 textContent 로만 넣는다. 움직임은 CSS(.banner) 가 맡고 줄이기에서는 꺼진다 */
export function revoltBanner(host, text, { doc = globalThis.document, later = (fn, ms) => setTimeout(fn, ms) } = {}) {
  for (const old of host.querySelectorAll('.banner')) old.remove();
  const el = doc.createElement('div');
  el.className = 'banner';
  el.setAttribute('role', 'status');
  el.textContent = text;
  host.appendChild(el);
  later(() => el.remove(), BANNER_MS);
  return el;
}
