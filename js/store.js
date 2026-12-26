/* 저장소. 기존 앱과 같은 IndexedDB('worklog' v1: entries, kv)를 그대로 쓰므로 이전 기록이 변환 없이 이어진다. */
(function () {
  'use strict';
  let db = null;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('worklog') : null;
  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('worklog', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => { db = r.result; db.onclose = () => { db = null; }; db.onversionchange = () => { db.close(); db = null; }; res(db); };
      r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
    });
  }
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function attempt(mode, fn) {
    if (!db) await open();
    const t = db.transaction(['entries', 'kv'], mode);
    const done = new Promise((res, rej) => { t.oncomplete = res; t.onabort = () => rej(t.error || new Error('abort')); });
    done.catch(() => {});
    const out = await fn(t.objectStore('entries'), t.objectStore('kv'));
    await done; return out;
  }
  /* iOS는 앱이 오래 백그라운드에 있으면 DB 연결을 끊기도 한다. 연결을 다시 열어 한 번 더 시도한다. */
  async function run(mode, fn) {
    try { return await attempt(mode, fn); }
    catch (e) {
      if (e && e.name === 'QuotaExceededError') throw e;
      try { db && db.close(); } catch (x) {} db = null;
      return attempt(mode, fn);
    }
  }
  /* 임시 입력 내용은 화면이 갑자기 닫혀도 남도록 동기식 localStorage에 둔다 */
  const KEY = 'worklog-draft';
  const drafts = {
    all() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } },
    set(kind, v) { try { const d = this.all(); if (v) d[kind] = v; else delete d[kind]; localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} }
  };
  window.Store = {
    drafts,
    load: () => run('readonly', async (entries, kv) => {
      const [e, types, settings, timer] = await Promise.all([reqP(entries.getAll()), reqP(kv.get('types')), reqP(kv.get('settings')), reqP(kv.get('timer'))]);
      return { entries: e, types, settings, timer };
    }),
    /* fn(entries, kv) 안의 모든 변경은 전부 저장되거나 전부 취소된다 */
    write: async fn => { await run('readwrite', fn); channel && channel.postMessage(1); },
    onRemoteChange: fn => { if (channel) channel.onmessage = fn; }
  };
})();
