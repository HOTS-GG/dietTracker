// 의존성 없는 SVG 차트. 색은 CSS 변수(--chart-*)에서 가져오므로 라이트/다크가 한곳에서 바뀝니다.

const num = (n) => Math.round(n).toLocaleString('ko-KR');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** 하루 열량 진행 링. pct: 0~1+ */
export function ringSvg(pct, over) {
  const r = 86;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return `<svg viewBox="0 0 200 200" class="ring ${over ? 'is-over' : ''}" aria-hidden="true">
    <circle class="ring-track" cx="100" cy="100" r="${r}" fill="none" stroke-width="14"/>
    <circle class="ring-fill" cx="100" cy="100" r="${r}" fill="none" stroke-width="14" stroke-linecap="round"
      stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 100 100)"/>
  </svg>`;
}

function niceStep(max, targetTicks = 4) {
  const raw = max / targetTicks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return m * pow;
}

/**
 * 일별 섭취 열량 세로 막대 + 목표선.
 * days: [{ label, title, value }]
 * 반환: { svg, marks: [{ x, y, title, value }] } — marks는 툴팁 위치 계산용
 */
export function columnChart({ width, height = 220, days, goal }) {
  const pad = { top: 22, right: 36, bottom: 26, left: 44 };
  const w = Math.max(240, width);
  const innerW = w - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const maxVal = Math.max(goal * 1.15, ...days.map((d) => d.value), 100);
  const step = niceStep(maxVal);
  const top = Math.ceil(maxVal / step) * step;
  const y = (v) => pad.top + innerH - (v / top) * innerH;
  const band = innerW / days.length;
  const barW = Math.max(3, Math.min(24, band - 2));
  const labelEvery = Math.max(1, Math.ceil(46 / band)); // 날짜 라벨끼리 최소 46px 간격

  let grid = '';
  for (let v = 0; v <= top + 1e-6; v += step) {
    grid += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${pad.left}" x2="${w - pad.right}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="tick" x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`;
  }

  let bars = '';
  let hits = '';
  let labels = '';
  const marks = [];
  days.forEach((d, i) => {
    const cx = pad.left + band * i + band / 2;
    const x0 = cx - barW / 2;
    const yTop = y(d.value);
    const h = pad.top + innerH - yTop;
    if (d.value > 0) {
      const r = Math.min(4, barW / 2, h);
      // 위쪽만 둥글게, 기준선 쪽은 직각
      bars += `<path class="col" data-i="${i}" d="M${x0},${yTop + h} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + barW - r} Q${x0 + barW},${yTop} ${x0 + barW},${yTop + r} V${yTop + h} Z"/>`;
    }
    const tip = `${d.title}: ${d.value > 0 ? `${num(d.value)}kcal` : '기록 없음'}`;
    hits += `<rect class="hit" data-i="${i}" x="${pad.left + band * i}" y="${pad.top}" width="${band}" height="${innerH}" tabindex="0" role="img" aria-label="${esc(tip)}"/>`;
    if (i % labelEvery === 0 || i === days.length - 1) {
      // 마지막 라벨이 바로 앞 라벨과 겹치면 앞 라벨을 생략
      const skip = i !== days.length - 1 && days.length - 1 - i < labelEvery && labelEvery > 1;
      if (!skip) labels += `<text class="tick" x="${cx}" y="${height - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    }
    marks.push({ x: cx, y: d.value > 0 ? yTop : pad.top + innerH, title: d.title, value: d.value > 0 ? `${num(d.value)} kcal` : '기록 없음' });
  });

  const gy = y(goal);
  const goalLine = `<line class="ref" x1="${pad.left}" x2="${w - pad.right}" y1="${gy}" y2="${gy}"/>
    <text class="ref-label" x="${w - pad.right + 6}" y="${gy + 4}">목표</text>`;

  const svg = `<svg class="chart" width="${w}" height="${height}" viewBox="0 0 ${w} ${height}" role="group" aria-label="일별 섭취 열량 막대 차트">
    ${grid}${bars}${goalLine}${labels}${hits}</svg>`;
  return { svg, marks };
}

/**
 * 체중 변화 선 차트.
 * points: [{ t(0~1 위치), title, value }] — 시간순. startLabel·endLabel: 가로축 양 끝(기간의 시작·끝)
 */
export function lineChart({ width, height = 200, points, unit = 'kg', startLabel, endLabel }) {
  const pad = { top: 22, right: 46, bottom: 26, left: 44 };
  const w = Math.max(240, width);
  const innerW = w - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const vals = points.map((p) => p.value);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 2) {
    const mid = (hi + lo) / 2;
    lo = mid - 1;
    hi = mid + 1;
  }
  const step = niceStep(hi - lo, 3);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const y = (v) => pad.top + innerH - ((v - lo) / (hi - lo)) * innerH;
  const x = (t) => pad.left + t * innerW;
  const fmt = (v) => (Number.isInteger(step) ? String(Math.round(v)) : v.toFixed(1));

  let grid = '';
  for (let v = lo; v <= hi + 1e-6; v += step) {
    grid += `<line class="grid" x1="${pad.left}" x2="${w - pad.right}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="tick" x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  const marks = points.map((p) => ({ x: x(p.t), y: y(p.value), title: p.title, value: `${p.value.toFixed(1)} ${unit}` }));
  const path = marks.map((m, i) => `${i ? 'L' : 'M'}${m.x.toFixed(1)},${m.y.toFixed(1)}`).join(' ');
  const last = marks[marks.length - 1];
  const first = points[0];
  const lastP = points[points.length - 1];

  const svg = `<svg class="chart" width="${w}" height="${height}" viewBox="0 0 ${w} ${height}" role="img"
      aria-label="체중 변화 선 차트. ${esc(first.title)} ${first.value.toFixed(1)}${unit}에서 ${esc(lastP.title)} ${lastP.value.toFixed(1)}${unit}">
    ${grid}
    <line class="crosshair" x1="0" x2="0" y1="${pad.top}" y2="${pad.top + innerH}" visibility="hidden"/>
    ${marks.length > 1 ? `<path class="line" d="${path}"/>` : ''}
    <circle class="dot" cx="${last.x}" cy="${last.y}" r="5"/>
    <circle class="dot dot-hover" cx="0" cy="0" r="5" visibility="hidden"/>
    <text class="end-label" x="${last.x + 9}" y="${last.y + 4}">${lastP.value.toFixed(1)}</text>
    <line class="axis" x1="${pad.left}" x2="${w - pad.right}" y1="${pad.top + innerH}" y2="${pad.top + innerH}"/>
    <text class="tick" x="${pad.left}" y="${height - 8}" text-anchor="start">${esc(startLabel)}</text>
    <text class="tick" x="${w - pad.right}" y="${height - 8}" text-anchor="end">${esc(endLabel)}</text>
    <rect class="hit-area" x="${pad.left}" y="${pad.top}" width="${innerW}" height="${innerH}" fill="transparent" tabindex="0"/>
  </svg>`;
  return { svg, marks };
}
