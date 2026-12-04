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
