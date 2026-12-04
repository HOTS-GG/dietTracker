import { FOODS, CATEGORIES, categoryLabel } from './foods.js';
import {
  ACTIVITY_LEVELS,
  GOALS,
  MACRO_PRESETS,
  MEALS,
  AGE_MIN,
  AGE_MAX,
  calcTargets,
  goalRestrictions,
  effectiveGoalId,
  ageGroup,
  sumEntries,
  entryTotals,
  macroShares,
  emptyTotals,
  NUTRIENTS,
} from './nutrition.js';
import { matchIndex, normalize } from './hangul.js';
import { loadState, saveState, defaultState, exportJson, importJson, todayKey, shiftKey, formatDate, shortDate } from './store.js';
import { ringSvg, columnChart, lineChart } from './charts.js';
import { toCsv, buildDetailRows, buildDailyRows, exportCounts, firstRecordDay } from './export.js';

// ── 공통 도우미 ─────────────────────────────────────────────

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Math.round(n).toLocaleString('ko-KR');
const dec1 = (n) => (Math.round(n * 10) / 10).toLocaleString('ko-KR');
const fmtQty = (n) => String(Math.round(n * 100) / 100);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const measureOf = (cat) => (cat === 'dr' ? 'ml' : 'g');
// 터치 기기에서는 대화상자를 열 때 입력란에 자동 포커스하지 않음 (화면 키보드가 목록·버튼을 가리지 않게)
const TOUCH = window.matchMedia('(pointer: coarse)').matches;

const MACROS = [
  { key: 'carbs', label: '탄수화물', short: '탄', color: 'var(--c-carb)' },
  { key: 'protein', label: '단백질', short: '단', color: 'var(--c-prot)' },
  { key: 'fat', label: '지방', short: '지', color: 'var(--c-fat)' },
];

const ICON = {
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.3"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></svg>',
};

// ── 상태 ────────────────────────────────────────────────────

let state = loadState();
const ui = { route: 'today', date: todayKey(), range: 7 };
let saveWarned = false;
let lastDeleted = null;

function persist() {
  if (!saveState(state) && !saveWarned) {
    saveWarned = true;
    notify('이 브라우저에서는 기록을 저장할 수 없어요. 사생활 보호 모드를 꺼 주세요.');
  }
}

const targets = () => calcTargets(state.profile);
const dayEntries = (key) => state.log[key] || [];

function applyTheme() {
  const root = document.documentElement;
  if (state.theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = state.theme;
}

// ── 알림(토스트) ─────────────────────────────────────────────

let toastTimer;
function notify(message, action) {
  const dlg = $('#dlg-food');
  // 모달이 열려 있으면 바깥 영역은 비활성(inert)이므로 대화상자 안의 상태 줄에 표시
  const inDialog = dlg.open && $('#dlg-status');
  if (inDialog) {
    $('#dlg-status').textContent = message;
    return;
  }
  const toast = $('#toast');
  toast.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(text);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.dataset.action = action.id;
    btn.textContent = action.label;
    toast.append(btn);
  }
  toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-on'), action ? 6000 : 3200);
}

// ── 화면: 오늘 ──────────────────────────────────────────────

function meterHtml({ label, color, value, max, unit, limit = false }) {
  const pct = max > 0 ? clamp((value / max) * 100, 0, 100) : 0;
  const over = value > max * 1.001;
  return `<div class="meter ${over && limit ? 'is-over' : ''}" style="--c:${color}">
    <div class="meter-head">
      <span class="meter-name"><i class="swatch"></i>${label}</span>
      <span class="meter-val"><b>${num(value)}</b> / ${num(max)}${unit}${limit ? ' 이하' : ''}</span>
    </div>
    <div class="meter-track" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="${Math.round(max)}" aria-valuenow="${Math.round(value)}" aria-valuetext="${num(value)}${unit} / ${num(max)}${unit}">
      <div class="meter-fill" style="width:${pct.toFixed(1)}%"></div>
    </div>
    ${over && limit ? `<p class="meter-flag">${ICON.warn}권고 상한 초과</p>` : ''}
  </div>`;
}

function dayTip(total, t, entries, isToday) {
  if (!entries.length) return isToday ? '먹은 음식을 기록하면 남은 열량과 영양소를 바로 계산해 드려요.' : '이 날은 기록이 없어요.';
  const kLeft = t.kcal - total.kcal;
  const pLeft = t.protein - total.protein;
  if (kLeft < -20) return `목표보다 ${num(-kLeft)}kcal 더 먹었어요. 하루쯤은 괜찮아요 — 내일 평소대로 이어가면 돼요.`;
  if (total.sodium > t.sodiumMax) return '나트륨이 하루 권고량을 넘었어요. 국물은 남기고 물을 충분히 드세요.';
  if (total.sugar > t.sugarMax) return '당류가 권고 상한을 넘었어요. 음료와 디저트를 확인해 보세요.';
  if (pLeft > 20 && kLeft > 120) return `단백질이 ${num(pLeft)}g 더 필요해요. 닭가슴살 1개(23g)나 삶은 계란 2개(13g)를 더해 보세요.`;
  if (kLeft < 100) return '오늘 목표 열량을 거의 채웠어요. 잘하고 있어요.';
  return `목표까지 ${num(kLeft)}kcal 남았어요.`;
}

function entryAmount(e) {
  return `${fmtQty(e.qty * e.unitN)}${e.unit} · ${num(e.qty * e.grams)}${measureOf(e.cat)}`;
}

function mealCardHtml(meal, entries, t, prevEntries) {
  const list = entries.filter((e) => e.meal === meal.id);
  const total = sumEntries(list);
  const guide = Math.round((t.kcal * meal.share) / 10) * 10;
  const canCopy = !list.length && prevEntries.some((e) => e.meal === meal.id);
  const rows = list
    .map((e) => {
      const et = entryTotals(e);
      return `<li><button type="button" class="entry" data-action="edit-entry" data-id="${esc(e.id)}">
        <span class="entry-main"><span class="entry-name">${esc(e.name)}</span><span class="entry-amt">${esc(entryAmount(e))}</span></span>
        <span class="entry-side"><span class="entry-kcal">${num(et.kcal)}<small>kcal</small></span>
        <span class="entry-macro">탄 ${num(et.carbs)} · 단 ${num(et.protein)} · 지 ${num(et.fat)}</span></span>
      </button></li>`;
    })
    .join('');
  return `<section class="card meal" aria-labelledby="meal-${meal.id}">
    <header class="meal-head">
      <div><h2 id="meal-${meal.id}">${meal.label}</h2>
      <p class="meal-sub">${list.length ? `<b>${num(total.kcal)}</b>kcal · ` : ''}권장 약 ${num(guide)}kcal</p></div>
      <button type="button" class="btn soft sm" data-action="open-add" data-meal="${meal.id}" aria-label="${meal.label}에 음식 추가">${ICON.plus}추가</button>
    </header>
    ${list.length ? `<ul class="entries">${rows}</ul>` : `<p class="empty">아직 기록이 없어요.${canCopy ? ` <button type="button" class="link" data-action="copy-prev" data-meal="${meal.id}">전날 ${meal.label} 그대로 가져오기</button>` : ''}</p>`}
  </section>`;
}

function viewToday() {
  const t = targets();
  const entries = dayEntries(ui.date);
  const total = sumEntries(entries);
  const remain = t.kcal - total.kcal;
  const over = remain < 0;
  const isToday = ui.date === todayKey();
  const prevEntries = dayEntries(shiftKey(ui.date, -1));

  return `<header class="page-head">
    <div class="date-nav">
      <button type="button" class="icon-btn" data-action="date-prev" aria-label="이전 날">${ICON.prev}</button>
      <button type="button" class="date-label" data-action="pick-date" aria-label="날짜 선택: ${formatDate(ui.date)}">
        <span class="date-text">${formatDate(ui.date)}</span>${isToday ? '<span class="badge">오늘</span>' : ''}${ICON.calendar}
      </button>
      <input type="date" id="date-input" class="date-input" value="${ui.date}" max="${todayKey()}" tabindex="-1" aria-hidden="true">
      <button type="button" class="icon-btn" data-action="date-next" aria-label="다음 날" ${isToday ? 'disabled' : ''}>${ICON.next}</button>
    </div>
    ${isToday ? '' : '<button type="button" class="btn ghost sm" data-action="date-today">오늘로 이동</button>'}
  </header>
  <div class="today-grid">
    <section class="card summary" aria-label="하루 요약">
      <div class="ring-wrap">
        ${ringSvg(total.kcal / t.kcal, over)}
        <div class="ring-center">
          <span class="ring-label">${over ? `${ICON.warn}목표 초과` : '남은 열량'}</span>
          <strong class="hero">${num(Math.abs(remain))}</strong>
          <span class="ring-unit">kcal</span>
        </div>
      </div>
      <dl class="kcal-line">
        <div><dt>섭취</dt><dd>${num(total.kcal)}</dd></div>
        <div><dt>목표</dt><dd>${num(t.kcal)}</dd></div>
      </dl>
      <div class="macros">
        ${MACROS.map((m) => meterHtml({ label: m.label, color: m.color, value: total[m.key], max: t[m.key], unit: 'g' })).join('')}
      </div>
      <div class="limits">
        ${meterHtml({ label: '당류', color: 'var(--c-neutral)', value: total.sugar, max: t.sugarMax, unit: 'g', limit: true })}
        ${meterHtml({ label: '나트륨', color: 'var(--c-neutral)', value: total.sodium, max: t.sodiumMax, unit: 'mg', limit: true })}
      </div>
      <p class="tip">${esc(dayTip(total, t, entries, isToday))}</p>
    </section>
    <div class="meals">
      ${MEALS.map((m) => mealCardHtml(m, entries, t, prevEntries)).join('')}
    </div>
  </div>`;
}

// ── 화면: 통계 ──────────────────────────────────────────────

function statsData(range) {
  const end = todayKey();
  const days = [];
  for (let i = range - 1; i >= 0; i--) {
    const key = shiftKey(end, -i);
    const entries = dayEntries(key);
    days.push({ key, total: sumEntries(entries), logged: entries.length > 0 });
  }
  const logged = days.filter((d) => d.logged);
  const avg = emptyTotals();
  for (const d of logged) for (const k of NUTRIENTS) avg[k] += d.total[k] / logged.length;

  let streak = 0;
  let cursor = dayEntries(end).length ? end : shiftKey(end, -1);
  while (dayEntries(cursor).length) {
    streak++;
    cursor = shiftKey(cursor, -1);
  }

  const start = days[0].key;
  const weights = Object.entries(state.weights)
    .filter(([k, v]) => k >= start && k <= end && Number(v) > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => ({ key, value: Number(value) }));
  return { days, logged, avg, streak, weights };
}

function shareBarHtml(label, shares) {
  const segs = MACROS.filter((m) => shares[m.key] > 0)
    .map((m) => `<span class="seg-part" style="flex:${shares[m.key]};background:${m.color}" title="${m.label} ${shares[m.key]}%">${shares[m.key] >= 12 ? `${shares[m.key]}%` : ''}</span>`)
    .join('');
  const text = MACROS.map((m) => `${m.label} ${shares[m.key]}%`).join(', ');
  return `<div class="share-row"><span class="share-label">${label}</span>
    <div class="seg-bar" role="img" aria-label="${label} 열량 비율: ${text}">${segs || '<span class="seg-empty"></span>'}</div></div>`;
}

function viewStats() {
  const t = targets();
  const s = statsData(ui.range);
  const within = s.logged.filter((d) => d.total.kcal <= t.kcal + 50).length;
  const first = s.weights[0];
  const last = s.weights[s.weights.length - 1];
  const wDelta = first && last && first !== last ? last.value - first.value : null;
  const todayW = state.weights[todayKey()] ?? '';

  const tile = (label, value, unit, sub) => `<div class="tile"><span class="tile-label">${label}</span>
    <span class="tile-value">${value}<small>${unit}</small></span><span class="tile-sub">${sub}</span></div>`;

  const kcalRows = s.days
    .slice()
    .reverse()
    .map((d) => `<tr><th scope="row">${formatDate(d.key)}</th><td>${d.logged ? num(d.total.kcal) : '–'}</td><td>${d.logged ? num(d.total.carbs) : '–'}</td><td>${d.logged ? num(d.total.protein) : '–'}</td><td>${d.logged ? num(d.total.fat) : '–'}</td></tr>`)
    .join('');
  const weightRows = s.weights
    .slice()
    .reverse()
    .map((w) => `<tr><th scope="row">${formatDate(w.key)}</th><td>${w.value.toFixed(1)}</td></tr>`)
    .join('');

  return `<header class="page-head">
    <h1>통계</h1>
    <div class="head-tools">
      <div class="seg-ctl" role="group" aria-label="기간">
        ${[7, 30].map((r) => `<button type="button" data-action="range" data-range="${r}" aria-pressed="${ui.range === r}">최근 ${r}일</button>`).join('')}
      </div>
      <button type="button" class="btn soft sm" data-action="open-export">${ICON.download}내보내기</button>
    </div>
  </header>
  <div class="tiles">
    ${tile('하루 평균 섭취', s.logged.length ? num(s.avg.kcal) : '–', 'kcal', `목표 ${num(t.kcal)}kcal`)}
    ${tile('목표 이내인 날', s.logged.length ? within : '–', `/ ${s.logged.length}일`, '기록한 날 기준')}
    ${tile('연속 기록', s.streak, '일', s.streak ? '계속 이어가 보세요' : '오늘부터 시작해요')}
    ${tile('체중 변화', wDelta === null ? '–' : `${wDelta > 0 ? '+' : wDelta < 0 ? '−' : ''}${Math.abs(wDelta).toFixed(1)}`, 'kg', last ? `현재 ${last.value.toFixed(1)}kg` : '체중을 기록해 보세요')}
  </div>
  <div class="stats-grid">
    <section class="card chart-card wide" aria-labelledby="h-kcal">
      <h2 id="h-kcal">일별 섭취 열량</h2>
      <p class="card-sub">최근 ${ui.range}일 · kcal · 목표 ${num(t.kcal)}</p>
      ${s.logged.length ? '<div class="chart-wrap" id="chart-kcal"></div>' : '<p class="empty chart-empty">이 기간에는 식단 기록이 없어요.</p>'}
      <details class="table-view"><summary>표로 보기</summary>
        <div class="table-scroll"><table><thead><tr><th scope="col">날짜</th><th scope="col">열량(kcal)</th><th scope="col">탄수화물(g)</th><th scope="col">단백질(g)</th><th scope="col">지방(g)</th></tr></thead><tbody>${kcalRows}</tbody></table></div>
      </details>
    </section>
    <section class="card chart-card" aria-labelledby="h-macro">
      <h2 id="h-macro">탄·단·지 비율</h2>
      <p class="card-sub">기록한 날의 평균 · 열량 기준</p>
      ${s.logged.length ? shareBarHtml('섭취', macroShares(s.avg)) : '<p class="empty chart-empty">기록이 쌓이면 비율을 보여 드려요.</p>'}
      ${shareBarHtml('목표', macroShares(t))}
      <ul class="legend">
        ${MACROS.map((m) => `<li><i class="swatch" style="--c:${m.color}"></i><span>${m.label}</span><b>${s.logged.length ? `${num(s.avg[m.key])}g` : '–'}</b><span class="legend-sub">목표 ${num(t[m.key])}g</span></li>`).join('')}
      </ul>
    </section>
    <section class="card chart-card" aria-labelledby="h-weight">
      <h2 id="h-weight">체중</h2>
      <p class="card-sub">최근 ${ui.range}일 · kg</p>
      <form id="weight-form" class="weight-form">
        <label for="weight-input">오늘 체중</label>
        <div class="unit-field"><input id="weight-input" name="weight" type="number" inputmode="decimal" min="20" max="300" step="0.1" value="${esc(todayW)}" placeholder="${state.profile.weightKg}" required><span>kg</span></div>
        <button type="submit" class="btn soft">기록</button>
      </form>
      ${s.weights.length ? '<div class="chart-wrap" id="chart-weight"></div>' : '<p class="empty chart-empty">체중을 기록하면 변화를 그래프로 보여 드려요.</p>'}
      ${s.weights.length ? `<details class="table-view"><summary>표로 보기</summary><div class="table-scroll"><table><thead><tr><th scope="col">날짜</th><th scope="col">체중(kg)</th></tr></thead><tbody>${weightRows}</tbody></table></div></details>` : ''}
    </section>
  </div>`;
}

const chartModels = {};

function drawCharts() {
  if (ui.route !== 'stats' || !state.profile) return;
  const t = targets();
  const s = statsData(ui.range);
  const kcalEl = $('#chart-kcal');
  if (kcalEl) {
    const model = columnChart({
      width: kcalEl.clientWidth,
      goal: t.kcal,
      days: s.days.map((d) => ({ label: shortDate(d.key), title: formatDate(d.key), value: d.logged ? d.total.kcal : 0 })),
    });
    kcalEl.innerHTML = `${model.svg}<div class="chart-tip" hidden></div>`;
    chartModels.kcal = model;
  }
  const wEl = $('#chart-weight');
  if (wEl) {
    const startKey = s.days[0].key;
    const span = Math.max(1, ui.range - 1);
    const dayIndex = (key) => Math.round((new Date(`${key}T00:00`) - new Date(`${startKey}T00:00`)) / 86400000);
    const model = lineChart({
      width: wEl.clientWidth,
      points: s.weights.map((w) => ({ t: dayIndex(w.key) / span, title: shortDate(w.key), value: w.value })),
      startLabel: shortDate(startKey),
      endLabel: shortDate(s.days[s.days.length - 1].key),
    });
    wEl.innerHTML = `${model.svg}<div class="chart-tip" hidden></div>`;
    chartModels.weight = model;
  }
}

function showTip(wrap, mark) {
  const tip = $('.chart-tip', wrap);
  tip.replaceChildren();
  const v = document.createElement('strong');
  v.textContent = mark.value;
  const l = document.createElement('span');
  l.textContent = mark.title;
  tip.append(v, l);
  tip.hidden = false;
  const half = tip.offsetWidth / 2;
  tip.style.left = `${clamp(mark.x, half + 4, wrap.clientWidth - half - 4)}px`;
  tip.style.top = `${Math.max(0, mark.y - tip.offsetHeight - 10)}px`;
}

function hideTip(wrap) {
  const tip = $('.chart-tip', wrap);
  if (tip) tip.hidden = true;
  $$('.col.is-hover', wrap).forEach((el) => el.classList.remove('is-hover'));
  $$('.crosshair, .dot-hover', wrap).forEach((el) => el.setAttribute('visibility', 'hidden'));
}

function hoverColumn(hit) {
  const wrap = hit.closest('.chart-wrap');
  const i = Number(hit.dataset.i);
  hideTip(wrap);
  $(`.col[data-i="${i}"]`, wrap)?.classList.add('is-hover');
  showTip(wrap, chartModels.kcal.marks[i]);
}

let weightIdx = -1;
function hoverWeight(wrap, idx) {
  const marks = chartModels.weight.marks;
  weightIdx = clamp(idx, 0, marks.length - 1);
  const m = marks[weightIdx];
  const ch = $('.crosshair', wrap);
  ch.setAttribute('x1', m.x);
  ch.setAttribute('x2', m.x);
  ch.setAttribute('visibility', 'visible');
  const dot = $('.dot-hover', wrap);
  dot.setAttribute('cx', m.x);
  dot.setAttribute('cy', m.y);
  dot.setAttribute('visibility', 'visible');
  showTip(wrap, m);
}

function nearestWeight(wrap, clientX) {
  const x = clientX - wrap.getBoundingClientRect().left;
  const marks = chartModels.weight.marks;
  let best = 0;
  marks.forEach((m, i) => {
    if (Math.abs(m.x - x) < Math.abs(marks[best].x - x)) best = i;
  });
  return best;
}

// ── 화면: 내 정보 ───────────────────────────────────────────

function viewProfile() {
  const p = state.profile || {};
  const isNew = !state.profile;
  const val = (k) => (p[k] != null && p[k] !== '' ? esc(p[k]) : '');
  const activity = p.activity || 'light';
  const goal = p.goal || 'lose';
  const preset = p.macroPreset || 'balanced';

  return `<header class="page-head">
    <div>
      <h1>${isNew ? '반가워요! 먼저 내 정보를 알려 주세요' : '내 정보'}</h1>
      ${isNew ? '<p class="page-sub">나이·성별·체격·활동량에 맞춰 하루 목표 열량과 탄수화물·단백질·지방 목표를 계산해 드려요.</p>' : ''}
    </div>
  </header>
  <div class="profile-grid">
    <form id="profile-form" class="card form" novalidate>
      <fieldset>
        <legend>성별</legend>
        <div class="choice-row">
          <label class="choice"><input type="radio" name="sex" value="female" ${p.sex === 'female' ? 'checked' : ''} required><span>여성</span></label>
          <label class="choice"><input type="radio" name="sex" value="male" ${p.sex === 'male' ? 'checked' : ''} required><span>남성</span></label>
        </div>
      </fieldset>
      <div class="field-row">
        <label class="field"><span>나이</span><div class="unit-field"><input name="age" type="number" inputmode="numeric" min="${AGE_MIN}" max="${AGE_MAX}" step="1" value="${val('age')}" required><span>세</span></div></label>
        <label class="field"><span>키</span><div class="unit-field"><input name="heightCm" type="number" inputmode="decimal" min="100" max="230" step="0.1" value="${val('heightCm')}" required><span>cm</span></div></label>
      </div>
      <div class="field-row">
        <label class="field"><span>현재 체중</span><div class="unit-field"><input name="weightKg" type="number" inputmode="decimal" min="20" max="300" step="0.1" value="${val('weightKg')}" required><span>kg</span></div></label>
        <label class="field"><span>목표 체중 <em>선택</em></span><div class="unit-field"><input name="targetWeightKg" type="number" inputmode="decimal" min="20" max="300" step="0.1" value="${val('targetWeightKg')}"><span>kg</span></div></label>
      </div>
      <p class="form-error" id="profile-error" role="alert" hidden></p>
      <fieldset>
        <legend>평소 활동량</legend>
        <div class="choice-list">
          ${ACTIVITY_LEVELS.map((a) => `<label class="choice block"><input type="radio" name="activity" value="${a.id}" ${a.id === activity ? 'checked' : ''}><span><b>${a.label}</b><small>${a.desc}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <fieldset>
        <legend>목표</legend>
        <div class="choice-list">
          ${GOALS.map((g) => `<label class="choice block"><input type="radio" name="goal" value="${g.id}" ${g.id === goal ? 'checked' : ''}><span><b>${g.label}</b><small data-goal-note="${g.id}" data-default="${g.weeklyKg === 0 ? '지금 체중 유지' : `주당 약 ${g.weeklyKg > 0 ? '+' : '−'}${Math.abs(g.weeklyKg)}kg`}"></small></span></label>`).join('')}
        </div>
      </fieldset>
      <fieldset id="preset-fieldset">
        <legend>영양소 비율</legend>
        <div class="choice-list">
          ${MACRO_PRESETS.map((m) => `<label class="choice block"><input type="radio" name="macroPreset" value="${m.id}" ${m.id === preset ? 'checked' : ''}><span><b>${m.label}</b><small>${m.desc}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <details class="advanced" ${p.manualKcal ? 'open' : ''}>
        <summary>목표 열량 직접 정하기</summary>
        <label class="field"><span>하루 목표 열량 <em>비워 두면 자동 계산</em></span><div class="unit-field"><input name="manualKcal" type="number" inputmode="numeric" min="800" max="6000" step="10" value="${val('manualKcal')}"><span>kcal</span></div></label>
      </details>
      <button type="submit" class="btn primary lg">${isNew ? '시작하기' : '저장'}</button>
    </form>
    <div class="profile-side">
      <section class="card result" id="profile-result" aria-live="polite" aria-label="계산 결과"></section>
      ${isNew ? '' : settingsHtml()}
    </div>
  </div>
  <p class="disclaimer">이 앱의 계산값은 일반적인 건강 정보이며 의학적 진단·처방이 아니에요. 임신·수유 중이거나 당뇨·신장 질환 등 지병이 있다면 의료진과 상의해 목표를 정하세요. 기준: 2020 한국인 영양소 섭취기준, 대한비만학회 BMI 분류.</p>`;
}

function settingsHtml() {
  const customs = state.customFoods;
  return `<section class="card settings" aria-labelledby="h-settings">
    <h2 id="h-settings">설정</h2>
    <div class="setting">
      <span class="setting-label">화면 테마</span>
      <div class="seg-ctl" role="group" aria-label="화면 테마">
        ${[['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']].map(([id, label]) => `<button type="button" data-action="theme" data-theme="${id}" aria-pressed="${state.theme === id}">${label}</button>`).join('')}
      </div>
    </div>
    <div class="setting col">
      <span class="setting-label">내 음식 <small>${customs.length}개</small></span>
      ${customs.length ? `<ul class="custom-list">${customs.map((f) => `<li><span>${esc(f.name)} <small>${fmtQty(f.unitN)}${esc(f.unit)} · ${num(f.per.kcal)}kcal</small></span><button type="button" class="link danger" data-action="delete-custom" data-id="${esc(f.id)}">삭제</button></li>`).join('')}</ul>` : '<p class="empty">음식 기록 화면의 "직접 입력"으로 나만의 음식을 저장할 수 있어요.</p>'}
    </div>
    <div class="setting col">
      <span class="setting-label">데이터 <small>기록은 이 기기의 브라우저에만 저장돼요</small></span>
      <div class="btn-row">
        <button type="button" class="btn soft sm" data-action="open-export">${ICON.download}기록 내보내기</button>
        <button type="button" class="btn soft sm" data-action="import">백업 불러오기</button>
        <button type="button" class="btn soft sm danger" data-action="reset">모든 기록 지우기</button>
      </div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
    </div>
  </section>`;
}

function readProfileForm(form) {
  const fd = new FormData(form);
  const n = (k) => {
    const v = parseFloat(fd.get(k));
    return Number.isFinite(v) ? v : null;
  };
  return {
    sex: fd.get('sex'),
    age: n('age'),
    heightCm: n('heightCm'),
    weightKg: n('weightKg'),
    targetWeightKg: n('targetWeightKg'),
    activity: fd.get('activity') || 'light',
    goal: fd.get('goal') || 'lose',
    macroPreset: fd.get('macroPreset') || 'balanced',
    manualKcal: n('manualKcal'),
  };
}

function profileProblem(p) {
  if (p.sex !== 'male' && p.sex !== 'female') return '성별을 선택해 주세요.';
  if (p.age == null) return '나이를 입력해 주세요.';
  if (p.age < AGE_MIN || p.age > AGE_MAX) return `나이는 ${AGE_MIN}~${AGE_MAX}세 사이로 입력해 주세요. (10세 미만 어린이는 성장 기준이 달라 지원하지 않아요.)`;
  if (p.heightCm == null || p.heightCm < 100 || p.heightCm > 230) return '키를 100~230cm 사이로 입력해 주세요.';
  if (p.weightKg == null || p.weightKg < 20 || p.weightKg > 300) return '체중을 20~300kg 사이로 입력해 주세요.';
  if (p.targetWeightKg != null && (p.targetWeightKg < 20 || p.targetWeightKg > 300)) return '목표 체중을 20~300kg 사이로 입력해 주세요.';
  if (p.manualKcal != null && (p.manualKcal < 800 || p.manualKcal > 6000)) return '직접 정하는 목표 열량은 800~6,000kcal 사이로 입력해 주세요.';
  return null;
}

function resultHtml(p) {
  const t = calcTargets(p);
  const shares = macroShares(t);
  const weekly = Math.abs(t.weeklyKg) < 0.05 ? '체중 유지 수준' : `주당 약 ${t.weeklyKg > 0 ? '+' : '−'}${Math.abs(t.weeklyKg).toFixed(2).replace(/0$/, '')}kg 예상`;
  const eta = t.weeksToTarget ? ` · 목표 체중까지 약 ${t.weeksToTarget}주` : '';
  return `<h2>하루 목표</h2>
    <p class="result-hero"><strong>${num(t.kcal)}</strong><span>kcal</span></p>
    <p class="result-sub">${weekly}${eta}${t.manual ? ' · 직접 입력한 값' : ''}</p>
    <dl class="facts">
      <div><dt>연령대</dt><dd>${t.groupLabel}</dd></div>
      <div><dt>기초대사량</dt><dd>${num(t.bmr)}kcal</dd></div>
      <div><dt>하루 소비 열량</dt><dd>${num(t.tdee)}kcal</dd></div>
      <div><dt>BMI</dt><dd>${t.bmi.toFixed(1)}${t.bmiLabel ? ` · ${t.bmiLabel}` : ' · 청소년은 성장도표 기준'}</dd></div>
    </dl>
    <h3>영양소 목표</h3>
    ${shareBarHtml('비율', shares)}
    <ul class="legend">
      ${MACROS.map((m) => `<li><i class="swatch" style="--c:${m.color}"></i><span>${m.label}</span><b>${num(t[m.key])}g</b><span class="legend-sub">${m.key === 'protein' ? `체중 1kg당 ${dec1(t.proteinPerKg)}g` : `열량의 ${shares[m.key]}%`}</span></li>`).join('')}
    </ul>
    <p class="result-limits">당류 ${num(t.sugarMax)}g 이하 · 나트륨 ${num(t.sodiumMax)}mg 이하</p>
    <ul class="notes">
      ${t.notes.map((n) => `<li class="note ${n.tone}">${n.tone === 'warn' ? ICON.warn : ICON.info}<span>${esc(n.text)}</span></li>`).join('')}
    </ul>`;
}

function updateProfilePreview() {
  const form = $('#profile-form');
  if (!form) return;
  let p = readProfileForm(form);
  const basicsOk = (p.sex === 'male' || p.sex === 'female') && p.age >= AGE_MIN && p.age <= AGE_MAX && p.heightCm >= 100 && p.heightCm <= 230 && p.weightKg >= 20 && p.weightKg <= 300;

  // 연령·체형에 따라 선택할 수 없는 목표는 비활성화하고 사유를 표시
  const restricted = basicsOk ? goalRestrictions(p) : {};
  for (const radio of $$('input[name="goal"]', form)) {
    const reason = restricted[radio.value] || null;
    radio.disabled = !!reason;
    const note = $(`[data-goal-note="${radio.value}"]`, form);
    note.textContent = reason || note.dataset.default;
  }
  if (basicsOk && restricted[p.goal]) {
    const fallback = effectiveGoalId(p);
    const radio = $(`input[name="goal"][value="${fallback}"]`, form);
    if (radio) radio.checked = true;
    p = { ...p, goal: fallback };
  }
  const teen = basicsOk && ageGroup(p.age) === 'teen';
  $('#preset-fieldset', form).hidden = teen;

  const result = $('#profile-result');
  if (!basicsOk || (p.manualKcal != null && (p.manualKcal < 800 || p.manualKcal > 6000))) {
    result.innerHTML = '<h2>하루 목표</h2><p class="empty">성별·나이·키·체중을 입력하면 바로 계산해 드려요.</p>';
    return;
  }
  result.innerHTML = resultHtml(p);
}

// ── 음식 기록 대화상자 ──────────────────────────────────────

const fd = { mode: 'add', pane: 'list', meal: 'lunch', q: '', cat: 'all', food: null, units: 1, entryId: null };

const searchIndex = new Map(FOODS.map((f) => [f.id, { n: normalize(f.name), k: normalize(f.keywords) }]));
const indexOf = (f) => searchIndex.get(f.id) || { n: normalize(f.name), k: normalize(f.keywords || '') };
const allFoods = () => [...state.customFoods, ...FOODS];
const findFood = (id) => allFoods().find((f) => f.id === id);

function defaultMeal() {
  const h = new Date().getHours();
  if (h < 10) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h < 17) return 'snack';
  if (h < 21) return 'dinner';
  return 'snack';
}

function searchFoods() {
  const q = normalize(fd.q);
  const rec = state.recents;
  let list;
  if (fd.cat === 'recent') {
    list = allFoods()
      .filter((f) => rec[f.id])
      .sort((a, b) => rec[b.id].t - rec[a.id].t);
  } else if (fd.cat === 'my') list = state.customFoods;
  else if (fd.cat === 'all') list = allFoods();
  else list = FOODS.filter((f) => f.cat === fd.cat);
  if (!q) return list;
  return list
    .map((f) => {
      const ix = indexOf(f);
      const i = matchIndex(ix.n, q);
      let score;
      if (i === 0) score = 0;
      else if (i > 0) score = 10 + i;
      else if (ix.k && matchIndex(ix.k, q) >= 0) score = 60;
      else return null;
      return { f, score: score - Math.min(rec[f.id]?.n || 0, 5) };
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score)
    .map((x) => x.f);
}

function mealSegHtml(selected) {
  return `<div class="meal-seg" role="radiogroup" aria-label="끼니">
    ${MEALS.map((m) => `<label><input type="radio" name="meal" value="${m.id}" ${m.id === selected ? 'checked' : ''}><span>${m.label}</span></label>`).join('')}
  </div>`;
}

function renderFoodList() {
  const ul = $('#food-list');
  if (!ul) return;
  const list = searchFoods();
  if (!list.length) {
    const q = fd.q.trim();
    ul.innerHTML = `<li class="food-empty">${
      q
        ? `<p>"${esc(q)}"에 맞는 음식이 없어요.</p><button type="button" class="btn soft" data-action="open-custom">직접 입력하기</button>`
        : fd.cat === 'my'
          ? '<p>저장한 음식이 아직 없어요.</p><button type="button" class="btn soft" data-action="open-custom">직접 입력하기</button>'
          : '<p>최근에 기록한 음식이 여기에 모여요.</p>'
    }</li>`;
    return;
  }
  ul.innerHTML = list
    .slice(0, 120)
    .map(
      (f) => `<li><button type="button" class="food-item" data-action="pick-food" data-id="${esc(f.id)}">
        <span class="fi-main"><span class="fi-name">${esc(f.name)}</span><span class="fi-sub">${esc(categoryLabel(f.cat))} · ${fmtQty(f.unitN)}${esc(f.unit)} (${num(f.grams)}${measureOf(f.cat)})</span></span>
        <span class="fi-kcal"><b>${num(f.per.kcal)}</b>kcal</span>
      </button></li>`,
    )
    .join('');
}

function listPaneHtml() {
  const chips = [
    ...(Object.keys(state.recents).length ? [{ id: 'recent', label: '최근' }] : []),
    { id: 'all', label: '전체' },
    ...CATEGORIES,
    ...(state.customFoods.length ? [{ id: 'my', label: '내 음식' }] : []),
  ];
  return `<div class="dlg-head">
      <h1 id="food-dlg-title">음식 기록 <small>${formatDate(ui.date)}</small></h1>
      <button type="button" class="icon-btn" data-action="close-dialog" aria-label="닫기">${ICON.close}</button>
    </div>
    <div class="dlg-fixed">
      ${mealSegHtml(fd.meal)}
      <label class="search">${ICON.search}<input id="food-search" type="search" ${TOUCH ? '' : 'autofocus'} autocomplete="off" enterkeyhint="search" placeholder="음식 이름 또는 초성 (예: ㄱㅊㅉㄱ)" aria-label="음식 검색" value="${esc(fd.q)}"></label>
      <div class="chips" role="group" aria-label="음식 분류">
        ${chips.map((c) => `<button type="button" class="chip" data-action="set-cat" data-cat="${c.id}" aria-pressed="${fd.cat === c.id}">${c.label}</button>`).join('')}
      </div>
      <p class="dlg-status" id="dlg-status" role="status" aria-live="polite"></p>
    </div>
    <ul class="food-list" id="food-list"></ul>
    <div class="dlg-foot">
      <button type="button" class="btn ghost" data-action="open-custom">직접 입력</button>
      <button type="button" class="btn primary" data-action="close-dialog">완료</button>
    </div>`;
}

function stepOf(food) {
  if (food.unitN < 1) return food.unitN;
  return food.unitN >= 2 ? 1 : 0.5;
}

function detailPaneHtml() {
  const f = fd.food;
  const edit = fd.mode === 'edit';
  const presets = [0.5, 1, 1.5, 2].map((m) => m * f.unitN);
  const mm = measureOf(f.cat);
  return `<form id="amount-form" class="dlg-form" novalidate>
    <div class="dlg-head">
      ${edit ? '' : `<button type="button" class="icon-btn" data-action="add-back" aria-label="음식 목록으로">${ICON.back}</button>`}
      <h1 id="food-dlg-title">${esc(f.name)}</h1>
      <button type="button" class="icon-btn" data-action="close-dialog" aria-label="닫기">${ICON.close}</button>
    </div>
    <div class="dlg-body">
      <p class="food-base">${esc(categoryLabel(f.cat))} · ${fmtQty(f.unitN)}${esc(f.unit)}(${num(f.grams)}${mm})에 ${num(f.per.kcal)}kcal</p>
      ${mealSegHtml(fd.meal)}
      <div class="qty">
        <button type="button" class="step" data-action="qty-step" data-dir="-1" aria-label="양 줄이기">−</button>
        <label class="qty-field"><input id="qty-units" type="number" inputmode="decimal" min="0" step="any" value="${fmtQty(fd.units)}" aria-label="먹은 양 (${esc(f.unit)})" ${TOUCH ? '' : 'autofocus'}><span>${esc(f.unit)}</span></label>
        <button type="button" class="step" data-action="qty-step" data-dir="1" aria-label="양 늘리기">+</button>
      </div>
      <div class="chips presets" role="group" aria-label="빠른 선택">
        ${presets.map((v) => `<button type="button" class="chip" data-action="qty-preset" data-v="${v}">${fmtQty(v)}${esc(f.unit)}</button>`).join('')}
      </div>
      <label class="grams-field"><span>중량으로 입력</span><div class="unit-field"><input id="qty-grams" type="number" inputmode="decimal" min="0" step="any" value="${num((fd.units / f.unitN) * f.grams).replace(/,/g, '')}"><span>${mm}</span></div></label>
      <div class="preview" id="amount-preview" aria-live="polite"></div>
      <p class="form-error" id="amount-error" role="alert" hidden>먹은 양을 0보다 크게 입력해 주세요.</p>
    </div>
    <div class="dlg-foot">
      ${edit ? '<button type="button" class="btn ghost danger" data-action="delete-entry">삭제</button>' : ''}
      <button type="submit" class="btn primary" ${TOUCH ? 'autofocus' : ''}>${edit ? '수정 저장' : '기록하기'}</button>
    </div>
  </form>`;
}

function renderAmountPreview() {
  const box = $('#amount-preview');
  if (!box) return;
  const f = fd.food;
  const factor = fd.units > 0 ? fd.units / f.unitN : 0;
  const v = (k) => f.per[k] * factor;
  const t = targets();
  const dayTotal = sumEntries(dayEntries(ui.date));
  const old = fd.mode === 'edit' ? dayEntries(ui.date).find((e) => e.id === fd.entryId) : null;
  const after = t.kcal - (dayTotal.kcal - (old ? entryTotals(old).kcal : 0) + v('kcal'));
  box.innerHTML = `<p class="preview-kcal"><strong>${num(v('kcal'))}</strong><span>kcal</span></p>
    <dl class="preview-grid">
      ${MACROS.map((m) => `<div><dt><i class="swatch" style="--c:${m.color}"></i>${m.label}</dt><dd>${dec1(v(m.key))}g</dd></div>`).join('')}
      <div><dt>당류</dt><dd>${dec1(v('sugar'))}g</dd></div>
      <div><dt>나트륨</dt><dd>${num(v('sodium'))}mg</dd></div>
    </dl>
    <p class="preview-hint">${after >= 0 ? `기록하면 이날 남은 열량은 ${num(after)}kcal예요.` : `기록하면 이날 목표를 ${num(-after)}kcal 넘어요.`}</p>`;
}

function customPaneHtml(name = '') {
  const field = (id, label, unit, opts = '') => `<label class="field"><span>${label}</span><div class="unit-field"><input name="${id}" type="number" inputmode="decimal" min="0" step="any" ${opts}><span>${unit}</span></div></label>`;
  return `<form id="custom-form" class="dlg-form" novalidate>
    <div class="dlg-head">
      <button type="button" class="icon-btn" data-action="add-back" aria-label="음식 목록으로">${ICON.back}</button>
      <h1 id="food-dlg-title">음식 직접 입력</h1>
      <button type="button" class="icon-btn" data-action="close-dialog" aria-label="닫기">${ICON.close}</button>
    </div>
    <div class="dlg-body">
      <label class="field"><span>음식 이름</span><input name="name" type="text" maxlength="40" value="${esc(name)}" autocomplete="off" required autofocus></label>
      <div class="field-row">
        <label class="field"><span>기준 단위 <em>예: 인분, 개, 컵</em></span><div class="unit-field"><span class="unit-prefix">1</span><input name="unit" type="text" maxlength="8" value="인분" required></div></label>
        ${field('grams', '기준 중량 <em>선택</em>', 'g', 'placeholder="100"')}
      </div>
      <p class="hint">영양성분표의 "1회 제공량" 기준으로 입력하세요.</p>
      <div class="field-row">
        ${field('kcal', '열량', 'kcal')}
        ${field('carbs', '탄수화물', 'g')}
      </div>
      <div class="field-row">
        ${field('protein', '단백질', 'g')}
        ${field('fat', '지방', 'g')}
      </div>
      <div class="field-row">
        ${field('sugar', '당류 <em>선택</em>', 'g')}
        ${field('sodium', '나트륨 <em>선택</em>', 'mg')}
      </div>
      <p class="hint">열량을 비워 두면 탄수화물·단백질·지방으로 자동 계산해요 (4·4·9kcal/g).</p>
      <label class="check"><input type="checkbox" name="save" checked><span>내 음식에 저장해서 다음에도 쓰기</span></label>
      <p class="form-error" id="custom-error" role="alert" hidden></p>
    </div>
    <div class="dlg-foot"><button type="submit" class="btn primary">다음: 먹은 양 입력</button></div>
  </form>`;
}

function renderDialog({ focus = false, customName = '' } = {}) {
  const dlg = $('#dlg-food');
  dlg.dataset.pane = fd.pane;
  dlg.innerHTML = fd.pane === 'detail' ? detailPaneHtml() : fd.pane === 'custom' ? customPaneHtml(customName) : listPaneHtml();
  if (fd.pane === 'list') renderFoodList();
  if (fd.pane === 'detail') renderAmountPreview();
  if (focus) {
    const target = $('[autofocus]', dlg) || $('.dlg-foot .primary', dlg);
    target?.focus();
    if (fd.pane === 'detail') target?.select?.();
  }
}

function openAdd(meal) {
  Object.assign(fd, { mode: 'add', pane: 'list', meal: meal || defaultMeal(), q: '', cat: Object.keys(state.recents).length ? 'recent' : 'all', food: null, entryId: null });
  renderDialog();
  $('#dlg-food').showModal();
}

function openEdit(id) {
  const e = dayEntries(ui.date).find((x) => x.id === id);
  if (!e) return;
  Object.assign(fd, {
    mode: 'edit',
    pane: 'detail',
    meal: e.meal,
    entryId: id,
    food: { id: e.fid, cat: e.cat, name: e.name, unitN: e.unitN, unit: e.unit, grams: e.grams, per: e.per },
    units: e.qty * e.unitN,
  });
  renderDialog();
  $('#dlg-food').showModal();
}

function pickFood(food) {
  fd.food = food;
  fd.units = food.unitN;
  fd.pane = 'detail';
  renderDialog({ focus: true });
}

function setUnits(units, source) {
  fd.units = Math.max(0, Math.round(units * 100) / 100);
  const f = fd.food;
  if (source !== 'units') $('#qty-units').value = fmtQty(fd.units);
  if (source !== 'grams') $('#qty-grams').value = Math.round((fd.units / f.unitN) * f.grams);
  $('#amount-error').hidden = true;
  renderAmountPreview();
}

function submitAmount() {
  if (!(fd.units > 0)) {
    $('#amount-error').hidden = false;
    $('#qty-units').focus();
    return;
  }
  const f = fd.food;
  const qty = fd.units / f.unitN;
  const meal = MEALS.find((m) => m.id === fd.meal);
  const amountText = `${fmtQty(fd.units)}${f.unit}`;
  if (fd.mode === 'edit') {
    const e = dayEntries(ui.date).find((x) => x.id === fd.entryId);
    if (e) Object.assign(e, { qty, meal: fd.meal });
    persist();
    $('#dlg-food').close();
    render();
    notify(`${f.name} ${amountText}(으)로 수정했어요.`);
    return;
  }
  const entry = { id: uid(), meal: fd.meal, fid: f.id, name: f.name, cat: f.cat, unitN: f.unitN, unit: f.unit, grams: f.grams, qty, per: { ...f.per } };
  (state.log[ui.date] ||= []).push(entry);
  const r = state.recents[f.id] || { n: 0, t: 0 };
  state.recents[f.id] = { n: r.n + 1, t: Date.now() };
  persist();
  render();
  // 여러 음식을 이어서 기록할 수 있도록 목록으로 돌아감
  fd.pane = 'list';
  fd.q = '';
  renderDialog({ focus: true });
  notify(`✓ ${meal.label}에 ${f.name} ${amountText} · ${num(f.per.kcal * qty)}kcal 기록`);
}

function submitCustom(form) {
  const data = new FormData(form);
  const n = (k) => {
    const v = parseFloat(data.get(k));
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  const name = String(data.get('name') || '').trim();
  const unit = String(data.get('unit') || '').trim() || '인분';
  const err = $('#custom-error');
  const per = { kcal: n('kcal'), carbs: n('carbs'), protein: n('protein'), fat: n('fat'), sugar: n('sugar'), sodium: n('sodium') };
  if (!per.kcal) per.kcal = Math.round(per.carbs * 4 + per.protein * 4 + per.fat * 9);
  let problem = null;
  if (!name) problem = '음식 이름을 입력해 주세요.';
  else if (!per.kcal) problem = '열량, 또는 탄수화물·단백질·지방 중 하나 이상을 입력해 주세요.';
  else if (per.sugar > per.carbs && per.carbs > 0) problem = '당류는 탄수화물보다 클 수 없어요.';
  if (problem) {
    err.textContent = problem;
    err.hidden = false;
    $(name ? 'input[name="kcal"]' : 'input[name="name"]', form).focus();
    return;
  }
  const food = { id: `my:${uid()}`, cat: 'my', name, unitN: 1, unit, grams: n('grams') || 100, per, keywords: '' };
  if (data.get('save')) {
    state.customFoods.unshift(food);
    persist();
  }
  pickFood(food);
}

// ── 내보내기 대화상자 ───────────────────────────────────────

const EXPORT_FORMATS = [
  { id: 'detail', label: '음식별 기록 (CSV)', desc: '먹은 음식 하나가 한 줄 — 엑셀·구글 시트에서 바로 열려요', mime: 'text/csv' },
  { id: 'daily', label: '일별 요약 (CSV)', desc: '하루 합계, 끼니별 열량, 체중', mime: 'text/csv' },
  { id: 'backup', label: '전체 백업 (JSON)', desc: '다른 기기로 옮기거나 복원할 때 — 내 정보·내 음식까지 모두 포함', mime: 'application/json' },
];
const EXPORT_PERIODS = [
  { id: '7', label: '7일' },
  { id: '30', label: '30일' },
  { id: 'all', label: '전체' },
  { id: 'custom', label: '직접 선택' },
];
const ex = { format: 'detail', period: '30', from: '', to: '' };

function exportRange() {
  const today = todayKey();
  if (ex.period === 'all') return { from: firstRecordDay(state) || today, to: today };
  if (ex.period === 'custom') {
    let from = ex.from || today;
    let to = ex.to || today;
    if (from > to) [from, to] = [to, from];
    return { from, to: to > today ? today : to };
  }
  return { from: shiftKey(today, -(Number(ex.period) - 1)), to: today };
}

/** 지금 선택대로 내보낼 파일. 내보낼 기록이 없으면 null */
function buildExportFile() {
  if (ex.format === 'backup') return { name: `diet-tracker-backup-${todayKey()}.json`, mime: 'application/json', text: exportJson(state) };
  const { from, to } = exportRange();
  const c = exportCounts(state, from, to);
  if (ex.format === 'detail') {
    if (!c.entries) return null;
    return { name: `diet-log_${from}_${to}.csv`, mime: 'text/csv', text: toCsv(buildDetailRows(state, from, to)) };
  }
  if (!c.days && !c.weights) return null;
  return { name: `diet-daily_${from}_${to}.csv`, mime: 'text/csv', text: toCsv(buildDailyRows(state, from, to, state.profile ? targets().kcal : null)) };
}

function downloadFile({ name, mime, text }) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 휴대폰에서는 파일을 메신저·메일·파일 앱으로 바로 보낼 수 있게 공유 시트도 제공
function canShareFile(mime, name) {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], name, { type: mime })] });
  } catch {
    return false;
  }
}

function exportDialogHtml() {
  const today = todayKey();
  return `<form id="export-form" class="dlg-form" novalidate>
    <div class="dlg-head">
      <h1 id="export-dlg-title">기록 내보내기</h1>
      <button type="button" class="icon-btn" data-action="close-dialog" aria-label="닫기">${ICON.close}</button>
    </div>
    <div class="dlg-body">
      <fieldset>
        <legend>형식</legend>
        <div class="choice-list">
          ${EXPORT_FORMATS.map((f) => `<label class="choice block"><input type="radio" name="format" value="${f.id}" ${f.id === ex.format ? 'checked' : ''} ${f.id === ex.format && !TOUCH ? 'autofocus' : ''}><span><b>${f.label}</b><small>${f.desc}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <fieldset id="export-period">
        <legend>기간</legend>
        <div class="meal-seg" role="radiogroup" aria-label="기간">
          ${EXPORT_PERIODS.map((p) => `<label><input type="radio" name="period" value="${p.id}" ${p.id === ex.period ? 'checked' : ''}><span>${p.label}</span></label>`).join('')}
        </div>
        <div class="field-row" id="export-custom">
          <label class="field"><span>시작일</span><input type="date" name="from" value="${ex.from}" max="${today}"></label>
          <label class="field"><span>종료일</span><input type="date" name="to" value="${ex.to}" max="${today}"></label>
        </div>
      </fieldset>
      <p class="export-summary" id="export-summary" role="status" aria-live="polite"></p>
    </div>
    <div class="dlg-foot">
      <button type="button" class="btn soft" id="export-share" data-action="share-export" hidden>공유</button>
      <button type="submit" class="btn primary" id="export-submit">${ICON.download}내려받기</button>
    </div>
  </form>`;
}

function updateExportUi() {
  const backup = ex.format === 'backup';
  $('#export-period').hidden = backup;
  $('#export-custom').hidden = ex.period !== 'custom';
  const { from, to } = exportRange();
  const c = exportCounts(state, from, to);
  const file = buildExportFile();
  let text;
  if (backup) {
    const total = exportCounts(state, '0000-00-00', '9999-99-99');
    text = `식단을 기록한 날 ${num(total.days)}일, 체중 기록 ${num(total.weights)}개, 내 음식 ${num(state.customFoods.length)}개와 내 정보를 한 파일에 담아요. "백업 불러오기"로 복원할 수 있어요.`;
  } else if (!file) {
    text = '이 기간에는 내보낼 기록이 없어요.';
  } else {
    const range = from === to ? formatDate(from) : `${formatDate(from, { weekday: false })} ~ ${formatDate(to, { weekday: false })}`;
    text = ex.format === 'detail' ? `${range} · 식단을 기록한 날 ${num(c.days)}일 · 음식 ${num(c.entries)}개` : `${range} · 식단을 기록한 날 ${num(c.days)}일 · 체중 기록 ${num(c.weights)}개`;
  }
  $('#export-summary').textContent = text;
  $('#export-summary').classList.toggle('is-empty', !file);
  $('#export-submit').disabled = !file;
  const fmt = EXPORT_FORMATS.find((f) => f.id === ex.format);
  $('#export-share').hidden = !file || !TOUCH || !canShareFile(fmt.mime, file.name);
}

function openExport() {
  const today = todayKey();
  if (!ex.to) ex.to = today;
  if (!ex.from) ex.from = shiftKey(today, -29);
  const dlg = $('#dlg-export');
  dlg.innerHTML = exportDialogHtml();
  updateExportUi();
  dlg.showModal();
}

// ── 확인 대화상자 ───────────────────────────────────────────

function confirmDialog({ title, body, okLabel }) {
  const dlg = $('#dlg-confirm');
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = body;
  $('#confirm-ok').textContent = okLabel;
  return new Promise((resolve) => {
    dlg.addEventListener(
      'close',
      () => {
        const ok = dlg.returnValue === 'ok';
        dlg.returnValue = '';
        resolve(ok);
      },
      { once: true },
    );
    dlg.showModal();
  });
}

// ── 렌더링·라우팅 ───────────────────────────────────────────

const view = $('#view');

function render() {
  const route = state.profile ? ui.route : 'profile';
  document.body.dataset.route = route;
  document.body.classList.toggle('is-onboarding', !state.profile);
  view.innerHTML = route === 'stats' ? viewStats() : route === 'profile' ? viewProfile() : viewToday();
  for (const a of $$('[data-nav]')) {
    if (a.dataset.nav === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (route === 'stats') drawCharts();
  if (route === 'profile') updateProfilePreview();
}

function onRoute() {
  const r = location.hash.replace(/^#\/?/, '');
  const next = ['today', 'stats', 'profile'].includes(r) ? r : 'today';
  const changed = next !== ui.route;
  ui.route = next;
  render();
  if (changed) window.scrollTo(0, 0);
}

// ── 이벤트 ──────────────────────────────────────────────────

const actions = {
  'date-prev': () => setDate(shiftKey(ui.date, -1)),
  'date-next': () => setDate(shiftKey(ui.date, 1)),
  'date-today': () => setDate(todayKey()),
  'pick-date': () => {
    const input = $('#date-input');
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  },
  'open-add': (el) => {
    if (!state.profile) return;
    if (ui.route !== 'today') {
      ui.date = todayKey();
      location.hash = '#/today';
    }
    openAdd(el.dataset.meal);
  },
  'edit-entry': (el) => openEdit(el.dataset.id),
  'copy-prev': (el) => {
    const meal = MEALS.find((m) => m.id === el.dataset.meal);
    const src = dayEntries(shiftKey(ui.date, -1)).filter((e) => e.meal === meal.id);
    if (!src.length) return;
    (state.log[ui.date] ||= []).push(...src.map((e) => ({ ...e, per: { ...e.per }, id: uid() })));
    persist();
    render();
    notify(`전날 ${meal.label} ${src.length}개를 가져왔어요.`);
  },
  'close-dialog': (el) => el.closest('dialog').close(),
  'add-back': () => {
    fd.pane = 'list';
    renderDialog({ focus: true });
  },
  'pick-food': (el) => {
    const food = findFood(el.dataset.id);
    if (food) pickFood(food);
  },
  'set-cat': (el) => {
    fd.cat = el.dataset.cat;
    for (const chip of $$('#dlg-food .chip[data-cat]')) chip.setAttribute('aria-pressed', String(chip.dataset.cat === fd.cat));
    renderFoodList();
    $('#food-list').scrollTop = 0;
  },
  'qty-step': (el) => {
    const step = stepOf(fd.food);
    const next = Math.round((fd.units + Number(el.dataset.dir) * step) / step) * step;
    setUnits(Math.max(step, next));
  },
  'qty-preset': (el) => setUnits(Number(el.dataset.v)),
  'open-custom': () => {
    fd.pane = 'custom';
    renderDialog({ focus: true, customName: fd.q.trim() });
  },
  'delete-entry': () => {
    const list = dayEntries(ui.date);
    const i = list.findIndex((e) => e.id === fd.entryId);
    if (i < 0) return;
    const [removed] = list.splice(i, 1);
    if (!list.length) delete state.log[ui.date];
    lastDeleted = { date: ui.date, index: i, entry: removed };
    persist();
    $('#dlg-food').close();
    render();
    notify(`${removed.name} 기록을 지웠어요.`, { id: 'undo-delete', label: '되돌리기' });
  },
  'undo-delete': () => {
    if (!lastDeleted) return;
    const list = (state.log[lastDeleted.date] ||= []);
    list.splice(Math.min(lastDeleted.index, list.length), 0, lastDeleted.entry);
    lastDeleted = null;
    persist();
    render();
    notify('기록을 되돌렸어요.');
  },
  range: (el) => {
    ui.range = Number(el.dataset.range);
    render();
  },
  theme: (el) => {
    state.theme = el.dataset.theme;
    persist();
    applyTheme();
    render();
  },
  'delete-custom': async (el) => {
    const food = state.customFoods.find((f) => f.id === el.dataset.id);
    if (!food) return;
    const ok = await confirmDialog({ title: '내 음식 삭제', body: `"${food.name}"을(를) 내 음식에서 지울까요? 이미 기록한 식단은 그대로 남아요.`, okLabel: '삭제' });
    if (!ok) return;
    state.customFoods = state.customFoods.filter((f) => f.id !== food.id);
    delete state.recents[food.id];
    persist();
    render();
  },
  'open-export': () => openExport(),
  'share-export': async () => {
    const file = buildExportFile();
    if (!file) return;
    try {
      await navigator.share({ files: [new File([file.text], file.name, { type: file.mime })], title: '식단일기 기록' });
      $('#dlg-export').close();
    } catch (err) {
      // 사용자가 공유 창을 닫은 경우(AbortError)는 그대로 둠
      if (err?.name !== 'AbortError') $('#export-summary').textContent = '이 기기에서는 공유할 수 없어요. "내려받기"를 이용해 주세요.';
    }
  },
  import: () => $('#import-file').click(),
  reset: async () => {
    const ok = await confirmDialog({ title: '모든 기록 지우기', body: '내 정보, 식단·체중 기록, 내 음식이 모두 지워지고 되돌릴 수 없어요. 필요하면 먼저 "기록 내보내기"에서 전체 백업을 받아 두세요.', okLabel: '모두 지우기' });
    if (!ok) return;
    state = defaultState();
    persist();
    applyTheme();
    ui.date = todayKey();
    render();
    window.scrollTo(0, 0);
  },
};

function setDate(key) {
  const today = todayKey();
  ui.date = key > today ? today : key;
  render();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled) actions[el.dataset.action]?.(el, e);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'food-search') {
    fd.q = t.value;
    // 검색어를 입력하면 '최근'이 아니라 전체 음식에서 찾음
    if (fd.cat === 'recent' && fd.q.trim()) {
      fd.cat = 'all';
      for (const chip of $$('#dlg-food .chip[data-cat]')) chip.setAttribute('aria-pressed', String(chip.dataset.cat === 'all'));
    }
    $('#dlg-status').textContent = '';
    renderFoodList();
  } else if (t.id === 'qty-units') {
    setUnits(parseFloat(t.value) || 0, 'units');
  } else if (t.id === 'qty-grams') {
    setUnits(((parseFloat(t.value) || 0) / fd.food.grams) * fd.food.unitN, 'grams');
  } else if (t.form?.id === 'profile-form') {
    $('#profile-error').hidden = true;
    updateProfilePreview();
  } else if (t.form?.id === 'export-form') {
    if (t.name === 'format' || t.name === 'period') ex[t.name] = t.value;
    else if ((t.name === 'from' || t.name === 'to') && t.value) ex[t.name] = t.value;
    updateExportUi();
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.name === 'meal' && t.closest('#dlg-food')) {
    fd.meal = t.value;
  } else if (t.id === 'date-input' && t.value) {
    setDate(t.value);
  } else if (t.id === 'import-file' && t.files[0]) {
    try {
      const next = importJson(await t.files[0].text());
      const ok = await confirmDialog({ title: '백업 불러오기', body: '지금 기기에 있는 기록을 백업 파일의 내용으로 바꿔요. 계속할까요?', okLabel: '불러오기' });
      if (ok) {
        state = next;
        persist();
        applyTheme();
        render();
        notify('백업을 불러왔어요.');
      }
    } catch (err) {
      notify(err instanceof SyntaxError ? '파일을 읽을 수 없어요. 백업 파일이 맞는지 확인해 주세요.' : err.message);
    }
    t.value = '';
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.method === 'dialog') return;
  e.preventDefault();
  if (form.id === 'amount-form') submitAmount();
  else if (form.id === 'export-form') {
    const file = buildExportFile();
    if (!file) return;
    downloadFile(file);
    $('#dlg-export').close();
    notify(`${file.name} 파일을 내려받았어요.`);
  }
  else if (form.id === 'custom-form') submitCustom(form);
  else if (form.id === 'profile-form') {
    const p = readProfileForm(form);
    const problem = profileProblem(p);
    if (problem) {
      const err = $('#profile-error');
      err.textContent = problem;
      err.hidden = false;
      err.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const isNew = !state.profile;
    p.goal = effectiveGoalId(p);
    state.profile = p;
    if (isNew) state.weights[todayKey()] = p.weightKg;
    persist();
    if (isNew) {
      ui.route = 'today';
      if (location.hash !== '#/today') location.hash = '#/today';
      else render();
      window.scrollTo(0, 0);
      notify(`하루 목표는 ${num(calcTargets(p).kcal)}kcal예요. 오늘 먹은 음식을 기록해 보세요.`);
    } else {
      render();
      notify('내 정보를 저장했어요.');
    }
  } else if (form.id === 'weight-form') {
    const v = parseFloat(new FormData(form).get('weight'));
    if (!(v >= 20 && v <= 300)) {
      notify('체중을 20~300kg 사이로 입력해 주세요.');
      return;
    }
    const kg = Math.round(v * 10) / 10;
    state.weights[todayKey()] = kg;
    state.profile.weightKg = kg;
    persist();
    render();
    notify(`오늘 체중 ${kg.toFixed(1)}kg을 기록했어요. 목표 열량도 새 체중에 맞춰 다시 계산했어요.`);
  }
});

// 차트 호버·포커스 툴팁 (값은 표로 보기에서도 확인 가능)
view.addEventListener('pointermove', (e) => {
  const hit = e.target.closest?.('.hit');
  if (hit) return hoverColumn(hit);
  const area = e.target.closest?.('.hit-area');
  if (area) {
    const wrap = area.closest('.chart-wrap');
    hoverWeight(wrap, nearestWeight(wrap, e.clientX));
  }
});
view.addEventListener('pointerout', (e) => {
  const wrap = e.target.closest?.('.chart-wrap');
  if (wrap && !wrap.contains(e.relatedTarget)) hideTip(wrap);
});
view.addEventListener('focusin', (e) => {
  if (e.target.classList?.contains('hit')) hoverColumn(e.target);
  else if (e.target.classList?.contains('hit-area')) hoverWeight(e.target.closest('.chart-wrap'), chartModels.weight.marks.length - 1);
});
view.addEventListener('focusout', (e) => {
  const wrap = e.target.closest?.('.chart-wrap');
  if (wrap) hideTip(wrap);
});
view.addEventListener('keydown', (e) => {
  if (!e.target.classList?.contains('hit-area')) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  hoverWeight(e.target.closest('.chart-wrap'), weightIdx + (e.key === 'ArrowRight' ? 1 : -1));
});

// 차트는 컨테이너 너비에 맞춰 다시 그림
let lastWidth = 0;
new ResizeObserver(() => {
  if (view.clientWidth === lastWidth) return;
  lastWidth = view.clientWidth;
  requestAnimationFrame(drawCharts);
}).observe(view);

// closedby="any"(바깥 클릭으로 닫기)를 지원하지 않는 브라우저용 대체 처리
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of $$('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = e.target === dialog && outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && e.target === dialog && outside(e, dialog)) dialog.close();
    });
  }
}

window.addEventListener('hashchange', onRoute);

// 자정이 지나 다시 돌아왔을 때 "오늘"이 바뀌었으면 화면 갱신
let knownToday = todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || knownToday === todayKey()) return;
  if (ui.date === knownToday) ui.date = todayKey();
  knownToday = todayKey();
  if (!$('#dlg-food').open) render();
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

applyTheme();
onRoute();
