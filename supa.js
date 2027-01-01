// 말씀 원고 관리: Supabase 연결
// 앱(app.js)은 원래 Claude 앱의 저장소(window.claude.use('db'))에 맞춰 만들었어요.
// 이 파일은 같은 모양의 저장소를 Supabase 표 하나(sermon_docs)로 만들어 주고, 로그인한 뒤에 앱을 불러와요.
// 표의 한 줄 = 문서 하나: owner(내 계정) · coll(칸 이름: sermons, settings, plans) · id(기록 번호) · data(원고 내용 JSON)
(function () {
  'use strict';
  const CFG = window.SERMON_CONFIG || {};
  const gate = document.getElementById('gate');
  const $g = id => document.getElementById(id);
  const say = (t, bad) => { const m = $g('gMsg'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };

  if (!CFG.url || !CFG.key || /여기에/.test(CFG.url + CFG.key)) {
    gate.hidden = false; $g('gForm').hidden = true;
    say('아직 데이터베이스 주소가 비어 있어요. config.js에 Supabase 주소와 공개 키를 넣어 주세요.', true);
    return;
  }
  if (!window.supabase || !window.supabase.createClient) { gate.hidden = false; say('데이터베이스 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.', true); return; }

  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const TABLE = CFG.table || 'sermon_docs';
  let uid = null, started = false;

  // ---------- Claude 저장소와 같은 모양 ----------
  const cols = new Map();
  function collection(coll) {
    if (cols.has(coll)) return cols.get(coll);
    const cache = new Map(); let loaded = false, listeners = [], chan = null, loading = null;
    const snap = () => ({ docs: [...cache].map(([id, d]) => ({ id, exists: true, data: () => d })), metadata: { fromCache: false } });
    const emit = () => { const s = snap(); listeners.forEach(l => { try { l.next(s); } catch (e) { console.error(e); } }); };
    async function load() {
      if (loading) return loading;
      loading = (async () => {
        const rows = []; const step = 1000;
        for (let from = 0; ; from += step) {
          const { data, error } = await sb.from(TABLE).select('id,data').eq('coll', coll).order('id').range(from, from + step - 1);
          if (error) throw error;
          rows.push(...data); if (data.length < step) break;
        }
        cache.clear(); rows.forEach(r => cache.set(r.id, r.data)); loaded = true;
      })();
      try { await loading; } finally { loading = null; }
    }
    function listen() {
      if (chan) return;
      chan = sb.channel('docs-' + coll)
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'coll=eq.' + coll }, p => {
          if (p.eventType === 'DELETE') { if (p.old && p.old.coll && p.old.coll !== coll) return; if (p.old && p.old.id) cache.delete(p.old.id); else return refresh(); }
          else if (p.new && p.new.id) cache.set(p.new.id, p.new.data);
          emit();
        })
        .subscribe();
    }
    const refresh = () => load().then(emit).catch(e => listeners.forEach(l => l.err && l.err(e)));
    const api = {
      onSnapshot(next, err) {
        const l = { next, err }; listeners.push(l);
        if (loaded) setTimeout(() => next(snap()), 0); else refresh();
        listen();
        return () => { listeners = listeners.filter(x => x !== l); };
      },
      async get() { await load(); return snap(); },
      doc(id) {
        return {
          async set(data) {
            const { error } = await sb.from(TABLE).upsert({ owner: uid, coll, id, data, updated_at: new Date().toISOString() }, { onConflict: 'owner,coll,id' });
            if (error) throw error;
            cache.set(id, data); emit();
          },
          async delete() {
            const { error } = await sb.from(TABLE).delete().eq('coll', coll).eq('id', id);
            if (error) throw error;
            cache.delete(id); emit();
          },
          async get() {
            const { data, error } = await sb.from(TABLE).select('data').eq('coll', coll).eq('id', id).maybeSingle();
            if (error) throw error;
            return { exists: !!data, data: () => data ? data.data : undefined, metadata: { fromCache: false } };
          }
        };
      },
      // 여러 편을 한 번에 (백업 가져오기): 500편씩 나눠 넣음
      async setMany(pairs) {
        const now = new Date().toISOString();
        for (let i = 0; i < pairs.length; i += 500) {
          const rows = pairs.slice(i, i + 500).map(([id, data]) => ({ owner: uid, coll, id, data, updated_at: now }));
          const { error } = await sb.from(TABLE).upsert(rows, { onConflict: 'owner,coll,id', ignoreDuplicates: true });
          if (error) throw error;
          rows.forEach(r => cache.set(r.id, r.data));
        }
        emit();
      }
    };
    api._refresh = refresh;
    cols.set(coll, api); return api;
  }
  // 다른 기기에서 고친 것을 창으로 돌아올 때 다시 읽음 (실시간 연결이 끊겼을 때를 위해)
  const refreshAll = () => cols.forEach(c => c._refresh());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started) refreshAll(); });
  window.addEventListener('online', () => { if (started) refreshAll(); });

  function startApp() {
    if (started) return; started = true;
    gate.hidden = true;
    window.claude = { use: async k => k === 'db' ? { collection } : k === 'user' ? { id: async () => uid } : null };
    const s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s);
    // 옆 메뉴 아래에 로그아웃
    const side = document.querySelector('.side');
    if (side) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small logout'; b.textContent = '로그아웃'; b.addEventListener('click', async () => { if (!confirm('로그아웃할까요? 기록은 데이터베이스에 그대로 남아요.')) return; await sb.auth.signOut(); location.reload(); }); side.appendChild(b); }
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
      say(/Invalid login/i.test(m) ? '이메일이나 비밀번호가 맞지 않아요.' : /not confirmed/i.test(m) ? '아직 메일 확인을 하지 않았어요. 받은 메일의 링크를 먼저 눌러 주세요.' : /signups? not allowed|disabled/i.test(m) ? '새 계정 만들기가 꺼져 있어요. 이미 만든 계정으로 로그인해 주세요.' : /fetch|network/i.test(m) ? '인터넷 연결을 확인해 주세요.' : '되지 않았어요: ' + m, true);
    } finally { $g('gGo').disabled = false; }
  });
  sb.auth.onAuthStateChange((ev, session) => {
    if (session && session.user) { uid = session.user.id; startApp(); }
    else if (!started) { gate.hidden = false; }
  });
  sb.auth.getSession().then(({ data }) => { if (data.session) { uid = data.session.user.id; startApp(); } else { gate.hidden = false; setTimeout(() => $g('gEmail').focus(), 50); } });

  // 홈 화면 앱: 꺼져 있을 때도 화면이 뜨도록 (원고는 인터넷이 있어야 불러와요)
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
