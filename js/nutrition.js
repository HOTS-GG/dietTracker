// 연령·성별·신체 정보에 따른 하루 권장 섭취량 계산 (순수 함수 — DOM 의존 없음)

export const KCAL_PER_KG = 7700; // 체지방 1kg ≈ 7,700kcal

export const ACTIVITY_LEVELS = [
  { id: 'sedentary', factor: 1.2, label: '거의 안 움직여요', desc: '주로 앉아서 생활하고 운동은 거의 안 함' },
  { id: 'light', factor: 1.375, label: '가볍게 움직여요', desc: '주 1~3회 가벼운 운동, 또는 많이 걷는 편' },
  { id: 'moderate', factor: 1.55, label: '꾸준히 운동해요', desc: '주 3~5회 운동' },
  { id: 'active', factor: 1.725, label: '많이 움직여요', desc: '주 6~7회 운동, 또는 몸을 쓰는 일' },
  { id: 'athlete', factor: 1.9, label: '매우 많이 움직여요', desc: '매일 고강도 운동이나 육체노동' },
];

export const GOALS = [
  { id: 'loseFast', label: '빠르게 감량', weeklyKg: -0.75 },
  { id: 'lose', label: '감량', weeklyKg: -0.5 },
  { id: 'loseSlow', label: '천천히 감량', weeklyKg: -0.25 },
  { id: 'maintain', label: '체중 유지', weeklyKg: 0 },
  { id: 'gain', label: '증량', weeklyKg: 0.25 },
];

export const MACRO_PRESETS = [
  { id: 'balanced', label: '균형', desc: '연령별 권장 단백질 + 지방 25%, 나머지는 탄수화물' },
  { id: 'highProtein', label: '고단백', desc: '단백질을 체중 1kg당 0.4g 더 — 근력 운동을 병행할 때' },
  { id: 'lowCarb', label: '저탄수', desc: '탄수화물을 열량의 35%로 제한' },
];

export const MEALS = [
  { id: 'breakfast', label: '아침', share: 0.25 },
  { id: 'lunch', label: '점심', share: 0.35 },
  { id: 'dinner', label: '저녁', share: 0.3 },
  { id: 'snack', label: '간식', share: 0.1 },
];

export const AGE_MIN = 10;
export const AGE_MAX = 100;

const AGE_GROUPS = {
  teen: '청소년 (10~18세)',
  young: '청년 (19~29세)',
  adult: '성인 (30~49세)',
  middle: '중년 (50~64세)',
  senior: '노년 (65세 이상)',
};

export function ageGroup(age) {
  if (age < 19) return 'teen';
  if (age < 30) return 'young';
  if (age < 50) return 'adult';
  if (age < 65) return 'middle';
  return 'senior';
}

export const ageGroupLabel = (age) => AGE_GROUPS[ageGroup(age)];

/**
 * 기초대사량(kcal/일).
 * - 19세 이상: Mifflin-St Jeor 식 (나이 1살마다 −5kcal)
 * - 10~18세: Schofield 식 (성장기용, 체중 기반)
 */
export function calcBmr({ sex, age, heightCm, weightKg }) {
  if (age < 19) {
    return sex === 'male' ? 17.686 * weightKg + 658.2 : 13.384 * weightKg + 692.6;
  }
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

export function calcBmi(heightCm, weightKg) {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

// 대한비만학회(아시아·태평양) 성인 기준
export function bmiLabel(bmi) {
  if (bmi < 18.5) return '저체중';
  if (bmi < 23) return '정상';
  if (bmi < 25) return '비만 전단계(과체중)';
  if (bmi < 30) return '1단계 비만';
  if (bmi < 35) return '2단계 비만';
  return '3단계 비만';
}

// 체중 1kg당 단백질(g): 연령대 × 목표
function proteinPerKg(group, goalId) {
  const losing = goalId.startsWith('lose');
  if (group === 'teen') return 1.2;
  if (group === 'senior') return losing ? 1.4 : goalId === 'gain' ? 1.4 : 1.2;
  if (group === 'middle') return losing ? 1.4 : goalId === 'gain' ? 1.6 : 1.2;
  return losing ? 1.4 : goalId === 'gain' ? 1.6 : 1.0;
}

// 나트륨 만성질환위험감소섭취량 (2020 한국인 영양소 섭취기준)
export function sodiumLimit(age) {
  if (age >= 75) return 1700;
  if (age >= 65) return 2100;
  return 2300;
}

/** 연령·체형에 따라 선택할 수 있는 목표인지. { [goalId]: 사유 문자열 | null } */
export function goalRestrictions(profile) {
  const group = ageGroup(profile.age);
  const bmi = calcBmi(profile.heightCm, profile.weightKg);
  const out = {};
  for (const g of GOALS) {
    let reason = null;
    const fast = g.id === 'lose' || g.id === 'loseFast';
    if (group === 'teen' && fast) reason = '성장기에는 천천히 감량만 권장해요';
    else if (group === 'senior' && fast) reason = '65세 이상은 근손실 예방을 위해 천천히 감량만 권장해요';
    else if (group !== 'teen' && bmi < 18.5 && g.id.startsWith('lose')) reason = '현재 저체중이라 감량은 권장하지 않아요';
    out[g.id] = reason;
  }
  return out;
}

export function effectiveGoalId(profile) {
  const restricted = goalRestrictions(profile);
  if (!restricted[profile.goal] && GOALS.some((g) => g.id === profile.goal)) return profile.goal;
  if (!restricted.loseSlow && String(profile.goal).startsWith('lose')) return 'loseSlow';
  return 'maintain';
}

const round10 = (n) => Math.round(n / 10) * 10;

/**
 * 프로필 → 하루 목표.
 * profile: { sex, age, heightCm, weightKg, activity, goal, macroPreset?, manualKcal?, targetWeightKg? }
 */
export function calcTargets(profile) {
  const group = ageGroup(profile.age);
  const bmrRaw = calcBmr(profile);
  const activity = ACTIVITY_LEVELS.find((a) => a.id === profile.activity) || ACTIVITY_LEVELS[1];
  const tdeeRaw = bmrRaw * activity.factor;
  const goalId = effectiveGoalId(profile);
  const goal = GOALS.find((g) => g.id === goalId);
  const delta = (goal.weeklyKg * KCAL_PER_KG) / 7;

  // 안전 하한: 청소년은 기초대사량, 성인은 남 1,500 / 여 1,200kcal (단, 유지 열량보다 높아지지는 않음)
  const baseFloor = group === 'teen' ? bmrRaw : profile.sex === 'male' ? 1500 : 1200;
  const floor = Math.min(baseFloor, tdeeRaw);
  let kcalRaw = tdeeRaw + delta;
  let floorApplied = false;
  if (delta < 0 && kcalRaw < floor) {
    kcalRaw = floor;
    floorApplied = true;
  }

  const manual = Number(profile.manualKcal) > 0 ? Number(profile.manualKcal) : null;
  const kcal = manual ? Math.round(manual) : round10(kcalRaw);

  // 단백질은 체중 기준. 성인 비만(BMI>25)은 BMI 25에 해당하는 체중으로 계산해 과다 산정 방지
  const bmi = calcBmi(profile.heightCm, profile.weightKg);
  const hM = profile.heightCm / 100;
  const refWeight = group === 'teen' ? profile.weightKg : Math.min(profile.weightKg, 25 * hM * hM);
  const preset = group === 'teen' ? 'balanced' : profile.macroPreset || 'balanced';
  let perKg = proteinPerKg(group, goalId);
  if (preset === 'highProtein') perKg += 0.4;
  if (preset === 'lowCarb') perKg += 0.2;
  const protein = Math.round(Math.min(refWeight * perKg, (kcal * 0.35) / 4));

  let fat;
  let carbs;
  if (preset === 'lowCarb') {
    carbs = Math.round((kcal * 0.35) / 4);
    fat = Math.max(0, Math.round((kcal - carbs * 4 - protein * 4) / 9));
  } else {
    fat = Math.round((kcal * 0.25) / 9);
    carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  }

  const weeklyKg = ((kcal - tdeeRaw) * 7) / KCAL_PER_KG;
  let weeksToTarget = null;
  const tw = Number(profile.targetWeightKg);
  if (tw > 0 && Math.abs(weeklyKg) >= 0.05) {
    const diff = tw - profile.weightKg;
    if (diff !== 0 && Math.sign(diff) === Math.sign(weeklyKg)) weeksToTarget = Math.ceil(diff / weeklyKg);
  }

  return {
    group,
    groupLabel: AGE_GROUPS[group],
    bmr: Math.round(bmrRaw),
    tdee: Math.round(tdeeRaw),
    goalId,
    goalChanged: goalId !== profile.goal,
    kcal,
    manual: !!manual,
    floorApplied: floorApplied && !manual,
    protein,
    carbs,
    fat,
    proteinPerKg: perKg,
    preset,
    sugarMax: Math.round((kcal * 0.2) / 4), // 총당류: 에너지의 20% 이내
    sodiumMax: sodiumLimit(profile.age),
    weeklyKg,
    weeksToTarget,
    bmi,
    bmiLabel: group === 'teen' ? null : bmiLabel(bmi),
    notes: buildNotes(profile, { group, bmi, floorApplied: floorApplied && !manual, goalId, perKg, manual, kcal, bmrRaw }),
  };
}

function buildNotes(profile, t) {
  const notes = [];
  const losing = t.goalId.startsWith('lose');
  if (t.group === 'teen') {
    notes.push({
      tone: 'warn',
      text: '성장기에는 무리한 감량이 키 성장과 발달에 영향을 줄 수 있어요. 목표 열량은 기초대사량 아래로 내려가지 않게 계산했고, 감량 속도도 "천천히"까지만 선택할 수 있어요. 식단 조절은 보호자·전문가와 함께 하세요.',
    });
    notes.push({ tone: 'info', text: '기초대사량은 성장기용 Schofield 식으로 계산했어요. 칼슘·철분이 풍부한 유제품, 살코기, 채소를 거르지 마세요.' });
  } else if (t.group === 'young' || t.group === 'adult') {
    notes.push({
      tone: 'info',
      text: '기초대사량은 Mifflin-St Jeor 식으로 계산했어요. 이 식에서는 나이가 한 살 많아질 때마다 기초대사량이 5kcal씩 줄어들어요.',
    });
  } else if (t.group === 'middle') {
    notes.push({
      tone: 'info',
      text: '50대부터는 근육량이 눈에 띄게 줄기 시작해요. 단백질을 한 끼에 몰지 말고 세 끼에 고르게(끼니당 20~30g) 나누고, 근력 운동을 병행하면 기초대사량을 지키는 데 도움이 돼요.',
    });
  } else {
    notes.push({
      tone: 'warn',
      text: '65세 이상은 급격한 감량이 근감소로 이어지기 쉬워요. 감량 속도는 "천천히"까지만 선택할 수 있고, 단백질은 체중 1kg당 1.2g 이상으로 잡았어요. 신장 질환이 있다면 단백질 섭취량은 의료진과 상의하세요.',
    });
    notes.push({ tone: 'info', text: `나트륨 목표는 연령 기준에 맞춰 하루 ${sodiumLimit(profile.age).toLocaleString('ko-KR')}mg으로 낮췄어요. 국물은 건더기 위주로 드세요.` });
  }
  if (t.group !== 'teen' && t.bmi < 18.5) {
    notes.push({ tone: 'warn', text: '현재 BMI가 저체중 범위예요. 감량 대신 체중 유지나 증량을 권장해요.' });
  }
  if (t.floorApplied) {
    notes.push({
      tone: 'warn',
      text:
        t.group === 'teen'
          ? '선택한 목표대로면 기초대사량보다 적게 먹게 되어, 목표 열량을 기초대사량으로 올렸어요.'
          : `선택한 감량 속도대로면 너무 적게 먹게 되어, 안전 하한(${profile.sex === 'male' ? '1,500' : '1,200'}kcal)으로 맞췄어요. 실제 감량 속도는 조금 느려져요.`,
    });
  }
  if (t.manual && losing && t.kcal < t.bmrRaw) {
    notes.push({ tone: 'warn', text: '직접 입력한 목표 열량이 기초대사량보다 낮아요. 장기간 유지하면 근손실·요요 위험이 커져요.' });
  }
  return notes;
}

// ── 기록 합산 ────────────────────────────────────────────────

export const NUTRIENTS = ['kcal', 'carbs', 'protein', 'fat', 'sugar', 'sodium'];

export const emptyTotals = () => ({ kcal: 0, carbs: 0, protein: 0, fat: 0, sugar: 0, sodium: 0 });

/** entry: { qty(1회 제공량 대비 배수), per: {kcal, carbs, ...}(1회 제공량 기준) } */
export function entryTotals(entry) {
  const out = emptyTotals();
  for (const k of NUTRIENTS) out[k] = (Number(entry.per?.[k]) || 0) * (Number(entry.qty) || 0);
  return out;
}

export function sumEntries(entries) {
  const out = emptyTotals();
  for (const e of entries || []) {
    const t = entryTotals(e);
    for (const k of NUTRIENTS) out[k] += t[k];
  }
  return out;
}

/** 탄·단·지 열량 비율(%) — 합이 100이 되도록 */
export function macroShares({ carbs, protein, fat }) {
  const c = carbs * 4;
  const p = protein * 4;
  const f = fat * 9;
  const total = c + p + f;
  if (total <= 0) return { carbs: 0, protein: 0, fat: 0 };
  const cs = Math.round((c / total) * 100);
  const ps = Math.round((p / total) * 100);
  return { carbs: cs, protein: ps, fat: 100 - cs - ps };
}
