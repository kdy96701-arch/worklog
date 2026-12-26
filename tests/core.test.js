/* 실행: node --test tests/core.test.js */
const test = require('node:test'), assert = require('node:assert'), L = require('../js/core.js');
const E = o => L.normalize({ id: Math.random().toString(36), date: '2026-12-10', type: 'a', start: '', end: '', minutes: 60, amount: 10000, currency: 'KRW', ...o });
const F = o => ({ id: 'x', date: '2026-12-10', type: 'a', name: '', manual: true, start: '', end: '', brk: '', h: '2', m: '30', amount: '50,000', currency: 'KRW', rate: '', feeType: 'pct', feeValue: '', memo: '', ...o });
const build = o => L.buildEntry(F(o), '2026-12-26', 1);

test('날짜: 월말·연말·윤년', () => {
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(L.monthEnd('2028-02-10'), '2028-02-29'); assert.equal(L.monthEnd('2026-12-01'), '2026-12-31');
  assert.equal(L.addMonths('2026-01-31', -1), '2025-12-01'); assert.equal(L.weekStart('2027-01-01'), '2026-12-28'); assert.equal(L.weekStart('2026-12-27'), '2026-12-21');
  assert.ok(!L.isDate('2026-02-30')); assert.ok(!L.isDate('')); assert.ok(!L.isDate('2026-13-01'));
});
test('날짜: 기기의 로컬 시간대', () => { const d = new Date(2026, 11, 31, 23, 59, 30); assert.equal(L.dateOf(+d), '2026-12-31'); assert.equal(L.timeOf(+d), '23:59'); assert.equal(L.dateOf(+d + 30000), '2027-01-01'); });
test('업무 시간: 자정 넘김과 휴식', () => {
  assert.equal(L.workMinutes('22:00', '02:30', 30), 240); assert.equal(L.workMinutes('09:00', '18:00', 60), 480); assert.equal(L.workMinutes('09:00', '', 0), 0);
  const r = build({ manual: false, start: '23:30', end: '00:15', brk: '' }).rec; assert.equal(r.minutes, 45); assert.equal(r.date, '2026-12-10');
});
test('빠른 기록: 시간과 수익만', () => { const { rec, warn } = build({}); assert.equal(rec.minutes, 150); assert.equal(rec.amount, 50000); assert.equal(L.entryHourly(rec), 20000); assert.deepEqual(warn, []); });
test('잘못된 입력', () => {
  const field = o => build(o).field;
  assert.equal(field({ amount: '12a' }), 'amount'); assert.equal(field({ amount: '-5' }), 'amount'); assert.equal(field({ h: '25' }), 'h'); assert.equal(field({ h: '', m: '', amount: '' }), 'h');
  assert.equal(field({ currency: 'USD', rate: '' }), 'rate'); assert.equal(field({ feeValue: '120' }), 'feeValue'); assert.equal(field({ feeType: 'amt', feeValue: '60000' }), 'feeValue');
  assert.equal(field({ manual: false, start: '09:00', end: '' }), 'end'); assert.equal(field({ manual: false, start: '09:00', end: '09:00' }), 'end'); assert.equal(field({ manual: false, start: '09:00', end: '10:00', brk: '60' }), 'brk'); assert.equal(field({ date: '' }), 'date');
  assert.equal(build({ date: '2027-01-01' }).warn.length, 1); assert.equal(build({ h: '17' }).warn.length, 1); assert.equal(build({ currency: 'USD', rate: '14' }).warn.length, 2);
  assert.equal(build({ currency: 'USD', amount: '80,000', rate: '1400' }).warn.length, 1); assert.equal(build({ amount: '45' }).warn.length, 1); assert.deepEqual(build({ currency: 'USD', amount: '45', rate: '1400' }).warn, []);
});
test('달러·환율·수수료·순수익', () => {
  const e = E({ amount: 45.5, currency: 'USD', rate: 1392.5, feeType: 'pct', feeValue: 10 }); assert.equal(L.krw(e), 63359); assert.equal(L.fee(e), 6336); assert.equal(L.net(e), 57023);
  assert.equal(L.fee(E({ amount: 100, currency: 'USD', rate: 1400, feeType: 'amt', feeValue: 5 })), 7000); assert.equal(L.krw(E({ amount: 10, currency: 'USD', rate: null })), null); assert.equal(L.net(E({ amount: null })), null); assert.equal(L.fee(E({ feeType: 'pct', feeValue: 0 })), 0);
});
test('평균 시급 = 총수익 ÷ 총시간, 0으로 나누지 않음', () => {
  const s = L.sum([E({ minutes: 60, amount: 10000 }), E({ minutes: 180, amount: 90000, date: '2026-12-11' })]); assert.equal(s.hourly, 25000); assert.equal(s.days, 2);
  assert.equal(L.sum([E({ minutes: 0 })]).hourly, null); assert.equal(L.sum([]).hourly, null); assert.equal(L.sum([E({ amount: null })]).hourly, null);
});
test('이전 기간 비교', () => {
  assert.deepEqual(L.previousRange('month', '2026-03-01', '2026-03-31', '2026-03-30'), { start: '2026-02-01', end: '2026-02-28', partial: true });
  assert.deepEqual(L.previousRange('month', '2026-01-01', '2026-01-31', '2026-03-30'), { start: '2025-12-01', end: '2025-12-31', partial: false });
  assert.equal(L.previousRange('year', '2028-01-01', '2028-12-31', '2028-12-26').end, '2027-12-26'); assert.equal(L.previousRange('year', '2028-01-01', '2028-12-31', '2028-02-29').end, '2027-02-28');
  assert.equal(L.previousRange('week', '2026-12-21', '2026-12-27', '2026-12-23').end, '2026-12-16'); assert.equal(L.change(10, 0), null); assert.equal(L.change(null, 5), null); assert.equal(L.change(150, 100), 50);
});
test('월말 예상과 목표', () => {
  const list = [E({ date: '2026-12-01', amount: 100000 }), E({ date: '2026-12-09', amount: 100000 })];
  let f = L.forecast(list, '2026-12-11'); assert.equal(f.elapsed, 10); assert.equal(f.left, 21); assert.equal(f.total, 620000); assert.ok(f.rough);
  f = L.forecast([...list, E({ date: '2026-12-11', amount: 20000 })], '2026-12-11'); assert.equal(f.elapsed, 11); assert.equal(f.total, 620000);
  assert.equal(L.forecast([], '2026-12-11'), null); assert.equal(L.forecast(list.slice(0, 1), '2026-12-31').left, 1);
  const g = L.goalPlan(700000, 1000000, '2026-12-31', '2026-12-26'); assert.equal(g.daysLeft, 6); assert.equal(g.perDay, 50000); assert.equal(g.pct, 70); assert.equal(L.goalPlan(2, 1, '2026-12-31', '2026-12-31').perDay, 0);
});
test('업무별 수익성', () => {
  const { rows } = L.profitability([E({ type: 'a', minutes: 540, amount: 90000 }), E({ type: 'b', minutes: 60, amount: 60000 })], e => e.type, 'hourly');
  assert.equal(rows[0].key, 'b'); assert.equal(rows[0].level, 'high'); assert.equal(rows[1].level, 'low'); assert.equal(rows[1].timeShare, .9); assert.equal(rows[1].revShare, .6);
});
test('타이머: 타임스탬프 계산, 휴식, 자정, 24시간 초과', () => {
  const s = +new Date(2026, 11, 10, 23, 0, 40), t = { typeId: 'a', startedAt: s, pausedAt: null, pausedMs: 15 * 60000 };
  assert.equal(L.elapsed(t, s + 90 * 60000), 75 * 60000); assert.equal(L.elapsed({ ...t, pausedAt: s + 60 * 60000 }, s + 999 * 60000), 45 * 60000); assert.equal(L.pausedTotal({ ...t, pausedAt: s }, s + 60000), 16 * 60000);
  const e = L.timerEntry(t, s + 120 * 60000); assert.equal(e.date, '2026-12-10'); assert.equal(e.start, '23:00'); assert.equal(e.end, '01:00'); assert.equal(e.breakMin, 15); assert.equal(e.minutes, 105); assert.equal(L.workMinutes(e.start, e.end, e.breakMin), e.minutes);
  const long = L.timerEntry({ ...t, pausedMs: 10 * 3600000 }, s + 26 * 3600000); assert.ok(long.manual); assert.equal(long.minutes, 960);
});
test('검색·필터·정렬', () => {
  const list = [E({ id: '1', name: '이미지 라벨링', memo: '3차', amount: 5000 }), E({ id: '2', date: '2026-11-01', memo: '상세페이지', amount: 90000, confirmed: true }), E({ id: '3', type: 'b', amount: null })], ids = f => L.filterEntries(list, f, x => x === 'b' ? '쇼핑몰' : '작업').map(e => e.id).join('');
  assert.equal(ids({ q: '라벨' }), '1'); assert.equal(ids({ q: '상세' }), '2'); assert.equal(ids({ q: '쇼핑' }), '3'); assert.equal(ids({ status: 'missing' }), '3'); assert.equal(ids({ status: 'done' }), '2'); assert.equal(ids({ status: 'pending' }), '1');
  assert.equal(ids({ min: 0, max: 5000 }), '1'); assert.equal(ids({ from: '2026-12-01' }).length, 2); assert.equal(ids({ sort: 'revenue' }), '213'); assert.equal(ids({ sort: 'old' })[0], '2');
});
test('CSV: BOM, 따옴표, 수식 주입 방지', () => { const c = L.csv([E({ memo: '=1+1, "a"\n줄', name: '업무' })], () => '유형'); assert.equal(c.charCodeAt(0), 0xfeff); assert.ok(c.includes(`"'=1+1, ""a""\n줄"`)); assert.ok(!/undefined|NaN|null/.test(c)); });
test('백업: 예전(v1) 형식, 손상 파일, 중복 처리', () => {
  const v1 = { app: 'worklog', version: 1, types: [{ id: 'a', name: '가', color: '#112233' }], settings: { goalRevenue: 5 }, entries: [{ id: 'e1', date: '2026-01-02', type: 'a', start: '09:00', end: '10:00', breakMin: 0, minutes: 60, manual: false, amount: 1000, currency: 'KRW', rate: null, confirmed: true, memo: 'm', test: false, updatedAt: 5 }] };
  const d = L.parseBackup(JSON.stringify(v1)); assert.equal(d.entries[0].name, ''); assert.equal(d.entries[0].confirmed, true); assert.equal(d.settings.goalRevenue, 5);
  for (const bad of ['{', '{}', JSON.stringify({ ...v1, version: 99 }), JSON.stringify({ ...v1, entries: [{ id: 'x', date: '2026-02-31' }] }), JSON.stringify({ ...v1, entries: [v1.entries[0], v1.entries[0]] })]) assert.throws(() => L.parseBackup(bad));
  const cur = [E({ ...d.entries[0], updatedAt: 9 })]; let p = L.planMerge(cur, d.types, d); assert.equal(p.kept, 1); assert.equal(p.add.length, 0);
  p = L.planMerge([E({ ...d.entries[0], id: 'other' })], [{ id: 'z', name: '가', color: '#000000' }], d); assert.equal(p.types.length, 1); assert.equal(p.add[0].type, 'z');
  p = L.planMerge([E({ ...d.entries[0], id: 'other' })], d.types, d); assert.equal(p.dup.length, 1);
});
