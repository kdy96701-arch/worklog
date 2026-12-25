'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULT_TYPES = [
  { id: 'label', name: '데이터 라벨링', color: '#0d9488' },
  { id: 'shop', name: '온라인 쇼핑몰', color: '#2563eb' },
  { id: 'etc', name: '기타 업무', color: '#d97706' }];
const DEFAULT_SETTINGS = { goalRevenue: null, goalHours: null, goalHourly: null, defaultRate: null, showGoals: true, theme: 'auto', lastType: 'label', lastBackup: null };

let entries = [], types = [], settings = { ...DEFAULT_SETTINGS }, timer = null;
const today = () => L.kstDate();
const ui = { tab: 'home', recMonth: null, recType: '', recStatus: '', calMonth: null, calDay: null, unit: 'week', anchor: null, from: null, to: null, statType: '' };

/* ---------- 저장소 (IndexedDB) ---------- */
let db;
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open('worklog', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const txDone = t => new Promise((res, rej) => { t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); });
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function write(store, fn) {
  try { const t = db.transaction(store, 'readwrite'); fn(t.objectStore(store)); await txDone(t); }
  catch (e) { toast('저장하지 못했습니다. 저장 공간을 확인해 주세요.'); throw e; }
}
const putEntries = list => write('entries', s => list.forEach(e => s.put(e)));
const putKV = (k, v) => write('kv', s => s.put(v, k));
const saveSettings = () => putKV('settings', settings);
async function load() {
  const t = db.transaction(['entries', 'kv']);
  const kv = t.objectStore('kv');
  const [e, ty, se, ti] = await Promise.all([reqP(t.objectStore('entries').getAll()), reqP(kv.get('types')), reqP(kv.get('settings')), reqP(kv.get('timer'))]);
  entries = e; types = ty && ty.length ? ty : DEFAULT_TYPES.map(x => ({ ...x }));
  settings = { ...DEFAULT_SETTINGS, ...(se || {}) }; timer = ti || null;
}

/* ---------- 표시 형식 ---------- */
const won = v => v === null ? '—' : '₩' + Math.round(v).toLocaleString('ko-KR');
const dur = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`; };
const rateText = v => v === null ? '—' : won(v);
const shortWon = v => v >= 1e8 ? +(v / 1e8).toFixed(1) + '억' : v >= 1e4 ? +(v / 1e4).toFixed(v >= 1e6 ? 0 : 1) + '만' : String(Math.round(v));
const dateLabel = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일(${L.dow(d)})`;
const typeOf = id => types.find(t => t.id === id) || { id, name: '삭제된 유형', color: '#94a3b8' };
const typeOptions = (sel, all) => (all ? `<option value="">${all}</option>` : '') + types.map(t => `<option value="${esc(t.id)}"${t.id === sel ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const byNewest = (a, b) => (b.date + b.start).localeCompare(a.date + a.start) || b.updatedAt - a.updatedAt;

let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; ($('#sheet').open ? $('#sheet') : document.body).append(t); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3000); }

function entryRow(e, showDate) {
  const t = typeOf(e.type), v = L.krw(e);
  const time = e.start && e.end ? `${e.start}–${e.end}` : '직접 입력';
  return `<button class="entry" data-edit="${esc(e.id)}"><span class="dot" style="background:${t.color}"></span>
    <span class="grow"><div class="ellipsis"><b>${esc(t.name)}</b>${e.test ? '<span class="badge">테스트</span>' : ''}</div>
    <div class="mute ellipsis">${showDate ? dateLabel(e.date) + ' ' : ''}${time} · ${dur(e.minutes)}${e.memo ? ' · ' + esc(e.memo) : ''}</div></span>
    <span class="amt">${v === null ? '<span class="mute">수익 미입력</span>' : won(v)}${v !== null && !e.confirmed ? '<br><span class="badge">미확정</span>' : ''}${e.currency === 'USD' && e.amount !== null ? `<div class="mute">$${e.amount.toLocaleString('en-US')}</div>` : ''}</span></button>`;
}
const listCard = (list, showDate, empty) => `<div class="card">${list.length ? list.map(e => entryRow(e, showDate)).join('') : `<div class="mute">${empty}</div>`}</div>`;
const sumNote = s => [s.pending ? `미확정 ${won(s.pending)} 포함` : '', s.missing ? `수익 미입력 ${s.missing}건` : ''].filter(Boolean).join(' · ');

/* ---------- 홈 ---------- */
function home() {
  const d = today();
  const day = L.sum(L.inRange(entries, d, d));
  const week = L.sum(L.inRange(entries, L.weekStart(d), L.addDays(L.weekStart(d), 6)));
  const month = L.sum(L.inRange(entries, L.monthStart(d), L.monthEnd(d)));
  const testCount = entries.filter(e => e.test).length;
  const period = (title, s) => `<div class="card"><div class="mute">${title}</div><div class="mid">${dur(s.minutes)}</div><div class="mid">${won(s.revenue)}</div></div>`;
  return `<h1>${dateLabel(d)}</h1>
  ${testCount ? `<div class="card warn">테스트 데이터 ${testCount}건이 통계에 포함되어 있습니다. 설정에서 지울 수 있습니다.</div>` : ''}
  <div class="card"><div class="mute">오늘 총수익</div><div class="big">${won(day.revenue)}</div>
    <div class="cols" style="margin-top:8px"><div><div class="mute">업무 시간</div><div class="mid">${dur(day.minutes)}</div></div>
    <div><div class="mute">시간당 평균</div><div class="mid">${rateText(day.hourly)}</div></div></div>
    <div class="warn">${sumNote(day)}</div></div>
  ${timerCard()}
  <div class="cols">${period('이번 주', week)}${period('이번 달', month)}</div>
  <div class="card cols"><div><div class="mute">이번 달 시간당 평균</div><div class="mid">${rateText(month.hourly)}</div></div>
    <div><div class="mute">이번 달 업무 일수</div><div class="mid">${month.days}일</div></div>
    ${sumNote(month) ? `<div class="warn" style="grid-column:1/-1">${sumNote(month)}</div>` : ''}</div>
  ${goalsCard(month)}
  <h2>최근 업무 기록</h2>${listCard([...entries].sort(byNewest).slice(0, 5), true, '아직 기록이 없습니다. 업무를 시작하거나 오른쪽 아래 ＋ 버튼으로 추가하세요.')}`;
}
function goalsCard(m) {
  if (!settings.showGoals) return '';
  const bar = (name, cur, goal, fmt, rest) => {
    const p = cur === null ? 0 : cur / goal * 100;
    return `<div style="margin-bottom:12px"><div class="row between"><span>${name}</span><b>${Math.floor(p)}%</b></div>
    <div class="progress"><i style="width:${Math.min(100, p)}%"></i></div><div class="mute">${cur === null ? '—' : fmt(cur)} / ${fmt(goal)} · ${rest}</div></div>`;
  };
  let h = '';
  if (settings.goalRevenue) h += bar('월 수익', m.revenue, settings.goalRevenue, won, m.revenue >= settings.goalRevenue ? '목표 달성' : `남은 금액 ${won(settings.goalRevenue - m.revenue)}`);
  if (settings.goalHours) { const g = settings.goalHours * 60; h += bar('월 업무 시간', m.minutes, g, x => dur(Math.round(x)), m.minutes >= g ? '목표 달성' : `남은 시간 ${dur(Math.round(g - m.minutes))}`); }
  if (settings.goalHourly) h += bar('시간당 수익', m.hourly, settings.goalHourly, won, m.hourly === null ? '기록이 필요합니다' : m.hourly >= settings.goalHourly ? '목표 달성' : `${won(settings.goalHourly - m.hourly)} 부족`);
  return h ? `<h2>이번 달 목표</h2><div class="card">${h}</div>` : '';
}

/* ---------- 타이머: 저장된 시작 시각으로 경과 시간을 계산 ---------- */
const elapsed = (now = Date.now()) => timer ? Math.max(0, (timer.pausedAt || now) - timer.startedAt - timer.pausedMs) : 0;
const clock = ms => { const s = Math.floor(ms / 1000); return `${L.pad(Math.floor(s / 3600))}:${L.pad(Math.floor(s / 60) % 60)}:${L.pad(s % 60)}`; };
function timerCard() {
  if (!timer) return `<div class="card stack"><div class="row"><select id="tType" class="grow" aria-label="업무 유형">${typeOptions(settings.lastType)}</select></div>
    <button class="primary" data-act="start" style="min-height:54px">업무 시작</button><button data-act="manual">타이머 없이 직접 입력</button></div>`;
  const t = typeOf(timer.typeId);
  return `<div class="card"><div class="row" style="justify-content:center"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}<span class="mute">${timer.pausedAt ? '일시정지 중' : '업무 중'}</span></div>
    <div class="timer" data-clock>${clock(elapsed())}</div>
    <div class="mute" style="text-align:center;margin-bottom:10px">${dateLabel(L.kstDate(timer.startedAt))} ${L.kstTime(timer.startedAt)} 시작</div>
    <div class="cols"><button data-act="pause">${timer.pausedAt ? '재개' : '일시정지'}</button><button class="primary" data-act="stop">업무 종료</button></div>
    <button class="danger" data-act="discard" style="width:100%;margin-top:8px;border:0;background:none">기록하지 않고 취소</button></div>`;
}
async function startTimer() {
  if (timer) return;
  const typeId = $('#tType').value; settings.lastType = typeId;
  timer = { typeId, startedAt: Date.now(), pausedAt: null, pausedMs: 0 };
  await Promise.all([putKV('timer', timer), saveSettings()]); render();
}
async function togglePause() {
  if (timer.pausedAt) { timer.pausedMs += Date.now() - timer.pausedAt; timer.pausedAt = null; }
  else timer.pausedAt = Date.now();
  await putKV('timer', timer); render();
}
async function clearTimer() { timer = null; await write('kv', s => s.delete('timer')); }
async function stopTimer() {
  if (!timer) return;
  const end = timer.pausedAt || Date.now(), minutes = Math.round(elapsed(end) / 60000);
  if (minutes < 1) { if (confirm('1분 미만입니다. 기록하지 않고 종료할까요?')) { await clearTimer(); render(); } return; }
  const long = end - timer.startedAt >= L.DAY;
  const start = L.kstTime(timer.startedAt), endT = L.kstTime(end);
  const e = { id: newId(), date: L.kstDate(timer.startedAt), type: timer.typeId, start: long ? '' : start, end: long ? '' : endT,
    breakMin: long ? 0 : Math.max(0, L.span(start, endT) - minutes), minutes, manual: long, amount: null, currency: 'KRW', rate: null, confirmed: false, memo: '', test: false, updatedAt: Date.now() };
  const t = db.transaction(['entries', 'kv'], 'readwrite');   // 기록 생성과 타이머 종료를 한 번에
  t.objectStore('entries').put(e); t.objectStore('kv').delete('timer'); await txDone(t);
  entries.push(e); timer = null; render(); openEntry(e); toast('업무 기록을 저장했습니다. 수익을 입력해 주세요.');
}

/* ---------- 기록 입력 시트 ---------- */
const sheet = () => $('#sheet');
function openSheet(title, body) {
  const s = sheet();
  s.innerHTML = `<div class="sheet-head"><h2>${title}</h2><button data-close>닫기</button></div><div class="sheet-body">${body}</div>`;
  if (!s.open) s.showModal(); s.scrollTop = 0; $('[data-close]', s).blur();
  $('[data-close]', s).onclick = () => s.close();
}
function openEntry(entry, date) {
  const isNew = !entry;
  const e = entry || { date: date || today(), type: types.some(t => t.id === settings.lastType) ? settings.lastType : types[0].id, start: '', end: '', breakMin: 0, minutes: 0, manual: false, amount: null, currency: 'KRW', rate: settings.defaultRate, confirmed: false, memo: '' };
  let manual = e.manual, currency = e.currency;
  openSheet(isNew ? '업무 기록 추가' : '업무 기록 수정', `<form id="f" class="stack" novalidate>
    <div class="field"><label for="fDate">날짜 <b id="fDow"></b></label><input type="date" id="fDate" value="${e.date}"></div>
    <div class="field"><label for="fType">업무 유형</label><select id="fType">${typeOptions(e.type)}${types.some(t => t.id === e.type) ? '' : `<option value="${esc(e.type)}" selected>삭제된 유형</option>`}</select></div>
    <div class="seg" id="mode"><button type="button" data-m="0">시작·종료 시각</button><button type="button" data-m="1">업무 시간 직접 입력</button></div>
    <div id="byTime" class="stack"><div class="cols"><div class="field"><label for="fStart">시작</label><input type="time" id="fStart" value="${e.start}"></div>
      <div class="field"><label for="fEnd">종료</label><input type="time" id="fEnd" value="${e.end}"></div></div>
      <div class="field"><label for="fBreak">휴식 시간(분)</label><input id="fBreak" inputmode="numeric" value="${e.breakMin || ''}" placeholder="0"></div></div>
    <div id="byHand" class="cols"><div class="field"><label for="fH">시간</label><input id="fH" inputmode="numeric" value="${Math.floor(e.minutes / 60) || ''}" placeholder="0"></div>
      <div class="field"><label for="fM">분</label><input id="fM" inputmode="numeric" value="${e.minutes % 60 || ''}" placeholder="0"></div></div>
    <div class="card row between" style="margin:0"><span>실제 업무 시간</span><span class="mid" id="fCalc"></span></div>
    <div class="field"><span>수익 (비워 두면 미입력)</span><div class="row"><input id="fAmount" inputmode="decimal" value="${e.amount === null ? '' : e.amount.toLocaleString('en-US')}" placeholder="0" aria-label="수익 금액">
      <div class="seg" id="cur" style="flex:none;width:130px"><button type="button" data-c="KRW">KRW</button><button type="button" data-c="USD">USD</button></div></div></div>
    <div class="field" id="rateBox"><label for="fRate">환율 (1달러당 원)</label><input id="fRate" inputmode="decimal" value="${e.rate || settings.defaultRate || ''}" placeholder="예: 1400"><span id="fConv"></span></div>
    <label class="row"><input type="checkbox" id="fConfirmed" ${e.confirmed ? 'checked' : ''}> 확정된 수익 (입금·정산 확인)</label>
    <div class="field"><label for="fMemo">메모</label><textarea id="fMemo" rows="2">${esc(e.memo)}</textarea></div>
    <div class="sheet-foot">${isNew ? '' : '<button type="button" class="danger" id="fDel">삭제</button>'}<button class="primary">저장</button></div></form>`);
  const num = id => { const raw = $(id).value.replace(/[,\s]/g, ''); if (raw === '') return null; return /^\d+(\.\d+)?$/.test(raw) ? +raw : NaN; };
  const minutes = () => manual ? Math.round((num('#fH') || 0) * 60 + (num('#fM') || 0)) : L.workMinutes($('#fStart').value, $('#fEnd').value, num('#fBreak') || 0);
  const update = () => {
    $('#byTime').hidden = manual; $('#byHand').hidden = !manual; $('#rateBox').hidden = currency !== 'USD';
    $$('#mode button').forEach(b => b.setAttribute('aria-pressed', !!+b.dataset.m === manual));
    $$('#cur button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === currency));
    const d = $('#fDate').value; $('#fDow').textContent = d ? `(${L.dow(d)}요일)` : '';
    const overnight = !manual && $('#fStart').value && $('#fEnd').value && $('#fEnd').value < $('#fStart').value;
    $('#fCalc').textContent = dur(minutes()) + (overnight ? ' (다음 날 종료)' : '');
    const a = num('#fAmount'), r = num('#fRate');
    $('#fConv').textContent = currency === 'USD' && a > 0 && r > 0 ? `원화 환산 ${won(a * r)}` : '';
  };
  $('#f').oninput = update;
  $$('#mode button').forEach(b => b.onclick = () => {
    const next = !!+b.dataset.m;
    if (next && !manual) { const m = minutes(); $('#fH').value = Math.floor(m / 60) || ''; $('#fM').value = m % 60 || ''; }
    manual = next; update();
  });
  $$('#cur button').forEach(b => b.onclick = () => { currency = b.dataset.c; update(); });
  $('#f').onsubmit = async ev => {
    ev.preventDefault();
    const d = $('#fDate').value, amount = num('#fAmount'), rate = num('#fRate'), m = minutes();
    const start = manual ? '' : $('#fStart').value, end = manual ? '' : $('#fEnd').value, brk = manual ? 0 : num('#fBreak') || 0;
    if (!L.isDate(d)) return toast('날짜를 입력해 주세요.');
    if ([amount, rate, num('#fBreak'), num('#fH'), num('#fM')].some(Number.isNaN)) return toast('숫자 칸에는 0 이상의 숫자만 입력해 주세요.');
    if (!manual && !!start !== !!end) return toast('시작 시각과 종료 시각을 모두 입력해 주세요.');
    if (start && brk >= L.span(start, end) && brk > 0) return toast('휴식 시간이 근무 구간보다 짧아야 합니다.');
    if (m > 1440) return toast('한 기록의 업무 시간은 24시간을 넘을 수 없습니다.');
    if (!m && amount === null) return toast('업무 시간이나 수익 중 하나는 입력해 주세요.');
    if (currency === 'USD' && amount !== null && !(rate > 0)) return toast('달러 수익은 환율을 입력해 주세요.');
    const rec = { id: entry ? entry.id : newId(), date: d, type: $('#fType').value, start, end, breakMin: brk, minutes: m, manual,
      amount, currency, rate: currency === 'USD' ? rate : null, confirmed: $('#fConfirmed').checked, memo: $('#fMemo').value.trim(), test: entry ? !!entry.test : false, updatedAt: Date.now() };
    await putEntries([rec]);
    const i = entries.findIndex(x => x.id === rec.id); if (i >= 0) entries[i] = rec; else entries.push(rec);
    settings.lastType = rec.type; if (currency === 'USD' && rate) settings.defaultRate = rate; await saveSettings();
    sheet().close(); if (ui.tab === 'calendar') { ui.calDay = d; ui.calMonth = L.monthStart(d); } render(); toast('저장했습니다.');
  };
  if (!isNew) $('#fDel').onclick = async () => {
    if (!confirm('이 기록을 삭제할까요?')) return;
    await write('entries', s => s.delete(entry.id)); entries = entries.filter(x => x.id !== entry.id); sheet().close(); render(); toast('삭제했습니다.');
  };
  update();
}

/* ---------- 기록 ---------- */
function records() {
  const m = ui.recMonth;
  let list = entries.filter(e => (!m || e.date.startsWith(m.slice(0, 7))) && (!ui.recType || e.type === ui.recType) && (!ui.recStatus ||
    (ui.recStatus === 'missing' ? L.krw(e) === null : L.krw(e) !== null && e.confirmed === (ui.recStatus === 'done')))).sort(byNewest);
  const s = L.sum(list), groups = new Map();
  for (const e of list) { if (!groups.has(e.date)) groups.set(e.date, []); groups.get(e.date).push(e); }
  return `<h1>기록</h1>
  <div class="row between"><button data-act="recPrev" aria-label="이전 달">‹</button><b>${m ? `${m.slice(0, 4)}년 ${+m.slice(5, 7)}월` : '전체 기간'}</b><button data-act="recNext" aria-label="다음 달">›</button><button data-act="recAll">${m ? '전체' : '월별'}</button></div>
  <div class="cols" style="margin:10px 0"><select id="recType" aria-label="업무 유형">${typeOptions(ui.recType, '모든 유형')}</select>
    <select id="recStatus" aria-label="수익 상태">${[['', '모든 상태'], ['done', '확정'], ['pending', '미확정'], ['missing', '수익 미입력']].map(([v, l]) => `<option value="${v}"${v === ui.recStatus ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="card"><div class="row between"><span>${s.count}건 · ${dur(s.minutes)}</span><b>${won(s.revenue)}</b></div><div class="warn">${sumNote(s)}</div>
  ${list.some(e => !e.confirmed && L.krw(e) !== null) ? '<button data-act="confirmAll" style="width:100%;margin-top:8px">보이는 미확정 수익 모두 확정 처리</button>' : ''}</div>
  ${[...groups].slice(0, 120).map(([d, g]) => `<h2>${d.slice(0, 4)}. ${dateLabel(d)} <span class="mute">${dur(L.sum(g).minutes)} · ${won(L.sum(g).revenue)}</span></h2>${listCard(g)}`).join('') || '<div class="card mute">조건에 맞는 기록이 없습니다.</div>'}
  ${groups.size > 120 ? '<div class="mute">최근 120일까지만 표시합니다. 월별 보기로 이전 기록을 확인하세요.</div>' : ''}`;
}

/* ---------- 캘린더 ---------- */
function calendar() {
  const m = ui.calMonth, end = L.monthEnd(m), month = L.inRange(entries, m, end), s = L.sum(month);
  const lead = '일월화수목금토'.indexOf(L.dow(m));
  let cells = '<span></span>'.repeat(lead);
  for (let d = m; d <= end; d = L.addDays(d, 1)) {
    const list = month.filter(e => e.date === d), x = L.sum(list);
    cells += `<button data-day="${d}" class="${list.length ? 'work' : ''} ${d === today() ? 'today' : ''}" aria-pressed="${d === ui.calDay}" aria-label="${dateLabel(d)} ${list.length ? dur(x.minutes) + ' ' + won(x.revenue) : '기록 없음'}">
      <b>${+d.slice(8)}</b>${list.length ? `<small>${Math.floor(x.minutes / 60)}:${L.pad(x.minutes % 60)}</small><small>${x.priced ? shortWon(x.revenue) : '—'}</small>` : ''}</button>`;
  }
  const sel = entries.filter(e => e.date === ui.calDay).sort(byNewest), ds = L.sum(sel);
  return `<h1>캘린더</h1>
  <div class="row between"><button data-act="calPrev" aria-label="이전 달">‹</button><b>${m.slice(0, 4)}년 ${+m.slice(5, 7)}월</b><button data-act="calNext" aria-label="다음 달">›</button><button data-act="calToday">오늘</button></div>
  <div class="mute" style="margin:8px 2px">${s.days}일 · ${dur(s.minutes)} · ${won(s.revenue)}</div>
  <div class="card" style="padding:8px 4px"><div class="cal">${[...'일월화수목금토'].map(d => `<span class="mute">${d}</span>`).join('')}${cells}</div></div>
  <div class="row between"><h2>${dateLabel(ui.calDay)}</h2><button data-act="calAdd">이 날짜에 추가</button></div>
  ${sel.length ? `<div class="mute" style="margin:0 2px 8px">${dur(ds.minutes)} · ${won(ds.revenue)} · 시간당 ${rateText(ds.hourly)}</div>` : ''}${listCard(sel, false, '이 날짜의 기록이 없습니다.')}`;
}

/* ---------- 통계 ---------- */
function statRange() {
  const a = ui.anchor;
  if (ui.unit === 'day') return { start: a, end: a, label: `${a.slice(0, 4)}. ${dateLabel(a)}` };
  if (ui.unit === 'week') { const s = L.weekStart(a), e = L.addDays(s, 6); return { start: s, end: e, label: `${dateLabel(s)} – ${dateLabel(e)}` }; }
  if (ui.unit === 'month') return { start: L.monthStart(a), end: L.monthEnd(a), label: `${a.slice(0, 4)}년 ${+a.slice(5, 7)}월` };
  if (ui.unit === 'year') return { start: a.slice(0, 4) + '-01-01', end: a.slice(0, 4) + '-12-31', label: a.slice(0, 4) + '년' };
  const [s, e] = ui.from <= ui.to ? [ui.from, ui.to] : [ui.to, ui.from];
  return { start: s, end: e, label: `${s} – ${e}` };
}
function shiftStat(n) {
  const a = ui.anchor;
  ui.anchor = ui.unit === 'day' ? L.addDays(a, n) : ui.unit === 'week' ? L.addDays(a, 7 * n) : L.addMonths(a, ui.unit === 'year' ? 12 * n : n);
}
/* 차트 정의: 터치하면 label과 detail을 보여 준다 */
let chartData = {};
function svgChart(key, points, kind, fmt, axis) {
  chartData[key] = points;
  const W = 340, H = 160, left = 38, top = 8, bottom = 20, w = W - left - 4, h = H - top - bottom, n = points.length;
  const max = Math.max(1, ...points.flatMap(p => [p.v || 0, p.v2 || 0]));
  const step = w / n, x = i => left + step * i + step / 2, y = v => top + h - v / max * h;
  let body = '';
  for (const f of [0, .5, 1]) body += `<line x1="${left}" x2="${W - 4}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line)"/><text x="${left - 4}" y="${y(max * f) + 3}" text-anchor="end">${f ? axis(max * f) : 0}</text>`;
  const every = Math.ceil(n / 7);
  points.forEach((p, i) => { if (i % every === 0) body += `<text x="${x(i) > W - 16 ? W - 2 : x(i)}" y="${H - 5}" text-anchor="${x(i) > W - 16 ? 'end' : 'middle'}">${p.tick}</text>`; });
  if (kind === 'bar') points.forEach((p, i) => {
    const two = p.v2 !== undefined, bw = Math.min(22, step * (two ? .38 : .7));
    if (two && p.v2) body += `<rect x="${x(i) - bw}" y="${y(p.v2)}" width="${bw}" height="${p.v2 / max * h}" fill="var(--mute)" opacity=".35"/>`;
    if (p.v) body += `<rect x="${two ? x(i) : x(i) - bw / 2}" y="${y(p.v)}" width="${bw}" height="${p.v / max * h}" rx="${Math.min(3, bw / 3)}" fill="var(--accent)"/>`;
  });
  else {
    const pts = points.map((p, i) => p.v === null ? null : [x(i), y(p.v)]).filter(Boolean);
    if (pts.length > 1) body += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>`;
    for (const [a, b] of pts) body += `<circle cx="${a}" cy="${b}" r="${n > 40 ? 1.5 : 3}" fill="var(--accent)"/>`;
  }
  body += `<line class="cursor" x1="0" x2="0" y1="${top}" y2="${top + h}" stroke="var(--ink)" stroke-dasharray="3 3" visibility="hidden"/>`;
  return `<div class="readout mute" id="ro-${key}">그래프를 누르면 상세 수치가 보입니다.</div><div class="chart"><svg viewBox="0 0 ${W} ${H}" data-chart="${key}" data-left="${left}" data-step="${step}">${body}</svg></div>`;
}
function pickPoint(svg, ev) {
  const r = svg.getBoundingClientRect(), key = svg.dataset.chart, pts = chartData[key], step = +svg.dataset.step, left = +svg.dataset.left;
  const i = Math.max(0, Math.min(pts.length - 1, Math.floor(((ev.clientX - r.left) / r.width * 340 - left) / step)));
  const c = $('.cursor', svg), cx = left + step * i + step / 2;
  c.setAttribute('x1', cx); c.setAttribute('x2', cx); c.setAttribute('visibility', 'visible');
  const p = pts[i], ro = $('#ro-' + key);
  ro.innerHTML = `<b>${esc(p.label)}</b><br>${esc(p.detail)}${p.day ? ` <button data-goday="${p.day}" style="min-height:30px;padding:2px 10px;font-size:13px">기록 보기</button>` : ''}`;
}
function donut(key, rows, fmt) {
  const total = rows.reduce((s, r) => s + r.v, 0);
  if (!total) return '<div class="mute">표시할 데이터가 없습니다.</div>';
  let off = 0; const C = 2 * Math.PI * 45;
  chartData[key] = rows.map(r => `${r.name} · ${fmt(r.v)} · ${(r.v / total * 100).toFixed(1)}%`);
  const arcs = rows.map((r, i) => { const len = r.v / total * C; const s = `<circle cx="60" cy="60" r="45" fill="none" stroke="${r.color}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)" data-slice="${key}:${i}"/>`; off += len; return s; }).join('');
  return `<div class="donut"><svg viewBox="0 0 120 120">${arcs}</svg><div class="legend grow">${rows.map((r, i) => `<button data-slice="${key}:${i}"><span class="dot" style="background:${r.color}"></span><span class="grow">${esc(r.name)}</span><b>${Math.round(r.v / total * 100)}%</b></button>`).join('')}</div></div><div class="readout mute" id="ro-${key}">항목을 누르면 상세 수치가 보입니다.</div>`;
}
function buckets(list, start, end) {
  const monthly = L.daysBetween(start, end) > 62, out = [], map = new Map();
  for (const e of list) { const k = monthly ? e.date.slice(0, 7) : e.date; if (!map.has(k)) map.set(k, []); map.get(k).push(e); }
  if (monthly) for (let m = L.monthStart(start); m <= end; m = L.addMonths(m, 1)) out.push({ k: m.slice(0, 7), tick: `${+m.slice(5, 7)}월`, label: `${m.slice(0, 4)}년 ${+m.slice(5, 7)}월` });
  else for (let d = start; d <= end; d = L.addDays(d, 1)) out.push({ k: d, tick: `${+d.slice(5, 7)}/${+d.slice(8)}`, label: dateLabel(d), day: d });
  return { monthly, items: out.map(b => ({ ...b, s: L.sum(map.get(b.k) || []) })) };
}
function stats() {
  chartData = {};
  const r = statRange(), filtered = ui.statType ? entries.filter(e => e.type === ui.statType) : entries;
  const list = L.inRange(filtered, r.start, r.end), s = L.sum(list);
  const prev = L.previousRange(ui.unit, r.start, r.end, today()), ps = L.sum(L.inRange(filtered, prev.start, prev.end));
  const delta = (cur, old) => { const c = L.change(cur, old); return c === null ? '<span class="mute">비교 데이터 없음</span>' : `<span class="${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c).toFixed(1)}%</span>`; };
  const d = today();
  const versus = (title, unit, start, end) => {
    const p = L.previousRange(unit, start, end, d), a = L.sum(L.inRange(filtered, start, end)), b = L.sum(L.inRange(filtered, p.start, p.end));
    return `<div><div class="mute">${title}</div><div>수익 ${delta(a.revenue, b.revenue)}</div><div>시간 ${delta(a.minutes, b.minutes)}</div></div>`;
  };
  const single = ui.unit === 'day';
  const bk = buckets(single ? L.inRange(filtered, L.addDays(r.end, -13), r.end) : list, single ? L.addDays(r.end, -13) : r.start, r.end);
  const unitName = bk.monthly ? '월별' : '날짜별', context = single ? ' (최근 14일)' : '';
  const pt = (b, v) => ({ tick: b.tick, label: b.label, day: b.day, v, detail: `${dur(b.s.minutes)} · ${won(b.s.revenue)} · 시간당 ${rateText(b.s.hourly)}` });
  const year = r.end.slice(0, 4), months = [];
  let acc = 0;
  for (let i = 1; i <= 12; i++) {
    const m = `${year}-${L.pad(i)}`, ms = L.sum(filtered.filter(e => e.date.startsWith(m))), old = L.sum(filtered.filter(e => e.date.startsWith(`${year - 1}-${L.pad(i)}`)));
    acc += ms.revenue; months.push({ i, ms, old, acc, future: m > d.slice(0, 7) });
  }
  const cum = months.map(x => ({ tick: x.i + '월', label: `${year}년 ${x.i}월`, v: x.future ? null : x.acc, detail: x.future ? '아직 데이터가 없습니다.' : `누적 ${won(x.acc)} · 해당 월 ${won(x.ms.revenue)}` }));
  const hoursCmp = months.map(x => ({ tick: x.i + '월', label: `${x.i}월`, v: x.ms.minutes, v2: x.old.minutes, detail: `${year}년 ${dur(x.ms.minutes)} · ${year - 1}년 ${dur(x.old.minutes)}` }));
  const share = key => types.concat([...new Set(list.map(e => e.type))].filter(id => !types.some(t => t.id === id)).map(typeOf))
    .map(t => ({ name: t.name, color: t.color, v: L.sum(list.filter(e => e.type === t.id))[key] })).filter(x => x.v > 0);
  const card = (title, body) => `<h2>${title}</h2><div class="card">${body}</div>`;
  const hoursAxis = v => +(v / 60).toFixed(1) + 'h';
  return `<h1>통계</h1>
  <div class="seg">${[['day', '일'], ['week', '주'], ['month', '월'], ['year', '연'], ['custom', '직접 지정']].map(([v, l]) => `<button data-unit="${v}" aria-pressed="${ui.unit === v}">${l}</button>`).join('')}</div>
  <div style="margin:10px 0">${ui.unit === 'custom' ? `<div class="cols"><input type="date" id="from" value="${ui.from}" aria-label="시작일"><input type="date" id="to" value="${ui.to}" aria-label="종료일"></div>`
    : `<div class="row between"><button data-act="statPrev" aria-label="이전 기간">‹</button><b>${r.label}</b><button data-act="statNext" aria-label="다음 기간">›</button></div>`}</div>
  <select id="statType" aria-label="업무 유형 필터">${typeOptions(ui.statType, '모든 업무 유형')}</select>
  <div class="card" style="margin-top:12px"><div class="mute">총수익</div><div class="big">${won(s.revenue)}</div>
    <div class="cols3"><div><div class="mute">업무 시간</div><b>${dur(s.minutes)}</b></div><div><div class="mute">시간당</div><b>${rateText(s.hourly)}</b></div><div><div class="mute">업무 일수</div><b>${s.days}일</b></div></div>
    <div class="warn">${sumNote(s)}</div>
    <div class="mute" style="margin-top:10px">직전 기간${prev.partial ? '의 같은 시점' : ''} 대비: 수익 ${delta(s.revenue, ps.revenue)} · 시간 ${delta(s.minutes, ps.minutes)}</div></div>
  <div class="card cols">${versus('지난주 같은 시점 대비', 'week', L.weekStart(d), L.addDays(L.weekStart(d), 6))}${versus('지난달 같은 시점 대비', 'month', L.monthStart(d), L.monthEnd(d))}</div>
  ${card(`${unitName} 업무 시간${context}`, svgChart('time', bk.items.map(b => pt(b, b.s.minutes)), 'bar', dur, hoursAxis))}
  ${card(`${unitName} 수익${context}`, svgChart('rev', bk.items.map(b => pt(b, b.s.revenue)), 'bar', won, shortWon))}
  ${card(`시간당 수익 변화${context}`, svgChart('rate', bk.items.map(b => pt(b, b.s.hourly)), 'line', won, shortWon))}
  ${card(`${year}년 월별 누적 수익`, svgChart('cum', cum, 'line', won, shortWon))}
  ${card(`월별 업무 시간 비교 <span class="mute">진한 색 ${year}년, 옅은 색 ${year - 1}년</span>`, svgChart('cmp', hoursCmp, 'bar', dur, hoursAxis))}
  ${card('업무 유형별 수익 비중', donut('dRev', share('revenue'), won))}
  ${card('업무 유형별 업무 시간 비중', donut('dTime', share('minutes'), dur))}`;
}

/* ---------- 설정 ---------- */
function settingsView() {
  const s = settings, field = (id, label, v, ph) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="numeric" data-num value="${v ? v.toLocaleString('en-US') : ''}" placeholder="${ph}"></div>`;
  const testCount = entries.filter(e => e.test).length;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return `<h1>설정</h1>
  ${standalone ? '' : '<div class="card warn">아이폰에서는 먼저 홈 화면에 추가한 뒤, 홈 화면 아이콘으로 열어서 기록하세요. Safari와 홈 화면 앱은 데이터를 따로 저장할 수 있습니다.</div>'}
  <h2>월간 목표</h2><div class="card stack">${field('goalRevenue', '월 수익 목표 (원)', s.goalRevenue, '설정 안 함')}${field('goalHours', '월 업무 시간 목표 (시간)', s.goalHours, '설정 안 함')}${field('goalHourly', '목표 시간당 수익 (원)', s.goalHourly, '설정 안 함')}
    <label class="row"><input type="checkbox" id="showGoals" ${s.showGoals ? 'checked' : ''}> 홈에 목표 영역 표시</label></div>
  <h2>업무 유형</h2><div class="card">${types.map(t => `<button class="entry" data-type="${esc(t.id)}"><span class="dot" style="background:${t.color}"></span><span class="grow">${esc(t.name)}</span><span class="mute">수정</span></button>`).join('')}<button data-act="addType" style="width:100%;margin-top:10px">업무 유형 추가</button></div>
  <h2>화면과 환율</h2><div class="card stack"><div class="field"><label for="theme">화면 모드</label><select id="theme">${[['auto', '시스템 설정 따름'], ['light', '라이트 모드'], ['dark', '다크 모드']].map(([v, l]) => `<option value="${v}"${s.theme === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    ${field('defaultRate', '기본 환율 (1달러당 원)', s.defaultRate, '예: 1400')}</div>
  <h2>백업과 내보내기</h2><div class="card stack"><div class="mute">마지막 백업: ${s.lastBackup ? dateLabel(s.lastBackup) : '없음'} · 기록 ${entries.length}건</div>
    <button class="primary" data-act="backup">JSON 백업 만들기</button><button data-act="restore">JSON 백업에서 복원</button><input type="file" id="restoreFile" accept=".json,application/json" hidden>
    <button data-act="csvAll">전체 기록 CSV 내보내기</button>
    <div class="cols"><div class="field"><label for="exFrom">시작일</label><input type="date" id="exFrom" value="${L.monthStart(today())}"></div><div class="field"><label for="exTo">종료일</label><input type="date" id="exTo" value="${today()}"></div></div>
    <button data-act="csvRange">이 기간 CSV 내보내기</button><button data-act="jsonRange">이 기간 JSON 내보내기</button></div>
  <h2>테스트 데이터</h2><div class="card stack"><div class="mute">기능을 시험할 가상 기록입니다. 테스트 표시가 붙고, 직접 입력한 기록은 건드리지 않습니다. 현재 ${testCount}건</div>
    <button data-act="addTest">테스트 데이터 넣기</button><button data-act="delTest" ${testCount ? '' : 'disabled'}>테스트 데이터만 삭제</button></div>
  <h2>초기화</h2><div class="card"><button class="danger" data-act="wipe" style="width:100%">모든 데이터 삭제</button></div>
  <div class="mute">데이터는 이 기기에만 저장되며 외부로 전송되지 않습니다.</div>`;
}
function openType(t) {
  const inUse = t ? entries.filter(e => e.type === t.id).length : 0;
  openSheet(t ? '업무 유형 수정' : '업무 유형 추가', `<form id="tf" class="stack"><div class="row"><input type="color" id="tColor" value="${t ? t.color : '#7c3aed'}" aria-label="색상"><input id="tName" maxlength="30" value="${esc(t ? t.name : '')}" placeholder="유형 이름" aria-label="유형 이름"></div>
    ${t && inUse && types.length > 1 ? `<div class="field"><label for="moveTo">삭제할 때 기록 ${inUse}건을 옮길 유형</label><select id="moveTo">${types.filter(x => x.id !== t.id).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div>` : ''}
    <div class="sheet-foot">${t && types.length > 1 ? '<button type="button" class="danger" id="tDel">삭제</button>' : ''}<button class="primary">저장</button></div></form>`);
  $('#tf').onsubmit = async ev => {
    ev.preventDefault();
    const name = $('#tName').value.trim();
    if (!name) return toast('이름을 입력해 주세요.');
    if (types.some(x => x !== t && x.name === name)) return toast('같은 이름의 유형이 있습니다.');
    if (t) Object.assign(t, { name, color: $('#tColor').value }); else types.push({ id: newId(), name, color: $('#tColor').value });
    await putKV('types', types); sheet().close(); render();
  };
  if ($('#tDel')) $('#tDel').onclick = async () => {
    if (timer && timer.typeId === t.id) return toast('타이머에서 사용 중인 유형은 삭제할 수 없습니다.');
    const to = $('#moveTo') && $('#moveTo').value;
    if (!confirm(`'${t.name}' 유형을 삭제할까요?${inUse ? ` 기록 ${inUse}건은 선택한 유형으로 옮깁니다.` : ''}`)) return;
    if (to) { const moved = entries.filter(e => e.type === t.id); moved.forEach(e => { e.type = to; e.updatedAt = Date.now(); }); await putEntries(moved); }
    types = types.filter(x => x.id !== t.id); await putKV('types', types);
    if (ui.recType === t.id) ui.recType = ''; if (ui.statType === t.id) ui.statType = '';
    sheet().close(); render();
  };
}

/* ---------- 내보내기 / 복원 ---------- */
async function saveFile(name, text, mime) {
  const file = new File([text], name, { type: mime });
  // 아이폰에서는 공유 시트로 '파일에 저장'
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000); return true;
}
const backupJSON = list => JSON.stringify({ app: 'worklog', version: 1, exportedAt: new Date().toISOString(), types, settings, entries: list }, null, 1);
function exportRange() {
  const a = $('#exFrom').value, b = $('#exTo').value;
  if (!a || !b || a > b) { toast('기간을 확인해 주세요.'); return null; }
  const list = L.inRange(entries, a, b);
  if (!list.length) { toast('이 기간에는 기록이 없습니다.'); return null; }
  return { list, name: `${a}_${b}` };
}
async function restore(file) {
  let data; try { data = L.parseBackup(await file.text()); } catch (e) { return alert(e.message); }
  openSheet('백업 복원', `<div class="stack"><div class="card">백업 파일: 기록 ${data.entries.length}건, 유형 ${data.types.length}개<br>현재 앱: 기록 ${entries.length}건</div>
    <button class="primary" id="merge">합치기 (현재 기록 유지)</button><div class="mute">같은 기록은 최근에 수정한 쪽을 남깁니다. 목표와 설정은 바꾸지 않습니다.</div>
    <button class="danger" id="replace">백업 내용으로 완전히 교체</button></div>`);
  const apply = async replace => {
    if (replace && !confirm(`현재 기록 ${entries.length}건을 지우고 백업 내용으로 바꿉니다. 계속할까요?`)) return;
    const map = new Map(replace ? [] : entries.map(e => [e.id, e]));
    for (const e of data.entries) { const old = map.get(e.id); if (!old || e.updatedAt >= old.updatedAt) map.set(e.id, e); }
    const nextTypes = replace ? data.types : [...types, ...data.types.filter(t => !types.some(x => x.id === t.id))];
    if (!nextTypes.length) return toast('백업에 업무 유형이 없습니다.');
    const nextSettings = replace ? { ...DEFAULT_SETTINGS, ...data.settings } : settings;
    const t = db.transaction(['entries', 'kv'], 'readwrite');   // 실패하면 전부 취소
    const es = t.objectStore('entries'); es.clear(); map.forEach(e => es.put(e));
    t.objectStore('kv').put(nextTypes, 'types'); t.objectStore('kv').put(nextSettings, 'settings');
    try { await txDone(t); } catch (e) { return toast('복원하지 못했습니다. 기존 데이터는 그대로입니다.'); }
    entries = [...map.values()]; types = nextTypes; settings = nextSettings; sheet().close(); applyTheme(); render(); toast('복원했습니다.');
  };
  $('#merge').onclick = () => apply(false); $('#replace').onclick = () => apply(true);
}
async function addTestData() {
  const list = [], d = today();
  for (let i = 0; i < 100; i++) {
    if (i % 7 === 3 || i % 7 === 6) continue;
    const type = types[i % types.length].id, usd = i % 5 === 0, h = 2 + (i * 7) % 5, date = L.addDays(d, -i);
    list.push({ id: 'test-' + newId() + i, date, type, start: '09:00', end: `${L.pad(9 + h)}:30`, breakMin: 30, minutes: h * 60, manual: false,
      amount: usd ? 20 + (i * 13) % 60 : 30000 + (i * 7919) % 90000, currency: usd ? 'USD' : 'KRW', rate: usd ? settings.defaultRate || 1400 : null, confirmed: i > 14, memo: '테스트 데이터', test: true, updatedAt: Date.now() });
  }
  await putEntries(list); entries.push(...list); render(); toast(`테스트 기록 ${list.length}건을 넣었습니다.`);
}

/* ---------- 화면 전환 / 이벤트 ---------- */
const VIEWS = { home, records, calendar, stats, settings: settingsView };
function render() {
  $('#view').innerHTML = VIEWS[ui.tab]();
  $$('#nav button').forEach(b => b.toggleAttribute('aria-current', false));
  $(`#nav [data-tab="${ui.tab}"]`).setAttribute('aria-current', 'page');
  $('#fab').hidden = ui.tab === 'settings';
  tick();
}
function tick() {
  if (timer) { const c = $('[data-clock]'); if (c) c.textContent = clock(elapsed()); }
  const bar = $('#timerbar'); bar.hidden = !timer || ui.tab === 'home' || ui.tab === 'settings';
  if (!bar.hidden) bar.textContent = `${timer.pausedAt ? '일시정지' : '업무 중'} ${clock(elapsed())} · ${typeOf(timer.typeId).name}`;
}
const ACTIONS = {
  start: startTimer, pause: togglePause, stop: stopTimer,
  discard: async () => { if (confirm('진행 중인 타이머를 기록 없이 취소할까요?')) { await clearTimer(); render(); } },
  manual: () => openEntry(),
  recPrev: () => { ui.recMonth = L.addMonths(ui.recMonth || L.monthStart(today()), -1); render(); },
  recNext: () => { ui.recMonth = L.addMonths(ui.recMonth || L.monthStart(today()), 1); render(); },
  recAll: () => { ui.recMonth = ui.recMonth ? null : L.monthStart(today()); render(); },
  confirmAll: async () => {
    const list = entries.filter(e => !e.confirmed && L.krw(e) !== null && $(`[data-edit="${e.id}"]`));
    if (!list.length || !confirm(`${list.length}건을 확정 처리할까요?`)) return;
    list.forEach(e => { e.confirmed = true; e.updatedAt = Date.now(); }); await putEntries(list); render();
  },
  calPrev: () => moveCal(-1), calNext: () => moveCal(1),
  calToday: () => { ui.calDay = today(); ui.calMonth = L.monthStart(ui.calDay); render(); },
  calAdd: () => openEntry(null, ui.calDay),
  statPrev: () => { shiftStat(-1); render(); }, statNext: () => { shiftStat(1); render(); },
  addType: () => openType(),
  backup: async () => { if (await saveFile(`업무일지_백업_${today()}.json`, backupJSON(entries), 'application/json')) { settings.lastBackup = today(); await saveSettings(); render(); } },
  restore: () => $('#restoreFile').click(),
  csvAll: () => entries.length ? saveFile(`업무일지_전체_${today()}.csv`, L.csv(entries, id => typeOf(id).name), 'text/csv') : toast('내보낼 기록이 없습니다.'),
  csvRange: () => { const r = exportRange(); if (r) saveFile(`업무일지_${r.name}.csv`, L.csv(r.list, id => typeOf(id).name), 'text/csv'); },
  jsonRange: () => { const r = exportRange(); if (r) saveFile(`업무일지_${r.name}.json`, backupJSON(r.list), 'application/json'); },
  addTest: addTestData,
  delTest: async () => {
    const ids = entries.filter(e => e.test).map(e => e.id);
    if (!confirm(`테스트 기록 ${ids.length}건을 삭제할까요?`)) return;
    await write('entries', s => ids.forEach(id => s.delete(id))); entries = entries.filter(e => !e.test); render(); toast('테스트 데이터를 삭제했습니다.');
  },
  wipe: async () => {
    if (!confirm('모든 기록, 유형, 목표를 삭제합니다. 백업을 만드셨나요?') || !confirm('되돌릴 수 없습니다. 정말 삭제할까요?')) return;
    const t = db.transaction(['entries', 'kv'], 'readwrite'); t.objectStore('entries').clear(); t.objectStore('kv').clear(); await txDone(t);
    await load(); applyTheme(); render(); toast('모두 삭제했습니다.');
  }
};
function moveCal(n) {
  ui.calMonth = L.addMonths(ui.calMonth, n);
  ui.calDay = today().startsWith(ui.calMonth.slice(0, 7)) ? today() : ui.calMonth; render();
}
function go(tab) { ui.tab = tab; render(); scrollTo(0, 0); }
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-tab],[data-act],[data-edit],[data-day],[data-unit],[data-type],[data-slice],[data-goday],svg[data-chart]');
  if (!t) return;
  const d = t.dataset;
  if (d.tab) go(d.tab);
  else if (d.act) ACTIONS[d.act]?.();
  else if (d.edit) openEntry(entries.find(e => e.id === d.edit));
  else if (d.day) { ui.calDay = d.day; render(); }
  else if (d.unit) { ui.unit = d.unit; render(); }
  else if (d.type) openType(types.find(x => x.id === d.type));
  else if (d.slice) { const [k, i] = d.slice.split(':'); $('#ro-' + k).textContent = chartData[k][+i]; }
  else if (d.goday) { ui.calDay = d.goday; ui.calMonth = L.monthStart(d.goday); go('calendar'); }
  else if (d.chart) pickPoint(t, ev);
});
document.addEventListener('change', async ev => {
  const t = ev.target, id = t.id;
  if (id === 'recType') ui.recType = t.value;
  else if (id === 'recStatus') ui.recStatus = t.value;
  else if (id === 'statType') ui.statType = t.value;
  else if (id === 'from' || id === 'to') { if (!t.value) return; ui[id] = t.value; }
  else if (id === 'tType') { settings.lastType = t.value; return saveSettings(); }
  else if (id === 'theme') { settings.theme = t.value; applyTheme(); return saveSettings(); }
  else if (id === 'showGoals') { settings.showGoals = t.checked; return saveSettings(); }
  else if (t.hasAttribute('data-num')) {
    const v = Number(t.value.replace(/[,\s]/g, ''));
    if (t.value.trim() && !(v > 0)) { toast('0보다 큰 숫자를 입력해 주세요.'); t.value = settings[id] ?? ''; return; }
    settings[id] = t.value.trim() ? v : null; t.value = settings[id] ? v.toLocaleString('en-US') : ''; await saveSettings(); return toast('저장했습니다.');
  }
  else if (id === 'restoreFile') { const f = t.files[0]; t.value = ''; if (f) restore(f); return; }
  else return;
  render();
});
$('#fab').onclick = () => openEntry(null, ui.tab === 'calendar' ? ui.calDay : today());
$('#timerbar').onclick = () => go('home');
function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0b0f12' : '#f4f6f8';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

let lastDay;
(async function init() {
  try { db = await openDB(); await load(); }
  catch (e) { $('#view').innerHTML = '<div class="card">저장소를 열 수 없습니다. 개인정보 보호(시크릿) 모드를 끄고 다시 열어 주세요.</div>'; return; }
  lastDay = today();
  Object.assign(ui, { recMonth: L.monthStart(lastDay), calMonth: L.monthStart(lastDay), calDay: lastDay, anchor: lastDay, from: L.addDays(lastDay, -29), to: lastDay });
  applyTheme(); render();
  setInterval(tick, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (today() !== lastDay) { lastDay = today(); ui.anchor = ui.calDay = lastDay; ui.calMonth = ui.recMonth = L.monthStart(lastDay); }
    if (!sheet().open) render();
  });
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
