// 말씀 원고 관리: Supabase 연결 + 인터넷 없이 쓰기
// 앱(app.js)은 원래 Claude 앱의 저장소(window.claude.use('db'))에 맞춰 만들었어요.
// 이 파일은 같은 모양의 저장소를 Supabase 표 하나(sermon_docs)로 만들어 주고, 로그인한 뒤에 앱을 불러와요.
// 표의 한 줄 = 문서 하나: owner(내 계정) · coll(칸 이름: sermons, settings, plans) · id(기록 번호) · data(원고 내용 JSON)
// 인터넷 없이: 모든 원고 사본을 이 기기(IndexedDB)에 두고 먼저 보여 줘요. 고친 것은 기기에 먼저 저장하고,
// 인터넷이 없으면 '보낼 것'에 모아 두었다가 연결되면 데이터베이스로 보내요. Claude는 쓰지 않아요.
(function () {
  'use strict';
  const CFG = window.SERMON_CONFIG || {};
  const gate = document.getElementById('gate');
  const $g = id => document.getElementById(id);
  const say = (t, bad) => { const m = $g('gMsg'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };

  if ('serviceWorker' in navigator && window.isSecureContext && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});

  if (!CFG.url || !CFG.key || /여기에/.test(CFG.url + CFG.key)) {
    gate.hidden = false; $g('gForm').hidden = true;
    say('아직 데이터베이스 주소가 비어 있어요. config.js에 Supabase 주소와 공개 키를 넣어 주세요.', true);
    return;
  }
  if (!window.supabase || !window.supabase.createClient) { gate.hidden = false; say('데이터베이스 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.', true); return; }

  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const TABLE = CFG.table || 'sermon_docs';
  let uid = null, started = false;

  // ---------- 이 기기의 사본 (IndexedDB) ----------
  const IDB = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('sermon-offline', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('docs'); d.createObjectStore('queue'); d.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = (store, mode, fn) => open().then(d => new Promise((res, rej) => {
      const t = d.transaction(store, mode); const s = t.objectStore(store); let out;
      Promise.resolve(fn(s)).then(v => { out = v; });
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    }));
    const all = (store) => open().then(d => new Promise((res, rej) => {
      const out = []; const r = d.transaction(store).objectStore(store).openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); }; r.onerror = () => rej(r.error);
    }));
    return {
      all,
      get: (store, k) => tx(store, 'readonly', s => s.get(k)),
      put: (store, k, v) => tx(store, 'readwrite', s => { s.put(v, k); }),
      del: (store, k) => tx(store, 'readwrite', s => { s.delete(k); }),
      putMany: (store, pairs) => tx(store, 'readwrite', s => { pairs.forEach(([k, v]) => s.put(v, k)); }),
      replaceColl: (coll, pairs) => tx('docs', 'readwrite', s => {
        const range = IDBKeyRange.bound(uid + '|' + coll + '|', uid + '|' + coll + '|\uffff');
        s.delete(range); pairs.forEach(([id, d]) => s.put(d, uid + '|' + coll + '|' + id));
      })
    };
  })();
  const safe = p => p.catch(e => { console.warn('기기 저장', e); });
  const isNet = e => !navigator.onLine || /fetch|network|load failed|timeout|offline/i.test(String(e && (e.message || e)));

  // ---------- 인터넷 상태 표시 ----------
  let pendingN = 0, offline = !navigator.onLine;
  function badge() {
    let b = $g('netBadge');
    if (!b) { b = document.createElement('div'); b.id = 'netBadge'; b.className = 'netbadge'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
    const t = offline ? (pendingN ? `인터넷 없음 · 고친 것 ${pendingN}개는 연결되면 보내요` : '인터넷 없음 · 이 기기에 저장된 원고로 보고 있어요')
      : pendingN ? `고친 것 ${pendingN}개를 보내는 중이에요` : '';
    b.textContent = t; b.hidden = !t;
  }
  async function countPending() { try { pendingN = (await IDB.all('queue')).filter(([k]) => k.startsWith(uid + '|')).length; } catch (e) {} badge(); }

  // ---------- 보낼 것 (인터넷 없을 때 고친 것) ----------
  let flushing = null;
  async function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      let q; try { q = (await IDB.all('queue')).filter(([k]) => k.startsWith(uid + '|')); } catch (e) { return; }
      q.sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));
      for (const [k, op] of q) {
        const r = op.op === 'del' ? await sb.from(TABLE).delete().eq('coll', op.coll).eq('id', op.id)
          : await sb.from(TABLE).upsert({ owner: uid, coll: op.coll, id: op.id, data: op.data, updated_at: new Date(op.ts).toISOString() }, { onConflict: 'owner,coll,id' });
        if (r.error) { if (isNet(r.error)) { offline = true; break; } console.warn('보내지 못함', r.error); continue; } // 거절돼도 지우지 않고 남겨 두었다가 다시 보냄
        await safe(IDB.del('queue', k));
      }
    })();
    try { await flushing; } finally { flushing = null; await countPending(); }
  }
  const enqueue = (coll, id, op, data) => IDB.put('queue', uid + '|' + coll + '|' + id, { coll, id, op, data, ts: Date.now() }).then(countPending);

  // ---------- Claude 저장소와 같은 모양 ----------
  const cols = new Map();
  function collection(coll) {
    if (cols.has(coll)) return cols.get(coll);
    const cache = new Map(); let loaded = false, listeners = [], chan = null, loading = null, fromDevice = null;
    const key = id => uid + '|' + coll + '|' + id;
    const snap = () => ({ docs: [...cache].map(([id, d]) => ({ id, exists: true, data: () => d })), metadata: { fromCache: false } });
    const emit = () => { const s = snap(); listeners.forEach(l => { try { l.next(s); } catch (e) { console.error(e); } }); };
    // 1) 이 기기의 사본을 먼저 보여 줌
    function loadDevice() {
      return fromDevice || (fromDevice = IDB.all('docs').then(rows => {
        const pre = uid + '|' + coll + '|';
        if (!loaded) rows.forEach(([k, v]) => { if (k.startsWith(pre)) cache.set(k.slice(pre.length), v); });
        return rows.some(([k]) => k.startsWith(pre));
      }).catch(() => false));
    }
    // 2) 인터넷이 되면 데이터베이스에서 새로 받아 사본을 바꿈 (보내지 못한 것을 먼저 보냄)
    async function load() {
      if (loading) return loading;
      loading = (async () => {
        await flush();
        const rows = []; const step = 1000;
        for (let from = 0; ; from += step) {
          const { data, error } = await sb.from(TABLE).select('id,data').eq('coll', coll).order('id').range(from, from + step - 1);
          if (error) throw error;
          rows.push(...data); if (data.length < step) break;
        }
        let pend = []; try { pend = (await IDB.all('queue')).filter(([k]) => k.startsWith(uid + '|' + coll + '|')); } catch (e) {}
        cache.clear(); rows.forEach(r => cache.set(r.id, r.data));
        pend.forEach(([, op]) => { if (op.op === 'del') cache.delete(op.id); else cache.set(op.id, op.data); });
        loaded = true; offline = false; badge();
        safe(IDB.replaceColl(coll, [...cache]));
      })();
      try { await loading; } finally { loading = null; }
    }
    function listen() {
      if (chan) return;
      try {
        chan = sb.channel('docs-' + coll)
          .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'coll=eq.' + coll }, p => {
            if (p.eventType === 'DELETE') { if (p.old && p.old.coll && p.old.coll !== coll) return; if (p.old && p.old.id) { cache.delete(p.old.id); safe(IDB.del('docs', key(p.old.id))); } else return refresh(); }
            else if (p.new && p.new.id) { cache.set(p.new.id, p.new.data); safe(IDB.put('docs', key(p.new.id), p.new.data)); }
            emit();
          })
          .subscribe();
      } catch (e) { chan = null; }
    }
    const refresh = () => load().then(emit).catch(e => {
      if (isNet(e)) { offline = true; badge(); if (!loaded) { loaded = true; emit(); } return; }
      listeners.forEach(l => l.err && l.err(e));
    });
    async function writeLocal(id, data) { if (data === null) cache.delete(id); else cache.set(id, data); emit(); await safe(data === null ? IDB.del('docs', key(id)) : IDB.put('docs', key(id), data)); }
    const api = {
      onSnapshot(next, err) {
        const l = { next, err }; listeners.push(l);
        if (loaded) setTimeout(() => next(snap()), 0);
        else loadDevice().then(has => { if (has && !loaded) next(snap()); refresh(); });
        listen();
        return () => { listeners = listeners.filter(x => x !== l); };
      },
      async get() { await loadDevice(); try { await load(); } catch (e) { if (!isNet(e)) throw e; offline = true; badge(); } return snap(); },
      doc(id) {
        return {
          async set(data) {
            const { error } = await sb.from(TABLE).upsert({ owner: uid, coll, id, data, updated_at: new Date().toISOString() }, { onConflict: 'owner,coll,id' });
            if (error) { if (!isNet(error)) throw error; offline = true; await enqueue(coll, id, 'set', data); }
            await writeLocal(id, data);
          },
          async delete() {
            const { error } = await sb.from(TABLE).delete().eq('coll', coll).eq('id', id);
            if (error) { if (!isNet(error)) throw error; offline = true; await enqueue(coll, id, 'del', null); }
            await writeLocal(id, null);
          },
          async get() {
            const { data, error } = await sb.from(TABLE).select('data').eq('coll', coll).eq('id', id).maybeSingle();
            if (error) {
              if (!isNet(error)) throw error;
              await loadDevice(); const d = cache.get(id);
              return { exists: d !== undefined, data: () => d, metadata: { fromCache: true } };
            }
            return { exists: !!data, data: () => data ? data.data : undefined, metadata: { fromCache: false } };
          }
        };
      },
      // 여러 편을 한 번에 (백업 가져오기): 500편씩 나눠 넣음
      async setMany(pairs) {
        const now = new Date().toISOString();
        for (let i = 0; i < pairs.length; i += 500) {
          const part = pairs.slice(i, i + 500);
          const rows = part.map(([id, data]) => ({ owner: uid, coll, id, data, updated_at: now }));
          const { error } = await sb.from(TABLE).upsert(rows, { onConflict: 'owner,coll,id', ignoreDuplicates: true });
          if (error) { if (!isNet(error)) throw error; offline = true; for (const [id, data] of part) if (!cache.has(id)) await enqueue(coll, id, 'set', data); }
          part.forEach(([id, data]) => { if (!cache.has(id)) cache.set(id, data); });
          await safe(IDB.putMany('docs', part.map(([id]) => [key(id), cache.get(id)])));
        }
        emit();
      }
    };
    api._refresh = refresh;
    cols.set(coll, api); return api;
  }
  // 다른 기기에서 고친 것을 창으로 돌아올 때 다시 읽음, 인터넷이 돌아오면 보내지 못한 것을 보냄
  const refreshAll = () => cols.forEach(c => c._refresh());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started) refreshAll(); });
  window.addEventListener('online', () => { if (started) { offline = false; badge(); refreshAll(); } });
  window.addEventListener('offline', () => { if (started) { offline = true; badge(); } });

  // 내려받기 (백업·CSV): 브라우저의 보통 내려받기
  const downloads = { async save({ filename, data }) { const u = URL.createObjectURL(data); const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); } };

  function startApp() {
    if (started) return; started = true;
    gate.hidden = true;
    safe(IDB.put('meta', 'lastUser', uid));
    window.claude = { use: async k => k === 'db' ? { collection } : k === 'user' ? { id: async () => uid } : k === 'downloads' ? downloads : null };
    const s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s);
    countPending();
    // 옆 메뉴 아래에 로그아웃
    const side = document.querySelector('.side');
    if (side) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small logout'; b.textContent = '로그아웃'; b.addEventListener('click', async () => {
      if (pendingN && !confirm(`아직 보내지 못한 고친 것이 ${pendingN}개 있어요. 로그아웃하면 이 기기에서 사라져요. 그래도 할까요?`)) return;
      if (!pendingN && !confirm('로그아웃할까요? 기록은 데이터베이스에 그대로 남아요.')) return;
      try { await sb.auth.signOut(); } catch (e) {}
      try { await IDB.del('meta', 'lastUser'); indexedDB.deleteDatabase('sermon-offline'); } catch (e) {}
      location.reload(); }); side.appendChild(b); }
  }

  // ---------- 로그인 ----------
  let signup = false;
  function setMode(up) { signup = up; $g('gTitle').textContent = up ? '처음 한 번, 계정 만들기' : '로그인'; $g('gGo').textContent = up ? '계정 만들기' : '로그인'; $g('gSwitch').textContent = up ? '이미 계정이 있어요' : '처음이에요 (계정 만들기)'; $g('gPass').autocomplete = up ? 'new-password' : 'current-password'; say(''); }
  $g('gSwitch').addEventListener('click', () => setMode(!signup));
  $g('gForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $g('gEmail').value.trim(), password = $g('gPass').value;
    if (!email || password.length < 8) { say('이메일과 8자 이상 비밀번호를 적어 주세요.', true); return; }
    $g('gGo').disabled = true; say(signup ? '계정을 만드는 중이에요…' : '로그인하는 중이에요…');
    try {
      const r = signup ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password });
      if (r.error) throw r.error;
      if (signup && !r.data.session) { say('확인 메일을 보냈어요. 메일의 링크를 누른 뒤 여기서 로그인해 주세요.'); setMode(false); return; }
    } catch (err) {
      const m = String(err && err.message || err);
      say(/Invalid login/i.test(m) ? '이메일이나 비밀번호가 맞지 않아요.' : /not confirmed/i.test(m) ? '아직 메일 확인을 하지 않았어요. 받은 메일의 링크를 먼저 눌러 주세요.' : /signups? not allowed|disabled/i.test(m) ? '새 계정 만들기가 꺼져 있어요. 이미 만든 계정으로 로그인해 주세요.' : isNet(err) ? '인터넷 연결을 확인해 주세요. 처음 로그인은 인터넷이 있어야 해요.' : '되지 않았어요: ' + m, true);
    } finally { $g('gGo').disabled = false; }
  });
  sb.auth.onAuthStateChange((ev, session) => {
    if (session && session.user) { uid = session.user.id; startApp(); }
    else if (!started && ev !== 'INITIAL_SESSION') { gate.hidden = false; }
  });
  const showGate = () => { gate.hidden = false; setTimeout(() => $g('gEmail').focus(), 50); };
  sb.auth.getSession().then(async ({ data }) => {
    if (data.session) { uid = data.session.user.id; return startApp(); }
    // 인터넷이 없어 로그인 확인을 못 했어도, 이 기기에서 전에 로그인했으면 저장된 원고로 열어 줌
    let last = null; try { last = await IDB.get('meta', 'lastUser'); } catch (e) {}
    if (last && !navigator.onLine) { uid = last; offline = true; return startApp(); }
    showGate();
  }).catch(async () => {
    let last = null; try { last = await IDB.get('meta', 'lastUser'); } catch (e) {}
    if (last) { uid = last; offline = true; startApp(); } else showGate();
  });
})();
