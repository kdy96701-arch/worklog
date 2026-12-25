/* 순수 계산 함수: 날짜(KST), 업무 시간, 집계, CSV */
(function (g) {
  'use strict';
  const DAY = 86400000, KST = 9 * 3600000;
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const pad = n => String(n).padStart(2, '0');

  const kstDate = (ms = Date.now()) => new Date(ms + KST).toISOString().slice(0, 10);
  const kstTime = (ms = Date.now()) => new Date(ms + KST).toISOString().slice(11, 16);
  const toUTC = d => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
  const fromUTC = ms => new Date(ms).toISOString().slice(0, 10);
  const addDays = (d, n) => fromUTC(toUTC(d) + n * DAY);
  const dow = d => DOW[new Date(toUTC(d)).getUTCDay()];
  const weekStart = d => addDays(d, -((new Date(toUTC(d)).getUTCDay() + 6) % 7));
  const monthStart = d => d.slice(0, 7) + '-01';
  const addMonths = (d, n) => { const [y, m] = d.split('-').map(Number); return fromUTC(Date.UTC(y, m - 1 + n, 1)); };
  const monthEnd = d => addDays(addMonths(d, 1), -1);
  const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
  const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fromUTC(toUTC(d)) === d;

  const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  /* 종료가 시작보다 이르면 다음 날 종료로 본다 */
  function span(start, end) { if (!start || !end) return 0; let d = hm(end) - hm(start); if (d < 0) d += 1440; return d; }
  const workMinutes = (start, end, brk) => Math.max(0, span(start, end) - (brk || 0));

  /* 원화 환산. 미입력이면 null, 달러인데 환율이 없으면 null */
  function krw(e) {
    if (e.amount === null || e.amount === undefined || e.amount === '') return null;
    if (e.currency === 'USD') return e.rate > 0 ? Math.round(e.amount * e.rate) : null;
    return Math.round(e.amount);
  }
  const hourly = (revenue, minutes) => minutes > 0 ? Math.round(revenue / (minutes / 60)) : null;

  function sum(entries) {
    let minutes = 0, revenue = 0, pending = 0, missing = 0, priced = 0; const days = new Set();
    for (const e of entries) {
      minutes += e.minutes || 0; days.add(e.date);
      const v = krw(e);
      if (v === null) { missing++; continue; }
      priced++; revenue += v; if (!e.confirmed) pending += v;
    }
    return { minutes, revenue, pending, missing, priced, days: days.size, count: entries.length,
      hourly: priced ? hourly(revenue, minutes) : null };
  }
  const inRange = (entries, a, b) => entries.filter(e => e.date >= a && e.date <= b);
  const change = (cur, prev) => prev > 0 ? (cur - prev) / prev * 100 : null;

  /* 비교 대상 기간. 진행 중인 기간은 같은 경과 일수까지만 비교한다 */
  function previousRange(unit, start, end, today) {
    let a, b;
    if (unit === 'month') { a = addMonths(start, -1); b = monthEnd(a); }
    else if (unit === 'year') { a = (Number(start.slice(0, 4)) - 1) + '-01-01'; b = a.slice(0, 4) + '-12-31'; }
    else { const len = daysBetween(start, end) + 1; a = addDays(start, -len); b = addDays(start, -1); }
    const partial = today >= start && today < end;
    if (partial) { const cut = addDays(a, daysBetween(start, today)); if (cut < b) b = cut; }
    return { start: a, end: b, partial };
  }

  function csv(entries, typeName) {
    const cell = v => {
      let s = v === null || v === undefined ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const head = ['날짜', '요일', '업무 유형', '시작', '종료', '휴식(분)', '업무 시간(분)', '업무 시간(시간)', '수익', '통화', '환율', '원화 환산', '확정 여부', '메모'];
    const rows = [...entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(e => [
      e.date, dow(e.date), typeName(e.type), e.start, e.end, e.breakMin, e.minutes, +(e.minutes / 60).toFixed(2),
      e.amount, e.currency, e.currency === 'USD' ? e.rate : '', krw(e), e.confirmed ? '확정' : '미확정', e.memo]);
    return '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  }

  /* 백업 파일 검증 및 정리 */
  function parseBackup(text) {
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error('JSON 형식이 아닙니다.'); }
    if (!d || d.app !== 'worklog' || !Array.isArray(d.entries) || !Array.isArray(d.types)) throw new Error('이 앱에서 만든 백업 파일이 아닙니다.');
    const num = v => typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
    const str = v => typeof v === 'string' ? v : '';
    const time = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
    const types = d.types.filter(t => t && str(t.id) && str(t.name)).map(t => ({ id: t.id, name: t.name, color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#64748b' }));
    const entries = d.entries.map((e, i) => {
      if (!e || !str(e.id) || !isDate(e.date)) throw new Error((i + 1) + '번째 기록이 손상되었습니다.');
      return { id: e.id, date: e.date, type: str(e.type), start: time(e.start), end: time(e.end), breakMin: num(e.breakMin) || 0,
        minutes: Math.round(num(e.minutes) || 0), manual: !!e.manual, amount: num(e.amount), currency: e.currency === 'USD' ? 'USD' : 'KRW',
        rate: num(e.rate), confirmed: !!e.confirmed, memo: str(e.memo), test: !!e.test, updatedAt: num(e.updatedAt) || 0 };
    });
    const s = d.settings || {};
    return { types, entries, settings: { goalRevenue: num(s.goalRevenue), goalHours: num(s.goalHours), goalHourly: num(s.goalHourly), defaultRate: num(s.defaultRate), showGoals: s.showGoals !== false, theme: ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'auto' } };
  }

  const api = { DAY, pad, kstDate, kstTime, addDays, dow, weekStart, monthStart, addMonths, monthEnd, daysBetween, isDate, span, workMinutes, krw, hourly, sum, inRange, change, previousRange, csv, parseBackup };
  g.L = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
