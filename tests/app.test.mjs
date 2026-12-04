// 실행: npm test  (또는 node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOODS, CATEGORIES } from '../js/foods.js';
import { calcBmr, calcTargets, goalRestrictions, sumEntries, macroShares, sodiumLimit, ageGroup } from '../js/nutrition.js';
import { matchIndex, normalize } from '../js/hangul.js';

const base = { sex: 'female', age: 30, heightCm: 162, weightKg: 60, activity: 'light', goal: 'lose' };

test('음식 DB: 분류·필수 값·중복 검사', () => {
  const cats = new Set(CATEGORIES.map((c) => c.id));
  const ids = new Set();
  for (const f of FOODS) {
    assert.ok(cats.has(f.cat), `${f.name}: 알 수 없는 분류 ${f.cat}`);
    assert.ok(!ids.has(f.id), `${f.id}: 중복`);
    ids.add(f.id);
    assert.ok(f.unitN > 0 && f.grams > 0 && f.unit, `${f.name}: 기준량 오류`);
    for (const [k, v] of Object.entries(f.per)) assert.ok(Number.isFinite(v) && v >= 0, `${f.name}: ${k} 값 오류`);
    assert.ok(f.per.sugar <= f.per.carbs + 0.01, `${f.name}: 당류가 탄수화물보다 큼`);
  }
  for (const c of CATEGORIES) assert.ok(FOODS.filter((f) => f.cat === c.id).length >= 15, `${c.label}: 음식 수 부족`);
  assert.ok(FOODS.length >= 250);
});

test('음식 DB: 열량이 탄·단·지 합산(4·4·9)과 맞는지', () => {
  const bad = [];
  for (const f of FOODS) {
    const { kcal, carbs, protein, fat } = f.per;
    const atwater = carbs * 4 + protein * 4 + fat * 9;
    if (f.keywords.includes('술')) {
      if (kcal < atwater) bad.push(`${f.name}: ${kcal} < ${atwater}`); // 알코올 열량(7kcal/g)이 추가됨
      continue;
    }
    const tol = Math.max(12, atwater * 0.12);
    if (Math.abs(kcal - atwater) > tol) bad.push(`${f.name}: 표기 ${kcal} vs 계산 ${atwater.toFixed(0)}`);
  }
  assert.deepEqual(bad, []);
});

test('기초대사량: 성인은 Mifflin-St Jeor, 나이가 들수록 감소', () => {
  assert.equal(calcBmr({ sex: 'male', age: 30, heightCm: 175, weightKg: 70 }), 10 * 70 + 6.25 * 175 - 150 + 5);
  assert.equal(calcBmr({ sex: 'female', age: 30, heightCm: 162, weightKg: 60 }), 600 + 1012.5 - 150 - 161);
  const at30 = calcBmr({ ...base, age: 30 });
  const at60 = calcBmr({ ...base, age: 60 });
  assert.equal(at30 - at60, 150);
});

test('기초대사량: 청소년은 Schofield 식', () => {
  assert.ok(Math.abs(calcBmr({ sex: 'male', age: 15, heightCm: 170, weightKg: 60 }) - (17.686 * 60 + 658.2)) < 1e-9);
  assert.equal(ageGroup(18), 'teen');
  assert.equal(ageGroup(19), 'young');
  assert.equal(ageGroup(65), 'senior');
});

test('목표 열량: 감량 −550kcal, 유지 = TDEE', () => {
  const lose = calcTargets(base);
  const keep = calcTargets({ ...base, goal: 'maintain' });
  assert.equal(keep.kcal, Math.round(keep.tdee / 10) * 10);
  assert.ok(Math.abs(keep.tdee - lose.kcal - 550) <= 10);
  assert.ok(Math.abs(lose.weeklyKg + 0.5) < 0.02);
});

test('탄·단·지 목표의 열량 합이 목표 열량과 일치', () => {
  for (const preset of ['balanced', 'highProtein', 'lowCarb']) {
    for (const age of [15, 25, 45, 58, 72]) {
      const t = calcTargets({ ...base, age, goal: 'loseSlow', macroPreset: preset });
      const sum = t.carbs * 4 + t.protein * 4 + t.fat * 9;
      assert.ok(Math.abs(sum - t.kcal) <= 12, `${preset}/${age}: ${sum} vs ${t.kcal}`);
      assert.ok(t.carbs > 0 && t.protein > 0 && t.fat > 0);
    }
  }
});

test('연령 고려: 청소년·노년은 빠른 감량 제한, 하한 적용', () => {
  const teen = { ...base, age: 15, goal: 'loseFast' };
  assert.ok(goalRestrictions(teen).loseFast);
  assert.ok(goalRestrictions(teen).lose);
  assert.equal(goalRestrictions(teen).loseSlow, null);
  const t = calcTargets(teen);
  assert.equal(t.goalId, 'loseSlow');
  assert.ok(t.kcal >= t.bmr - 5, '청소년 목표는 기초대사량 이상');

  const senior = { ...base, age: 70, goal: 'lose' };
  const s = calcTargets(senior);
  assert.equal(s.goalId, 'loseSlow');
  assert.ok(s.proteinPerKg >= 1.2);
  assert.equal(s.sodiumMax, 2100);
  assert.equal(sodiumLimit(80), 1700);
  assert.equal(sodiumLimit(40), 2300);
});

test('안전 하한: 성인 여성 1,200kcal 아래로 내려가지 않음', () => {
  const t = calcTargets({ sex: 'female', age: 45, heightCm: 152, weightKg: 48, activity: 'sedentary', goal: 'loseFast' });
  assert.equal(t.kcal, 1200);
  assert.equal(t.floorApplied, true);
});

test('저체중이면 감량 목표 제한', () => {
  const p = { ...base, weightKg: 45, goal: 'lose' };
  assert.ok(goalRestrictions(p).loseSlow);
  assert.equal(calcTargets(p).goalId, 'maintain');
});

test('기록 합산과 비율', () => {
  const rice = FOODS.find((f) => f.name === '쌀밥');
  const total = sumEntries([
    { qty: 1.5, per: rice.per },
    { qty: 1, per: FOODS.find((f) => f.name === '김치찌개').per },
  ]);
  assert.equal(total.kcal, 310 * 1.5 + 240);
  const s = macroShares(total);
  assert.equal(s.carbs + s.protein + s.fat, 100);
});

test('한글 검색: 초성·입력 중 글자·부분 일치', () => {
  const t = normalize('김치찌개');
  assert.equal(matchIndex(t, 'ㄱㅊㅉㄱ'), 0);
  assert.equal(matchIndex(t, '기'), 0); // 받침 입력 전
  assert.equal(matchIndex(t, '김ㅊ'), 0);
  assert.equal(matchIndex(t, '찌개'), 2);
  assert.equal(matchIndex(t, '된장'), -1);
  assert.equal(matchIndex(normalize('토마토 파스타'), '파스'), 3);
});

// ── 내보내기 ──
import { toCsv, buildDetailRows, buildDailyRows, exportCounts, firstRecordDay, loggedDays } from '../js/export.js';

const food = (name) => FOODS.find((f) => f.name === name);
const entry = (meal, name, qty = 1) => {
  const f = food(name);
  return { id: `${meal}-${name}`, meal, fid: f.id, name: f.name, cat: f.cat, unitN: f.unitN, unit: f.unit, grams: f.grams, qty, per: f.per };
};
const sample = {
  log: {
    '2026-12-01': [entry('dinner', '김치찌개'), entry('breakfast', '쌀밥', 0.5)],
    '2026-12-03': [entry('lunch', '후라이드 치킨', 1.5)],
    '2026-12-04': [],
  },
  weights: { '2026-12-02': 62.4, '2026-12-03': 62.1 },
};

test('내보내기: 기간 안의 기록만 세고, 빈 날은 제외', () => {
  assert.deepEqual(loggedDays(sample, '2026-12-01', '2026-12-04'), ['2026-12-01', '2026-12-03']);
  assert.deepEqual(exportCounts(sample, '2026-12-01', '2026-12-04'), { days: 2, entries: 3, weights: 2 });
  assert.deepEqual(exportCounts(sample, '2026-12-02', '2026-12-02'), { days: 0, entries: 0, weights: 1 });
  assert.equal(firstRecordDay(sample), '2026-12-01');
  assert.equal(firstRecordDay({ log: {}, weights: {} }), null);
});

test('내보내기: 음식별 기록은 끼니 순서로, 양에 맞춰 계산', () => {
  const rows = buildDetailRows(sample, '2026-12-01', '2026-12-04');
  assert.equal(rows.length, 4);
  assert.equal(rows[0][0], '날짜');
  // 12/1: 아침(쌀밥 0.5공기)이 저녁(김치찌개)보다 먼저
  assert.deepEqual(rows[1], ['2026-12-01', '화', '아침', '쌀밥', '한식', 0.5, '공기', 105, 155, 34, 2.8, 0.3, 0, 3]);
  assert.equal(rows[2][3], '김치찌개');
  // 2조각 기준 음식을 1.5배 → 3조각
  assert.deepEqual(rows[3].slice(2, 9), ['점심', '후라이드 치킨', '분식·패스트푸드', 3, '조각', 225, 600]);
});

test('내보내기: 일별 요약은 합계·끼니별 열량·체중을 한 줄로', () => {
  const rows = buildDailyRows(sample, '2026-12-01', '2026-12-04', 1500);
  assert.deepEqual(rows.map((r) => r[0]), ['날짜', '2026-12-01', '2026-12-02', '2026-12-03']);
  const d1 = rows[1];
  assert.equal(d1[2], 395); // 155 + 240
  assert.equal(d1[4], 395 - 1500);
  assert.deepEqual(d1.slice(10, 14), [155, 0, 240, 0]);
  assert.equal(d1[14], 2);
  assert.equal(d1[15], '');
  // 체중만 기록한 날
  assert.equal(rows[2][2], '');
  assert.equal(rows[2][15], 62.4);
  assert.equal(rows[3][15], 62.1);
});

test('내보내기: CSV는 BOM·CRLF, 쉼표·따옴표 처리, 수식 실행 방지', () => {
  const csv = toCsv([
    ['이름', '값'],
    ['엄마표 "특제" 샐러드, 대', 12.5],
    ['=HYPERLINK("http://x")', -3],
  ]);
  assert.ok(csv.startsWith('﻿이름,값\r\n'));
  assert.ok(csv.includes('"엄마표 ""특제"" 샐러드, 대",12.5\r\n'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")",-3\r\n`)); // 문자열은 ' 를 붙여 수식으로 해석되지 않게, 숫자 -3은 그대로
});
