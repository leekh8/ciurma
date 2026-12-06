// 덱, 섞기, 묶음 판정. 브라우저와 Node 공용.

export const MAX_RANK = 12;
export const WILD = 13; // 앵무새. 혼자 내면 서열 13 (가장 약함)
export const WILD_COUNT = 2;
export const DECK_SIZE = (MAX_RANK * (MAX_RANK + 1)) / 2 + WILD_COUNT; // 80

// 카드 이름. 숫자가 작을수록 세다
export const CREW = {
  1: '선장', 2: '항해사', 3: '갑판장', 4: '조타수', 5: '포수', 6: '목수',
  7: '요리사', 8: '돛잡이', 9: '망꾼', 10: '노잡이', 11: '수습선원', 12: '쥐잡이',
  13: '앵무새',
};

/**
 * 적은 인원 덱 줄이기 (선택 규칙). 영문 규칙서 정리본의 "Stripped Decks for Four or
 * Five Players": 5명은 12 를 빼고 68장, 4명은 12 와 11 을 빼고 57장.
 * 6명 이상은 80장 전부.
 */
export function topRankFor(players, strip = true) {
  if (!strip) return MAX_RANK;
  if (players <= 4) return MAX_RANK - 2;
  if (players === 5) return MAX_RANK - 1;
  return MAX_RANK;
}

export function deckSize(topRank = MAX_RANK) {
  return (topRank * (topRank + 1)) / 2 + WILD_COUNT;
}

export function makeDeck(topRank = MAX_RANK) {
  const deck = [];
  let id = 0;
  for (let r = 1; r <= topRank; r++) {
    for (let i = 0; i < r; i++) deck.push({ id: id++, rank: r });
  }
  for (let i = 0; i < WILD_COUNT; i++) deck.push({ id: id++, rank: WILD });
  return deck;
}

// 씨앗을 받는 난수 (mulberry32). 검사가 같은 판을 다시 만든다
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 낸 카드 묶음을 읽는다. 틀리면 null.
 * - 앵무새가 아닌 카드는 모두 같은 서열이어야 한다
 * - 앵무새는 그 서열로 대신한다. 앵무새만이면 서열 13
 */
export function readSet(cards) {
  if (!cards || cards.length === 0) return null;
  const plain = cards.filter((c) => c.rank !== WILD);
  if (plain.length === 0) return { rank: WILD, count: cards.length };
  const r = plain[0].rank;
  if (plain.some((c) => c.rank !== r)) return null;
  return { rank: r, count: cards.length };
}

/** 앞 묶음 위에 낼 수 있나. 장수가 같고 서열 숫자가 더 작아야 한다 */
export function beats(set, top) {
  if (!set) return false;
  if (!top) return true;
  return set.count === top.count && set.rank < top.rank;
}

/** 센 순서로 정렬 (서열 숫자 작은 것 먼저, 앵무새는 맨 앞) */
export function strongFirst(cards) {
  const key = (c) => (c.rank === WILD ? 0 : c.rank);
  return cards.slice().sort((x, y) => key(x) - key(y) || x.id - y.id);
}

/** 서열별로 묶는다. { rank: [카드...] }, 앵무새는 따로 */
export function groupHand(hand) {
  const groups = new Map();
  const wilds = [];
  for (const c of hand) {
    if (c.rank === WILD) { wilds.push(c); continue; }
    if (!groups.has(c.rank)) groups.set(c.rank, []);
    groups.get(c.rank).push(c);
  }
  return { groups, wilds };
}
