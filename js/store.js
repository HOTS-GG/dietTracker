// 브라우저 localStorage 저장 — 서버 없이 기기에만 보관

const KEY = 'dietTracker.v1';

export const defaultState = () => ({
  v: 1,
  profile: null, // { sex, age, heightCm, weightKg, activity, goal, macroPreset, manualKcal, targetWeightKg }
  theme: 'auto', // auto | light | dark
  log: {}, // { 'YYYY-MM-DD': [entry] }
  weights: {}, // { 'YYYY-MM-DD': kg }
  customFoods: [],
  recents: {}, // { foodId: { n: 횟수, t: 마지막 기록 시각 } }
});

function sanitize(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  return {
    ...base,
    profile: isObj(raw.profile) ? raw.profile : null,
    theme: ['auto', 'light', 'dark'].includes(raw.theme) ? raw.theme : 'auto',
    log: isObj(raw.log) ? Object.fromEntries(Object.entries(raw.log).filter(([, v]) => Array.isArray(v))) : {},
    weights: isObj(raw.weights) ? raw.weights : {},
    customFoods: Array.isArray(raw.customFoods) ? raw.customFoods : [],
    recents: isObj(raw.recents) ? raw.recents : {},
  };
}

export function loadState() {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return defaultState();
  }
}

/** 저장 성공 여부를 돌려줌 (사생활 보호 모드·용량 초과 시 false) */
export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export const exportJson = (state) => JSON.stringify({ app: 'dietTracker', exportedAt: new Date().toISOString(), ...state }, null, 2);

export function importJson(text) {
  const raw = JSON.parse(text);
  if (!raw || raw.app !== 'dietTracker') throw new Error('식단일기 백업 파일이 아니에요.');
  return sanitize(raw);
}

// ── 날짜 도우미 (로컬 시간 기준) ──

export function toKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const todayKey = () => toKey(new Date());

export function shiftKey(key, days) {
  const d = fromKey(key);
  d.setDate(d.getDate() + days);
  return toKey(d);
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function formatDate(key, { weekday = true } = {}) {
  const d = fromKey(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일${weekday ? ` (${WEEKDAYS[d.getDay()]})` : ''}`;
}

export const shortDate = (key) => {
  const d = fromKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
