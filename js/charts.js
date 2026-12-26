/* 의존성 없는 SVG 그래프. 그래프마다 이벤트를 걸지 않고 문서 하나의 위임 이벤트로 처리한다. */
(function () {
  'use strict';
  const W = 340, H = 168, LEFT = 40, RIGHT = 6, TOP = 17, BOTTOM = 20;
  let data = {};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* 축의 최댓값을 읽기 쉬운 수로 올림. unit: 분 단위 값은 60 */
  function nice(v, unit) {
    const x = Math.max(v / unit, 1), p = 10 ** Math.floor(Math.log10(x));
    return [1, 2, 3, 4, 5, 6, 8, 10].map(k => k * p).find(k => k >= x) * unit;
  }
  /* points: { tick, label, detail, v, prev?, est?, day? } / opts: { kind, axis, color, unit, goal, title } */
  function chart(key, points, opts) {
    const n = points.length, w = W - LEFT - RIGHT, h = H - TOP - BOTTOM, step = w / n;
    if (!points.some(p => p.v || p.prev || p.est)) return '<div class="mute empty">이 기간에는 표시할 데이터가 없습니다.</div>';
    data[key] = { points, step };
    const max = nice(Math.max(...points.map(p => Math.max(p.v || 0, p.prev || 0, p.est || 0)), opts.goal || 0), opts.unit || 1);
    const x = i => LEFT + step * i + step / 2, y = v => TOP + h - v / max * h;
    let b = '';
    for (const f of [0, .5, 1]) b += `<line x1="${LEFT}" x2="${W - RIGHT}" y1="${y(max * f)}" y2="${y(max * f)}" class="grid"/><text x="${LEFT - 5}" y="${y(max * f) + 3.5}" text-anchor="end">${f ? opts.axis(max * f) : 0}</text>`;
    const every = Math.ceil(n / 7);
    points.forEach((p, i) => { if (i % every === 0) { const end = x(i) > W - 18; b += `<text x="${end ? W - 1 : x(i)}" y="${H - 5}" text-anchor="${end ? 'end' : 'middle'}">${p.tick}</text>`; } });
    const bar = (cx, bw, v, fill) => { const t = y(v), r = Math.min(4, bw / 2, y(0) - t); return `<path d="M${cx - bw / 2} ${y(0)}V${t + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z" fill="${fill}"/>`; };
    const line = (get, cls) => {
      let d = '', on = false; const dots = [];
      points.forEach((p, i) => { const v = get(p); if (v === null || v === undefined) { if (!opts.join) on = false; return; } d += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; on = true; dots.push([x(i), y(v)]); });
      return `<path d="${d}" class="${cls}" stroke="${opts.color}"/>` + (cls === 'ln' && n <= 31 && opts.join ? dots.map(([a, c]) => `<circle cx="${a}" cy="${c}" r="3" fill="${opts.color}"/>`).join('') : '');
    };
    if (opts.kind === 'bar') {
      const two = points.some(p => p.prev), bw = Math.min(20, step * (two ? .36 : .68));
      points.forEach((p, i) => { if (p.prev) b += bar(x(i) - bw / 2 - 1, bw, p.prev, 'var(--ghost)'); if (p.v) b += bar(two ? x(i) + bw / 2 + 1 : x(i), bw, p.v, opts.color); });
    } else b += line(p => p.v, 'ln') + (points.some(p => p.est) ? line(p => p.est, 'ln est') : '');
    if (opts.goal) b += `<line x1="${LEFT}" x2="${W - RIGHT}" y1="${y(opts.goal)}" y2="${y(opts.goal)}" class="goal"/><text x="${LEFT + 4}" y="${y(opts.goal) - 4}">목표</text>`;
    b += `<line class="cursor" y1="${TOP}" y2="${TOP + h}" visibility="hidden"/>`;
    return `<div class="readout mute" id="ro-${key}" aria-live="polite">그래프를 누르거나 좌우로 밀면 정확한 수치가 표시됩니다.</div>
      <svg class="chart" viewBox="0 0 ${W} ${H}" data-chart="${key}" role="img" aria-label="${esc(opts.title)}">${b}</svg>`;
  }
  function pick(svg, clientX) {
    const d = data[svg.dataset.chart]; if (!d) return;
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(d.points.length - 1, Math.floor(((clientX - r.left) / r.width * W - LEFT) / d.step)));
    if (svg.dataset.at === String(i)) return; svg.dataset.at = i;
    const c = svg.querySelector('.cursor'), cx = LEFT + d.step * i + d.step / 2, p = d.points[i];
    c.setAttribute('x1', cx); c.setAttribute('x2', cx); c.setAttribute('visibility', 'visible');
    document.getElementById('ro-' + svg.dataset.chart).innerHTML = `<span class="grow"><b>${esc(p.label)}</b><br>${esc(p.detail)}</span>${p.day ? `<button class="small" data-goday="${p.day}">기록 보기</button>` : ''}`;
  }
  const at = ev => ev.target.closest && ev.target.closest('svg[data-chart]');
  document.addEventListener('pointerdown', ev => { const s = at(ev); if (s) pick(s, ev.clientX); });
  document.addEventListener('pointermove', ev => { const s = at(ev); if (s) pick(s, ev.clientX); });
  window.Charts = { chart, reset: () => { data = {}; } };
})();
