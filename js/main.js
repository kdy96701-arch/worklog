'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULT_TYPES = [
  { id: 'label', name: '데이터 라벨링', color: '#0d9488' },
  { id: 'shop', name: '온라인 쇼핑몰', color: '#2563eb' },
  { id: 'etc', name: '기타 업무', color: '#d97706' }];
const DEFAULT_SETTINGS = { goalDay: null, goalWeek: null, goalRevenue: null, goalHours: null, goalHourly: null, showGoals: true, showForecast: true,
  defaultRate: null, theme: 'auto', lastType: 'label', manualTime: false, seenVersion: null, calMode: 'revenue', heatBy: 'revenue', lastBackup: null, lastBackupAt: null, backupSnooze: null };

let entries = [], types = [], settings = { ...DEFAULT_SETTINGS }, timer = null;
const today = () => L.dateOf();
const NO_FILTER = { q: '', period: 'all', from: '', to: '', type: '', status: '', min: null, max: null };
const ui = { tab: 'home', filter: { ...NO_FILTER }, sort: 'new', limit: 100, calMonth: null, calDay: null,
  unit: 'month', anchor: null, from: null, to: null, statType: '', statTab: 'sum', metric: 'revenue', yearMetric: 'revenue', groupBy: 'type', rank: 'revenue' };

/* ---------- 저장: 저장에 성공한 뒤에만 화면의 데이터를 바꾼다 ---------- */
async function write(fn) {
  try { await Store.write(fn); }
  catch (e) {
    toast(e && e.name === 'QuotaExceededError' ? '저장 공간이 부족해 저장하지 못했습니다. 백업 후 기기 저장 공간을 확보해 주세요.' : '저장하지 못했습니다. 다시 시도해 주세요. 입력한 내용은 화면에 남아 있습니다.');
    e.shown = true; throw e;
  }
}
let settingsQueue = Promise.resolve();   // 설정 변경이 연달아 일어나도 서로 덮어쓰지 않도록 차례로 저장
function saveSettings(patch) {
  const job = settingsQueue.then(async () => { const next = { ...settings, ...patch }; await write((_, kv) => kv.put(next, 'settings')); settings = next; });
  settingsQueue = job.catch(() => {}); return job;
}
async function saveTypes(next) { await write((_, kv) => kv.put(next, 'types')); types = next; }
async function saveTimer(next) { await write((_, kv) => next ? kv.put(next, 'timer') : kv.delete('timer')); timer = next; }
async function load() {
  const d = await Store.load();
  entries = d.entries.map(L.normalize);
  types = d.types && d.types.length ? d.types : DEFAULT_TYPES.map(x => ({ ...x }));
  settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  timer = d.timer || null;
  return !d.settings && !entries.length;   // 처음 쓰는 사용자인지
}
function replaceLocal(list) { const ids = new Map(list.map(e => [e.id, e])); entries = entries.map(e => { const n = ids.get(e.id); if (n) ids.delete(e.id); return n || e; }).concat([...ids.values()]); }

/* ---------- 표시 형식 ---------- */
const nf = new Intl.NumberFormat('ko-KR');
const won = v => v === null || v === undefined || !isFinite(v) ? '—' : '₩' + nf.format(Math.round(v));
const dur = m => { m = Math.round(m) || 0; const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${nf.format(h)}시간 ${r}분` : `${nf.format(h)}시간`) : `${r}분`; };
const usd = v => '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const shortWon = v => v >= 1e8 ? +(v / 1e8).toFixed(1) + '억' : v >= 1e4 ? +(v / 1e4).toFixed(v >= 1e6 ? 0 : 1) + '만' : nf.format(Math.round(v));
const hoursAxis = v => +(v / 60).toFixed(1) + 'h';
const pctText = v => (v * 100).toFixed(v > 0 && v < .1 || v > .99 && v < 1 ? 1 : 0) + '%';
const dateLabel = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일(${L.dow(d)})`;
const fullDate = d => (d.slice(0, 4) === today().slice(0, 4) ? '' : d.slice(0, 4) + '년 ') + dateLabel(d);
const monthLabel = d => `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월`;
const withCommas = v => { const s = String(v ?? ''); if (!/^[\d,]*\.?\d*$/.test(s)) return s; const [a, b] = s.replace(/,/g, '').split('.'); return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b === undefined ? '' : '.' + b); };
const typeOf = id => types.find(t => t.id === id) || { id, name: '삭제된 카테고리', color: '#94a3b8' };
const typeName = id => typeOf(id).name;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const newestFirst = () => L.filterEntries(entries, { sort: 'new' }, typeName);
const recentTypes = () => { const seen = new Map(); newestFirst().slice(0, 300).forEach((e, i) => { if (!seen.has(e.type)) seen.set(e.type, i); }); return [...types].sort((a, b) => (seen.get(a.id) ?? 999) - (seen.get(b.id) ?? 999)); };
const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
const typeOptions = (sel, all) => options([...(all ? [['', all]] : []), ...recentTypes().map(t => [t.id, t.name])], sel);
const seg = (act, list, cur, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
const progress = p => `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.floor(p))}"><i style="width:${Math.min(100, p)}%"></i></div>`;

let toastTimer;
function toast(msg, action) {
  const t = $('#toast'); t.innerHTML = `<span class="grow">${esc(msg)}</span>${action ? `<button type="button">${action.label}</button>` : ''}`;
  if (action) $('button', t).onclick = () => { t.hidden = true; guard(action.run); };
  ($('#sheet').open ? $('#sheet') : document.body).append(t); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3000);
}
/* 같은 동작이 겹쳐 실행되지 않게 막고, 예상 못 한 오류를 사용자에게 알린다 */
let busy = false;
async function attempt(fn) { try { await fn(); } catch (e) { if (!e || !e.shown) { console.error(e); toast('문제가 발생해 처리하지 못했습니다.'); } } }
async function guard(fn) { if (busy) return; busy = true; try { await attempt(fn); } finally { busy = false; } }

function entryRow(e, showDate) {
  const t = typeOf(e.type), v = L.krw(e), h = L.entryHourly(e);
  const meta = [showDate ? fullDate(e.date) : '', e.name ? t.name : '', e.start && !showDate ? `${e.start}–${e.end}` : '', e.minutes ? dur(e.minutes) : '시간 미입력', e.memo].filter(Boolean).map(esc).join(' · ');
  return `<button class="entry" data-edit="${esc(e.id)}"><span class="dot" style="background:${t.color}"></span>
    <span class="grow"><span class="line"><b>${esc(e.name || t.name)}</b>${e.test ? ' <span class="badge">테스트</span>' : ''}</span><span class="line mute">${meta}</span></span>
    <span class="amt">${v === null ? '<span class="mute">수익 미입력</span>' : `<b>${won(v)}</b>`}<span class="line mute">${v !== null && !e.confirmed ? '<span class="pend">정산 예정</span>' : h !== null ? '시급 ' + won(h) : e.currency === 'USD' && v !== null ? usd(e.amount) : ''}</span></span></button>`;
}
const listCard = (list, showDate, empty) => `<div class="card list">${list.length ? list.map(e => entryRow(e, showDate)).join('') : `<div class="mute empty">${empty}</div>`}</div>`;
const sumNote = s => [s.missing ? `수익 미입력 ${s.missing}건` : '', s.noTime ? `시간 미입력 ${s.noTime}건` : ''].filter(Boolean).join(' · ');

/* ---------- 홈 ---------- */
function home() {
  const d = today(), day = L.sum(L.inRange(entries, d, d)), monthList = L.inRange(entries, L.monthStart(d), L.monthEnd(d)), month = L.sum(monthList), g = settings.showGoals;
  const draft = Store.drafts.all().new, tests = entries.filter(e => e.test).length;
  let dayGoal = '';
  if (g && settings.goalDay) { const p = L.goalPlan(day.revenue, settings.goalDay, d, d); dayGoal = `${progress(p.pct)}<div class="row between mute"><span>오늘 목표 ${won(settings.goalDay)}</span><span>${p.remain ? won(p.remain) + ' 남음' : '달성'} · ${Math.floor(p.pct)}%</span></div>`; }
  return `<h1>${dateLabel(d)}</h1>
  ${tests ? `<div class="note">테스트 데이터 ${tests}건이 합계에 포함되어 있습니다. 설정에서 지울 수 있습니다.</div>` : ''}
  <section class="card hero"><div class="mute">오늘 수익</div><div class="big">${won(day.revenue)}</div>
    <div class="cols"><div><div class="mute">업무 시간</div><div class="mid">${dur(day.minutes)}</div></div><div><div class="mute">평균 시급</div><div class="mid soft">${won(day.hourly)}</div></div></div>
    ${sumNote(day) ? `<div class="warn">${sumNote(day)}</div>` : ''}${dayGoal}</section>
  ${timerCard()}
  ${draft ? `<div class="card row"><span class="grow">작성 중인 기록이 있습니다.</span><button data-act="dropDraft">지우기</button><button class="primary" data-act="add">이어서 쓰기</button></div>` : ''}
  ${backupNudge()}
  ${monthCard(month, monthList, d)}
  ${g ? otherGoals(month, d) : ''}
  <h2>최근 업무 기록</h2>${listCard(newestFirst().slice(0, 5), true, '아직 기록이 없습니다. 업무를 시작하거나 ＋ 버튼으로 추가하세요.')}`;
}
function monthCard(m, list, d) {
  const goal = settings.showGoals && settings.goalRevenue, f = settings.showForecast ? L.forecast(list, d) : null;
  let goalHtml = '';
  if (goal) {
    const p = L.goalPlan(m.revenue, goal, L.monthEnd(d), d);
    goalHtml = `${progress(p.pct)}<div class="row between"><span>목표 ${won(goal)}</span><b>${Math.floor(p.pct)}%</b></div>
      <div class="mute">${p.remain ? `${won(p.remain)} 남음 · 남은 ${p.daysLeft}일(오늘 포함) 동안 하루 ${won(p.perDay)} 필요` : '이번 달 목표를 달성했습니다.'}</div>`;
  }
  const fc = f && f.left > 0 ? `<details class="fc"><summary><span>월말 예상 수익 <span class="tag">추정</span></span><b class="soft">약 ${won(f.total)}</b></summary>
    <div class="mute">확정된 금액이 아닙니다. 이번 달 ${f.elapsed}일 동안의 누적 수익 ${won(f.actual)}을 달력 일수로 나눈 하루 평균 ${won(f.perDay)}이 남은 ${f.left}일에도 이어진다고 가정했습니다.${goal ? ` 이 추세면 목표의 ${Math.floor(f.total / goal * 100)}%입니다.` : ''}${f.rough ? ' 기록한 날이 적어 오차가 클 수 있습니다.' : ''}</div></details>` : '';
  return `<h2>이번 달</h2><section class="card"><dl class="kv"><dt>수익</dt><dd class="mid">${won(m.revenue)}</dd><dt>업무 시간</dt><dd>${dur(m.minutes)}</dd><dt>평균 시급</dt><dd>${won(m.hourly)}</dd>
    ${m.pending ? `<dt>정산 예정</dt><dd class="pend">${won(m.pending)}</dd>` : ''}</dl>${goalHtml}${fc}</section>`;
}
function otherGoals(m, d) {
  const row = (name, pct, a, b) => `<div class="goal"><div class="row between"><span>${name}</span><b>${Math.floor(pct)}%</b></div>${progress(pct)}<div class="row between mute"><span>${a}</span><span>${b}</span></div></div>`;
  let h = '';
  if (settings.goalWeek) { const s = L.weekStart(d), e = L.addDays(s, 6), w = L.sum(L.inRange(entries, s, e)), p = L.goalPlan(w.revenue, settings.goalWeek, e, d); h += row('이번 주 수익', p.pct, `${won(w.revenue)} / ${won(settings.goalWeek)}`, p.remain ? `하루 ${won(p.perDay)} 필요` : '달성'); }
  if (settings.goalHours) { const p = L.goalPlan(m.minutes, settings.goalHours * 60, L.monthEnd(d), d); h += row('이번 달 업무 시간', p.pct, `${dur(m.minutes)} / ${dur(settings.goalHours * 60)}`, p.remain ? `${dur(p.remain)} 남음` : '달성'); }
  if (settings.goalHourly) { const v = m.hourly || 0; h += row('이번 달 평균 시급', v / settings.goalHourly * 100, `${won(m.hourly)} / ${won(settings.goalHourly)}`, v >= settings.goalHourly ? '달성' : `${won(settings.goalHourly - v)} 부족`); }
  return h ? `<h2>다른 목표</h2><section class="card">${h}</section>` : '';
}
/* 마지막 백업: 예전 버전은 날짜만 저장했다 */
const lastBackupDate = () => settings.lastBackupAt ? L.dateOf(settings.lastBackupAt) : settings.lastBackup;
function backupNudge() {
  const last = lastBackupDate(), d = today(), days = last ? L.daysBetween(last, d) : null;
  if (entries.length < 5 || days !== null && days < 14 || settings.backupSnooze > d) return '';
  return `<div class="card row"><span class="grow">${last ? `마지막 백업이 ${days}일 전입니다.` : '아직 백업한 적이 없습니다.'}<br><span class="mute">기록은 이 기기에만 저장됩니다.</span></span><button data-act="snooze">나중에</button><button class="primary" data-act="backup">백업</button></div>`;
}

/* ---------- 타이머 ---------- */
const clock = ms => { const s = Math.floor(ms / 1000); return `${L.pad(Math.floor(s / 3600))}:${L.pad(Math.floor(s / 60) % 60)}:${L.pad(s % 60)}`; };
function timerCard() {
  if (!timer) return `<section class="card row start"><select id="tType" class="grow" aria-label="카테고리">${typeOptions(types.some(t => t.id === settings.lastType) ? settings.lastType : types[0].id)}</select><button class="primary" data-act="start">업무 시작</button></section>`;
  const t = typeOf(timer.typeId);
  return `<section class="card timerbox"><div class="row center"><span class="dot" style="background:${t.color}"></span><span class="line">${esc(timer.name || t.name)}</span><span class="${timer.pausedAt ? 'pend' : 'mute'}">${timer.pausedAt ? '일시정지' : '업무 중'}</span></div>
    <div class="timer" data-clock></div>
    <button class="link" data-act="editTimer">${fullDate(L.dateOf(timer.startedAt))} ${L.timeOf(timer.startedAt)} 시작 <span data-rest></span> · 수정</button>
    <div class="cols"><button data-act="pause">${timer.pausedAt ? '재개' : '일시정지'}</button><button class="primary" data-act="stop">업무 종료</button></div>
    <div class="mute center-text">진행 중인 시간은 종료하면 ${L.dateOf(timer.startedAt) === today() ? '오늘' : dateLabel(L.dateOf(timer.startedAt))} 합계에 더해집니다.</div></section>`;
}
function tick() {
  if (today() !== lastDay) { onNewDay(); if (!sheet().open) render(); }
  const bar = $('#timerbar'); bar.hidden = !timer || ui.tab === 'home' || ui.tab === 'settings';
  if (!timer) return;
  const text = clock(L.elapsed(timer)), c = $('[data-clock]');
  if (c) { c.textContent = text; const rest = L.pausedTotal(timer); $('[data-rest]').textContent = rest >= 60000 ? `· 휴식 ${dur(Math.floor(rest / 60000))}` : ''; }
  if (!bar.hidden) bar.textContent = `${timer.pausedAt ? '일시정지' : '업무 중'} ${text}`;
}
async function startTimer() {
  if (timer) return;
  const typeId = $('#tType').value;
  await saveTimer({ typeId, name: '', startedAt: Date.now(), pausedAt: null, pausedMs: 0 });
  await saveSettings({ lastType: typeId }); render();
}
async function togglePause() {
  if (!timer) return;
  await saveTimer(timer.pausedAt ? { ...timer, pausedMs: timer.pausedMs + Date.now() - timer.pausedAt, pausedAt: null } : { ...timer, pausedAt: Date.now() }); render();
}
async function discardTimer() { if (!confirm('진행 중인 타이머를 기록하지 않고 취소할까요?')) return; await saveTimer(null); sheet().close(); render(); }
async function stopTimer() {
  if (!timer) return;
  const end = timer.pausedAt || Date.now();
  if (L.elapsed(timer) < 60000) { if (confirm('업무 시간이 1분 미만입니다. 기록하지 않고 종료할까요?')) { await saveTimer(null); render(); } return; }
  if (L.elapsed(timer) > 12 * 3600000) return openTimerSheet(true, end);
  await finishTimer(end);
}
async function finishTimer(end) {
  const base = L.timerEntry(timer, end), cur = lastCurrency(base.type);
  const e = L.normalize({ ...base, id: newId(), currency: cur, rate: cur === 'USD' ? settings.defaultRate : null, updatedAt: Date.now() });
  await write((es, kv) => { es.put(e); kv.delete('timer'); });   // 기록 저장과 타이머 종료를 한 번에
  entries.push(e); timer = null; render(); openEntry(e, { title: '업무 종료', done: true });
}
function openTimerSheet(stopping, endMs) {
  const at = stopping ? endMs : timer.startedAt, before = L.dateOf(at) + L.timeOf(at);
  openSheet(stopping ? '종료 시각 확인' : '타이머 수정', `<form id="tm" class="stack" novalidate>
    ${stopping ? `<div class="note">타이머가 ${dur(L.elapsed(timer) / 60000)} 동안 켜져 있었습니다. 실제로 업무를 마친 시각이 맞는지 확인해 주세요.</div>` : `
    <div class="field"><label for="tmType">카테고리</label><select id="tmType">${typeOptions(timer.typeId)}</select></div>
    <div class="field"><label for="tmName">업무명 (선택)</label><input id="tmName" maxlength="60" autocomplete="off" value="${esc(timer.name || '')}"></div>`}
    <div class="cols"><div class="field"><label for="tmDate">${stopping ? '종료' : '시작'} 날짜</label><input type="date" id="tmDate" value="${L.dateOf(at)}"></div><div class="field"><label for="tmTime">${stopping ? '종료' : '시작'} 시각</label><input type="time" id="tmTime" value="${L.timeOf(at)}"></div></div>
    <div class="sheet-foot"><button type="button" class="danger" data-act="discard">타이머 취소</button><button class="primary">${stopping ? '업무 종료' : '저장'}</button></div></form>`);
  $('#tm').onsubmit = ev => { ev.preventDefault(); guard(async () => {
    const d = $('#tmDate').value, t = $('#tmTime').value;
    if (!L.isDate(d) || !L.isTime(t)) return toast('날짜와 시각을 입력해 주세요.');
    const ms = d + t === before ? at : L.toMs(d, t);
    if (ms > Date.now()) return toast('현재보다 늦은 시각은 입력할 수 없습니다.');
    const start = stopping ? timer.startedAt : ms, end = stopping ? ms : timer.pausedAt || Date.now(), work = end - start - timer.pausedMs;
    if (work < 0) return toast(stopping ? '시작 시각과 휴식 시간보다 늦어야 합니다.' : '일시정지 기록보다 늦은 시각입니다. 더 이른 시각을 입력해 주세요.');
    if (stopping) {
      if (work < 60000) return toast('업무 시간이 1분 이상이어야 합니다.');
      if (work > L.DAY) return toast('한 기록은 24시간을 넘을 수 없습니다. 종료 시각을 앞당겨 주세요.');
      return finishTimer(ms);
    }
    await saveTimer({ ...timer, startedAt: ms, typeId: $('#tmType').value, name: $('#tmName').value.trim() }); sheet().close(); render();
  }); };
}

/* ---------- 시트 ---------- */
const sheet = () => $('#sheet');
let onSheetClose = null;
function openSheet(title, body, onClose) {
  const s = sheet(); onSheetClose = onClose || null;
  s.setAttribute('aria-label', title);
  s.innerHTML = `<div class="sheet-head"><h2>${title}</h2><button type="button" class="link" data-act="closeSheet">닫기</button></div><div class="sheet-body">${body}</div>`;
  if (!s.open) s.showModal(); s.scrollTop = 0; document.activeElement && document.activeElement.blur();
}
/* 키보드가 올라오면 시트를 키보드 위로 밀어 올려 저장 버튼이 가려지지 않게 한다 */
function fitKeyboard() {
  const vv = window.visualViewport; if (!vv) return;
  const kb = vv.scale > 1.05 ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop), root = document.documentElement;
  root.style.setProperty('--kb', kb + 'px'); root.style.setProperty('--vh', vv.height + 'px'); root.classList.toggle('typing', kb > 80);
  const a = document.activeElement;
  if (kb > 80 && a && sheet().contains(a)) a.scrollIntoView({ block: 'center' });
}

/* ---------- 기록 입력 ---------- */
/* 이 카테고리에서 가장 최근에 저장한 수익의 통화 */
function lastCurrency(type) { let last = null; for (const e of entries) if (e.type === type && e.amount !== null && (!last || e.updatedAt >= last.updatedAt)) last = e; return last ? last.currency : 'KRW'; }
function toForm(e) {
  const s = v => v === null || v === undefined || v === 0 ? '' : String(v);
  return { id: e.id, date: e.date, type: e.type, name: e.name, manual: e.manual || (!e.start && !!e.minutes), start: e.start, end: e.end, brk: s(e.breakMin), h: s(Math.floor(e.minutes / 60)), m: s(e.minutes % 60),
    amount: e.amount === null ? '' : withCommas(e.amount), currency: e.currency, rate: withCommas(s(e.rate || settings.defaultRate)), feeType: e.feeType, feeValue: withCommas(s(e.feeValue)), confirmed: e.confirmed, memo: e.memo, test: e.test, base: e.updatedAt };
}
function blankForm(date) {
  const type = types.some(t => t.id === settings.lastType) ? settings.lastType : types[0].id;
  return { id: newId(), date: date || today(), type, name: '', manual: settings.manualTime, start: '', end: '', brk: '', h: '', m: '', amount: '', currency: lastCurrency(type), rate: withCommas(settings.defaultRate), feeType: 'pct', feeValue: '', confirmed: false, memo: '', test: false };
}
/* opt: { date, copy, title, done } */
function openEntry(entry, opt = {}) {
  const kind = entry ? 'edit' : 'new', saved = Store.drafts.all()[kind];
  let f, restored = false;
  if (opt.copy) f = { ...toForm(opt.copy), id: newId(), date: opt.date || today(), confirmed: false, test: false };
  else if (saved && (!entry || saved.id === entry.id && saved.base === entry.updatedAt)) { f = saved; restored = true; if (opt.date) f.date = opt.date; }
  else f = entry ? toForm(entry) : blankForm(opt.date);
  if (!types.some(t => t.id === f.type) && !entry) f.type = types[0].id;
  let dirty = restored || !!opt.copy, curTouched = !!entry || dirty;
  const keep = () => { dirty = true; Store.drafts.set(kind, f); };
  if (opt.copy) keep();
  const chips = recentTypes(), known = chips.some(t => t.id === f.type);
  const input = (k, label, attrs) => `<div class="field"><label for="f-${k}">${label}</label><input id="f-${k}" data-f="${k}" value="${esc(f[k])}" autocomplete="off" ${attrs}></div>`;
  openSheet(opt.title || (entry ? '기록 수정' : opt.copy ? '기록 복제' : '업무 기록'), `<form id="f" class="stack" novalidate>
    ${restored ? `<div class="note row"><span class="grow">저장하지 않은 내용을 불러왔습니다.</span><button type="button" class="small" id="fReset">${entry ? '되돌리기' : '새로 쓰기'}</button></div>` : ''}
    ${opt.done ? '<div class="note">업무 시간을 저장했습니다. 수익은 지금 입력하거나 나중에 추가할 수 있습니다.</div>' : ''}
    <div class="group"><div class="seg" id="mode" role="group" aria-label="시간 입력 방식"><button type="button" data-m="1">업무 시간</button><button type="button" data-m="0">시작·종료 시각</button></div>
      <div id="byHand" class="cols">${input('h', '시간', 'inputmode="numeric" placeholder="0"')}${input('m', '분', 'inputmode="numeric" placeholder="0"')}</div>
      <div id="byTime" class="cols3">${input('start', '시작', 'type="time"')}${input('end', '종료', 'type="time"')}${input('brk', '휴식(분)', 'inputmode="numeric" placeholder="0"')}</div></div>
    <div class="group"><div class="row bottom"><div class="grow">${input('amount', '수익', 'inputmode="decimal" placeholder="나중에 입력" data-money')}</div>
      <div class="seg cur" id="cur" role="group" aria-label="통화"><button type="button" data-c="KRW">₩ 원</button><button type="button" data-c="USD">$ 달러</button></div></div>
      <div id="rateBox">${input('rate', '적용 환율 (1달러당 원)', 'inputmode="decimal" placeholder="예: 1,400" data-money')}</div></div>
    <div class="result" id="fCalc" aria-live="polite"></div>
    <div class="group">${input('name', '업무명 (선택)', 'maxlength="60" enterkeyhint="done"')}<div class="chips" id="names"></div>
      <div class="field"><span>카테고리</span><div class="chips" id="cats">${(known ? '' : `<button type="button" data-t="${esc(f.type)}">삭제된 카테고리</button>`) + chips.map(t => `<button type="button" data-t="${esc(t.id)}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}</button>`).join('')}</div></div>
      <div class="field"><label for="f-date">날짜 <span id="fDow"></span></label><div class="row"><input id="f-date" class="grow" type="date" data-f="date" value="${f.date}"><button type="button" data-d="0">오늘</button><button type="button" data-d="-1">어제</button></div></div></div>
    <details class="group" ${f.feeValue || f.memo || f.confirmed ? 'open' : ''}><summary>정산 상태 · 수수료 · 메모</summary><div class="stack">
      <div class="seg" id="conf" role="group" aria-label="정산 상태"><button type="button" data-s="0">정산 예정</button><button type="button" data-s="1">정산 완료</button></div>
      <div class="row bottom"><div class="grow">${input('feeValue', '플랫폼 수수료', 'inputmode="decimal" placeholder="없음" data-money')}</div><div class="seg cur" id="feeT" role="group" aria-label="수수료 단위"><button type="button" data-k="pct">%</button><button type="button" data-k="amt">금액</button></div></div>
      <div class="field"><label for="f-memo">메모</label><textarea id="f-memo" data-f="memo" rows="2" maxlength="2000">${esc(f.memo)}</textarea></div></div></details>
    ${entry && !opt.done ? '<div class="cols"><button type="button" id="fCopy">복제</button><button type="button" class="danger" id="fDel">삭제</button></div>' : ''}
    <div class="sheet-foot"><button class="primary">저장</button></div></form>`,
  () => { if (dirty) { toast(entry ? '저장하지 않은 수정 내용을 보관했습니다.' : '작성 중인 내용을 보관했습니다.'); if (ui.tab === 'home') render(); } });

  const press = (sel, key, val) => $$(sel + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset[key] === String(val)));
  const names = () => {
    const q = f.name.trim().toLowerCase(), seen = new Map();
    for (const e of newestFirst()) if (e.name && !seen.has(e.name) && e.name.toLowerCase() !== q && (!q || e.name.toLowerCase().includes(q))) { seen.set(e.name, e.type); if (seen.size === 6) break; }
    $('#names').innerHTML = [...seen].map(([n, t]) => `<button type="button" data-n="${esc(n)}" data-t="${esc(t)}">${esc(n)}</button>`).join('');
  };
  const update = () => {
    $('#byHand').hidden = !f.manual; $('#byTime').hidden = f.manual; $('#rateBox').hidden = f.currency !== 'USD';
    press('#mode', 'm', f.manual ? 1 : 0); press('#cur', 'c', f.currency); press('#cats', 't', f.type); press('#conf', 's', f.confirmed ? 1 : 0); press('#feeT', 'k', f.feeType);
    $('label[for=f-amount]').textContent = f.currency === 'USD' ? '수익 (달러)' : '수익 (원)';
    $('#fDow').textContent = L.isDate(f.date) ? `· ${L.dow(f.date)}요일` : '';
    const min = L.formMinutes(f), amount = L.parseNum(f.amount), e = { amount: Number.isNaN(amount) ? null : amount, currency: f.currency, rate: L.parseNum(f.rate) || 0, minutes: min, feeType: f.feeType, feeValue: L.parseNum(f.feeValue) || 0 };
    const v = L.krw(e), h = L.entryHourly(e), fee = L.fee(e), next = !f.manual && f.start && f.end && f.end < f.start;
    $('#fCalc').innerHTML = `<div><span class="mute">업무 시간</span><b>${min ? dur(min) : '—'}</b></div><div><span class="mute">${f.currency === 'USD' ? '원화 환산' : '수익'}</span><b>${won(v)}</b></div><div><span class="mute">시급</span><b>${won(h)}</b></div>${next ? `<div class="wide mute">다음 날 ${f.end}에 종료한 것으로 계산합니다.</div>` : ''}${fee ? `<div class="wide"><span class="mute">수수료 ${won(fee)} 제외 순수익</span><b>${won(v - fee)}</b></div>` : ''}`;
  };
  const form = $('#f');
  form.oninput = ev => {
    const t = ev.target, k = t.dataset.f; if (!k) return;
    if (t.hasAttribute('data-money')) { const v = withCommas(t.value); if (v !== t.value) { const right = t.value.length - t.selectionStart; t.value = v; const p = Math.max(0, v.length - right); t.setSelectionRange(p, p); } }
    f[k] = t.value; if (k === 'name') names(); keep(); update();
  };
  const setType = id => { f.type = id; if (!curTouched && !f.amount) f.currency = lastCurrency(id); };
  form.onclick = ev => {
    const b = ev.target.closest('button[type=button]'); if (!b) return; const d = b.dataset;
    if (d.n !== undefined) { f.name = d.n; $('#f-name').value = d.n; if (types.some(t => t.id === d.t)) setType(d.t); names(); }
    else if (d.t !== undefined) setType(d.t);
    else if (d.m !== undefined) {
      const manual = d.m === '1'; if (manual === f.manual) return;
      if (manual) { const m = L.formMinutes(f); if (m) { f.h = String(Math.floor(m / 60) || ''); f.m = String(m % 60 || ''); $('#f-h').value = f.h; $('#f-m').value = f.m; } }
      f.manual = manual;
    }
    else if (d.c !== undefined) { f.currency = d.c; curTouched = true; }
    else if (d.s !== undefined) f.confirmed = d.s === '1';
    else if (d.k !== undefined) f.feeType = d.k;
    else if (d.d !== undefined) { f.date = L.addDays(today(), +d.d); $('#f-date').value = f.date; }
    else if (b.id === 'fReset') { dirty = false; Store.drafts.set(kind, null); return openEntry(entry, { date: opt.date }); }
    else if (b.id === 'fCopy') { if (Store.drafts.all().new && !confirm('작성 중이던 새 기록이 있습니다. 지우고 이 기록을 복제할까요?')) return; dirty = false; Store.drafts.set('edit', null); return openEntry(null, { copy: entry }); }
    else if (b.id === 'fDel') return guard(async () => { await removeEntry(entry); dirty = false; Store.drafts.set('edit', null); sheet().close(); render(); toast('기록을 삭제했습니다.', { label: '실행 취소', run: async () => { await write(es => es.put(entry)); replaceLocal([entry]); render(); } }); });
    else return;
    keep(); update();
  };
  form.onsubmit = ev => { ev.preventDefault(); guard(async () => {
    const r = L.buildEntry(f, today());
    if (r.error) { const el = $('#f-' + r.field); if (el) { const box = el.closest('details'); if (box) box.open = true; el.setAttribute('aria-invalid', 'true'); el.focus(); el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true }); } return toast(r.error); }
    const rec = r.rec, key = L.contentKey(rec);
    if (!entry && entries.some(e => e.id !== rec.id && L.contentKey(e) === key)) r.warn.push('같은 내용의 기록이 이미 있습니다.');
    if (r.warn.length && !confirm(r.warn.join('\n') + '\n그대로 저장할까요?')) return;
    const next = { ...settings, lastType: rec.type };
    if (!entry) { next.manualTime = rec.manual; }
    if (rec.rate && (!entry || opt.done)) next.defaultRate = rec.rate;   // 과거 기록을 고칠 때는 기본 환율을 바꾸지 않는다
    await write((es, kv) => { es.put(rec); kv.put(next, 'settings'); });
    settings = next; replaceLocal([rec]); dirty = false; Store.drafts.set(kind, null); sheet().close();
    if (ui.tab === 'calendar') { ui.calDay = rec.date; ui.calMonth = L.monthStart(rec.date); }
    render(); toast('저장했습니다.');
  }); };
  names(); update();
}
async function removeEntry(e) { await write(es => es.delete(e.id)); entries = entries.filter(x => x.id !== e.id); }

/* ---------- 기록 목록 ---------- */
const PERIODS = [['all', '전체 기간'], ['month', '이번 달'], ['last', '지난달'], ['year', '올해'], ['custom', '직접 지정']];
const STATUS = [['', '모든 정산 상태'], ['done', '정산 완료'], ['pending', '정산 예정'], ['missing', '수익 미입력']];
function activeFilter() {
  const f = { ...ui.filter, sort: ui.sort }, d = today(), m = L.monthStart(d);
  if (f.period === 'month') { f.from = m; f.to = L.monthEnd(d); }
  else if (f.period === 'last') { f.from = L.addMonths(m, -1); f.to = L.monthEnd(f.from); }
  else if (f.period === 'year') { f.from = d.slice(0, 4) + '-01-01'; f.to = d.slice(0, 4) + '-12-31'; }
  else if (f.period === 'all') f.from = f.to = '';
  return f;
}
function records() {
  return `<h1>기록</h1><div class="sticky"><div class="row"><input id="q" type="search" class="grow" placeholder="업무명, 메모 검색" aria-label="업무명, 메모 검색" autocomplete="off" enterkeyhint="search" value="${esc(ui.filter.q)}"><button data-act="filter" id="filterBtn"></button></div></div><div id="recList"></div>`;
}
let filtered = [];
function drawRecords() {
  const f = activeFilter(), box = $('#recList'); if (!box) return;
  filtered = L.filterEntries(entries, f, typeName);
  const s = L.sum(filtered), shown = filtered.slice(0, ui.limit), byDate = ui.sort === 'new' || ui.sort === 'old';
  const tags = [f.period !== 'all' && (f.period === 'custom' ? `${f.from || '처음'} ~ ${f.to || '오늘'}` : PERIODS.find(p => p[0] === f.period)[1]), f.type && typeName(f.type), f.status && STATUS.find(x => x[0] === f.status)[1], f.min !== null && won(f.min) + ' 이상', f.max !== null && won(f.max) + ' 이하'].filter(Boolean);
  $('#filterBtn').textContent = tags.length ? `필터 ${tags.length}` : '필터'; $('#filterBtn').classList.toggle('on', !!tags.length);
  let list;
  if (!filtered.length) list = `<div class="card"><div class="mute empty">${entries.length ? '조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. ＋ 버튼으로 첫 기록을 추가하세요.'}</div></div>`;
  else if (byDate) {
    const totals = L.groupBy(filtered, e => e.date);
    list = [...L.groupBy(shown, e => e.date)].map(([d, g]) => { const t = L.sum(totals.get(d)); return `<div class="dayhead"><h2>${fullDate(d)}</h2><span>${dur(t.minutes)} · <b>${won(t.revenue)}</b></span></div>${listCard(g)}`; }).join('');
  } else list = listCard(shown, true);
  box.innerHTML = `${tags.length || f.q ? `<div class="row wrap tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}<button class="link" data-act="clearFilter">필터 초기화</button></div>` : ''}
    <div class="row between"><span>${nf.format(s.count)}건 · ${dur(s.minutes)} · <b>${won(s.revenue)}</b></span><select id="sort" class="auto" aria-label="정렬">${options([['new', '최신순'], ['old', '오래된순'], ['revenue', '수익순'], ['hourly', '시급순']], ui.sort)}</select></div>
    ${f.status === 'pending' && filtered.length ? `<button class="wide" data-act="settleAll">${filtered.length}건 모두 정산 완료로 변경</button>` : ''}
    ${list}${filtered.length > shown.length ? `<button class="wide" data-act="more">더 보기 (${nf.format(filtered.length - shown.length)}건 남음)</button>` : ''}`;
}
function openFilter() {
  const f = ui.filter;
  openSheet('필터', `<form id="ff" class="stack" novalidate><div class="field"><label for="ffPeriod">기간</label><select id="ffPeriod">${options(PERIODS, f.period)}</select></div>
    <div class="cols" id="ffDates"><div class="field"><label for="ffFrom">시작일</label><input type="date" id="ffFrom" value="${f.from}"></div><div class="field"><label for="ffTo">종료일</label><input type="date" id="ffTo" value="${f.to}"></div></div>
    <div class="field"><label for="ffType">카테고리</label><select id="ffType">${typeOptions(f.type, '모든 카테고리')}</select></div>
    <div class="field"><label for="ffStatus">정산 상태</label><select id="ffStatus">${options(STATUS, f.status)}</select></div>
    <div class="cols"><div class="field"><label for="ffMin">최소 수익(원)</label><input id="ffMin" inputmode="numeric" data-comma value="${f.min === null ? '' : withCommas(f.min)}" placeholder="제한 없음"></div><div class="field"><label for="ffMax">최대 수익(원)</label><input id="ffMax" inputmode="numeric" data-comma value="${f.max === null ? '' : withCommas(f.max)}" placeholder="제한 없음"></div></div>
    <div class="sheet-foot"><button type="button" data-act="clearFilter">초기화</button><button class="primary">적용</button></div></form>`);
  const sync = () => { $('#ffDates').hidden = $('#ffPeriod').value !== 'custom'; }; $('#ffPeriod').onchange = sync; sync();
  $('#ff').onsubmit = ev => {
    ev.preventDefault(); const min = L.parseNum($('#ffMin').value), max = L.parseNum($('#ffMax').value), from = $('#ffFrom').value, to = $('#ffTo').value, period = $('#ffPeriod').value;
    if (Number.isNaN(min) || Number.isNaN(max)) return toast('수익 범위는 숫자로 입력해 주세요.');
    if (min !== null && max !== null && min > max) return toast('최소 수익이 최대 수익보다 큽니다.');
    if (period === 'custom' && from && to && from > to) return toast('시작일이 종료일보다 늦습니다.');
    ui.filter = { ...ui.filter, period, from, to, type: $('#ffType').value, status: $('#ffStatus').value, min, max }; ui.limit = 100; sheet().close(); drawRecords();
  };
}

/* ---------- 캘린더 ---------- */
function calendar() {
  const m = ui.calMonth, end = L.monthEnd(m), list = L.inRange(entries, m, end), s = L.sum(list), mode = settings.calMode, heat = mode === 'heat';
  const byDay = new Map([...L.groupBy(list, e => e.date)].map(([d, g]) => [d, L.sum(g)])), key = settings.heatBy;
  const max = Math.max(1, ...[...byDay.values()].map(x => x[key]));
  let cells = '<span></span>'.repeat(L.dowIndex(m));
  for (let d = m; d <= end; d = L.addDays(d, 1)) {
    const x = byDay.get(d), lv = heat && x && x[key] ? Math.ceil(x[key] / max * 4) : 0;
    cells += `<button data-day="${d}" class="${x ? 'work' : ''}${lv ? ' lv' + lv : ''}${d === today() ? ' today' : ''}" aria-pressed="${d === ui.calDay}" aria-label="${dateLabel(d)} ${x ? dur(x.minutes) + ' ' + won(x.revenue) : '기록 없음'}"><b>${+d.slice(8)}</b>${x && !heat ? `<small>${mode === 'minutes' ? `${Math.floor(x.minutes / 60)}:${L.pad(x.minutes % 60)}` : x.priced ? shortWon(x.revenue) : '—'}</small>` : ''}</button>`;
  }
  return `<div class="row between head"><h1>${monthLabel(m)}</h1><div class="row"><button data-act="cal" data-v="-1" aria-label="이전 달">‹</button><button data-act="calToday">오늘</button><button data-act="cal" data-v="1" aria-label="다음 달">›</button></div></div>
  <div class="cols3 stats3"><div><div class="mute">수익</div><b>${won(s.revenue)}</b></div><div><div class="mute">업무 시간</div><b>${dur(s.minutes)}</b></div><div><div class="mute">평균 시급</div><b>${won(s.hourly)}</b></div></div>
  ${seg('calMode', [['revenue', '수익'], ['minutes', '업무 시간'], ['heat', '히트맵']], mode, '캘린더 표시')}
  <div class="card cal-card ${heat ? 'heat by-' + key : ''}"><div class="cal">${L.DOW.map(d => `<span class="mute">${d}</span>`).join('')}${cells}</div>
  ${heat ? `<div class="row between heatbar"><select id="heatBy" class="auto" aria-label="히트맵 기준">${options([['revenue', '수익 기준'], ['minutes', '업무 시간 기준']], key)}</select><span class="row mute">적음 <i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><i class="lv4"></i> 많음</span></div>` : ''}</div>
  <div id="dayBox"></div>`;
}
function drawDay() {
  const box = $('#dayBox'); if (!box) return;
  const list = L.filterEntries(entries, { from: ui.calDay, to: ui.calDay }, typeName), s = L.sum(list);
  $$('.cal [data-day]').forEach(b => b.setAttribute('aria-pressed', b.dataset.day === ui.calDay));
  box.innerHTML = `<div class="dayhead"><h2>${fullDate(ui.calDay)}</h2>${list.length ? `<span>${dur(s.minutes)} · <b>${won(s.revenue)}</b></span>` : ''}</div>${listCard(list, false, '이 날짜의 기록이 없습니다.')}`;
  drawFab();
}

/* ---------- 통계 ---------- */
function statRange() {
  const a = ui.anchor;
  if (ui.unit === 'day') return { start: a, end: a, label: fullDate(a) };
  if (ui.unit === 'week') { const s = L.weekStart(a), e = L.addDays(s, 6); return { start: s, end: e, label: `${fullDate(s)} – ${dateLabel(e)}` }; }
  if (ui.unit === 'month') return { start: L.monthStart(a), end: L.monthEnd(a), label: monthLabel(a) };
  if (ui.unit === 'year') return { start: a.slice(0, 4) + '-01-01', end: a.slice(0, 4) + '-12-31', label: a.slice(0, 4) + '년' };
  return { start: ui.from, end: ui.to, label: '' };
}
function shiftStat(n) {
  const a = ui.anchor;
  ui.anchor = ui.unit === 'day' ? L.addDays(a, n) : ui.unit === 'week' ? L.addDays(a, 7 * n) : L.addMonths(a, ui.unit === 'year' ? 12 * n : n);
}
function buckets(list, start, end) {
  const monthly = L.daysBetween(start, end) > 62, map = L.groupBy(list, e => monthly ? e.date.slice(0, 7) : e.date), out = [];
  if (monthly) for (let m = L.monthStart(start); m <= end; m = L.addMonths(m, 1)) out.push({ k: m.slice(0, 7), tick: `${+m.slice(5, 7)}월`, label: monthLabel(m) });
  else for (let d = start; d <= end; d = L.addDays(d, 1)) out.push({ k: d, tick: `${+d.slice(5, 7)}/${+d.slice(8)}`, label: fullDate(d), day: d });
  return { monthly, items: out.map(b => ({ ...b, s: L.sum(map.get(b.k) || []) })) };
}
const METRIC = { revenue: { name: '수익', axis: shortWon, unit: 1, color: 'var(--money)' }, minutes: { name: '업무 시간', axis: hoursAxis, unit: 60, color: 'var(--time)' }, hourly: { name: '평균 시급', axis: shortWon, unit: 1, color: 'var(--money)' } };
const METRICS = [['revenue', '수익'], ['minutes', '업무 시간'], ['hourly', '평균 시급']];
const detail = s => `${won(s.revenue)} · ${dur(s.minutes)} · 시급 ${won(s.hourly)}`;
function stats() {
  Charts.reset();
  const r = statRange(), pool = ui.statType ? entries.filter(e => e.type === ui.statType) : entries, list = L.inRange(pool, r.start, r.end);
  return `<h1>통계</h1>${seg('unit', [['day', '일'], ['week', '주'], ['month', '월'], ['year', '연'], ['custom', '기간']], ui.unit, '기간 단위')}
  ${ui.unit === 'custom' ? `<div class="cols gap"><input type="date" id="from" value="${ui.from}" aria-label="시작일"><input type="date" id="to" value="${ui.to}" aria-label="종료일"></div>`
    : `<div class="row between gap"><button data-act="stat" data-v="-1" aria-label="이전 기간">‹</button><b>${r.label}</b><button data-act="stat" data-v="1" aria-label="다음 기간">›</button></div>`}
  <div class="tabs" role="group" aria-label="통계 종류">${[['sum', '요약'], ['trend', '추이'], ['profit', '업무별 분석']].map(([v, l]) => `<button data-act="statTab" data-v="${v}" aria-pressed="${ui.statTab === v}">${l}</button>`).join('')}</div>
  ${ui.statTab === 'profit' ? profitView(L.inRange(entries, r.start, r.end)) : `<select id="statType" aria-label="카테고리 필터">${typeOptions(ui.statType, '모든 카테고리')}</select>${ui.statTab === 'sum' ? summaryView(r, pool, list) : trendView(r, pool)}`}`;
}
function summaryView(r, pool, list) {
  const s = L.sum(list), prev = L.previousRange(ui.unit, r.start, r.end, today()), p = L.sum(L.inRange(pool, prev.start, prev.end)), best = L.bestDay(list), multi = ui.unit !== 'day';
  const delta = (cur, old) => { const c = L.change(cur, old); return c === null ? '' : `<small class="${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c).toFixed(1)}%</small>`; };
  const row = (k, v, d = '') => `<dt>${k}</dt><dd>${d} ${v}</dd>`;
  const from = multi ? r.start : L.addDays(r.end, -13), b = buckets(multi ? list : L.inRange(pool, from, r.end), from, r.end), m = METRIC[ui.metric];
  const points = b.items.map(x => ({ tick: x.tick, label: x.label, day: x.day, v: x.s[ui.metric], detail: detail(x.s) }));
  return `<section class="card gap"><div class="mute">총수익</div><div class="big">${won(s.revenue)}</div>
    <dl class="kv">${row('총순수익', won(s.net))}${row('총업무 시간', dur(s.minutes), delta(s.minutes, p.minutes))}${row('평균 시급', won(s.hourly), delta(s.hourly, p.hourly))}
    ${s.pending ? row('정산 예정', `<span class="pend">${won(s.pending)}</span>`) : ''}
    ${multi ? row('업무 일수', s.days + '일') + row('업무일 평균 수익', s.days ? won(s.revenue / s.days) : '—') + row('업무일 평균 시간', s.days ? dur(s.minutes / s.days) : '—') + row('최고 일일 수익', best ? `<button class="link" data-goday="${best.date}">${dateLabel(best.date)}</button> ${won(best.v)}` : '—') : ''}</dl>
    <div class="mute">${p.count ? `수익 ${delta(s.revenue, p.revenue) || '비교할 이전 수익 없음'} · 이전 기간${prev.partial ? '의 같은 시점' : ''}(${dateLabel(prev.start)}${prev.end > prev.start ? '–' + dateLabel(prev.end) : ''}) 대비` : '이전 기간의 기록이 없어 증감률을 표시하지 않습니다.'}</div>
    ${sumNote(s) ? `<div class="warn">${sumNote(s)} — 평균 시급에 영향을 줄 수 있습니다.</div>` : ''}</section>
  <h2>${b.monthly ? '월별' : '날짜별'} ${m.name}${multi ? '' : ' (최근 14일)'}</h2><section class="card">${seg('metric', METRICS, ui.metric, '그래프 항목')}
    ${Charts.chart('main', points, { kind: ui.metric === 'hourly' ? 'line' : 'bar', join: true, axis: m.axis, unit: m.unit, color: m.color, title: `${b.monthly ? '월별' : '날짜별'} ${m.name}` })}</section>`;
}
function trendView(r, pool) {
  const d = today(), anchor = r.end > d && r.start <= d ? d : r.end, year = +anchor.slice(0, 4), byMonth = L.groupBy(pool, e => e.date.slice(0, 7)), get = k => L.sum(byMonth.get(k) || []), key = ui.yearMetric, m = METRIC[key];
  const months = Array.from({ length: 12 }, (_, i) => ({ i: i + 1, s: get(`${year}-${L.pad(i + 1)}`), o: get(`${year - 1}-${L.pad(i + 1)}`) })), hasOld = months.some(x => x.o.count);
  const fmt = key === 'minutes' ? dur : won, yearly = months.map(x => ({ tick: x.i + '월', label: `${year}년 ${x.i}월`, v: x.s[key], prev: key === 'hourly' ? undefined : x.o[key] || undefined, detail: `${fmt(x.s[key])}${x.o.count ? ` · ${year - 1}년 ${fmt(x.o[key])}` : ''}` }));
  const wholeYear = ui.unit === 'year', goal = !ui.statType && settings.showGoals && !wholeYear ? settings.goalRevenue : null, points = []; let acc = 0;
  if (wholeYear) for (const x of months) { const future = `${year}-${L.pad(x.i)}` > d.slice(0, 7); acc += x.s.revenue; points.push({ tick: x.i + '월', label: `${year}년 ${x.i}월`, v: future && !x.s.count ? null : acc, detail: future && !x.s.count ? '아직 기록이 없습니다.' : `누적 ${won(acc)} · 이 달 ${won(x.s.revenue)}` }); }
  else {
    const ms = L.monthStart(anchor), me = L.monthEnd(anchor), list = byMonth.get(anchor.slice(0, 7)) || [], days = L.groupBy(list, e => e.date), current = d >= ms && d <= me;
    const f = current && settings.showForecast ? L.forecast(list, d) : null, last = current ? L.addDays(ms, (f ? f.elapsed : +d.slice(8)) - 1) : me; let est = 0;
    for (let x = ms; x <= me; x = L.addDays(x, 1)) {
      const v = L.sum(days.get(x) || []).revenue, past = x <= last || (days.has(x) && v > 0); acc += past ? v : 0;
      if (f && x > last) est++;
      const e = f ? f.actual + f.perDay * est : null, pct = v2 => goal ? ` · 목표의 ${Math.floor(v2 / goal * 100)}%` : '';
      points.push({ tick: String(+x.slice(8)), label: fullDate(x), day: past ? x : undefined, v: past ? acc : null, est: f && x >= last ? e : null, detail: past ? `누적 ${won(acc)}${pct(acc)} · 이 날 ${won(v)}` : f ? `예상 누적 약 ${won(e)}${pct(e)} (추정)` : '아직 기록이 없습니다.' });
    }
  }
  return `<h2>${year}년 월별 ${m.name}</h2><section class="card">${seg('yearMetric', METRICS, key, '월별 그래프 항목')}${hasOld && key !== 'hourly' ? `<div class="legend"><span><i style="background:${m.color}"></i>${year}년</span><span><i style="background:var(--ghost)"></i>${year - 1}년</span></div>` : ''}
    ${Charts.chart('year', yearly, { kind: key === 'hourly' ? 'line' : 'bar', join: true, axis: m.axis, unit: m.unit, color: m.color, title: `${year}년 월별 ${m.name}` })}</section>
  <h2>${wholeYear ? year + '년' : monthLabel(anchor)} 누적 수익${goal ? '과 목표' : ''}</h2><section class="card">${points.some(p => p.est) ? '<div class="legend"><span><i style="background:var(--money)"></i>실제 누적</span><span><i class="dash"></i>현재 추세 예상(추정)</span></div>' : ''}
    ${Charts.chart('cum', points, { kind: 'line', axis: shortWon, color: 'var(--money)', goal, title: '누적 수익' })}</section>`;
}
function profitView(list) {
  const byType = ui.groupBy === 'type', { total, rows } = L.profitability(list, byType ? e => e.type : e => e.name || '', ui.rank);
  const label = r => byType ? typeName(r.key) : r.key || '업무명 없음', maxH = Math.max(1, ...rows.map(r => r.s.hourly || 0)), shown = rows.slice(0, 50);
  const head = `${seg('groupBy', [['type', '카테고리별'], ['name', '업무명별']], ui.groupBy, '분석 단위')}<div class="gap">${seg('rank', [['revenue', '수익순'], ['minutes', '시간순'], ['hourly', '시급순']], ui.rank, '정렬')}</div>`;
  if (!rows.length) return head + '<div class="card"><div class="mute empty">이 기간에는 기록이 없습니다.</div></div>';
  const low = rows.filter(r => r.level === 'low' && r.timeShare >= .15).sort((a, b) => b.timeShare - a.timeShare)[0], high = rows.filter(r => r.level === 'high').sort((a, b) => b.index - a.index)[0];
  const share = (name, cls, v) => `<span class="mute">${name}</span><div class="bar"><i class="${cls}" style="width:${v * 100}%"></i></div><b>${pctText(v)}</b>`;
  const insight = [high && `<b>${esc(label(high))}</b>: 시급 ${won(high.s.hourly)}으로 전체 평균의 ${high.index.toFixed(1)}배입니다.`, low && `<b>${esc(label(low))}</b>: 업무 시간의 ${pctText(low.timeShare)}를 썼지만 수익은 ${pctText(low.revShare)}입니다.`].filter(Boolean);
  return `${head}${insight.length ? `<section class="card">${insight.map(x => `<div>${x}</div>`).join('')}</section>` : ''}
  <h2>수익과 시간 비중</h2><section class="card">${shown.map(r => `<div class="prow"><div class="row between"><span class="row grow">${byType ? `<span class="dot" style="background:${typeOf(r.key).color}"></span>` : ''}<b class="line">${esc(label(r))}</b>${r.level === 'high' ? '<span class="tag good">시급 높음</span>' : r.level === 'low' ? '<span class="tag bad">시급 낮음</span>' : ''}</span><b>${won(r.s.revenue)}</b></div>
    <div class="mute">${dur(r.s.minutes)} · 시급 ${won(r.s.hourly)} · ${r.s.count}건${r.s.fees ? ` · 순수익 ${won(r.s.net)}` : ''}</div><div class="share">${share('수익', 'money', r.revShare)}${share('시간', 'time', r.timeShare)}</div></div>`).join('')}${rows.length > 50 ? '<div class="mute">상위 50개까지 표시합니다.</div>' : ''}</section>
  <h2>평균 시급 비교</h2><section class="card"><div class="mute">세로선은 전체 평균 ${won(total.hourly)}입니다. 평균의 1.2배 이상이면 높음, 0.8배 이하면 낮음으로 표시합니다.</div>
    ${[...shown].filter(r => r.s.hourly !== null).sort((a, b) => b.s.hourly - a.s.hourly).slice(0, 15).map(r => `<div class="hrow"><div class="row between"><span class="line">${esc(label(r))}</span><b>${won(r.s.hourly)}</b></div><div class="bar"><i class="money" style="width:${r.s.hourly / maxH * 100}%"></i><u style="left:${(total.hourly || 0) / maxH * 100}%"></u></div></div>`).join('')}</section>`;
}

/* ---------- 설정 ---------- */
function settingsView() {
  const s = settings, tests = entries.filter(e => e.test).length, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone, d = today();
  const num = (id, label, ph = '설정 안 함') => `<div class="setrow"><label for="${id}">${label}</label><input id="${id}" inputmode="numeric" data-num data-comma value="${s[id] ? withCommas(s[id]) : ''}" placeholder="${ph}"></div>`;
  const check = (id, label) => `<label class="setrow"><span>${label}</span><input type="checkbox" id="${id}" data-check ${s[id] ? 'checked' : ''}></label>`;
  const last = s.lastBackupAt ? `${fullDate(L.dateOf(s.lastBackupAt))} ${L.timeOf(s.lastBackupAt)}` : s.lastBackup ? fullDate(s.lastBackup) : '없음';
  return `<h1>설정</h1>
  ${standalone ? '' : '<div class="note">아이폰에서는 Safari의 공유 메뉴에서 ‘홈 화면에 추가’한 뒤, 홈 화면 아이콘으로 열어 기록하세요. Safari와 홈 화면 앱은 데이터를 따로 저장합니다.</div>'}
  <h2>백업과 복원</h2><section class="card stack"><dl class="kv"><dt>마지막 백업</dt><dd>${last}</dd><dt>저장된 기록</dt><dd>${nf.format(entries.length)}건</dd></dl>
    <button class="primary" data-act="backup">전체 백업 (JSON)</button><button data-act="restore">백업 파일에서 복원</button><input type="file" id="restoreFile" accept=".json,application/json" hidden>
    <div class="mute">기록은 이 기기에만 저장되고 다른 기기와 자동으로 동기화되지 않습니다. 앱 아이콘이나 웹사이트 데이터를 지우면 함께 사라지므로 정기적으로 백업해 주세요.</div></section>
  <h2>내보내기</h2><section class="card stack"><div class="cols"><div class="field"><label for="exFrom">시작일</label><input type="date" id="exFrom" value="${entries.reduce((m, e) => e.date < m ? e.date : m, d)}"></div><div class="field"><label for="exTo">종료일</label><input type="date" id="exTo" value="${entries.reduce((m, e) => e.date > m ? e.date : m, d)}"></div></div>
    <div class="cols"><button data-act="exportCsv">CSV (엑셀)</button><button data-act="exportJson">JSON</button></div></section>
  <h2>목표</h2><section class="card">${num('goalDay', '일간 수익 (원)')}${num('goalWeek', '주간 수익 (원)')}${num('goalRevenue', '월간 수익 (원)')}${num('goalHours', '월간 업무 시간 (시간)')}${num('goalHourly', '평균 시급 (원)')}</section>
  <h2>카테고리</h2><section class="card list">${types.map(t => `<button class="entry" data-type="${esc(t.id)}"><span class="dot" style="background:${t.color}"></span><span class="grow">${esc(t.name)}</span><span class="mute">수정</span></button>`).join('')}<button class="entry accent" data-act="addType">카테고리 추가</button></section>
  <h2>화면과 환율</h2><section class="card">${num('defaultRate', '새 기록의 기본 환율 (원)', '예: 1,400')}
    <div class="setrow"><label for="theme">화면 모드</label><select id="theme" class="auto">${options([['auto', '시스템 설정'], ['light', '라이트'], ['dark', '다크']], s.theme)}</select></div>
    ${check('showGoals', '홈에 목표 표시')}${check('showForecast', '월말 예상 수익 표시')}</section>
  <h2>데이터 삭제</h2><section class="card stack">${tests ? `<button data-act="delTest">테스트 데이터 ${tests}건만 삭제</button>` : ''}<button class="danger" data-act="wipe">모든 데이터 삭제</button></section>
  <h2>앱 정보</h2><section class="card list"><button class="entry" data-act="changelog"><span class="grow">업데이트 내역</span><span class="mute">버전 ${esc(CHANGELOG[0].version)}</span></button></section>`;
}
function openType(t) {
  const used = t ? entries.filter(e => e.type === t.id).length : 0, others = types.filter(x => x !== t);
  openSheet(t ? '카테고리 수정' : '카테고리 추가', `<form id="tf" class="stack" novalidate><div class="row"><input type="color" id="tColor" value="${t ? t.color : '#7c3aed'}" aria-label="색상"><input id="tName" class="grow" maxlength="30" value="${esc(t ? t.name : '')}" placeholder="카테고리 이름" aria-label="카테고리 이름" autocomplete="off"></div>
    ${used && others.length ? `<div class="field"><label for="moveTo">삭제하면 기록 ${used}건을 옮길 카테고리</label><select id="moveTo">${options(others.map(x => [x.id, x.name]))}</select></div>` : ''}
    <div class="sheet-foot">${t && others.length ? '<button type="button" class="danger" id="tDel">삭제</button>' : ''}<button class="primary">저장</button></div></form>`);
  $('#tf').onsubmit = ev => { ev.preventDefault(); guard(async () => {
    const name = $('#tName').value.trim(), color = $('#tColor').value;
    if (!name) return toast('이름을 입력해 주세요.');
    if (others.some(x => x.name === name)) return toast('같은 이름의 카테고리가 있습니다.');
    await saveTypes(t ? types.map(x => x === t ? { ...t, name, color } : x) : [...types, { id: newId(), name, color }]); sheet().close(); render();
  }); };
  if ($('#tDel')) $('#tDel').onclick = () => guard(async () => {
    if (timer && timer.typeId === t.id) return toast('타이머에서 사용 중인 카테고리는 삭제할 수 없습니다.');
    const to = $('#moveTo') && $('#moveTo').value;
    if (!confirm(`‘${t.name}’ 카테고리를 삭제할까요?${used ? ` 기록 ${used}건은 ‘${typeName(to)}’(으)로 옮깁니다.` : ''}`)) return;
    const moved = entries.filter(e => e.type === t.id).map(e => ({ ...e, type: to, updatedAt: Date.now() }));
    await write((es, kv) => { moved.forEach(e => es.put(e)); kv.put(others, 'types'); });   // 기록 이동과 삭제를 한 번에
    replaceLocal(moved); types = others; if (ui.filter.type === t.id) ui.filter.type = ''; if (ui.statType === t.id) ui.statType = '';
    sheet().close(); render();
  });
}

/* ---------- 내보내기 / 복원 / 삭제 ---------- */
async function saveFile(name, text, mime) {
  const file = new File([text], name, { type: mime });
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {   // 아이폰: 공유 시트의 '파일에 저장'
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000); return true;
}
function backupJSON(list, partial) {
  const { lastBackup, lastBackupAt, backupSnooze, seenVersion, ...keep } = settings;
  return JSON.stringify({ app: 'worklog', version: L.BACKUP_VERSION, exportedAt: new Date().toISOString(), ...(partial ? { partial: true } : {}), types, settings: keep, entries: list }, null, 1);
}
async function backup() {
  if (!await saveFile(`업무일지_백업_${today()}_${L.timeOf().replace(':', '')}.json`, backupJSON(entries), 'application/json')) return;
  await saveSettings({ lastBackup: today(), lastBackupAt: Date.now() }); render();
}
async function exportRange(kind) {
  const a = $('#exFrom').value, b = $('#exTo').value;
  if (!a || !b || a > b) return toast('기간을 확인해 주세요.');
  const list = L.inRange(entries, a, b); if (!list.length) return toast('이 기간에는 기록이 없습니다.');
  if (kind === 'csv') await saveFile(`업무일지_${a}_${b}.csv`, L.csv(list, typeName), 'text/csv'); else await saveFile(`업무일지_${a}_${b}.json`, backupJSON(list, true), 'application/json');
}
async function openRestore(file) {
  let data; try { data = L.parseBackup(await file.text()); } catch (e) { return alert(e.message || '파일을 읽지 못했습니다.'); }
  const p = L.planMerge(entries, types, data);
  openSheet('백업 복원', `<div class="stack"><dl class="kv card"><dt>백업 파일의 기록</dt><dd>${nf.format(data.entries.length)}건</dd>${data.exportedAt && !isNaN(Date.parse(data.exportedAt)) ? `<dt>만든 날짜</dt><dd>${fullDate(L.dateOf(Date.parse(data.exportedAt)))}</dd>` : ''}<dt>현재 앱의 기록</dt><dd>${nf.format(entries.length)}건</dd></dl>
    <section class="card stack"><b>현재 기록에 합치기</b><div class="mute">새 기록 ${p.add.length}건을 추가하고, 백업 쪽이 더 최근인 ${p.update.length}건을 갱신합니다. 이미 같거나 더 최신인 ${p.kept}건은 그대로 둡니다. 목표와 설정은 바뀌지 않습니다.</div>
    ${p.dup.length ? `<label class="row"><input type="checkbox" id="skipDup" checked> 내용이 똑같은 기록 ${p.dup.length}건은 건너뛰기</label>` : ''}<button class="primary" id="merge">합치기</button></section>
    ${data.partial ? '<div class="mute">일부 기간만 담긴 파일이라 전체 교체는 할 수 없습니다.</div>' : `<section class="card stack"><b>백업 내용으로 교체</b><div class="mute">현재 기록 ${nf.format(entries.length)}건을 모두 지우고 백업 시점으로 되돌립니다.</div><button class="danger" id="replace">교체하기</button></section>`}</div>`);
  const finish = async msg => { await load(); sheet().close(); applyTheme(); render(); toast(msg); };
  $('#merge').onclick = () => guard(async () => {
    const dup = $('#skipDup') && !$('#skipDup').checked ? p.dup : [], list = [...p.add, ...p.update, ...dup];
    await write((es, kv) => { list.forEach(e => es.put(e)); kv.put(p.types, 'types'); }); await finish(`기록 ${list.length}건을 복원했습니다.`);
  });
  if ($('#replace')) $('#replace').onclick = () => guard(async () => {
    if (!data.types.length) return toast('백업에 카테고리가 없습니다.');
    if (!confirm(`현재 기록 ${entries.length}건을 지우고 백업의 ${data.entries.length}건으로 바꿉니다. 계속할까요?`)) return;
    await write((es, kv) => { es.clear(); data.entries.forEach(e => es.put(e)); kv.put(data.types, 'types'); kv.put({ ...settings, ...data.settings, lastType: data.types[0].id }, 'settings'); });   // 실패하면 전부 취소
    Store.drafts.set('edit', null); await finish('백업 내용으로 교체했습니다.');
  });
}
function openWipe() {
  openSheet('모든 데이터 삭제', `<form id="wf" class="stack" novalidate><div class="note">기록 ${nf.format(entries.length)}건과 카테고리, 목표, 진행 중인 타이머가 모두 삭제되며 되돌릴 수 없습니다. 먼저 백업해 주세요.</div>
    <button type="button" data-act="backup">전체 백업 (JSON)</button><div class="field"><label for="wipeWord">삭제하려면 ‘삭제’를 입력하세요</label><input id="wipeWord" autocomplete="off"></div>
    <div class="sheet-foot"><button class="danger grow" disabled id="wipeGo">모두 삭제</button></div></form>`);
  $('#wipeWord').oninput = ev => { $('#wipeGo').disabled = ev.target.value.trim() !== '삭제'; };
  $('#wf').onsubmit = ev => { ev.preventDefault(); if ($('#wipeGo').disabled) return; guard(async () => {
    await write((es, kv) => { es.clear(); kv.clear(); kv.put({ ...DEFAULT_SETTINGS, seenVersion: settings.seenVersion }, 'settings'); }); Store.drafts.set('new', null); Store.drafts.set('edit', null);
    await load(); sheet().close(); applyTheme(); render(); toast('모두 삭제했습니다.');
  }); };
}

/* ---------- 업데이트 내역 ---------- */
const logHtml = list => list.map(c => `<section class="card"><div class="row between"><b>버전 ${esc(c.version)}</b><span class="mute">${c.date.replace(/-/g, '. ')}</span></div><div class="logtitle">${esc(c.title)}</div><dl class="log">${c.items.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>`).join('');
function openChangelog(list = CHANGELOG, onClose) {
  openSheet('업데이트 내역', `<div class="stack">${logHtml(list)}</div><div class="sheet-foot"><button class="primary" data-act="closeSheet">확인</button></div>`, onClose);
}
/* 들어올 때 아직 안 본 내역만 한 번 보여 준다. 처음 쓰는 사용자에게는 보여 주지 않는다. */
function showNews(firstUse) {
  const latest = CHANGELOG[0].version; if (settings.seenVersion === latest) return;
  const seen = () => saveSettings({ seenVersion: latest }).catch(() => {});
  if (firstUse) return seen();
  const at = CHANGELOG.findIndex(c => c.version === settings.seenVersion);
  openChangelog(at < 0 ? CHANGELOG.slice(0, 5) : CHANGELOG.slice(0, at), () => { newsOpen = false; seen(); }); newsOpen = true;
}

/* ---------- 화면 전환 / 이벤트 ---------- */
const VIEWS = { home, records, calendar, stats, settings: settingsView };
function drawFab() {
  const fab = $('#fab'), other = ui.tab === 'calendar' && ui.calDay !== today();
  fab.hidden = ui.tab === 'settings' || ui.tab === 'stats'; fab.classList.toggle('pill', other);
  fab.textContent = other ? `＋ ${+ui.calDay.slice(5, 7)}/${+ui.calDay.slice(8)}` : '＋'; fab.setAttribute('aria-label', other ? `${dateLabel(ui.calDay)} 업무 기록 추가` : '업무 기록 추가');
}
function render() {
  $('#view').innerHTML = VIEWS[ui.tab]();
  $$('#nav button').forEach(b => { if (b.dataset.tab === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (ui.tab === 'records') drawRecords(); if (ui.tab === 'calendar') drawDay();
  drawFab(); tick();
}
function go(tab) { ui.tab = tab; try { sessionStorage.setItem('tab', tab); } catch (e) {} render(); scrollTo(0, 0); }
const setUi = key => v => { ui[key] = v; render(); };
const ACTIONS = {
  add: () => openEntry(null, ui.tab === 'calendar' ? { date: ui.calDay } : {}), dropDraft: () => { if (confirm('작성 중인 내용을 지울까요?')) { Store.drafts.set('new', null); render(); } },
  start: startTimer, pause: togglePause, stop: stopTimer, editTimer: () => openTimerSheet(), discard: discardTimer,
  closeSheet: () => sheet().close(), reload: () => location.reload(),
  filter: openFilter, clearFilter: () => { ui.filter = { ...NO_FILTER }; ui.limit = 100; if (sheet().open) sheet().close(); render(); }, more: () => { ui.limit += 100; drawRecords(); },
  settleAll: async () => { const list = filtered.map(e => ({ ...e, confirmed: true, updatedAt: Date.now() })); if (!confirm(`${list.length}건을 정산 완료로 바꿀까요?`)) return; await write(es => list.forEach(e => es.put(e))); replaceLocal(list); render(); toast(`${list.length}건을 정산 완료로 바꿨습니다.`); },
  cal: v => { ui.calMonth = L.addMonths(ui.calMonth, +v); ui.calDay = today().startsWith(ui.calMonth.slice(0, 7)) ? today() : ui.calMonth; render(); },
  calToday: () => { ui.calDay = today(); ui.calMonth = L.monthStart(ui.calDay); render(); }, calMode: async v => { await saveSettings({ calMode: v }); render(); },
  stat: v => { shiftStat(+v); render(); }, unit: setUi('unit'), statTab: setUi('statTab'), metric: setUi('metric'), yearMetric: setUi('yearMetric'), groupBy: setUi('groupBy'), rank: setUi('rank'),
  addType: () => openType(), changelog: () => openChangelog(), backup, snooze: async () => { await saveSettings({ backupSnooze: L.addDays(today(), 7) }); render(); }, restore: () => $('#restoreFile').click(),
  exportCsv: () => exportRange('csv'), exportJson: () => exportRange('json'), wipe: openWipe,
  delTest: async () => { const ids = entries.filter(e => e.test).map(e => e.id); if (!confirm(`테스트 기록 ${ids.length}건을 삭제할까요? 직접 입력한 기록은 그대로입니다.`)) return; await write(es => ids.forEach(id => es.delete(id))); entries = entries.filter(e => !e.test); render(); toast('테스트 데이터를 삭제했습니다.'); }
};
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-tab],[data-act],[data-edit],[data-day],[data-type],[data-goday]'); if (!t) return;
  const d = t.dataset;
  if (d.tab) go(d.tab);
  else if (d.act) guard(() => ACTIONS[d.act](d.v));
  else if (d.edit) { const e = entries.find(x => x.id === d.edit); if (e) openEntry(e); }
  else if (d.day) { ui.calDay = d.day; drawDay(); }
  else if (d.type) openType(types.find(x => x.id === d.type));
  else if (d.goday) { ui.calDay = d.goday; ui.calMonth = L.monthStart(d.goday); go('calendar'); }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { ui.filter.q = t.value; ui.limit = 100; clearTimeout(t.timer); t.timer = setTimeout(drawRecords, 120); }
  else if (t.hasAttribute('data-comma')) t.value = withCommas(t.value);
});
document.addEventListener('change', ev => {
  const t = ev.target, id = t.id;
  if (id === 'sort') { ui.sort = t.value; ui.limit = 100; return drawRecords(); }
  if (id === 'statType') { ui.statType = t.value; return render(); }
  if (id === 'from' || id === 'to') { if (!L.isDate(t.value)) return; ui[id] = t.value; if (ui.from > ui.to) ui[id === 'from' ? 'to' : 'from'] = t.value; return render(); }
  if (id === 'restoreFile') { const f = t.files[0]; t.value = ''; if (f) guard(() => openRestore(f)); return; }
  if (id === 'heatBy') return attempt(async () => { await saveSettings({ heatBy: t.value }); render(); });
  if (id === 'theme') return attempt(async () => { await saveSettings({ theme: t.value }); applyTheme(); });
  if (t.hasAttribute('data-check')) return attempt(async () => { await saveSettings({ [id]: t.checked }); });
  if (t.hasAttribute('data-num')) return attempt(async () => {
    const v = L.parseNum(t.value);
    if (v !== null && !(v > 0)) { t.value = settings[id] ? withCommas(settings[id]) : ''; return toast('0보다 큰 숫자를 입력해 주세요.'); }
    await saveSettings({ [id]: v }); toast('저장했습니다.');
  });
});
sheet().addEventListener('close', () => { document.body.append($('#toast')); const fn = onSheetClose; onSheetClose = null; sheet().innerHTML = ''; if (fn) fn(); if (stale) refresh(); if (updateReady) $('#updatebar').hidden = false; });
sheet().addEventListener('click', ev => { if (ev.target === sheet()) sheet().close(); });

function applyTheme() {
  const dark = settings.theme === 'dark' || settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; $('meta[name=theme-color]').content = dark ? '#000000' : '#f2f2f7';
  try { localStorage.setItem('worklog-theme', settings.theme); } catch (e) {}   // 다음 실행 때 깜빡임 방지
}
/* 날짜가 바뀌면 보고 있던 기준일을 오늘로 옮긴다 */
let lastDay = today(), stale = false, updateReady = false, newsOpen = false;
function onNewDay() { lastDay = today(); ui.anchor = ui.calDay = lastDay; ui.calMonth = L.monthStart(lastDay); }
/* 다른 창에서 데이터가 바뀐 경우 다시 읽는다 */
async function refresh() { if (sheet().open) { stale = true; return; } stale = false; await load(); render(); }

/* 새 버전: 입력 중이 아니고 방금 연 화면이면 바로 새로고침, 아니면 안내 막대를 띄운다. 기록·타이머·작성 내용은 모두 저장되어 있다. */
function onUpdate() { if (updateReady) return; updateReady = true; if ((!sheet().open || newsOpen) && (document.hidden || performance.now() < 4000)) location.reload(); else if (!sheet().open) $('#updatebar').hidden = false; }
function setupWorker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) onUpdate(); });
  navigator.serviceWorker.addEventListener('message', ev => { if (ev.data === 'updated') onUpdate(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const check = () => { reg.update().catch(() => {}); if (navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage('check'); };
    if (had) check(); let last = Date.now();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 600000) { last = Date.now(); check(); } });
  }).catch(() => {});
}

(async function init() {
  try { settings.theme = localStorage.getItem('worklog-theme') || 'auto'; } catch (e) {} applyTheme();
  let firstUse = false;
  try { firstUse = await load(); }
  catch (e) { $('#view').innerHTML = '<div class="card">저장소를 열 수 없습니다. 개인정보 보호 브라우징을 끄거나 앱을 완전히 종료한 뒤 다시 열어 주세요. 기존 기록을 지우지는 않았습니다.</div>'; return; }
  onNewDay(); ui.from = L.addDays(lastDay, -29); ui.to = lastDay;
  try { const t = sessionStorage.getItem('tab'); if (VIEWS[t]) ui.tab = t; } catch (e) {}
  applyTheme(); render(); showNews(firstUse);
  setInterval(() => { if (!document.hidden) tick(); }, 500);   // 화면 갱신용. 경과 시간은 항상 저장된 시각으로 계산한다
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (window.visualViewport) { visualViewport.addEventListener('resize', fitKeyboard); visualViewport.addEventListener('scroll', () => { const vv = visualViewport; if (vv.scale <= 1.05) document.documentElement.style.setProperty('--kb', Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px'); }); }
  Store.onRemoteChange(() => refresh().catch(() => {}));
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setupWorker();
})();
