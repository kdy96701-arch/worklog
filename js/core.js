/* 순수 계산 함수: 날짜, 업무 시간, 수익, 집계, 입력 검증, CSV, 백업. 화면·저장소에 의존하지 않는다. */
(function (g) {
  'use strict';
  const DAY = 86400000, MAX_MIN = 1440, MAX_AMOUNT = 1e11;
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const pad = n => String(n).padStart(2, '0');

  /* ---------- 날짜: 'YYYY-MM-DD' 문자열로 다루고, 날짜끼리의 계산은 UTC로 해서 서머타임 영향을 받지 않는다 ---------- */
  const dateOf = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const timeOf = (ms = Date.now()) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const toMs = (date, time) => new Date(`${date}T${time}:00`).getTime();
  const toUTC = d => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
  const fromUTC = ms => new Date(ms).toISOString().slice(0, 10);
  const addDays = (d, n) => fromUTC(toUTC(d) + n * DAY);
  const dowIndex = d => new Date(toUTC(d)).getUTCDay();
  const dow = d => DOW[dowIndex(d)];
  const weekStart = d => addDays(d, -((dowIndex(d) + 6) % 7));
  const monthStart = d => d.slice(0, 7) + '-01';
  const addMonths = (d, n) => { const [y, m] = d.split('-').map(Number); return fromUTC(Date.UTC(y, m - 1 + n, 1)); };
  const monthEnd = d => addDays(addMonths(d, 1), -1);
  const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
  const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(toUTC(d)) && fromUTC(toUTC(d)) === d;
  const isTime = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

  const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  /* 종료가 시작보다 이르면 다음 날 종료로 본다 */
  function span(start, end) { if (!start || !end) return 0; let d = hm(end) - hm(start); if (d < 0) d += MAX_MIN; return d; }
  const workMinutes = (start, end, brk) => Math.max(0, span(start, end) - (brk || 0));

  /* ---------- 수익 ---------- */
  /* 원화 환산 총수익. 미입력이면 null, 달러인데 환율이 없어도 null. 환율은 기록에 저장된 값만 쓴다. */
  function krw(e) {
    if (e.amount === null || e.amount === undefined || e.amount === '') return null;
    if (e.currency === 'USD') return e.rate > 0 ? Math.round(e.amount * e.rate) : null;
    return Math.round(e.amount);
  }
  function fee(e) {
    const total = krw(e);
    if (total === null || !(e.feeValue > 0)) return 0;
    const v = e.feeType === 'pct' ? total * e.feeValue / 100 : e.currency === 'USD' ? e.feeValue * e.rate : e.feeValue;
    return Math.min(total, Math.round(v));
  }
  const net = e => { const v = krw(e); return v === null ? null : v - fee(e); };
  const hourly = (revenue, minutes) => minutes > 0 ? Math.round(revenue / (minutes / 60)) : null;
  const entryHourly = e => { const v = krw(e); return v === null ? null : hourly(v, e.minutes); };

  function sum(entries) {
    let minutes = 0, revenue = 0, fees = 0, pending = 0, missing = 0, priced = 0, noTime = 0; const days = new Set();
    for (const e of entries) {
      minutes += e.minutes || 0; days.add(e.date);
      const v = krw(e);
      if (v === null) { missing++; continue; }
      priced++; revenue += v; fees += fee(e);
      if (!e.confirmed) pending += v;
      if (!e.minutes) noTime++;
    }
    return { minutes, revenue, fees, net: revenue - fees, pending, missing, priced, noTime, days: days.size, count: entries.length,
      hourly: priced ? hourly(revenue, minutes) : null };
  }
  const inRange = (entries, a, b) => entries.filter(e => e.date >= a && e.date <= b);
  function groupBy(entries, keyOf) {
    const map = new Map();
    for (const e of entries) { const k = keyOf(e); const list = map.get(k); if (list) list.push(e); else map.set(k, [e]); }
    return map;
  }
  function bestDay(entries) {
    const map = new Map(); let best = null;
    for (const e of entries) { const v = krw(e); if (v !== null) map.set(e.date, (map.get(e.date) || 0) + v); }
    for (const [date, v] of map) if (v > 0 && (!best || v > best.v)) best = { date, v };
    return best;
  }
  const change = (cur, prev) => prev > 0 && cur !== null ? (cur - prev) / prev * 100 : null;

  /* 비교 대상 기간. 진행 중인 기간은 같은 시점까지만 비교한다 */
  function previousRange(unit, start, end, today) {
    let a, b;
    if (unit === 'month') { a = addMonths(start, -1); b = monthEnd(a); }
    else if (unit === 'year') { a = (Number(start.slice(0, 4)) - 1) + '-01-01'; b = a.slice(0, 4) + '-12-31'; }
    else { const len = daysBetween(start, end) + 1; a = addDays(start, -len); b = addDays(start, -1); }
    const partial = today >= start && today < end;
    if (partial) {
      let cut = addDays(a, daysBetween(start, today));
      if (unit === 'year') { cut = a.slice(0, 4) + today.slice(4); if (!isDate(cut)) cut = a.slice(0, 4) + '-02-28'; }
      if (cut < b) b = cut;
    }
    return { start: a, end: b, partial };
  }

  /* 업무별 수익성. index는 전체 평균 시급 대비 배수 */
  function profitability(entries, keyOf, sort) {
    const total = sum(entries);
    const rows = [...groupBy(entries, keyOf)].map(([key, list]) => {
      const s = sum(list), index = total.hourly && s.hourly !== null ? s.hourly / total.hourly : null;
      const timeShare = total.minutes ? s.minutes / total.minutes : 0, revShare = total.revenue ? s.revenue / total.revenue : 0;
      return { key, list, s, index, timeShare, revShare, level: index === null ? '' : index >= 1.2 ? 'high' : index <= 0.8 ? 'low' : '' };
    });
    const v = { revenue: r => r.s.revenue, minutes: r => r.s.minutes, hourly: r => r.s.hourly ?? -1 }[sort] || (r => r.s.revenue);
    return { total, rows: rows.sort((a, b) => v(b) - v(a) || b.s.count - a.s.count) };
  }

  /* 월말 예상: 지금까지의 달력 일평균 × 남은 날. 오늘 수익이 아직 없으면 오늘은 '남은 날'로 친다 */
  function forecast(monthEntries, today) {
    const dim = Number(monthEnd(today).slice(8)), day = Number(today.slice(8));
    const upTo = monthEntries.filter(e => e.date <= today), s = sum(upTo);
    const elapsed = upTo.some(e => e.date === today && krw(e) !== null) ? day : day - 1;
    if (elapsed < 1 || !s.revenue) return null;
    const perDay = s.revenue / elapsed, left = dim - elapsed;
    return { actual: s.revenue, elapsed, left, perDay: Math.round(perDay), total: Math.round(s.revenue + perDay * left), rough: s.days < 5 };
  }
  /* 목표까지: 남은 일수는 오늘 포함 */
  function goalPlan(current, goal, end, today) {
    const remain = Math.max(0, goal - current), daysLeft = Math.max(1, daysBetween(today, end) + 1);
    return { pct: goal > 0 ? current / goal * 100 : 0, remain, daysLeft, perDay: Math.ceil(remain / daysLeft) };
  }

  /* ---------- 기록 구조. 예전 기록(업무명·수수료 없음)도 그대로 읽는다 ---------- */
  function normalize(e) {
    return { ...e, type: e.type || '', name: e.name || '', start: e.start || '', end: e.end || '', breakMin: e.breakMin || 0, minutes: e.minutes || 0, manual: !!e.manual,
      amount: e.amount ?? null, currency: e.currency === 'USD' ? 'USD' : 'KRW', rate: e.rate ?? null, feeType: e.feeType === 'amt' ? 'amt' : 'pct', feeValue: e.feeValue ?? null,
      confirmed: !!e.confirmed, memo: e.memo || '', test: !!e.test, updatedAt: e.updatedAt || 0 };
  }
  /* '1,234.5' → 1234.5, 빈칸 → null, 그 밖에는 NaN */
  function parseNum(v) { const s = String(v ?? '').replace(/[,\s]/g, ''); return s === '' ? null : /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; }
  function formMinutes(f) {
    const n = v => parseNum(v) || 0;
    return f.manual ? Math.round(n(f.h) * 60 + n(f.m)) : workMinutes(f.start, f.end, n(f.brk));
  }
  /* 입력 화면의 값 → 저장할 기록. 잘못된 값이면 { error, field } */
  function buildEntry(f, today, now = Date.now()) {
    const bad = (error, field) => ({ error, field });
    if (!isDate(f.date)) return bad('날짜를 입력해 주세요.', 'date');
    const fields = f.manual ? ['h', 'm'] : ['brk'];
    for (const k of [...fields, 'amount', 'feeValue', ...(f.currency === 'USD' ? ['rate'] : [])])
      if (Number.isNaN(parseNum(f[k]))) return bad('숫자만 입력해 주세요.', k);
    const minutes = formMinutes(f), brk = f.manual ? 0 : Math.round(parseNum(f.brk) || 0);
    if (!f.manual) {
      if (!!f.start !== !!f.end) return bad('시작 시각과 종료 시각을 모두 입력해 주세요.', f.start ? 'end' : 'start');
      if (f.start && f.start === f.end) return bad('시작과 종료 시각이 같습니다.', 'end');
      if (f.start && brk >= span(f.start, f.end)) return bad('휴식 시간이 근무 시간보다 깁니다.', 'brk');
    }
    if (minutes > MAX_MIN) return bad('한 기록은 24시간을 넘을 수 없습니다.', f.manual ? 'h' : 'end');
    let amount = parseNum(f.amount);
    if (amount !== null) amount = f.currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount);
    if (amount > MAX_AMOUNT) return bad('수익 금액이 너무 큽니다.', 'amount');
    if (!minutes && amount === null) return bad('업무 시간이나 수익 중 하나는 입력해 주세요.', f.manual ? 'h' : 'start');
    const rate = f.currency === 'USD' ? parseNum(f.rate) : null;
    if (f.currency === 'USD' && amount !== null && !(rate > 0)) return bad('달러 수익은 환율을 입력해 주세요.', 'rate');
    const feeValue = parseNum(f.feeValue) || null;
    if (feeValue && f.feeType === 'pct' && feeValue > 100) return bad('수수료율은 100%를 넘을 수 없습니다.', 'feeValue');
    if (feeValue && f.feeType !== 'pct' && amount !== null && feeValue > amount) return bad('수수료가 수익보다 큽니다.', 'feeValue');
    const warn = [];
    if (f.date > today) warn.push('아직 오지 않은 날짜입니다.');
    if (minutes > 960) warn.push('업무 시간이 16시간을 넘습니다.');
    if (rate && amount !== null && (rate < 500 || rate > 3000)) warn.push(`환율 ${rate}원이 맞는지 확인해 주세요.`);
    if (f.currency === 'USD' && amount > 3000) warn.push(`달러 수익이 $${amount.toLocaleString('en-US')}입니다. 원화 금액을 입력하지 않았는지 확인해 주세요.`);
    if (f.currency !== 'USD' && amount > 0 && amount < 100) warn.push(`원화 수익이 ${amount}원입니다. 달러 금액을 입력하지 않았는지 확인해 주세요.`);
    return { warn, rec: { id: f.id, date: f.date, type: f.type, name: (f.name || '').trim(), start: f.manual ? '' : f.start, end: f.manual ? '' : f.end, breakMin: f.start || f.manual ? brk : 0,
      minutes, manual: !!f.manual, amount, currency: f.currency, rate, feeType: f.feeType === 'amt' ? 'amt' : 'pct', feeValue, confirmed: !!f.confirmed, memo: (f.memo || '').trim(), test: !!f.test, updatedAt: now } };
  }
  const contentKey = e => JSON.stringify([e.date, e.type, e.name || '', e.start, e.end, e.breakMin, e.minutes, e.amount, e.currency, e.rate, e.memo]);

  /* ---------- 타이머: 저장된 시각으로 경과 시간을 계산 ---------- */
  const elapsed = (t, now = Date.now()) => t ? Math.max(0, (t.pausedAt || now) - t.startedAt - t.pausedMs) : 0;
  const pausedTotal = (t, now = Date.now()) => t ? t.pausedMs + (t.pausedAt ? Math.max(0, now - t.pausedAt) : 0) : 0;
  /* 종료 시각이 정해졌을 때의 기록. 표시되는 시작·종료·휴식과 업무 시간이 항상 맞아떨어지게 만든다 */
  function timerEntry(t, end) {
    const work = Math.round((end - t.startedAt - t.pausedMs) / 60000);
    let start = timeOf(t.startedAt), endT = timeOf(end), brk = Math.round(t.pausedMs / 60000), minutes = workMinutes(start, endT, brk);
    /* 24시간 이상이거나 서머타임 등으로 시각만으로 계산이 안 맞으면 시간만 저장 */
    const manual = end - t.startedAt >= DAY || Math.abs(minutes - work) > 2 || minutes < 1;
    if (manual) { start = endT = ''; brk = 0; minutes = work; }
    return { date: dateOf(t.startedAt), type: t.typeId, name: t.name || '', start, end: endT, breakMin: brk, minutes, manual };
  }

  /* ---------- 검색·필터 ---------- */
  function filterEntries(entries, f, typeName) {
    const words = (f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const out = entries.filter(e => {
      if (f.from && e.date < f.from || f.to && e.date > f.to) return false;
      if (f.type && e.type !== f.type) return false;
      const v = krw(e);
      if (f.status && f.status !== (v === null ? 'missing' : e.confirmed ? 'done' : 'pending')) return false;
      if (f.min != null && !(v !== null && v >= f.min) || f.max != null && !(v !== null && v <= f.max)) return false;
      if (words.length) { const text = `${e.name}\n${e.memo}\n${typeName(e.type)}`.toLowerCase(); if (!words.every(w => text.includes(w))) return false; }
      return true;
    });
    const newest = (a, b) => (b.date + b.start).localeCompare(a.date + a.start) || b.updatedAt - a.updatedAt;
    const by = { old: (a, b) => -newest(a, b), revenue: (a, b) => (krw(b) ?? -1) - (krw(a) ?? -1) || newest(a, b), hourly: (a, b) => (entryHourly(b) ?? -1) - (entryHourly(a) ?? -1) || newest(a, b) };
    return out.sort(by[f.sort] || newest);
  }

  /* ---------- CSV (엑셀에서 한글이 깨지지 않도록 BOM 포함) ---------- */
  function csv(entries, typeName) {
    const cell = v => {
      let s = v === null || v === undefined ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const head = ['날짜', '요일', '업무명', '카테고리', '시작', '종료', '휴식(분)', '업무 시간(분)', '업무 시간(시간)', '수익', '통화', '적용 환율', '총수익(원)', '수수료(원)', '순수익(원)', '시급(원)', '정산 상태', '메모'];
    const rows = [...entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(e => [
      e.date, dow(e.date), e.name, typeName(e.type), e.start, e.end, e.breakMin, e.minutes, +(e.minutes / 60).toFixed(2),
      e.amount, e.currency, e.currency === 'USD' ? e.rate : '', krw(e), krw(e) === null ? '' : fee(e), net(e), entryHourly(e), krw(e) === null ? '' : e.confirmed ? '정산 완료' : '정산 예정', e.memo]);
    return '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  }

  /* ---------- 백업 ---------- */
  const BACKUP_VERSION = 2;
  const GOALS = ['goalDay', 'goalWeek', 'goalRevenue', 'goalHours', 'goalHourly'];
  function parseBackup(text) {
    let d; try { d = JSON.parse(text.replace(/^\ufeff/, '')); } catch (e) { throw new Error('JSON 형식이 아니거나 파일이 손상되었습니다.'); }
    if (!d || d.app !== 'worklog' || !Array.isArray(d.entries) || !Array.isArray(d.types)) throw new Error('이 앱에서 만든 백업 파일이 아닙니다.');
    if (d.version > BACKUP_VERSION) throw new Error('더 최신 버전의 앱에서 만든 백업입니다. 앱을 업데이트한 뒤 다시 시도해 주세요.');
    const num = v => typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
    const str = v => typeof v === 'string' ? v : '';
    const time = v => isTime(v) ? v : '';
    const types = d.types.filter(t => t && str(t.id) && str(t.name)).map(t => ({ id: t.id, name: t.name, color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#64748b' }));
    const ids = new Set();
    const entries = d.entries.map((e, i) => {
      if (!e || !str(e.id) || !isDate(e.date)) throw new Error((i + 1) + '번째 기록이 손상되었습니다. 복원하지 않았습니다.');
      if (ids.has(e.id)) throw new Error((i + 1) + '번째 기록의 ID가 중복됩니다. 복원하지 않았습니다.');
      ids.add(e.id);
      return normalize({ id: e.id, date: e.date, type: str(e.type), name: str(e.name), start: time(e.start), end: time(e.end), breakMin: num(e.breakMin) || 0,
        minutes: Math.round(num(e.minutes) || 0), manual: !!e.manual, amount: num(e.amount), currency: e.currency, rate: num(e.rate),
        feeType: e.feeType, feeValue: num(e.feeValue), confirmed: !!e.confirmed, memo: str(e.memo), test: !!e.test, updatedAt: num(e.updatedAt) || 0 });
    });
    const s = d.settings || {}, settings = { defaultRate: num(s.defaultRate), showGoals: s.showGoals !== false, showForecast: s.showForecast !== false, theme: ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'auto' };
    for (const k of GOALS) settings[k] = num(s[k]);
    return { types, entries, settings, partial: !!d.partial, exportedAt: str(d.exportedAt) };
  }
  /* 합치기 계획. 같은 ID는 최근 수정본, ID가 달라도 내용이 같으면 중복으로 센다 */
  function planMerge(current, types, data) {
    const nextTypes = [...types], remap = new Map();
    for (const t of data.types) {
      if (nextTypes.some(x => x.id === t.id)) continue;
      const same = nextTypes.find(x => x.name === t.name);
      if (same) remap.set(t.id, same.id); else nextTypes.push(t);
    }
    const byId = new Map(current.map(e => [e.id, e])), keys = new Set(current.map(contentKey));
    const add = [], update = [], dup = []; let kept = 0;
    for (const raw of data.entries) {
      const e = remap.has(raw.type) ? { ...raw, type: remap.get(raw.type) } : raw, old = byId.get(e.id);
      if (old) { if (e.updatedAt > old.updatedAt) update.push(e); else kept++; }
      else if (keys.has(contentKey(e))) dup.push(e);
      else add.push(e);
    }
    return { types: nextTypes, add, update, dup, kept };
  }

  const api = { DAY, DOW, GOALS, BACKUP_VERSION, pad, dateOf, timeOf, toMs, addDays, dow, dowIndex, weekStart, monthStart, addMonths, monthEnd, daysBetween, isDate, isTime, span, workMinutes,
    krw, fee, net, hourly, entryHourly, sum, inRange, groupBy, bestDay, change, previousRange, profitability, forecast, goalPlan, normalize, parseNum, formMinutes, buildEntry, contentKey,
    elapsed, pausedTotal, timerEntry, filterEntries, csv, parseBackup, planMerge };
  g.L = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
