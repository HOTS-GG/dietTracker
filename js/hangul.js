// 한글 검색 보조: 초성 검색(ㄱㅊㅉㄱ → 김치찌개)과 입력 중인 글자(기 → 김치) 매칭

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const BASE = 0xac00;
const END = 0xd7a3;

const isSyllable = (ch) => {
  const c = ch.charCodeAt(0);
  return c >= BASE && c <= END;
};
const isChoJamo = (ch) => CHO.includes(ch);
const choOf = (ch) => CHO[Math.floor((ch.charCodeAt(0) - BASE) / 588)];
const hasJong = (ch) => (ch.charCodeAt(0) - BASE) % 28 !== 0;
// 초성+중성까지만 같은지 (받침을 아직 입력하지 않은 상태)
const sameOpenSyllable = (a, b) => Math.floor((a.charCodeAt(0) - BASE) / 28) === Math.floor((b.charCodeAt(0) - BASE) / 28);

export const normalize = (s) => String(s).toLowerCase().replace(/[\s·\-()/,.~]/g, '');

function charMatches(q, t, isLast) {
  if (q === t) return true;
  if (!isSyllable(t)) return false;
  if (isChoJamo(q)) return choOf(t) === q;
  if (isLast && isSyllable(q) && !hasJong(q)) return sameOpenSyllable(q, t);
  return false;
}

/** 정규화된 target 안에서 query가 처음 맞는 위치. 없으면 -1 */
export function matchIndex(target, query) {
  if (!query) return 0;
  const n = query.length;
  for (let i = 0; i + n <= target.length; i++) {
    let ok = true;
    for (let j = 0; j < n; j++) {
      if (!charMatches(query[j], target[i + j], j === n - 1)) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}
