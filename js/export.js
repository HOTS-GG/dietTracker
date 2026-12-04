// 식단 기록을 엑셀·스프레드시트에서 열 수 있는 CSV로 내보내기 (순수 함수 — DOM 의존 없음)

import { MEALS, entryTotals, sumEntries } from './nutrition.js';
import { categoryLabel } from './foods.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const MEAL_ORDER = Object.fromEntries(MEALS.map((m, i) => [m.id, i]));
const MEAL_LABEL = Object.fromEntries(MEALS.map((m) => [m.id, m.label]));

const weekdayOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
};
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

function cell(value) {
  let s = value == null ? '' : String(value);
  // 엑셀이 사용자 입력(음식 이름 등)을 수식으로 실행하지 않도록 방지
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 행 배열 → CSV 문자열. 한글이 엑셀에서 깨지지 않도록 UTF-8 BOM을 붙이고 줄바꿈은 CRLF */
export function toCsv(rows) {
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** from~to(YYYY-MM-DD, 양 끝 포함) 사이에서 식단 기록이 있는 날짜 — 오름차순 */
export function loggedDays(state, from, to) {
  return Object.keys(state.log)
    .filter((k) => k >= from && k <= to && state.log[k].length > 0)
    .sort();
}

/** 내보낼 내용 미리 세기: { days: 식단을 기록한 날 수, entries: 음식 수, weights: 체중 기록 수 } */
export function exportCounts(state, from, to) {
  const days = loggedDays(state, from, to);
  return {
    days: days.length,
    entries: days.reduce((n, k) => n + state.log[k].length, 0),
    weights: Object.entries(state.weights).filter(([k, v]) => k >= from && k <= to && Number(v) > 0).length,
  };
}

/** 가장 오래된 기록 날짜 (식단·체중 통틀어). 없으면 null */
export function firstRecordDay(state) {
  const keys = [...Object.keys(state.log).filter((k) => state.log[k].length > 0), ...Object.keys(state.weights)].sort();
  return keys[0] || null;
}

/** 음식별 상세 기록: 먹은 음식 한 개가 한 줄 */
export function buildDetailRows(state, from, to) {
  const rows = [['날짜', '요일', '끼니', '음식', '분류', '섭취량', '단위', '중량(g·ml)', '열량(kcal)', '탄수화물(g)', '단백질(g)', '지방(g)', '당류(g)', '나트륨(mg)']];
  for (const day of loggedDays(state, from, to)) {
    const entries = [...state.log[day]].sort((a, b) => (MEAL_ORDER[a.meal] ?? 9) - (MEAL_ORDER[b.meal] ?? 9));
    for (const e of entries) {
      const t = entryTotals(e);
      rows.push([
        day,
        weekdayOf(day),
        MEAL_LABEL[e.meal] || '',
        String(e.name ?? ''),
        categoryLabel(e.cat),
        round2(e.qty * e.unitN),
        String(e.unit ?? ''),
        Math.round(e.qty * e.grams),
        Math.round(t.kcal),
        round1(t.carbs),
        round1(t.protein),
        round1(t.fat),
        round1(t.sugar),
        Math.round(t.sodium),
      ]);
    }
  }
  return rows;
}

/** 일별 요약: 하루가 한 줄. 식단이나 체중 중 하나라도 기록한 날만 포함 */
export function buildDailyRows(state, from, to, goalKcal) {
  const rows = [['날짜', '요일', '열량(kcal)', '현재 목표 열량(kcal)', '목표 대비(kcal)', '탄수화물(g)', '단백질(g)', '지방(g)', '당류(g)', '나트륨(mg)', '아침(kcal)', '점심(kcal)', '저녁(kcal)', '간식(kcal)', '기록한 음식 수', '체중(kg)']];
  const weightDays = Object.keys(state.weights).filter((k) => k >= from && k <= to && Number(state.weights[k]) > 0);
  const days = [...new Set([...loggedDays(state, from, to), ...weightDays])].sort();
  for (const day of days) {
    const entries = state.log[day] || [];
    const weight = Number(state.weights[day]) > 0 ? Number(state.weights[day]) : '';
    if (!entries.length) {
      rows.push([day, weekdayOf(day), '', goalKcal ?? '', '', '', '', '', '', '', '', '', '', '', 0, weight]);
      continue;
    }
    const total = sumEntries(entries);
    const perMeal = MEALS.map((m) => Math.round(sumEntries(entries.filter((e) => e.meal === m.id)).kcal));
    rows.push([
      day,
      weekdayOf(day),
      Math.round(total.kcal),
      goalKcal ?? '',
      goalKcal ? Math.round(total.kcal - goalKcal) : '',
      round1(total.carbs),
      round1(total.protein),
      round1(total.fat),
      round1(total.sugar),
      Math.round(total.sodium),
      ...perMeal,
      entries.length,
      weight,
    ]);
  }
  return rows;
}
