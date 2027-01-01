// 말씀 원고 관리 — 새 화면 (2026.12.30 다시 만듦)
(function () {
  'use strict';
  const X = window.SermonExtract, H = window.HwpText, S = window.SermonSearch;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOCAL_KEY = 'sermon-notes-v1', UI_KEY = 'sermon-ui-v2', PREF_KEY = 'sermon-mine-v1', MAX_TEXT = 50000;
  let prefs = null, setCol = null, planCol = null, plans = []; // 내가 맡은 모임·준비하는 말씀 (원고 기록과 따로 둠)
  const PLAN_KEY = 'sermon-plans-v1';

  let items = [], trashed = [], pending = [], col = null, mode = 'loading', loadTimer = null, D = null;

  // ---------- 도우미 ----------
  const meetKey = it => [it.group, it.meeting].filter(Boolean).join(' ').trim();
  const squash = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }
  const makeId = it => 'w' + hash([it.date, squash(meetKey(it)), squash(it.title)].join('|'));
  const byDateDesc = (a, b) => (b.date || '').localeCompare(a.date || '');
  const commaList = s => String(s || '').split(/[,，、]+/).map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const kwList = s => String(s || '').split(/[,，、\s]+/).map(x => x.trim()).filter(Boolean);
  const ko = (a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true });
  const DOW = '일월화수목금토';
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const dow = d => { const [y, m, dd] = d.split('-').map(Number); return DOW[new Date(y, m - 1, dd).getDay()]; };
  const md = d => isDate(d) ? (+d.slice(5, 7)) + '.' + (+d.slice(8, 10)) : '날짜 없음';
  const fmtLong = d => isDate(d) ? `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 (${dow(d)})` : '날짜 없음';
  const fmtDot = d => isDate(d) ? d.replace(/-/g, '.') : '날짜 없음';
  const yearOf = it => (it.date || '').slice(0, 4);
  function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  const mdY = d => isDate(d) && d.slice(0, 4) !== todayStr().slice(0, 4) ? d.slice(2, 4) + '.' + md(d) : md(d); // 올해가 아니면 해도 붙임
  function monthsBetween(a, b) { const [ay, am, ad] = a.split('-').map(Number), [by, bm, bd] = b.split('-').map(Number); let m = (by - ay) * 12 + (bm - am); if (bd < ad) m--; return Math.max(0, m); }
  function agoText(date) {
    if (!isDate(date)) return '날짜 없음';
    const t = todayStr(); if (date > t) return '앞으로 예정';
    const days = Math.round((Date.parse(t + 'T00:00:00') - Date.parse(date + 'T00:00:00')) / 864e5);
    if (days === 0) return '오늘'; if (days < 7) return days + '일 전'; if (days < 31) return Math.floor(days / 7) + '주 전';
    const m = monthsBetween(date, t); if (m < 12) return Math.max(1, m) + '개월 전';
    return Math.floor(m / 12) + '년' + (m % 12 ? ' ' + (m % 12) + '개월' : '') + ' 전';
  }
  const gapText = m => m < 12 ? m + '개월' : Math.floor(m / 12) + '년' + (m % 12 ? ' ' + (m % 12) + '개월' : '');
  function groupBy(list, f) { const m = new Map(); list.forEach(it => { const k = f(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }); return m; }
  function setNoteHtml(h) { const n = $('note'); n.innerHTML = h ? `<span class="bt">${h}</span><button type="button" class="bx" data-noteclose="1" aria-label="알림 닫기">×</button>` : ''; n.hidden = !h; }
  function setNote(t) { setNoteHtml(t ? esc(t) : ''); }
  function loadUi() { try { return JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify({ libMode: ui.libMode, libSort: ui.libSort, meetSec: ui.meetSec, topMode: ui.topMode, meetTable: !!ui.meetTable, libGroup: ui.libGroup, readSize: ui.readSize, readDark: ui.readDark, recentQ: ui.recentQ || [], fSort: ui.fSort || '' })); } catch (e) { /* 저장 못 해도 괜찮음 */ } }

  const ICON = {
    home: '<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>',
    meet: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.6.2 4.1 2 4.5 4.9"/>',
    book: '<path d="M12 6.5C10.3 5 7.8 4.5 4 4.5v14c3.8 0 6.3.5 8 2 1.7-1.5 4.2-2 8-2v-14c-3.8 0-6.3.5-8 2z"/><path d="M12 6.5v14"/>',
    topic: '<path d="M4 12.5V5a1 1 0 0 1 1-1h7.5L20 11.5 12.5 19z"/><circle cx="8.5" cy="8.5" r="1.4"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M7 14h10v6H7z"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.2 9.6"/>',
    alert: '<path d="M12 3.8 21.5 20h-19z"/><path d="M12 10v4.5M12 17.4v.1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
    chev: '<path d="m9 5 7 7-7 7"/>'
  };
  const ic = n => `<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24">${ICON[n] || ''}</svg></span>`;
  function paintIcons(root) { root.querySelectorAll('.ic[data-ic]').forEach(el => { el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[el.dataset.ic] || ''}</svg>`; el.removeAttribute('data-ic'); }); }

  // ---------- 저장소 ----------
  function loadLocal() {
    mode = 'local';
    try { items = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (e) { items = []; }
    trashed = items.filter(x => x.deletedAt); items = items.filter(x => !x.deletedAt);
    try { prefs = JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch (e) { prefs = null; }
    try { plans = JSON.parse(localStorage.getItem(PLAN_KEY) || '[]') || []; } catch (e) { plans = []; }
    setNote('지금은 이 기기의 브라우저에만 저장돼요. claude.ai에 로그인한 상태로 열면 Mac과 아이폰에서 같은 기록을 볼 수 있어요.');
    dataChanged();
  }
  function saveLocal() { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(items.concat(trashed))); } catch (e) { setNote('브라우저에 저장하지 못했어요. 저장 공간이 가득 찼을 수 있어요.'); } }
  async function initStore() {
    try {
      const c = window.claude;
      if (!c || !c.use) return loadLocal();
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      const uid = user ? await user.id() : null;
      if (!db || !uid) return loadLocal();
      col = db.collection('sermons');
      mode = 'db';
      migrateOld(db.collection('data/users/' + uid));
      // 설정은 'settings' 칸에 따로 (원고 편수·매일 가져오기와 무관)
      try { setCol = db.collection('settings'); setCol.onSnapshot(snap => { const d = snap.docs.find(x => x.id === 'mine'); prefs = d ? d.data() : null; freshMemo.clear(); if (D) renderView(); }, () => {});
        planCol = db.collection('plans'); planCol.onSnapshot(snap => { plans = snap.docs.map(x => Object.assign({}, x.data(), { id: x.id })).filter(x => x.kind === 'plan').map(x => { const c = Object.assign({}, x); delete c.kind; return c; }); if (D) renderView(); }, () => {}); } catch (e) { setCol = null; }
      loadTimer = setTimeout(() => setNote('저장된 원고를 아직 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'), 10000);
      col.onSnapshot(snap => {
        const all = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id })).filter(x => x.kind === 'sermon');
        items = all.filter(x => !x.deletedAt); trashed = all.filter(x => x.deletedAt).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
        if (!snap.metadata.fromCache) { clearTimeout(loadTimer); setNote(''); }
        dataChanged();
      }, err => { clearTimeout(loadTimer); if (!items.length) { mode = 'error'; renderView(); } setNote('저장소와 연결이 끊겼어요 (' + (err && err.code || '오류') + '). 페이지를 새로 열어 주세요.'); });
    } catch (e) { loadLocal(); }
  }
  // 처음 시험판에서 개인 칸에 저장한 원고를 sermons로 옮김
  async function migrateOld(oldCol) {
    try {
      const snap = await oldCol.get();
      if (snap.metadata.fromCache) return;
      for (const d of snap.docs) {
        const v = d.data();
        if (!v || v.kind !== 'sermon') continue;
        const ref = col.doc(d.id); const cur = await ref.get();
        if (cur.metadata.fromCache) return;
        if (!cur.exists) await ref.set(Object.assign({}, v));
        await oldCol.doc(d.id).delete();
      }
    } catch (e) { /* 옮길 것이 없음 */ }
  }
  async function putItem(it) {
    const clean = Object.assign({}, it); delete clean.id;
    clean.kind = 'sermon';
    clean.text = String(clean.text || '').slice(0, MAX_TEXT);
    clean.updatedAt = new Date().toISOString();
    if (mode === 'db') await col.doc(it.id).set(clean);
    else {
      const row = Object.assign({}, clean, { id: it.id });
      items = items.filter(x => x.id !== it.id); trashed = trashed.filter(x => x.id !== it.id);
      if (row.deletedAt) trashed.unshift(row); else items.push(row);
      saveLocal(); dataChanged();
    }
  }
  function renderTrash() {
    const t = trashed.slice(0, 50);
    $('trashCard').hidden = !t.length;
    $('trashList').innerHTML = t.map(x => `<div class="trrow"><div><b>${esc(x.title || '제목 없음')}</b><span>${esc(fmtDot(x.date || ''))} · ${esc(placeName(x))} · ${esc(String(x.deletedAt || '').slice(5, 10).replace('-', '.'))} 지움</span></div><button type="button" class="btn small" data-restore="${esc(x.id)}">되살리기</button></div>`).join('');
  }
  async function restoreItem(id) {
    const x = trashed.find(y => y.id === id); if (!x) return false;
    const copy = Object.assign({}, x); delete copy.deletedAt; await putItem(copy); return true;
  }
  // 지우기 = 저장소 안 '지운 원고'로 옮김 (기록 번호 그대로라 매일 가져오기가 다시 넣지 않음, 어느 기기에서나 되살림)
  async function removeItem(id) {
    const it = items.find(x => x.id === id); if (!it) return;
    await putItem(Object.assign({}, it, { deletedAt: new Date().toISOString() }));
  }


  // ---------- 분류 ----------
  const SECS = { parish: '교구모임', campus: '대학선교부', school: '교회학교', sunday: '주일 설교', other: '그 외' };
  const SK = Object.keys(SECS);
  const MAPC = { parish: 'p', campus: 'k', school: 'h', sunday: 's', other: 'o' };
  // 교회학교 공과 반: 중등부터 고등 순서 (사용자가 2026-12-31 정함)
  const SC_ORDER = ['중믿음', '중소망', '중사랑', '고믿음', '고소망', '고사랑'];
  const SC_GRADE = { 중믿음: '중1', 중소망: '중2', 중사랑: '중3', 고믿음: '고1', 고소망: '고2', 고사랑: '고3' };
  // 구분 규칙은 extract.js 한 곳에 (매일 가져오기도 같은 규칙)
  const SCHOOL_RE = X.SCHOOL_RE || /교회학교|공과|초등교사|고3\s*수련회|(^|[\s(])[중고](믿음|소망|사랑)/;
  const CAMPUS_X = X.CAMPUS_X || /비[젼전]팀|신앙학습반|하나부|차장단|찬양팀|교무팀|주일\s*청년\s*교제|토요\s*교제|사무엘\s*학교|경건부/, YOUTH_X = X.YOUTH_X || /청년/, SUNDAY_CH = X.SUNDAY_CH || /^(옥천|단양)교회$/; // 대학선교부 말씀 (소속이 청년회로 적힌 것 포함)
  const KINDS = ['구역모임', '조모임', '교구임원모임', '기타'];
  function classify(it) {
    const g = it.group || '', m = it.meeting || '', t = g + ' ' + m;
    let sec = it.cat;
    const sunday = (((/교회$/.test(g) && /주일/.test(t)) || /주일\s*(설교|말씀)/.test(t)) && !/주일학교|청년|소집회/.test(t)) || SUNDAY_CH.test(g); // 옥천교회·단양교회 말씀은 모두 주일 설교 (사용자 말)
    const union = /(남동|남서|북동|북서|동|서|남|북|중)부\s*연합/.test(t) && !/교구|조모임|구역/.test(t);
    if (!SECS[sec]) sec = SUNDAY_CH.test(g) ? 'sunday' : (/대학선교부|대학부|대학생|캠퍼스/.test(t) || union || CAMPUS_X.test(t) || (YOUTH_X.test(t) && !/교구/.test(t))) ? 'campus' : sunday ? 'sunday' : (/교구/.test(t) || /구역|조모임|\d{3}조/.test(m)) ? 'parish' : SCHOOL_RE.test(t) ? 'school' : 'other';
    let kind = '';
    // 교회학교: '중믿음 공과'·'공과 중믿음 (중2)'·'중믿음'은 한 반으로, 반 공과와 '중2 공과'는 '공과' 묶음
    let sname = '';
    if (sec === 'school') { const c = t.match(/[중고](믿음|소망|사랑)/), gn = c ? null : t.match(/([중고])\s*([123])\s*(공과|\))/); sname = c ? c[0] : gn ? SC_ORDER[(gn[1] === '고' ? 3 : 0) + (+gn[2]) - 1] : /초등교사/.test(t) ? '초등교사' : /고3\s*수련회/.test(t) ? '고3 수련회' : (m || g || '모임 미정').replace(/\s+/g, ' ').trim(); kind = c || gn ? '공과' : '기타'; }
    if (sec === 'parish') kind = /임원/.test(m) ? '교구임원모임' : /구역/.test(m) ? '구역모임' : /조모임|\d{3}조/.test(m) ? '조모임' : '기타';
    const place = sec === 'parish' ? (/교구$/.test(g) ? g : (g || '교구 미정')) : '';
    const church = sec === 'sunday' ? (g || m || '교회 미정') : '';
    const name = sec === 'parish' ? (m || '모임 미정') : sec === 'sunday' ? church : sec === 'campus' ? (m.replace(/비전팀/, '비젼팀') || '모임 미정') : sec === 'school' ? sname : (meetKey(it) || '모임 미정');
    return { sec, kind, place, name, key: sec + '|' + place + '|' + name };
  }
  const C = it => (D && D.cls.get(it.id)) || classify(it);
  const C0 = (cls, it) => cls.get(it.id) || classify(it);
  const numbered = n => /^\d{3}/.test(n || '');
  // 같은 차례로 돌리는 모임인지: 같은 구분·교구·종류, 번호 붙은 구역·조는 번호 붙은 것끼리
  // 같은 차례로 도는 모임: 같은 교구·같은 종류이고, 번호 모임이면 앞 두 자리(예: 56x, 61x)가 같은 것만
  const series = n => numbered(n) ? String(n).slice(0, 2) : '';
  // 교구에서는 번호 붙은 구역·조모임만 차례로 돎 (임원모임·수련회처럼 번호 없는 모임은 차례가 없음 · 기록으로 확인)
  const peerOf = (a, b) => a.sec === b.sec && a.sec !== 'school' && (a.sec !== 'parish' || (a.place === b.place && a.kind === b.kind && numbered(a.name) && numbered(b.name) && series(a.name) === series(b.name)));
  const metaLine = it => { const c = C(it); return [c.sec === 'parish' ? c.place : c.sec === 'campus' ? '대학선교부' : c.sec === 'school' ? '교회학교' : '', c.sec === 'parish' || c.sec === 'campus' ? c.name : placeName(it), it.area].filter(Boolean).join(' · '); };
  const userTopics = it => it.topicsBy === 'user' && Array.isArray(it.topics);
  const guessed = it => !userTopics(it) && !!it.needsText;
  function topicsRaw(it) { if (userTopics(it)) return it.topics; if (it.needsText) return X.topicsOf('', it.title); return (Array.isArray(it.topics) && it.topics.length) ? it.topics : X.topicsOf(it.text, it.title); }
  const topicsOfItem = it => (D && D.tp.get(it.id)) || topicsRaw(it);
  const peopleOfItem = it => (D && D.pp.get(it.id)) || X.peopleOf(it.text, it.title);
  // 제목 비슷한 정도 (두 글자씩 겹침, 0~1)
  const normT = t => String(t || '').replace(/\([^)]*\)/g, ' ').replace(/[^가-힣A-Za-z0-9]/g, '').toLowerCase();
  function bigrams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; }
  function titleSim(a, b) {
    a = normT(a); b = normT(b); if (!a || !b) return 0; if (a === b) return 1;
    const [sh, lo] = a.length <= b.length ? [a, b] : [b, a];
    if (sh.length >= 3 && lo.includes(sh) && sh.length / lo.length >= 0.4) return 0.9;
    const A = bigrams(a), B = bigrams(b); let n = 0, ta = 0, tb = 0;
    A.forEach(v => ta += v); B.forEach(v => tb += v);
    A.forEach((v, k) => { n += Math.min(v, B.get(k) || 0); });
    return ta + tb ? 2 * n / (ta + tb) : 0;
  }
  const SIM = 0.6;
  // 초성
  const CHO_ALL = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const choOf = s => [...String(s || '')].map(c => { const k = c.charCodeAt(0); return k >= 0xac00 && k <= 0xd7a3 ? CHO_ALL[Math.floor((k - 0xac00) / 588)] : c; }).join('').replace(/\s+/g, '');

  // 데이터가 바뀔 때마다 한 번 계산
  function derive() {
    const list = items.slice().sort(byDateDesc);
    const cls = new Map(list.map(it => [it.id, classify(it)]));
    const years = [...new Set(list.map(yearOf).filter(Boolean))].sort().reverse();
    const meets = new Map();
    for (const it of list) {
      const c = cls.get(it.id);
      if (!meets.has(c.key)) meets.set(c.key, Object.assign({}, c, { arr: [], areas: new Set() }));
      const g = meets.get(c.key); g.arr.push(it); if (it.area) g.areas.add(it.area);
    }
    const byDay = groupBy(list.filter(it => isDate(it.date)), it => it.date);
    // 주제·성경 인물·찾기용 글은 쓸 때 셈 (본문이 많아도 첫 화면을 늦추지 않게)
    const byId = new Map(list.map(it => [it.id, it]));
    const lazy = f => { const m = new Map(); return { get: id => { if (!m.has(id)) { const it = byId.get(id); m.set(id, it ? f(it) : undefined); } return m.get(id); } }; };
    const tp = lazy(topicsRaw), pp = lazy(it => X.peopleOf(it.text, it.title));
    const hay = lazy(it => hayRaw(it, tp.get(it.id), pp.get(it.id)));
    const cho = lazy(it => choOf(it.title) + '|' + choOf(C0(cls, it).name));
    const nameAt = new Map(); for (const m of meets.values()) { const k = m.name; if (!nameAt.has(k)) nameAt.set(k, new Set()); nameAt.get(k).add(m.place || m.arr[0].group || m.sec); }
    const dupName = new Set([...nameAt].filter(([, v]) => v.size > 1).map(([k]) => k));
    let sidx = null; // 찾기용 칸은 처음 찾을 때 만듦(여는 속도 유지)
    // 새로 들어옴: 처음 한꺼번에 넣은 날 뒤에, 최근 7일 안에 들어온 원고 (매일 가져오기가 남기는 addedAt만 씀)
    const addDays = list.map(x => String(x.addedAt || '').slice(0, 10)).filter(isDate).sort();
    const firstDay = addDays[0] || '', since7 = (() => { const d = new Date(); d.setDate(d.getDate() - 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const newList = list.filter(x => { const a = String(x.addedAt || '').slice(0, 10); return isDate(a) && a > firstDay && a >= since7; }).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
    const titleN = new Map(); list.forEach(x => { const k = squash(x.title); if (k) titleN.set(k, (titleN.get(k) || 0) + 1); });
    return { list, cls, years, meets, byDay, tp, pp, hay, cho, dupName, titleN, newList, newIds: new Set(newList.map(x => x.id)), nameOnly: list.filter(x => x.needsText).length,
      get sidx() { return sidx || (sidx = S.index(list, { X, C: it => cls.get(it.id), topics: it => tp.get(it.id), people: it => pp.get(it.id), secLabel: k => SECS[k], fmtDot })); } };
  }

  // ---------- 상태 ----------
  const saved = loadUi();
  const ui = { readDark: !!saved.readDark, readSize: Math.min(3, Math.max(0, saved.readSize | 0)), libGroup: saved.libGroup !== false, recentQ: Array.isArray(saved.recentQ) ? saved.recentQ.slice(0, 8) : [], fSort: saved.fSort === 'date' ? 'date' : '', fSec: '', fYear: '', view: 'home', mapYear: '', meetSec: SECS[saved.meetSec] ? saved.meetSec : 'parish', meet: null, libSec: '', libYear: null, libMode: ['date', 'title', 'ref'].includes(saved.libMode) ? saved.libMode : 'date', libSort: saved.libSort || 'recent', topMode: saved.topMode === 'person' ? 'person' : 'topic', meetTable: !!saved.meetTable, topSec: '', topYear: '', topic: null, mt: '', sheet: null, edit: false, mineM: '', mineAll: false, mineSec: '', planMeet: '', planEdit: '' };
  const VIEWS = [['home', '홈', 'home'], ['find', '찾기', 'search'], ['meetings', '모임', 'meet'], ['library', '말씀', 'book'], ['topics', '주제', 'topic'], ['year', '한 해', 'cal'], ['add', '원고 넣기', 'upload'], ['mine', '아직 안 한 말씀', 'meet'], ['plan', '준비하는 말씀', 'cal']];
  const NAV = VIEWS.filter(([v]) => v !== 'topics' && v !== 'mine' && v !== 'plan'); // 주제는 말씀 안 '주제별'로
  const navOf = v => v === 'topics' ? 'library' : v === 'mine' || v === 'plan' ? 'home' : v;

  // ---------- 공통 조각 ----------
  function row(it, opt = {}) {
    const c = C(it);
    const y = opt.year ? `${yearOf(it)} ${isDate(it.date) ? dow(it.date) : ''}` : (isDate(it.date) ? dow(it.date) + '요일' : '');
    return `<button type="button" class="row" data-id="${esc(it.id)}"><span class="when"><b>${esc(md(it.date))}</b><small>${esc(y)}</small></span>
      <span><span class="t">${D && D.newIds && D.newIds.has(it.id) ? '<em class="newtag">새로</em>' : ''}${esc(it.title || '제목 없음')}</span>${opt.inMeet ? (it.area ? `<span class="m">${esc(it.area)}</span>` : '') : `<span class="m"><i class="dot d-${c.sec}"></i>${esc(metaLine(it))}</span>`}</span>
      ${it.main && !opt.noRef ? `<span class="ref">${esc(it.main)}</span>` : '<span></span>'}</button>`;
  }
  const rows = (list, opt) => `<div class="rows">${list.map(it => row(it, opt)).join('')}</div>`;
  function matchBtn(it, tags) {
    return `<button type="button" class="match" data-id="${esc(it.id)}"><span class="t">${esc(it.title || '제목 없음')}</span><span class="m"><i class="dot d-${C(it).sec}"></i>${esc(fmtDot(it.date))} · ${esc(metaLine(it))}${it.main ? ` <span class="ref">${esc(it.main)}</span>` : ''}${(tags || []).map(t => `<span class="tag ${/같은 본문|같은 제목/.test(t) ? 'hit' : 'warn'}">${esc(t)}</span>`).join('')}</span></button>`;
  }
  const verdict = (kind, title, text) => `<div class="verdict ${kind}">${ic(kind === 'ok' ? 'ok' : kind === 'hit' ? 'alert' : 'info')}<div><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}</div></div>`;
  function selOptions(sel, years, cur, all) { sel.innerHTML = `<option value="">${all}</option>` + years.map(y => `<option value="${esc(y)}"${y === cur ? ' selected' : ''}>${esc(y)}년</option>`).join(''); }
  function secChips(el, counts, cur, attr) {
    el.innerHTML = [['', '전체']].concat(Object.entries(SECS)).map(([v, l]) => `<button type="button" class="chip" data-${attr}="${v}" aria-pressed="${cur === v}">${v ? `<i class="sw d-${v}"></i>` : ''}${l}<small>${v ? (counts[v] || 0) : Object.values(counts).reduce((a, b) => a + b, 0)}</small></button>`).join('');
  }
  const hayRaw = (it, tps, pps) => squash([it.date, fmtDot(it.date), it.group, it.meeting, it.area, it.title, it.main, it.people, (it.keywords || []).join(' '), (tps || []).join(' '), (pps || []).join(' '), (it.refs || []).join(' '), it.text].join(' '));
  const terms = q => String(q || '').trim().split(/\s+/).filter(Boolean).map(squash);
  // 찾기: 낱말(띄어쓰기 무시), 초성(ㅅㄹㄱㄱㅅ), 성경 구절(잠 3:5, 잠언 3장)
  const find = q => S.search(D.sidx, q, { X, today: todayStr() });
  if (window.__TEST) window.__S = { find, old: q => findAllOld(q), D: () => D, read: t => readHtml(t) };
  function findAll(q) {
    if (!String(q || '').trim()) return D.list;
    const ids = new Set(find(q).results.map(r => r.it.id));
    return D.list.filter(it => ids.has(it.id));
  }
  function findAllOld(q) {
    q = String(q || '').trim(); if (!q) return D.list;
    if (/^[ㄱ-ㅎ\s]+$/.test(q)) { const c = q.replace(/\s+/g, ''); return D.list.filter(it => D.cho.get(it.id).includes(c)); }
    const ref = /\d/.test(q) ? X.parseRef(q) : null;
    if (ref) return D.list.filter(it => X.overlap(ref, X.parseRef(it.main || '')) >= 1 || (it.refs || []).some(r => X.overlap(ref, X.parseRef(r)) === 2));
    const t = terms(q);
    return D.list.filter(it => { const h = D.hay.get(it.id); return t.every(x => h.includes(x)); });
  }

  // ---------- 겹침 확인 ----------
  // 제목만으로 겹침 확인: 같은 제목 → 비슷한 제목 → 낱말이 겹치는 제목. fixedKey가 있으면 그 모임 기록을 먼저 봄
  function checkHtml(title, fixedKey) {
    title = (title || '').trim();
    if (!title) return '';
    const tKey = squash(title), tWords = new Set(title.match(/[가-힣A-Za-z0-9]{2,}/g) || []);
    const kind = it => { if (squash(it.title) === tKey) return 3; if (titleSim(title, it.title) >= SIM) return 2; if (tWords.size && (it.keywords || []).concat(String(it.title || '').match(/[가-힣]{2,}/g) || []).some(w => tWords.has(w))) return 1; return 0; };
    const hits = D.list.map(it => ({ it, k: kind(it) })).filter(x => x.k).sort((a, b) => b.k - a.k || byDateDesc(a.it, b.it));
    const LAB = { 3: '같은 제목', 2: '비슷한 제목', 1: '낱말이 겹침' };
    const pl = x => `<button type="button" class="tp" data-id="${esc(x.it.id)}"><i class="dot d-${C(x.it).sec}"></i>${esc(placeName(x.it))} <small>${esc(yearOf(x.it).slice(2))}.${esc(md(x.it.date))}</small></button>`;
    const grp = (g, max) => `<div class="mgrp"><div class="tt"><button type="button" class="tti" data-id="${esc(g[0].it.id)}">${esc(g[0].it.title || '제목 없음')}</button><span class="rs">${LAB[g[0].k]}</span>${g.length > 1 ? `<span class="hint">${g.length}번</span>` : ''}</div><div class="tps">${g.slice(0, g.length <= max + 2 ? g.length : max).map(pl).join('')}${g.length > max + 2 ? `<span class="hint">외 ${g.length - max}곳</span>` : ''}</div></div>`;
    const groups = list => [...groupBy(list, x => squash(x.it.title) || x.it.id).values()];
    let h = '';
    if (fixedKey) {
      const m = D.meets.get(fixedKey), here = hits.filter(x => C(x.it).key === fixedKey), there = hits.filter(x => C(x.it).key !== fixedKey);
      if (here.some(x => x.k === 3)) h += verdict('hit', '이 모임에서 이미 전한 말씀이에요', '');
      else if (here.some(x => x.k === 2)) h += verdict('warn', '이 모임에서 제목이 비슷한 말씀을 전했어요', '같은 말씀인지 확인해 보세요.');
      else {
        // 같은 번호의 구역모임·조모임은 듣는 분이 겹칠 수 있음 (짐작이라 막지 않고 노란 안내만)
        const num = m && m.sec === 'parish' ? (m.name.match(/^(\d{3})/) || [])[1] : '';
        const sib = num ? there.filter(x => x.k >= 2 && (() => { const c = C(x.it); return c.sec === 'parish' && c.place === m.place && c.key !== m.key && c.name.startsWith(num); })()) : [];
        if (sib.length) { const x = sib[0]; h += verdict('warn', `같은 번호 ${C(x.it).name}에서 ${md(x.it.date)}에 ${x.k === 3 ? '같은 제목으로' : '비슷한 제목으로'} 전했어요`, `이 모임에서는 아직이에요. ${m.name}과 듣는 분이 겹칠 수 있으니 확인해 보세요.`); }
        else h += verdict('ok', '이 모임에서는 같거나 비슷한 제목이 없어요', `${m ? m.arr.length : 0}편을 모두 확인했어요.`);
      }
      const hs = here.filter(x => x.k >= 2);
      if (hs.length) h += groups(hs).map(g => grp(g, 12)).join('');
      const ts = groups(there.filter(x => x.k >= 2));
      if (ts.length) h += `<p class="subh">다른 곳에서 전한 같거나 비슷한 제목</p>` + ts.slice(0, 3).map(g => grp(g, 8)).join('') + (ts.length > 3 ? `<details class="more2"><summary>${ts.length - 3}가지 더 보기</summary><div class="prepout">${ts.slice(3, 20).map(g => grp(g, 8)).join('')}</div></details>` : '');
      return h;
    }
    const same = hits.filter(x => x.k === 3), sim = groups(hits.filter(x => x.k === 2)), word = groups(hits.filter(x => x.k === 1));
    if (same.length) { const places = new Set(same.map(x => C(x.it).key)).size; h += `<div class="mgrp hitgrp"><div class="tt">${ic('info')}<b>이 제목으로 ${places}곳에서 전했어요</b><span class="hint">가장 최근 ${esc(placeName(same[0].it))} · ${esc(fmtDot(same[0].it.date))}</span></div><div class="tps">${same.slice(0, 30).map(pl).join('')}</div></div>`; }
    else if (sim.length) h += verdict('warn', '같은 제목은 없고, 비슷한 제목이 있어요', '같은 말씀인지 확인해 보세요.');
    else h += verdict('ok', '같거나 비슷한 제목으로 전한 말씀이 없어요', '');
    const mk = new Set(mineList().map(m => m.key)), inMine = hits.filter(x => x.k >= 2 && mk.has(C(x.it).key));
    if (inMine.length) h += `<p class="minehit">${ic('meet')}<span>맡은 모임 중 ${esc([...new Map(inMine.map(x => [C(x.it).key, `${C(x.it).name} ${md(x.it.date)}`])).values()].slice(0, 4).join(', '))}${inMine.length > 4 ? ' 외' : ''}에서 ${inMine.some(x => x.k === 3) ? '전했어요' : '비슷한 제목으로 전했어요'}</span></p>`;
    else if (mk.size && (same.length || sim.length)) h += `<p class="minehit ok">${ic('ok')}<span>맡은 모임에서는 아직 전하지 않았어요</span></p>`;
    if (sim.length) h += `<p class="subh">비슷한 제목 ${sim.length}가지</p>` + sim.slice(0, 4).map(g => grp(g, 8)).join('') + (sim.length > 4 ? `<details class="more2"><summary>${sim.length - 4}가지 더 보기</summary><div class="prepout">${sim.slice(4, 20).map(g => grp(g, 8)).join('')}</div></details>` : '');
    if (word.length) h += `<details class="more2"><summary>낱말이 겹치는 제목 ${word.length}가지</summary><div class="prepout">${word.slice(0, 20).map(g => grp(g, 6)).join('')}</div></details>`;
    return h;
  }

  // ---------- 메뉴 ----------
  function renderNav() {
    const n = { home: '', meetings: D.meets.size, library: items.length, topics: '', add: pending.filter(p => p.status === 'ready' && p.include).length || '' };
    const cur = navOf(ui.view);
    $('nav').innerHTML = NAV.map(([v, l, i]) => `<a href="#${v}" data-v="${v}"${cur === v ? ' aria-current="page"' : ''}>${ic(i)}${l}<span class="n">${n[v] || ''}</span></a>`).join('');
    $('tabbar').innerHTML = NAV.map(([v, l, i]) => `<a href="#${v}" data-v="${v}"${cur === v ? ' aria-current="page"' : ''}>${ic(i)}<span>${v === 'add' ? '넣기' : l}</span></a>`).join('');
    const ty = todayStr().slice(0, 4);
    $('brandSub').textContent = items.length ? `${items.length}편 · ${(n => n ? `${ty}년 ${n}편` : `${ty}년 아직 없음`)(items.filter(x => yearOf(x) === ty).length)}` : (mode === 'loading' ? '불러오는 중' : '아직 원고 없음');
  }

  // ---------- 홈 ----------
  function renderHome() {
    const ty = todayStr().slice(0, 4);
    const td = todayStr(); $('h-home').textContent = `${+td.slice(5, 7)}월 ${+td.slice(8, 10)}일 ${dow(td)}요일`;
    $('homeLead').textContent = !items.length ? (mode === 'error' ? '원고를 불러오지 못했어요' : mode === 'loading' ? '원고를 불러오는 중이에요' : '아직 원고가 없어요. 한글이나 워드 원고를 넣어 시작해 보세요.') :
      (() => { const n = items.filter(x => yearOf(x) === ty).length; if (n) return `올해 ${n}편을 전했어요 · 모두 ${items.length}편, 모임 ${D.meets.size}곳`;
        const py = D.years.find(y => y < ty); return `${ty}년은 아직 기록이 없어요${py ? ` · ${py}년 ${items.filter(x => yearOf(x) === py).length}편` : ''} · 모두 ${items.length}편`; })();
    $('homeEmpty').hidden = !!items.length; $('homeBody').hidden = !items.length;
    if (!items.length) {
      $('homeBody').hidden = true;
      $('homeEmpty').innerHTML = mode === 'error' ? '<div class="empty"><b>원고를 불러오지 못했어요</b>인터넷 연결을 확인한 뒤 다시 열어 주세요. 기록은 지워지지 않았어요.<br><button type="button" class="btn primary small" data-reload="1">다시 열기</button></div>' : mode === 'loading' ? '<div class="empty"><b>원고를 불러오는 중이에요</b>잠시만 기다려 주세요.</div>' : `<div class="empty"><b>아직 원고가 없어요</b><a href="#add">원고 넣기</a>에서 한글이나 워드 원고를 올리면 여기에 한 해 말씀 지도가 생겨요.</div>`;
      return;
    }
    $('recent').innerHTML = D.list.slice(0, 6).map(it => row(it, { year: true, noRef: true })).join('');
    const shown = new Set(D.list.slice(0, 6).map(x => x.id)), extra = D.newList.filter(x => !shown.has(x.id));
    $('h-recent').innerHTML = `최근 전한 말씀${D.newList.length ? ` <span class="nbadge" title="최근 7일 안에 새로 들어온 원고">새로 ${D.newList.length}</span>` : ''}`;
    $('h-recent').title = D.newList.length ? "'새로' 표시는 OneDrive에서 들어온 지 7일 동안 붙어요" : '';
    const nb = $('newIn'); nb.hidden = !extra.length;
    nb.innerHTML = extra.length ? `<div class="cardhead"><h2>새로 들어온 지난 원고</h2><span class="hint">최근 7일 · OneDrive에서</span></div><div class="rows">${extra.slice(0, 4).map(it => row(it, { year: true, noRef: true })).join('')}</div>${extra.length > 4 ? `<p class="hint">외 ${extra.length - 4}편은 말씀 목록에 '새로' 표시가 있어요.</p>` : ''}` : '';
    const fn = $('fillNote');
    fn.hidden = !D.nameOnly;
    fn.innerHTML = `${ic('info')}<span>이름만 들어온 원고가 ${D.nameOnly}편 있어요. 그 원고 파일(한글이나 워드)을 넣으면 본문과 주제가 채워져요.</span>`;
    renderMineHome(); renderPlanHome(); renderNext(); renderPrep();
    { const hl = document.querySelector('.hleft'); if (hl) { const none = [...hl.children].every(c => c.hidden); hl.hidden = none; hl.parentElement.classList.toggle('one', none); } } // 왼쪽 칸이 비면 한 칸으로
  }
  function renderYear() {
    const ty = todayStr().slice(0, 4);
    if (!items.length) { $('yearMap').innerHTML = ''; $('yearMonths').innerHTML = ''; $('mapKey').innerHTML = ''; $('yearFacts').hidden = true; $('mapYears').innerHTML = ''; $('mapTitle').textContent = mode === 'loading' ? '불러오는 중이에요' : '아직 원고가 없어요'; return; }
    if (!ui.mapYear || !D.years.includes(ui.mapYear)) ui.mapYear = D.years.includes(ty) ? ty : D.years[0];
    const y = ui.mapYear, yl = D.list.filter(it => yearOf(it) === y);
    $('yearLead').textContent = !D.years.includes(ty) ? `${ty}년 원고는 아직 없어요. ${y}년을 보여 드려요.` : '날마다 어디서 무엇을 전했는지 한 해를 한눈에 봐요.';
    $('mapTitle').textContent = `${y}년에 전한 말씀 ${yl.length}편`;
    $('mapYears').innerHTML = D.years.slice(0, 5).map(v => `<button type="button" data-year="${esc(v)}" aria-pressed="${v === y}">${esc(v)}</button>`).join('');
    let h = '';
    for (let m = 1; m <= 12; m++) {
      const dim = new Date(+y, m, 0).getDate();
      h += `<button type="button" class="ml" data-gomonth="${y}-${String(m).padStart(2, '0')}" aria-label="${y}년 ${m}월 말씀 목록 보기">${m}월</button>`;
      for (let d = 1; d <= 31; d++) {
        if (d > dim) { h += '<span class="c x"></span>'; continue; }
        const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, arr = D.byDay.get(k);
        if (!arr) { h += '<span class="c"></span>'; continue; }
        const tip = `${m}월 ${d}일 · ` + arr.map(it => `${placeName(it)} ${it.title || ''}`).join(' / ');
        h += `<button type="button" class="c ${MAPC[C(arr[0]).sec]}${arr.length > 1 ? ' m' : ''}" data-day="${k}" title="${esc(tip)}" aria-label="${esc(tip)}"></button>`;
      }
    }
    h += '<span></span><span class="dl"><span>1일</span><span>10일</span><span>20일</span><span>31일</span></span>';
    $('yearMap').innerHTML = h;
    $('yearMonths').innerHTML = Array.from({ length: 12 }, (_, i) => { const mm = String(i + 1).padStart(2, '0'); const ml = yl.filter(it => (it.date || '').slice(5, 7) === mm).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      return `<button type="button" class="ym" data-gomonth="${esc(y)}-${mm}" aria-label="${i + 1}월 ${ml.length}편, 그달 말씀 목록 보기"><b>${i + 1}월</b><span class="ydots">${ml.map(it => `<i class="dot d-${C(it).sec}"></i>`).join('')}</span><span class="yn">${ml.length ? ml.length + '편' : ''}</span></button>`; }).join('');
    const cnt = yl.reduce((o, it) => { const s = C(it).sec; o[s] = (o[s] || 0) + 1; return o; }, {});
    $('mapKey').innerHTML = SK.map(s => `<a href="#library" class="s-${s}" data-goSec="${s}" data-goYear="${esc(y)}"><span><i class="dot d-${s}"></i>${SECS[s]}</span><b>${cnt[s] || 0}편</b></a>`).join('');
    renderYearFacts(y, yl);
  }
  function renderYearFacts(y, yl) {
    const box = $('yearFacts'); if (!box) return;
    if (yl.length < 5) { box.hidden = true; return; }
    const top = (arr, f) => { const o = new Map(); arr.forEach(it => [...new Set(f(it))].forEach(k => k && o.set(k, (o.get(k) || 0) + 1))); return [...o.entries()].sort((a, b) => b[1] - a[1] || ko(a[0], b[0])); };
    const mc = Array.from({ length: 12 }, (_, i) => yl.filter(it => isDate(it.date) && +it.date.slice(5, 7) === i + 1).length);
    const mmax = Math.max(1, ...mc);
    const tg = [...groupBy(yl, it => squash(it.title) || '_' + it.id).values()];
    const many = tg.filter(a => a.length > 1).sort((a, b) => b.length - a.length || byDateDesc(a[0], b[0]));
    const once = tg.filter(a => a.length === 1);
    const meets = top(yl, it => [C(it).key]); const m0 = meets[0] && D.meets.get(meets[0][0]);
    const uniq = tg.map(a => a[0]);
    const tps = top(uniq, topicsOfItem).slice(0, 3);
    const lk = (arr, attr) => arr.map(([k]) => `<button type="button" class="lnk" ${attr}="${esc(k)}">${esc(k)}</button>`).join(', ');
    const curM = y === todayStr().slice(0, 4) ? +todayStr().slice(5, 7) : 12;
    box.hidden = false;
    box.innerHTML = `<h3>${esc(y)}년 돌아보기</h3>
      <div class="yrgrid">
        <div><p class="subh">달별로 전한 말씀</p><div class="yrbars" role="img" aria-label="달별 편수 ${mc.map((n, i) => `${i + 1}월 ${n}`).join(', ')}">${mc.map((n, i) => `<div class="yc${i + 1 > curM ? ' fut' : ''}"><b>${n || ''}</b><div class="trk"><i data-n="${n}" style="height:${(n / mmax * 100).toFixed(2)}%"></i></div><span>${i + 1}</span></div>`).join('')}</div></div>
        <div><p class="subh">가장 많이 전한 말씀</p>${many.length ? `<ol class="yrtop">${many.slice(0, 5).map(a => `<li><button type="button" class="lnk" data-id="${esc(a[0].id)}">${esc(a[0].title || '제목 없음')}</button><span>${a.length}번</span></li>`).join('')}</ol>` : '<p class="hint">같은 말씀을 두 번 전한 적이 없어요.</p>'}</div>
      </div>
      ${(() => { const py = String(+y - 1), pl = D.list.filter(it => yearOf(it) === py && isDate(it.date)); if (!pl.length) return '';
        const firstMD = pl.map(it => it.date.slice(5)).sort()[0], endMD = y === todayStr().slice(0, 4) ? todayStr().slice(5) : '12-31';
        const inR = it => isDate(it.date) && it.date.slice(5) >= firstMD && it.date.slice(5) <= endMD;
        const a = yl.filter(inR), b = pl.filter(inR); if (!b.length) return '';
        const md2 = v => `${+v.slice(0, 2)}월 ${+v.slice(3)}일`, df = a.length - b.length;
        const sec = Object.keys(SECS).map(k => [k, a.filter(it => C(it).sec === k).length, b.filter(it => C(it).sec === k).length]).filter(x => x[1] || x[2]);
        return `<div class="yrcmp"><p class="subh">지난해와 같은 기간 비교 · ${md2(firstMD)}~${md2(endMD)}</p><p><b>${esc(y)}년 ${a.length}편</b> · ${esc(py)}년 ${b.length}편 <span class="${df >= 0 ? 'up' : 'down'}">${df >= 0 ? '+' : ''}${df}편</span></p><div class="yrcs">${sec.map(([k, n1, n2]) => `<span><i class="dot d-${k}"></i>${SECS[k]} ${n1} <small>(${n2})</small></span>`).join('')}</div>${firstMD > '01-01' ? `<p class="hint">${esc(py)}년 기록이 ${md2(firstMD)}부터 있어서 그날부터 같은 기간끼리만 비교해요. 괄호 안이 ${esc(py)}년이에요.</p>` : `<p class="hint">괄호 안이 ${esc(py)}년이에요.</p>`}</div>`; })()}
      <p class="yrfoot">말씀 ${tg.length}가지 중 <b>${once.length}가지는 한 번만</b> 전했어요.${m0 ? ` 가장 자주 간 곳은 <button type="button" class="lnk" data-meet="${esc(m0.key)}">${esc(meetLabel(m0))}</button>(${meets[0][1]}번)이에요.` : ''}${tps.length ? ` 많이 다룬 주제는 ${lk(tps, 'data-topicgo')}.` : ''}</p>`;
  }

  // 지난 간격으로 짐작한 "곧 돌아올 모임"과 그 모임에서 아직 안 한 말씀
  const dayN = d => Date.parse(d + 'T00:00:00') / 864e5;
  // 한 곳에서만 계산: 모임의 '보통 간격'(지난 간격들의 가운데값)과 '아직 안 한 말씀'
  // 셈법 비교(연구/간격 셈법 비교.js): 다음 날 짐작이 7일 안에 맞은 비율 전체 가운데값 32%, 최근 7번 가운데값 29%, 전체 평균 20%
  const gapMemo = new Map(), GAP_MIN = 5;
  function meetGap(m) {
    const k = m.key + '|' + todayStr() + '|' + m.arr.length; if (gapMemo.has(k)) return gapMemo.get(k);
    const t = dayN(todayStr());
    const ds = [...new Set(m.arr.map(x => x.date).filter(isDate))].sort().map(dayN).filter(d => d <= t);
    const gaps = ds.map((d, i, a) => i ? d - a[i - 1] : 0).slice(1).filter(g => g > 0).sort((a, b) => a - b);
    // 기록이 다섯 번이 안 되면 보통 간격을 내지 않음. 실제 기록으로 재 보니 다음 날짜가 맞은 비율이 기록 3번 26%, 4번 33%, 5번 38%, 6번 이상 48%
    const r = { n: ds.length, g: gaps.length && ds.length >= GAP_MIN ? gaps[Math.floor(gaps.length / 2)] : null, last: ds.length ? ds[ds.length - 1] : null };
    r.since = r.last === null ? null : t - r.last;
    gapMemo.set(k, r); return r;
  }
  const gapWord = d => d < 10 ? Math.max(1, Math.round(d)) + '일' : d < 45 ? Math.round(d / 7) + '주' : Math.round(d / 30.44) + '개월';
  const nyMemo = new Map();
  function notYetFor(m, max) {
    const key = m.key + '|' + D.list.length;
    if (!nyMemo.has(key)) {
      const peers = [...D.meets.values()].filter(p => p.key !== m.key && peerOf(p, m));
      const here = new Set(m.arr.map(it => squash(it.title))), hereT = m.arr.map(it => it.title).filter(Boolean);
      const notYet = new Map(), simSeen = new Map();
      const nearHere = t => { if (!simSeen.has(t)) simSeen.set(t, hereT.find(h => titleSim(h, t) >= SIM) || ''); return simSeen.get(t); };
      peers.forEach(p => p.arr.forEach(it => { const k = squash(it.title); if (!k || here.has(k) || nearHere(it.title)) return; if (!notYet.has(k)) notYet.set(k, { it, n: 0, places: new Set() }); const o = notYet.get(k); o.n++; o.places.add(meetLabel(p)); if (byDateDesc(it, o.it) < 0) o.it = it; }));
      nyMemo.set(key, { peers: peers.length, list: [...notYet.values()].sort((a, b) => b.places.size - a.places.size || byDateDesc(a.it, b.it)) });
    }
    const r = nyMemo.get(key); return max === undefined ? r : r.list.slice(0, max);
  }

  function renderNext() {
    const card = $('nextCard'); if (!card) return;
    // '다음에 갈 모임' 대신 구분별 정리 (사용자 말, 2027-01-01: 지금의 말씀과 모임을 잘 정리)
    $('h-next').textContent = '구분별로 보기'; const hh = card.querySelector('.cardhead .hint'); if (hh) hh.textContent = '누르면 그 구분의 모임 목록';
    const all = [...D.meets.values()], ty = todayStr().slice(0, 4);
    $('nextOut').innerHTML = `<div class="secseg secsum">${SK.map(k => { const ms = all.filter(m => m.sec === k), n = ms.reduce((a, m) => a + m.arr.length, 0), ny = ms.reduce((a, m) => a + m.arr.filter(it => yearOf(it) === ty).length, 0); return `<button type="button" class="s-${k}" data-gosec="${k}"><span>${SECS[k]}</span><b>${n}편</b><small>${k === 'sunday' ? '교회' : '모임'} ${ms.length}곳${ny ? ` · ${ty}년 ${ny}편` : ''}</small></button>`; }).join('')}</div>`;
    card.hidden = !items.length; return;
    const t = dayN(todayStr()); const mineK = new Set(mineList().map(m => m.key));
    $('h-next').textContent = '다음에 갈 모임';
    const rows = [];
    for (const m of D.meets.values()) {
      if (m.sec !== 'parish' && m.sec !== 'campus') continue;
      if (mineK.has(m.key)) continue;
      const G = meetGap(m);
      if (G.n < 3 || G.g === null || G.since > 120 || G.g > 60) continue;
      rows.push({ m, g: G.g, last: G.last, since: G.since, r: G.since / G.g });
    }
    rows.sort((a, b) => b.r - a.r || b.since - a.since);
    const top = rows.slice(0, 5);
    card.hidden = false; if (!top.length) { $('nextOut').innerHTML = '<p class="hint">보통 간격을 알 만큼 기록이 쌓인 모임이 아직 없어요.</p><a class="nentry" href="#mine"><span>모임을 골라 아직 안 한 말씀 보기</span>' + ic('chev') + '</a>'; return; }
    const wk = gapWord;
    $('nextOut').innerHTML = top.map(r => { const sug = notYetFor(r.m, 3);
      return `<div class="nrow"><button type="button" class="nhead" data-meet="${esc(r.m.key)}"><i class="dot d-${r.m.sec}"></i><b>${esc(meetLabel(r.m))}</b><span class="nwhen">${esc(agoText(r.m.arr[0].date))} · 보통 ${wk(r.g)}마다</span></button>
        ${sug.length ? `<p class="nsug">아직 안 한 말씀 <button type="button" class="lnk" data-id="${esc(sug[0].it.id)}">${esc(sug[0].it.title)}</button>${sug.length > 1 ? ` <span class="nw">외 ${sug.length - 1}편</span>` : ''}</p>` : `<p class="nsug none">같은 차례 모임의 말씀은 여기서도 다 전했어요</p>`}</div>`; }).join('') + `<a class="nentry" href="#mine"><span>모임을 골라 아직 안 한 말씀 보기</span>${ic('chev')}</a>`;
  }
  // ---------- 내가 맡은 모임 ----------
  // 앱이 고른 모임(처음 값): 서초교구 341~344의 구역모임·조모임 (사용자가 바꾸면 그 값을 씀)
  const MINE_RE = /^34[1-4](구역|조)모임$/;
  function defaultMine() { return [...D.meets.values()].filter(m => m.sec === 'parish' && m.place === '서초교구' && MINE_RE.test(m.name)).map(m => m.key); }
  // '내가 맡은 모임'·'다른 모임' 나눔은 쓰지 않음 (사용자 말, 2027-01-01). 저장된 값은 지우지 않고 그대로 둠
  function mineList() { return []; }
  const chosenMine = () => !!(prefs && !prefs.def && Array.isArray(prefs.mine));
  const isMine = m => !!m && mineList().some(x => x.key === m.key);
  async function saveMine(keys) {
    // 전에 맡은 모임: 뺀 모임은 기간(넣은 날~뺀 날, 모르면 비움)과 함께 남김
    const td = todayStr(), before = mineList().map(m => m.key), next = keys ? [...new Set(keys)] : defaultMine();
    const since = Object.assign({}, prefs && prefs.since), past = (prefs && Array.isArray(prefs.past) ? prefs.past : []).slice();
    before.filter(k => !next.includes(k)).forEach(k => { past.unshift({ key: k, from: since[k] || '', to: td }); delete since[k]; });
    next.filter(k => !before.includes(k)).forEach(k => { since[k] = td; });
    const base = { since, past: past.slice(0, 60), at: new Date().toISOString() };
    const v = keys ? Object.assign({ mine: next }, base) : Object.assign({ mine: [], def: true }, base); // def = 앱이 고른 모임
    const was = prefs; prefs = v; freshMemo.clear(); renderView();
    try { if (mode === 'db' && setCol) await setCol.doc('mine').set(v); else localStorage.setItem(PREF_KEY, JSON.stringify(v)); return true; }
    catch (e) { prefs = was; freshMemo.clear(); renderView(); setNote('맡은 모임을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요. 바꾼 것은 되돌렸어요.'); return false; }
  }
  function mineSummary(ms) {
    const pl = [...new Set(ms.map(m => m.place || SECS[m.sec]))];
    const nums = ms.map(m => (m.name.match(/^(\d{3})/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
    const lo = nums[0], hi = nums[nums.length - 1], run = nums.length && new Set(nums).size === hi - lo + 1 ? (lo === hi ? String(lo) : `${lo}~${hi}`) : '';
    return pl.length === 1 ? `${pl[0]}${run ? ' ' + run : ''} · ${ms.length}곳` : `${ms.length}곳`;
  }
  const gapLine = G => G.n === 0 ? '아직 안 감' : G.g === null ? `기록 ${G.n}번 · 다섯 번부터 간격을 알려 드려요` : G.since > G.g ? `보통 ${gapWord(G.g)}마다 · 간격 지남` : `보통 ${gapWord(G.g)}마다`;
  // 맡은 모임(또는 그중 한 곳)에서 아직 전하지 않은 말씀: 다른 곳에서 여러 번 전한 것부터
  const freshMemo = new Map();
  function freshFor(ms) {
    const key = ms.map(m => m.key).join('&') + '|' + D.list.length; if (freshMemo.has(key)) return freshMemo.get(key);
    const inMs = new Set(ms.map(m => m.key));
    const done = []; ms.forEach(m => m.arr.forEach(it => { if (squash(it.title)) done.push({ it, m }); }));
    const doneK = new Set(done.map(x => squash(x.it.title)));
    const g = new Map();
    D.list.forEach(it => { const k = squash(it.title); if (!k || doneK.has(k)) return; const c = C(it); if (inMs.has(c.key)) return;
      if (!g.has(k)) g.set(k, { it, n: 0, places: new Set(), secs: new Set(), last: '', ref: '' }); const o = g.get(k); o.n++; o.places.add(c.key); o.secs.add(c.sec); if ((it.date || '') > o.last) o.last = it.date || ''; if (!o.ref && it.main) o.ref = it.main; });
    const fresh = [], sim = [];
    // 비슷한 제목 찾기: 두 글자 조각이 하나라도 겹치는 제목만 견줌 (원고가 많아도 빠르게)
    const bix = new Map(), dSeen = new Map();
    done.forEach((x, i) => { const n = normT(x.it.title); if (dSeen.has(n)) return; dSeen.set(n, i); for (let j = 0; j < n.length - 1; j++) { const b = n.slice(j, j + 2); if (!bix.has(b)) bix.set(b, []); bix.get(b).push(i); } });
    for (const o of g.values()) {
      const n = normT(o.it.title), cand = new Set();
      for (let j = 0; j < n.length - 1; j++) { const l = bix.get(n.slice(j, j + 2)); if (l) l.forEach(i => cand.add(i)); }
      let near = null; for (const i of [...cand].sort((a, b) => a - b)) if (titleSim(done[i].it.title, o.it.title) >= SIM) { near = done[i]; break; }
      if (near) { o.near = near; sim.push(o); } else fresh.push(o);
    }
    const ord = (a, b) => b.n - a.n || b.places.size - a.places.size || b.last.localeCompare(a.last) || ko(a.it.title, b.it.title);
    fresh.sort(ord); sim.sort(ord);
    const r = { fresh, sim, done: doneK.size }; freshMemo.set(key, r); return r;
  }
  // ---------- 준비하는 말씀 (원고 기록과 따로, 통계에 섞지 않음) ----------
  // 준비 한 줄 = 저장소 'plans' 칸의 문서 하나 (Mac·아이폰에서 서로 다른 줄을 고쳐도 덮어쓰지 않음)
  async function savePlans(list) {
    const prev = plans, byId = new Map(prev.map(x => [x.id, x]));
    const put = list.filter(x => JSON.stringify(byId.get(x.id)) !== JSON.stringify(x)), del = prev.filter(x => !list.some(y => y.id === x.id));
    plans = list; renderView();
    try {
      if (mode === 'db' && planCol) { for (const x of put) { const c = Object.assign({}, x, { kind: 'plan' }); delete c.id; await planCol.doc(x.id).set(c); } for (const x of del) await planCol.doc(x.id).delete(); }
      else localStorage.setItem(PLAN_KEY, JSON.stringify(list));
      return true;
    } catch (e) { plans = prev; renderView(); setNote('준비하는 말씀을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요. 바꾼 것은 되돌렸어요.'); return false; }
  }
  // 같은 날짜·같은 모임의 원고가 들어오면 '전함'으로 이어짐
  function planState(pl) {
    const nm = squash(pl.meetName), done = isDate(pl.date) ? D.list.find(it => it.date === pl.date && (pl.meet ? C(it).key === pl.meet : !!nm && [placeName(it), C(it).name, it.group, it.meeting].some(v => v && squash(v) === nm))) : null;
    const linked = pl.linkId ? D.list.find(it => it.id === pl.linkId) : null;
    const got = linked || done;
    if (got) return { k: 'done', it: got, txt: squash(got.title) === squash(pl.title) ? '전함' : `전함 · 원고 제목 "${got.title || '제목 없음'}"` };
    // 직접 적은 모임 이름이 원고 이름과 조금 다르면 이어 줄지 물어봄
    if (!pl.meet && nm && isDate(pl.date)) { const near = D.list.find(it => it.date === pl.date && [placeName(it), C(it).name].some(v => titleSim(v, pl.meetName) >= 0.5)); if (near && !(pl.noLink || []).includes(near.id)) return { k: 'ask', it: near, txt: `같은 날 '${placeName(near)}' 원고가 있어요` }; }
    if (!isDate(pl.date)) return { k: 'nodate', txt: '날짜 미정' };
    const d = Math.round(dayN(pl.date) - dayN(todayStr()));
    return d < 0 ? { k: 'late', txt: `날짜 지남 · ${-d}일 전` } : { k: 'up', txt: d === 0 ? '오늘' : d === 1 ? '내일' : `${d}일 남음` };
  }
  const planSort = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || String(a.at || '').localeCompare(String(b.at || ''));
  const planMeetName = pl => { const m = D.meets.get(pl.meet); return m ? meetLabel(m) : (pl.meetName || '모임 미정'); };
  function planRow(pl, compact) {
    const st = planState(pl);
    return `<li class="pl ${st.k}"><span class="pld">${isDate(pl.date) ? `<b>${esc(mdY(pl.date))}</b><small>${esc(dow(pl.date))}</small>` : '<b>—</b>'}</span>
      <span class="plb"><b class="plt">${esc(pl.title)}</b><span class="plm">${esc(planMeetName(pl))}</span></span>
      <span class="pls">${st.k === 'done' ? `<button type="button" class="linkbtn" data-id="${esc(st.it.id)}">${esc(st.txt)}</button>` : st.k === 'ask' ? `${esc(st.txt)} <button type="button" class="linkbtn" data-planlink="${esc(pl.id)}" data-planrec="${esc(st.it.id)}">이 원고로 잇기</button> <button type="button" class="linkbtn dim" data-plannolink="${esc(pl.id)}" data-planrec="${esc(st.it.id)}">아니에요</button>` : esc(st.txt)}</span>
      ${compact ? '' : `<span class="plx">${st.k !== 'done' ? `<button type="button" class="linkbtn" data-planedit="${esc(pl.id)}">고치기</button>` : ''}<button type="button" class="iconbtn small" data-plandel="${esc(pl.id)}" aria-label="${esc(pl.title)} 준비 목록에서 빼기">${ic('close')}</button></span>`}</li>`;
  }
  function renderPlanHome() {
    const box = $('planCard'); if (!box) return;
    box.hidden = true; return; // 앞날을 다루는 칸은 쓰지 않음 (사용자 말, 2027-01-01). 정해 둔 값은 지우지 않음
    const open = plans.filter(pl => planState(pl).k !== 'done' || (isDate(pl.date) && dayN(todayStr()) - dayN(pl.date) <= 3)).sort(planSort);
    box.hidden = !open.length; if (!open.length) return;
    box.innerHTML = `<div class="cardhead"><h2 id="h-plan">준비하는 말씀</h2><a class="more" href="#plan">${plans.length}개 · 모두 보기</a></div><ul class="pllist">${open.slice(0, 3).map(pl => planRow(pl, true)).join('')}</ul>`;
  }
  function planMeetOptions(sel) {
    const ms = mineList(), mk = new Set(ms.map(m => m.key));
    const others = [...D.meets.values()].filter(m => !mk.has(m.key)).sort((a, b) => SK.indexOf(a.sec) - SK.indexOf(b.sec) || ko(meetLabel(a), meetLabel(b)));
    const opt = m => `<option value="${esc(m.key)}"${m.key === sel ? ' selected' : ''}>${esc(meetLabel(m))}</option>`;
    return `<option value="">모임 고르기</option><option value="__new"${sel === '__new' ? ' selected' : ''}>새 모임 · 처음 가는 곳 (직접 쓰기)</option>${ms.length ? `<optgroup label="내가 맡은 모임">${ms.map(opt).join('')}</optgroup>` : ''}${SK.map(k => { const a = others.filter(m => m.sec === k); return a.length ? `<optgroup label="${SECS[k]}">${a.map(opt).join('')}</optgroup>` : ''; }).join('')}`;
  }
  function renderPlan() {
    if (!items.length && mode === 'loading') { $('planOut').innerHTML = ''; return; }
    const f = $('planForm');
    const cur = $('plMeet').value || ui.planMeet || ''; $('plMeet').innerHTML = planMeetOptions(cur); void f;
    renderPlanCheck();
    const kOf = pl => planState(pl).k, up = plans.filter(pl => ['up', 'nodate', 'ask'].includes(kOf(pl))).sort(planSort), late = plans.filter(pl => kOf(pl) === 'late').sort((a, b) => planSort(b, a)), done = plans.filter(pl => kOf(pl) === 'done').sort((a, b) => planSort(b, a));
    $('planOut').innerHTML = (plans.length ? '' : '<div class="empty"><b>아직 정해 둔 말씀이 없어요</b>정해 두면 홈에도 보여요.</div>') +
      (up.length ? `<h2 class="fsub">앞으로 <span>${up.length}개</span></h2><ul class="pllist">${up.map(pl => planRow(pl)).join('')}</ul>` : '') +
      (late.length ? `<h2 class="fsub">날짜 지남 · 원고가 아직 안 들어옴 <span>${late.length}개</span></h2><ul class="pllist">${late.map(pl => planRow(pl)).join('')}</ul>` : '') +
      (done.length ? `<h2 class="fsub">전한 것으로 이어짐 <span>${done.length}개</span></h2><ul class="pllist">${done.slice(0, 30).map(pl => planRow(pl)).join('')}</ul>` : '');
  }
  function renderPlanCheck() {
    const t = $('plTitle').value.trim(), mk0 = $('plMeet').value, mk = mk0 === '__new' ? '' : mk0;
    $('plNewWrap').hidden = mk0 !== '__new';
    $('plSave').textContent = ui.planEdit ? '고친 것 저장' : '정해 두기'; $('plCancel').hidden = !ui.planEdit;
    $('plCheck').innerHTML = t ? checkHtml(t, mk || undefined) : '';
  }
  function renderMineHome() {
    const ms = mineList(), card = $('mineCard');
    card.hidden = true; card.innerHTML = ''; if (!ms.length) return;
    if (!ms.length) { card.innerHTML = `<div class="cardhead"><h2 id="h-mine">내가 맡은 모임</h2></div><p class="hint">맡은 모임을 고르면 홈에서 먼저 보이고, 아직 전하지 않은 말씀을 모아 드려요.</p><a class="btn small" href="#mine">맡은 모임 고르기</a>`; return; }
    // 안 전한 말씀 수는 첫 화면을 그린 뒤에 셈 (원고가 많을 때 첫 화면을 늦추지 않게)
    const fk = ms.map(m => m.key).join('&') + '|' + D.list.length, F = freshMemo.get(fk) || null;
    if (!F) setTimeout(() => { if (ui.view === 'home' && $('mineCard')) { freshFor(mineList()); renderMineHome(); } }, 30);
    card.innerHTML = `<div class="cardhead"><h2 id="h-mine">내가 맡은 모임</h2><a class="more" href="#mine" aria-label="맡은 모임 바꾸기">${esc(mineSummary(ms))}${chosenMine() ? '' : ' · 앱이 고름'} · 바꾸기</a></div>
      ${(() => { ms.sort((a, b) => (meetGap(b).since ?? 1e9) - (meetGap(a).since ?? 1e9) || ko(a.name, b.name)); // 간 지 오래된 곳부터 (다음에 갈 곳 고르기 쉽게)
        const Gs = ms.map(meetGap), unk = Gs.filter(G => G.n && G.g === null).length;
        const note = unk === ms.length ? '<p class="mnote">기록이 네 번 이하라 아직 보통 간격을 알 수 없어요. 간 지 오래된 곳부터 보여 드려요.</p>' : '<p class="mnote">간 지 오래된 곳부터예요.</p>';
        return note + `<div class="mlist">${ms.map((m, i) => { const G = Gs[i], gl = unk === ms.length && G.n ? '' : gapLine(G); return `<button type="button" class="mrow${G.g !== null && G.since > G.g ? ' due' : ''}${gl ? '' : ' one'}" data-meet="${esc(m.key)}" aria-label="${esc(`${m.name}, ${G.n ? `마지막 ${fmtDot(m.arr[0].date)}, ${agoText(m.arr[0].date)}` : '아직 안 감'}${gl ? ', ' + gl : ''}`)}"><i class="dot d-${m.sec}"></i><b>${esc(m.name)}</b><span class="mlast">${G.n ? `${esc(mdY(m.arr[0].date))} · ${esc(agoText(m.arr[0].date))}` : '아직 안 감'}</span>${gl ? `<span class="mgap">${esc(gl)}</span>` : ''}</button>`; }).join('')}</div>`; })()}
      <a class="nentry" href="#mine"><span>${!F ? '맡은 모임에서 아직 안 전한 말씀 보기' : F.fresh.length ? `맡은 모임에서 아직 안 전한 말씀 <b>${F.fresh.length}가지</b>` : '다른 곳에서 전한 말씀을 맡은 모임에서 모두 전했어요'}</span>${ic('chev')}</a>`;
  }
  function renderMine() {
    if (!items.length) { $('mineLead').textContent = mode === 'loading' ? '불러오는 중이에요' : '아직 원고가 없어요'; $('minePick').innerHTML = ''; $('mineChips').innerHTML = ''; $('mineOut').innerHTML = ''; return; }
    // 모임 하나를 고르면, 다른 곳에서 전했지만 그 모임에서는 아직 안 한 말씀을 모아 보여 줌
    const pool = [...D.meets.values()].filter(m => m.sec !== 'sunday' && m.sec !== 'school');
    if (ui.mineM && !D.meets.has(ui.mineM)) ui.mineM = '';
    const opt = m => `<option value="${esc(m.key)}"${m.key === ui.mineM ? ' selected' : ''}>${esc((m.sec === 'parish' && m.place && !meetLabel(m).includes(m.place) ? m.place + ' ' : '') + meetLabel(m))} · ${m.arr.length}편</option>`;
    $('mineLead').textContent = '모임을 고르면 다른 곳에서 전했지만 그 모임에서는 아직 안 한 말씀을 모아 드려요.';
    $('minePick').innerHTML = `<label class="msel">모임<select id="mineSel"><option value="">모임 고르기</option>${SK.map(k => { const a = pool.filter(m => m.sec === k).sort((x, y) => ko(meetLabel(x), meetLabel(y))); return a.length ? `<optgroup label="${SECS[k]}">${a.map(opt).join('')}</optgroup>` : ''; }).join('')}</select></label>`;
    if (!ui.mineM) {
      $('mineChips').innerHTML = '';
      $('mineOut').innerHTML = '<div class="empty"><b>모임을 먼저 골라 주세요</b>위 목록에서 모임을 고르면 그 모임에서 아직 안 한 말씀이 나와요.</div>';
      return;
    }
    const sel = [D.meets.get(ui.mineM)];
    $('mineChips').innerHTML = `<button type="button" class="chip" data-minem="" aria-pressed="false">모임 다시 고르기</button>`;
    const F0 = freshFor(sel), lim = ui.mineAll ? 400 : 30;
    const scnt = {}; F0.fresh.forEach(o => o.secs.forEach(k => { scnt[k] = (scnt[k] || 0) + 1; }));
    if (ui.mineSec && !scnt[ui.mineSec]) ui.mineSec = '';
    const F = ui.mineSec ? { fresh: F0.fresh.filter(o => o.secs.has(ui.mineSec)), sim: F0.sim.filter(o => o.secs.has(ui.mineSec)) } : F0;
    const secRow = Object.keys(scnt).length > 1 ? `<div class="chips minesecs" role="group" aria-label="전한 곳 구분으로 거르기"><span class="clab">전한 곳</span><button type="button" class="chip" data-minesec="" aria-pressed="${!ui.mineSec}">어디서든 ${F0.fresh.length}</button>${SK.filter(k => scnt[k]).map(k => `<button type="button" class="chip" data-minesec="${k}" aria-pressed="${ui.mineSec === k}"><i class="dot d-${k}"></i>${SECS[k]}에서 ${scnt[k]}</button>`).join('')}</div>` : '';
    const where = esc(sel[0].name) + '에서';
    const one = sel.length === 1 ? (() => { const m = sel[0], G = meetGap(m); return `<p class="mstat"><b>${esc(m.name)}</b> · ${G.n ? `마지막 ${esc(fmtDot(m.arr[0].date))} (${esc(agoText(m.arr[0].date))})` : '아직 안 감'} · ${esc(gapLine(G))} · <button type="button" class="linkbtn" data-meet="${esc(m.key)}">모임 기록 보기</button></p>`; })() : '';
    const li = o => { const pl = [...o.places].map(k => D.meets.get(k)).filter(Boolean); const showRef = !!o.ref; return `<li><button type="button" class="lnk" data-id="${esc(o.it.id)}">${esc(o.it.title)}</button>${showRef ? `<span class="ref">${esc(o.ref)}</span>` : ''}<span class="fm">${o.n}번 · ${pl.length}곳 · 마지막 ${esc(fmtDot(o.last))}</span><span class="bp">${esc(pl.slice(0, 3).map(meetLabel).join(', '))}${pl.length > 3 ? ` 외 ${pl.length - 3}곳` : ''}</span></li>`; };
    const sli = o => `<li><button type="button" class="lnk" data-id="${esc(o.it.id)}">${esc(o.it.title)}</button><span class="fm">${o.n}번 전함</span><span class="bp">비슷한 제목 '${esc(o.near.it.title)}'을 ${esc(o.near.m.name)}에서 ${esc(md(o.near.it.date))}에 전했어요</span></li>`;
    $('mineOut').innerHTML = one + secRow + (F.fresh.length ? `<p class="hint">${where} 전하지 않은 말씀 ${F.fresh.length}가지 · 여러 번 전한 것부터</p><ol class="frl">${F.fresh.slice(0, lim).map(li).join('')}</ol>${F.fresh.length > lim ? `<button type="button" class="more findmore" data-mineall="1">나머지 ${F.fresh.length - lim}가지 더 보기</button>` : ''}`
      : `<div class="empty"><b>다른 곳에서 전한 말씀을 이 모임에서 모두 전했어요</b>새 말씀을 준비하거나 다른 모임을 골라 보세요.</div>`) +
      (F.sim.length ? `<details class="more2 simbox"><summary>비슷한 제목으로 이미 전한 말씀 ${F.sim.length}가지</summary><ol class="frl">${F.sim.slice(0, 60).map(sli).join('')}</ol></details>` : '');
  }
  function renderPrep() {
    if (!D) return; const v = $('pTitle').value.trim();
    $('prepOut').innerHTML = v ? checkHtml(v) + `<div class="prepbtns"><button type="button" class="more findmore" data-fq="${esc(v)}">${ic('search')}모든 원고에서 "${esc(v)}" 찾기</button></div>` : '<p class="hint">제목을 쓰는 즉시, 전에 어느 모임에서 언제 전했는지와 비슷한 제목을 보여 드려요.</p>';
  }

  // ---------- 모임 ----------
  // 돌림표: 같은 교구·종류 모임을 열로, 그 모임들에서 전한 말씀을 줄로
  function rotTable(km) {
    const tg = new Map();
    const alias = new Map(); // 비슷한 제목은 한 줄로
    const keyOf = t => { const k = squash(t); if (tg.has(k)) return k; if (alias.has(k)) return alias.get(k); for (const [k2, o] of tg) if (titleSim(t, o.it.title) >= SIM) { alias.set(k, k2); o.sim = true; return k2; } return k; };
    km.forEach(m => m.arr.forEach(it => { if (!squash(it.title)) return; const k = keyOf(it.title); if (!tg.has(k)) tg.set(k, { it, by: new Map(), last: '' }); const o = tg.get(k); if (!o.by.has(m.key)) o.by.set(m.key, it); if ((it.date || '') > o.last) o.last = it.date || ''; }));
    const rowsAll = [...tg.values()].sort((a, b) => b.last.localeCompare(a.last));
    const rows = rowsAll.slice(0, 10);
    const cell = (o, m) => { const it = o.by.get(m.key); return it ? `<td><button type="button" class="tc" data-id="${esc(it.id)}">${esc(md(it.date))}${yearOf(it) !== todayStr().slice(0, 4) ? `<small>${esc(yearOf(it))}년</small>` : ''}</button></td>` : `<td class="no"><span>아직</span></td>`; };
    return `<div class="rtable"><table><thead><tr><th scope="col">말씀</th>${km.map(m => `<th scope="col"><button type="button" class="th" data-meet="${esc(m.key)}">${esc(m.name.replace(/(구역|조)?모임$/, '$1'))}</button></th>`).join('')}</tr></thead><tbody>` +
      rows.map(o => `<tr><th scope="row">${esc(o.it.title)}<small>${o.by.size}/${km.length}곳${o.sim ? ' · 비슷한 제목 포함' : ''}</small></th>${km.map(m => cell(o, m)).join('')}</tr>`).join('') +
      `</tbody></table></div>${rowsAll.length > rows.length ? `<p class="hint">최근 말씀 ${rows.length}가지만 보여요. 모임을 누르면 전체 기록이 나와요.</p>` : ''}`;
  }
  // 교회학교 공과: 반마다 따로 전함. 최근 공과를 날짜순으로 한 줄씩
  function lessonRecent(les) {
    const all = les.flatMap(m => m.arr).sort(byDateDesc).slice(0, 8);
    return `<p class="kind">최근 공과</p><ol class="lrec">${all.map(it => `<li><span class="d">${esc(fmtDot(it.date))}</span><button type="button" class="place" data-meet="${esc(C(it).key)}">${esc(C(it).name)}</button><button type="button" class="lnk" data-id="${esc(it.id)}">${esc(it.title || '제목 없음')}</button></li>`).join('')}</ol>`;
  }
  function renderMeetings() {
    $('meetList0').hidden = !!ui.meet; $('meetOne').hidden = !ui.meet;
    if (ui.meet && D.meets.has(ui.meet)) return renderMeetOne(D.meets.get(ui.meet));
    if (ui.meet) { ui.meet = null; $('meetList0').hidden = false; $('meetOne').hidden = true; }
    const all = [...D.meets.values()];
    const bySec = s => all.filter(m => m.sec === s);
    $('meetSecs').innerHTML = SK.map(s => { const ms = bySec(s); return `<button type="button" class="s-${s}" data-msec="${s}" aria-pressed="${ui.meetSec === s}"><span>${SECS[s]}</span><b>${ms.reduce((a, m) => a + m.arr.length, 0)}편</b><small>${s === 'sunday' ? '교회' : '모임'} ${ms.length}곳</small></button>`; }).join('');
    const t = terms($('qMeet').value);
    const ms = bySec(ui.meetSec).filter(m => t.every(x => squash(m.name + m.place + [...m.areas].join('')).includes(x)));
    const out = $('meetOut');
    if (!items.length) { out.innerHTML = '<div class="empty"><b>아직 모임 기록이 없어요</b>원고를 넣으면 모임마다 묶여요.</div>'; return; }
    if (!ms.length) { out.innerHTML = '<div class="empty"><b>찾는 모임이 없어요</b>이름을 다시 확인해 주세요.</div>'; return; }
    const card = m => {
      const last = m.arr[0];
      return `<button type="button" class="mcard${m.sec === 'sunday' ? ' church' : ''}" data-meet="${esc(m.key)}"><span class="top"><span class="h">${esc(meetLabel(m))}</span><span class="cnt s-${m.sec}">${m.arr.length}편</span></span>` +
        (m.sec === 'sunday' ? `<span class="agobig">${esc(agoText(last.date))}<small>마지막 설교</small></span>` : '') +
        `<span class="mago">마지막 ${esc(agoText(last.date))}</span><span class="mflow">${m.arr.slice(0, 3).map(x => `<span><i>${esc(yearOf(x) !== todayStr().slice(0, 4) ? yearOf(x).slice(2) + '.' : '')}${esc(md(x.date))}</i><b>${esc(x.title || '제목 없음')}</b></span>`).join('')}</span>` +
        (m.areas.size ? `<span class="tags">${[...m.areas].sort(ko).map(a => `<span class="tag">${esc(a)}</span>`).join('')}</span>` : '') + `</button>`;
    };
    let h = '';
    $('meetTools').hidden = ui.meetSec !== 'parish';
    $('meetTools').innerHTML = `<div class="seg" role="group" aria-label="보는 방법"><button type="button" data-mt2="card" aria-pressed="${!ui.meetTable}">모임별 카드</button><button type="button" data-mt2="table" aria-pressed="${!!ui.meetTable}">돌림표</button></div>${ui.meetTable ? '<span class="hint">같은 차례로 도는 모임끼리 말씀을 언제 전했는지 봐요. 노란 칸은 아직 안 한 곳이에요.</span>' : ''}`;
    if (ui.meetSec === 'parish') {
      const places = groupBy(ms, m => m.place);
      const pk = [...places.keys()].sort((a, b) => (a === '교구 미정') - (b === '교구 미정') || places.get(b).reduce((s, m) => s + m.arr.length, 0) - places.get(a).reduce((s, m) => s + m.arr.length, 0));
      h = pk.map(p => { const pm = places.get(p); const kinds = groupBy(pm, m => m.kind);
        return `<section class="mgroup"><h2>${esc(p)}<span>모임 ${pm.length}곳 · ${pm.reduce((s, m) => s + m.arr.length, 0)}편</span></h2>` +
          KINDS.filter(k => kinds.has(k)).map(k => { const km = kinds.get(k).sort((a, b) => ko(a.name, b.name));
            if (!ui.meetTable || k === '기타') return `<p class="kind">${k}</p><div class="mgrid">${km.map(card).join('')}</div>`;
            const ser = groupBy(km.filter(m => numbered(m.name)), m => m.name.slice(0, 2));
            const tabs = [...ser.values()].filter(v => v.length >= 2), inT = new Set(tabs.flat().map(m => m.key)), rest = km.filter(m => !inT.has(m.key));
            const rng = v => { const n = v.map(m => m.name.match(/^\d+/)[0]).sort(); return n[0] + '~' + n[n.length - 1]; };
            return `<p class="kind">${k}</p>` + tabs.map(v => `<p class="tcap">${rng(v)}${esc(k.replace('모임', ''))} 돌림표</p>` + rotTable(v)).join('') + (rest.length ? `<div class="mgrid">${rest.map(card).join('')}</div>` : ''); }).join('') + `</section>`; }).join('');
    } else if (ui.meetSec === 'school') {
      // 교회학교: 반 공과를 '공과' 한 묶음으로 (중믿음→고사랑 순서), 그 밖은 따로
      const ord = m => { const i = SC_ORDER.indexOf(m.name); return i < 0 ? 99 : i; };
      const les = ms.filter(m => m.kind === '공과').sort((a, b) => ord(a) - ord(b) || ko(a.name, b.name)), rest = ms.filter(m => m.kind !== '공과');
      if (les.length) {
        const all = les.flatMap(m => m.arr), byName = new Map(les.map(m => [m.name, m]));
        const gcard = n => { const m = byName.get(n); const g = SC_GRADE[n];
          return m ? card(m).replace('<span class="h">', `<span class="h"><small class="grade">${g}</small>`) : `<div class="mcard none" aria-label="${n} 기록 없음"><span class="top"><span class="h"><small class="grade">${g}</small>${n}</span></span><span class="mago">아직 기록이 없어요</span></div>`; };
        const odd = les.filter(m => !SC_GRADE[m.name]);
        h += `<section class="mgroup"><h2>공과<span>반 ${les.length}곳 · ${all.length}편</span></h2>
          <p class="hint">중믿음(중1)부터 고사랑(고3)까지 학년마다 따로 전하는 공과예요.</p>
          <div class="mgrid">${SC_ORDER.map(gcard).join('')}${odd.map(card).join('')}</div>${lessonRecent(les)}</section>`;
      }
      if (rest.length) h += `<section class="mgroup"><h2>그 밖의 교회학교<span>${rest.length}곳 · ${rest.reduce((n, m) => n + m.arr.length, 0)}편</span></h2><div class="mgrid">${rest.map(card).join('')}</div></section>`;
    } else if (ui.meetSec === 'sunday') {
      h = churchBoard(ms);
    } else {
      h = `<section class="mgroup"><div class="mgrid">${ms.sort((a, b) => b.arr.length - a.arr.length || byDateDesc(a.arr[0], b.arr[0])).map(card).join('')}</div></section>`;
    }
    out.innerHTML = h;
  }
  // 주일 설교: 지금까지 간 교회를 한 표로 (교회 줄 × 연도 칸)
  const sameChurch = m => D.list.filter(it => C(it).sec !== 'sunday' && [it.group, C(it).name, it.meeting].some(v => v && squash(v) === squash(m.name)));
  function churchBoard(ms) {
    const all = [...D.meets.values()].filter(m => m.sec === 'sunday');
    const years = [...new Set(all.flatMap(m => m.arr.map(yearOf)).filter(Boolean))].sort();
    const ty = todayStr().slice(0, 4); if (years.length && years[years.length - 1] < ty) years.push(ty);
    const since = D.list.map(x => x.date).filter(isDate).sort()[0];
    const rows = ms.slice().sort((a, b) => (a.arr[0].date || '').localeCompare(b.arr[0].date || ''));
    const cell = (m, y) => { const v = m.arr.filter(it => yearOf(it) === y).sort(byDateDesc); return v.length ? `<td>${v.map(it => `<button type="button" class="tc" data-id="${esc(it.id)}">${esc(md(it.date))}</button>`).join('')}</td>` : '<td class="emp"></td>'; };
    return `<section class="mgroup"><h2>지금까지 간 교회<span>교회 ${all.length}곳 · 주일 설교 ${all.reduce((n, m) => n + m.arr.length, 0)}편</span></h2>
      <div class="rtable ctable"><table><thead><tr><th scope="col">교회</th>${years.map(y => `<th scope="col">${esc(y)}</th>`).join('')}<th scope="col">마지막</th><th scope="col" class="cl">그때 전한 말씀</th></tr></thead><tbody>` +
      rows.map(m => { const last = m.arr[0], other = sameChurch(m).length;
        return `<tr><th scope="row"><button type="button" class="th" data-meet="${esc(m.key)}">${esc(m.name)}</button><small>${m.arr.length}번${other ? ` · 다른 말씀 ${other}편` : ''}</small><small class="mt">${esc(agoText(last.date))} · ${m.arr.map(it => esc(fmtDot(it.date).slice(2))).join(', ')} · ${esc(last.title || '')}</small></th>${years.map(y => cell(m, y)).join('')}<td class="ago">${esc(agoText(last.date))}</td><td class="cl"><button type="button" class="tti" data-id="${esc(last.id)}">${esc(last.title || '제목 없음')}</button></td></tr>`; }).join('') +
      `</tbody></table></div><p class="hint">오래 안 간 교회부터예요. 교회를 누르면 그곳에서 전한 말씀이 모두 나와요.${since ? ` 앱의 기록은 ${esc(since.slice(0, 4))}년 ${+since.slice(5, 7)}월부터예요.` : ''}</p></section>`;
  }
  function schoolBrief(m, due) {
    const li = it => `<li><button type="button" class="lnk" data-id="${esc(it.id)}">${esc(it.title || '제목 없음')}</button>${it.main ? `<span class="ref">${esc(it.main)}</span>` : ''}<span class="bp">${esc(C(it).name)} · ${esc(fmtDot(it.date))}</span></li>`;
    const others = [...D.meets.values()].filter(x => x.sec === 'school' && x.kind === '공과' && x.key !== m.key).flatMap(x => x.arr).sort(byDateDesc);
    return `<section class="card brief" aria-labelledby="h-brief"><div class="brh"><h2 id="h-brief">가기 전에 한눈에</h2><button type="button" class="btn small ghost noprint" data-print="1">${ic('print')}한 장으로 뽑기</button></div>
      ${due ? `<p class="brdue">${esc(due)}</p>` : ''}
      <p class="subh">이 반에서 최근 전한 공과</p><ol class="brl">${m.arr.slice(0, 3).map(it => li(it).replace(`${esc(C(it).name)} · `, '')).join('')}</ol>
      ${others.length ? `<details class="more2 brmore noprint"><summary>다른 반에서 전한 공과 ${others.length}편 (참고)</summary><ol class="brl">${others.slice(0, 40).map(li).join('')}</ol></details>` : ''}
    </section>`;
  }
  function renderMeetOne(m) {
    const arr = m.arr, last = arr[0], first = arr[arr.length - 1];
    const titles = groupBy(arr, it => squash(it.title) || it.id);
    const rep = [...titles.values()].filter(a => a.length > 1).length;
    const dates = arr.map(x => x.date).filter(isDate).sort();
    const G = meetGap(m), gap = G.n > 1 ? G.g : null;
    const gapStr = gapWord;
    const NY = notYetFor(m), ny = NY.list.slice(0, 12), peers = { length: NY.peers };
    const years = groupBy(arr, yearOf);
    const unitWord = m.sec === 'sunday' ? '교회' : '모임';
    const tally = f => { const o = new Map(); arr.forEach(it => [...new Set(f(it))].forEach(k => o.set(k, (o.get(k) || 0) + 1))); return [...o.entries()].sort((a, b) => b[1] - a[1] || ko(a[0], b[0])); };
    const bk = tally(it => { const r = X.parseRef(it.main || ''); return r ? [r.book] : []; });
    const tp = tally(topicsOfItem), pp = tally(peopleOfItem);
    const ot = bk.filter(([b]) => (X.ORDER[b] ?? 99) < 39).reduce((s2, x) => s2 + x[1], 0), nt = bk.reduce((s2, x) => s2 + x[1], 0) - ot;
    const chipsOf = (list, attr) => list.slice(0, 8).map(([k, n]) => `<button type="button" class="tag" ${attr}="${esc(k)}">${esc(k)} <b>${n}</b></button>`).join('');
    const look = (bk.length || tp.length || pp.length) ? `<section class="card"><h2>이 ${unitWord}에서 다룬 것</h2>
      ${bk.length ? `<div><p class="subh">성경 ${ot || nt ? `· 구약 ${ot}편, 신약 ${nt}편` : ''}</p><div class="tags">${chipsOf(bk, 'data-qref')}</div></div>` : ''}
      ${tp.length ? `<div><p class="subh">주제</p><div class="tags">${chipsOf(tp, 'data-topicgo')}</div></div>` : ''}
      ${pp.length ? `<div><p class="subh">성경 인물</p><div class="tags">${chipsOf(pp, 'data-persongo')}</div></div>` : ''}
      ${arr.some(guessed) ? '<p class="hint">본문이 아직 없는 원고는 제목으로 짐작한 주제예요.</p>' : ''}</section>` : '';
    const since = G.since;
    const due = gap === null && since !== null && m.sec === 'parish' ? `아직 간격을 알 수 없어요 · 마지막으로 간 날 ${fmtDot(last.date)}` : gap !== null && since !== null ? (since > gap ? `보통 간격(${gapStr(gap)})이 지났어요. 곧 갈 때예요` : since >= gap * 0.85 ? `곧 갈 때예요 (보통 ${gapStr(gap)}마다)` : `보통 간격까지 ${gapStr(Math.max(1, gap - since))} 남았어요`) : '';
    const nyAll = NY.list, src = m.sec === 'parish' ? `같은 차례로 도는 다른 ${esc(m.kind === '기타' ? '모임' : m.kind)}` : `다른 ${unitWord}`;
    const nyLi = o => `<li><button type="button" class="lnk" data-id="${esc(o.it.id)}">${esc(o.it.title)}</button>${o.it.main ? `<span class="ref">${esc(o.it.main)}</span>` : ''}<span class="bp">${esc([...o.places].sort(ko).slice(0, 3).join(', '))}${o.places.size > 3 ? ` 외 ${o.places.size - 3}곳` : ''}</span></li>`;
    const sc = m.sec === 'school' && SC_GRADE[m.name];
    const brief0 = sc ? schoolBrief(m, due) : `<section class="card brief" aria-labelledby="h-brief"><div class="brh"><h2 id="h-brief">가기 전에 한눈에</h2><button type="button" class="btn small ghost noprint" data-print="1">${ic('print')}한 장으로 뽑기</button></div>
      ${due ? `<p class="brdue">${esc(due)}</p>` : ''}
      <p class="subh">여기서 아직 안 한 말씀${nyAll.length ? ` ${nyAll.length}편` : ''}</p>
      ${nyAll.length ? `<p class="hint">${src}에서 전한 말씀이에요. 여러 곳에서 전한 것부터예요.</p><ol class="brl">${nyAll.slice(0, 3).map(nyLi).join('')}</ol>${nyAll.length > 3 ? `<details class="more2 brmore printonly"><summary>나머지 ${nyAll.length - 3}편</summary><ol class="brl">${nyAll.slice(3, 40).map(nyLi).join('')}</ol></details>` : ''}` : `<p class="hint">${NY.peers ? `${src}에서 전한 말씀은 여기서 모두 전했어요.` : '함께 도는 모임 기록이 없어요.'}</p>`}
          ${m.sec === 'parish' || m.sec === 'campus' ? `<p class="brmine noprint"><button type="button" class="linkbtn" data-minego="${esc(m.key)}">여기서 아직 안 한 말씀 모두 보기 ›</button></p>` : ''}
    </section>`;
    $('meetOne').innerHTML = `<button type="button" class="btn ghost back" data-back="meet">${ic('back')}모임 목록</button>
      <section class="hero s-${m.sec}"><div class="chips"><span class="badge">${SECS[m.sec]}</span>${m.place ? `<span class="badge">${esc(m.place)}</span>` : ''}${m.kind && m.kind !== '기타' ? `<span class="badge">${esc(m.kind)}</span>` : ''}${m.sec === 'school' && SC_GRADE[m.name] ? `<span class="badge">${SC_GRADE[m.name]}</span>` : ''}</div>
        <h1>${esc(m.name)}</h1>
        <div class="stats">
          <div class="stat"><b>${arr.length}편</b><span>전한 말씀</span></div>
          <div class="stat"><b>${esc(agoText(last.date))}</b><span>마지막 · ${esc(fmtDot(last.date))}</span></div>
          <div class="stat"><b>${gap !== null ? esc(gapStr(gap)) : G.n > 1 ? '아직 몰라요' : '처음'}</b><span>${gap !== null ? '보통 간격' : G.n > 1 ? `보통 간격 · 기록 ${G.n}번` : '아직 한 번'}</span></div>
          <div class="stat"><b>${esc(fmtDot(first.date))}</b><span>첫 기록${rep ? ` · 반복된 제목 ${rep}개` : ''}</span></div>
        </div>
        ${m.areas.size ? `<div class="tags">${[...m.areas].sort(ko).map(a => `<span class="tag">${esc(a)} ${arr.filter(x => x.area === a).length}편</span>`).join('')}</div>` : ''}
      </section>
      <div class="split">
        <section class="list">${[...years.keys()].map(y => `<div class="month"><h3>${esc(y || '날짜 없음')}년</h3><span>${years.get(y).length}편</span></div>${rows(years.get(y), { inMeet: true })}`).join('')}${m.sec === 'sunday' ? (() => { const o = sameChurch(m).sort(byDateDesc); return o.length ? `<div class="month"><h3>같은 교회에서 한 다른 말씀</h3><span>${o.length}편</span></div><p class="hint">주일 설교 말고 이 교회에서 전한 말씀이에요.${[...new Set(o.map(it => it.meeting).filter(Boolean))].length ? ` (${esc([...new Set(o.map(it => it.meeting).filter(Boolean))].join(', '))})` : ''}</p>${rows(o, { inMeet: true })}` : ''; })() : ''}</section>
        <div class="view">
          <section class="card"><h2>이 ${unitWord}에 전할 말씀 확인</h2>
            <div class="form"><label>제목<input id="mTitle" value="${esc(ui.mt)}" placeholder="예: 신뢰와 겸손" autocomplete="off"></label></div>
            <div id="mOut" class="prepout"></div></section>
          ${look}
        </div>
      </div>`;
    renderMeetCheck();
  }
  function renderMeetCheck() { const o = $('mOut'); if (o && ui.meet) o.innerHTML = checkHtml(ui.mt, ui.meet) || '<p class="hint">제목을 적으면 이 모임에서 했는지 먼저 보고, 다른 곳 기록도 함께 보여 드려요.</p>'; }

  // ---------- 말씀 (목록) ----------
  function renderLibrary() {
    if (ui.libYear === null && items.length) ui.libYear = D.years.includes(todayStr().slice(0, 4)) ? todayStr().slice(0, 4) : (D.years[0] || '');
    selOptions($('libYear'), D.years, ui.libYear, '모든 연도');
    document.querySelectorAll('#libMode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === ui.libMode));
    $('libSortWrap').hidden = ui.libMode !== 'title';
    $('libGroupWrap').hidden = ui.libMode !== 'date'; $('libGroup').checked = !!ui.libGroup;
    $('libSort').value = ui.libSort;
    let list = findAll($('qLib').value).filter(it => !ui.libYear || yearOf(it) === ui.libYear);
    const cnt = list.reduce((o, it) => { const s = C(it).sec; o[s] = (o[s] || 0) + 1; return o; }, {});
    secChips($('libSecs'), cnt, ui.libSec, 'lsec');
    if (ui.libSec) list = list.filter(it => C(it).sec === ui.libSec);
    const tyL = todayStr().slice(0, 4);
    $('libLead').textContent = `보고 있는 말씀 ${list.length}편${ui.libYear ? ` · ${ui.libYear}년` : ''}${ui.libSec ? ` · ${SECS[ui.libSec]}` : ''}${ui.libYear && ui.libYear < tyL && !D.years.includes(tyL) ? ` · ${tyL}년 원고는 아직 없어요` : ''}`;
    const out = $('libOut');
    if (!items.length) { out.innerHTML = '<div class="empty"><b>아직 원고가 없어요</b><a href="#add">원고 넣기</a>에서 한글이나 워드 원고를 올려 주세요.</div>'; return; }
    if (!list.length) { const q0 = $('qLib').value.trim(); out.innerHTML = `<div class="empty"><b>조건에 맞는 말씀이 없어요</b>${ui.libYear ? `${esc(ui.libYear)}년 안에서 거른 결과예요. ` : ''}연도나 구분을 바꿔 보세요.${q0 ? `<br><button type="button" class="btn small" data-fq="${esc(q0)}">모든 원고에서 '${esc(q0)}' 찾기</button>` : ''}</div>`; return; }
    const lq = $('qLib').value.trim();
    out.innerHTML = (lq ? `<p class="hint libq">'${esc(lq)}'로 거른 목록이에요. <button type="button" class="linkbtn" data-fq="${esc(lq)}">찾기에서 맞는 순으로 보기</button></p>` : '') + (ui.libMode === 'title' ? byTitle(list) : ui.libMode === 'ref' ? byRef(list) : byDate(list));
  }
  // 같은 제목을 며칠 사이로 이어서 여러 모임에 전했으면 한 줄로 묶음
  const dn = d => isDate(d) ? Date.parse(d + 'T00:00:00') / 864e5 : NaN;
  function clusterWeek(arr) {
    const out = [], open = new Map();
    for (const it of arr) {
      const k = squash(it.title), d = dn(it.date);
      const g = k && !isNaN(d) ? open.get(k) : null;
      // 이어서 전한 것: 바로 앞 날짜와 6일 안이면 한 묶음 (묶음 전체는 한 달까지)
      if (g && g.bot - d <= 6 && g.top - d <= 31) { g.items.push(it); g.bot = d; continue; }
      const ng = { items: [it], top: d, bot: d };
      out.push(ng); if (k && !isNaN(d)) open.set(k, ng);
    }
    return out;
  }
  function grpRow(g) {
    if (g.items.length === 1) return row(g.items[0]);
    const a = g.items, first = a[0], last = a[a.length - 1], c = C(first);
    const refs = [...new Set(a.map(x => x.main).filter(Boolean))];
    return `<div class="row grp"><span class="when"><b>${esc(md(first.date))}</b><small>${esc(md(last.date))}부터</small></span>
      <span><button type="button" class="t tbtn" data-id="${esc(first.id)}">${esc(first.title || '제목 없음')}</button><span class="m"><i class="dot d-${c.sec}"></i><span>${a.length}곳${(D.titleN.get(squash(first.title)) || 0) > a.length ? ` · 모두 ${D.titleN.get(squash(first.title))}번 전함` : ''}</span></span>
      <span class="gps${a.length > 4 ? ' clip' : ''}">${a.slice().reverse().map(x => `<button type="button" class="gp" data-id="${esc(x.id)}">${esc(placeName(x))} <small>${esc(md(x.date))}</small></button>`).join('')}${a.length > 4 ? `<button type="button" class="gp gpx" data-gpx="1" aria-label="${a.length - 3}곳 더 보기">+${a.length - 3}곳</button>` : ''}</span></span>
      ${refs.length ? `<span class="ref">${esc(refs[0])}</span>` : '<span></span>'}</div>`;
  }
  const monthRows = arr => ui.libGroup ? `<div class="rows">${clusterWeek(arr).map(grpRow).join('')}</div>` : rows(arr);
  function byDate(list) {
    const ys = groupBy(list, yearOf);
    const yjump = ys.size > 1 ? `<nav class="mjump" aria-label="해로 가기">${[...ys.keys()].map(y => `<button type="button" data-mjump="y-${esc(y)}">${esc(y || '날짜 없음')}${y ? '년' : ''}<b>${ys.get(y).length}</b></button>`).join('')}</nav>` : '';
    return yjump + [...ys.keys()].map(y => {
      const ms = groupBy(ys.get(y), it => (it.date || '').slice(5, 7));
      const jump = ys.size === 1 && ms.size > 2 ? `<nav class="mjump" aria-label="달로 가기">${[...ms.keys()].map(k => `<button type="button" data-mjump="m-${esc(y)}-${esc(k)}">${k ? +k + '월' : '날짜 없음'}<b>${ms.get(k).length}</b></button>`).join('')}</nav>` : '';
      return `${ys.size > 1 ? `<div class="yearhead" id="y-${esc(y)}"><h2>${esc(y || '날짜 없음')}${y ? '년' : ''}</h2><span>${ys.get(y).length}편</span></div>` : ''}${jump}` +
        [...ms.keys()].map(k => `<div class="month" id="m-${esc(y)}-${esc(k)}"><h3>${k ? +k + '월' : '날짜 없음'}</h3><span>${ms.get(k).length}편</span></div><div class="list">${monthRows(ms.get(k))}</div>`).join('');
    }).join('');
  }
  function titleCard(arr, showNotYet) {
    const mains = [...new Set(arr.map(x => x.main).filter(Boolean))];
    let ny = '';
    if (showNotYet) {
      const done = new Set(arr.map(x => C(x).key)), c0 = C(arr[0]);
      const peers = [...D.meets.values()].filter(p => peerOf(p, c0) && !done.has(p.key)).map(p => meetLabel(p)).sort(ko);
      if (false && peers.length && peers.length < 30) ny = `<p class="notyet"><b>아직 안 한 곳</b> ${esc(peers.slice(0, peers.length <= 10 ? 10 : 8).join(', '))}${peers.length > 10 ? ` 외 ${peers.length - 8}곳` : ''}</p>`;
    }
    const MAXP = arr.length <= 8 ? arr.length : 6, sh = arr.slice(0, MAXP); // 남은 곳이 한두 곳이면 접지 않음
    const pl = it => `<button type="button" class="tp" data-id="${esc(it.id)}"><i class="dot d-${C(it).sec}"></i>${esc(placeName(it))}${it.area ? ' ' + esc(it.area) : ''} <small>${esc(yearOf(it).slice(2))}.${esc(md(it.date))}</small></button>`;
    return `<article class="trow"><span class="tn${arr.length > 1 ? ' many' : ''}">${arr.length}<small>번</small></span>
      <div class="tb"><div class="tt"><button type="button" class="tti" data-id="${esc(arr[0].id)}">${esc(arr[0].title || '제목 없음')}</button>${mains.slice(0, 2).map(r => `<span class="ref">${esc(r)}</span>`).join('')}</div>
      <div class="tps">${sh.map(pl).join('')}${arr.length > MAXP ? `<details class="tmore"><summary>외 ${arr.length - MAXP}곳</summary>${arr.slice(MAXP).map(pl).join('')}</details>` : ''}</div>${ny}</div></article>`;
  }
  function byTitle(list) {
    let groups = [...groupBy(list, it => squash(it.title) || '_' + it.id).values()];
    const showNY = ui.libSec === 'parish';
    if (ui.libSort === 'abc') {
      groups.sort((a, b) => ko(a[0].title || '', b[0].title || ''));
      const bi = groupBy(groups, a => initial(a[0].title)), keys = [...bi.keys()];
      return `<nav class="index" aria-label="첫 글자">${keys.map(k => `<a href="#" data-jump="ini-${esc(k)}">${esc(k)}</a>`).join('')}</nav>` +
        keys.map(k => `<h3 class="ini" id="ini-${esc(k)}">${esc(k)}</h3><div class="tlist">${bi.get(k).map(a => titleCard(a, showNY)).join('')}</div>`).join('');
    }
    if (ui.libSort === 'sim') {
      if (groups.length > 1500) return `<p class="hint">말씀이 너무 많아 비슷한 제목 묶기는 연도나 구분을 골라서 써 주세요.</p>`;
      const par = groups.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
      const ts = groups.map(a => a[0].title || '');
      for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) if (ts[i] && ts[j] && titleSim(ts[i], ts[j]) >= SIM) par[find(i)] = find(j);
      const cl = groupBy(groups.map((a, i) => [a, i]), ([, i]) => find(i));
      const multi = [...cl.values()].filter(v => v.length > 1).map(v => v.map(([a]) => a).sort((a, b) => byDateDesc(a[0], b[0]))).sort((a, b) => byDateDesc(a[0][0], b[0][0]));
      if (!multi.length) return `<p class="hint">제목이 비슷한 말씀이 없어요.</p>`;
      return `<p class="hint">제목이 비슷한 말씀끼리 묶었어요. 같은 말씀인지 확인해 보세요. ${multi.length}묶음.</p>` + multi.map(v => `<section class="simgrp"><p class="simh">비슷한 제목 ${v.length}가지</p><div class="tlist">${v.map(a => titleCard(a, showNY)).join('')}</div></section>`).join('');
    }
    if (ui.libSort === 'count') groups.sort((a, b) => b.length - a.length || byDateDesc(a[0], b[0]));
    return `<p class="hint">제목이 같은 말씀은 한 줄에 모았어요. 말씀 ${groups.length}가지.</p><div class="tlist">${groups.map(a => titleCard(a, showNY)).join('')}</div>`;
  }
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', SIMPLE = { 'ㄲ': 'ㄱ', 'ㄸ': 'ㄷ', 'ㅃ': 'ㅂ', 'ㅆ': 'ㅅ', 'ㅉ': 'ㅈ' };
  function initial(t) {
    const c = String(t || '').trim().replace(/^[^가-힣A-Za-z0-9]+/, '').charAt(0);
    if (!c) return '#';
    const k = c.charCodeAt(0);
    if (k >= 0xac00 && k <= 0xd7a3) { const ch = CHO[Math.floor((k - 0xac00) / 588)]; return SIMPLE[ch] || ch; }
    return /[A-Za-z]/.test(c) ? 'A-Z' : '0-9';
  }
  function byRef(list) {
    const pr = it => X.parseRef(it.main || '');
    const g = groupBy(list, it => { const r = pr(it); return r ? r.book : ''; });
    const books = [...g.keys()].filter(Boolean).sort((a, b) => (X.ORDER[a] ?? 999) - (X.ORDER[b] ?? 999));
    const mx = Math.max(1, ...books.map(b => g.get(b).length));
    const sorted = b => g.get(b).slice().sort((a, c) => { const ra = pr(a), rc = pr(c); return (ra.ch - rc.ch) || ((ra.v1 || 0) - (rc.v1 || 0)) || byDateDesc(a, c); });
    const book = (b, cls) => `<details class="book" id="bk-${X.ORDER[b] ?? 'x'}"><summary><b>${esc(b)}</b><span class="bar"><i class="${cls}" style="width:${Math.max(4, g.get(b).length / mx * 100).toFixed(1)}%"></i></span><span class="n">${g.get(b).length}편</span></summary>${rows(sorted(b), { year: true })}</details>`;
    const ot = books.filter(b => (X.ORDER[b] ?? 999) < 39), nt = books.filter(b => (X.ORDER[b] ?? 999) >= 39);
    const sum = bs => bs.reduce((s, b) => s + g.get(b).length, 0);
    let h = '';
    if (X.BOOKS && X.BOOKS.length === 66) {
      const lv = n => n >= 4 ? 3 : n >= 2 ? 2 : n ? 1 : 0;
      const tile = (bk, i) => { const n = g.has(bk[0]) ? g.get(bk[0]).length : 0; return `<button type="button" class="bk ${i < 39 ? 'ot' : 'nt'} lv${lv(n)}" ${n ? `data-bk="${i}"` : 'disabled'} title="${esc(bk[0])} ${n}편" aria-label="${esc(bk[0])} ${n}편">${esc(bk[1])}${n ? `<sup>${n}</sup>` : ''}</button>`; };
      const done = X.BOOKS.filter(bk => g.has(bk[0])).length;
      const known = list.length - (g.has('') ? g.get('').length : 0);
      h += `<section class="card bmap"><div class="bmh"><h2>성경 66권 지도</h2><span>${done}권에서 전했어요 · 구약 ${ot.length}권, 신약 ${nt.length}권</span></div>
        <p class="bknown"><b>본문을 아는 기록 ${known}편</b> / 보고 있는 ${list.length}편${known < list.length ? ` · 나머지 ${list.length - known}편은 본문이 아직 없어 지도에 없어요` : ''}</p>
        <p class="sub">진할수록 많이 전한 책이고, 숫자는 편수예요. 누르면 그 책의 말씀으로 가요.</p>
        <div class="bgrid"><p class="bt">구약</p>${X.BOOKS.slice(0, 39).map((bk, i) => tile(bk, i)).join('')}</div>
        <div class="bgrid"><p class="bt">신약</p>${X.BOOKS.slice(39).map((bk, i) => tile(bk, i + 39)).join('')}</div></section>`;
    }
    if (ot.length) h += `<div class="testament"><h2>구약</h2><span>${ot.length}권 · ${sum(ot)}편</span></div>` + ot.map(b => book(b, 'bkbar')).join('');
    if (nt.length) h += `<div class="testament"><h2>신약</h2><span>${nt.length}권 · ${sum(nt)}편</span></div>` + nt.map(b => book(b, 'bkbar')).join('');
    if (g.has('')) h += `<div class="testament"><h2>본문을 아직 모르는 원고</h2><span>${g.get('').length}편</span></div><p class="hint">파일 이름만 들어온 원고예요. 원고 파일을 넣으면 본문이 채워져 위로 옮겨 가요.</p><details class="book"><summary><b>본문 미정</b><span class="bar"><i class="d-other" style="width:100%"></i></span><span class="n">${g.get('').length}편</span></summary>${rows(g.get(''), { year: true })}</details>`;
    return h;
  }

  // ---------- 주제 ----------
  const keyFn = () => ui.topMode === 'person' ? peopleOfItem : topicsOfItem;
  function topicData(list) {
    const f = keyFn();
    const sg = groupBy(list, it => squash(it.title) || '_' + it.id);
    const sermons = [...sg.values()].map(arr => ({ arr, title: arr[0].title || '제목 없음', topics: [...new Set(arr.flatMap(f))], guess: arr.every(guessed) }));
    const tm = new Map();
    sermons.forEach(sm => sm.topics.forEach(t => { if (!tm.has(t)) tm.set(t, []); tm.get(t).push(sm); }));
    return { sermons, tm };
  }
  function topicList() {
    let list = D.list.filter(it => !ui.topYear || yearOf(it) === ui.topYear);
    const cnt = list.reduce((o, it) => { const s = C(it).sec; o[s] = (o[s] || 0) + 1; return o; }, {});
    if (ui.topSec) list = list.filter(it => C(it).sec === ui.topSec);
    return { list, cnt };
  }
  // ---------- 찾기 ----------
  // 받침에 맞는 조사(을/를, 으로/로)
  function josa(w, a, b, ro) { const c = String(w).trim().slice(-1).charCodeAt(0) - 0xac00; if (c < 0 || c > 11171) return b; const j = c % 28; return j === 0 || (ro && j === 8) ? b : a; }
  const WHY = { title: '제목', meet: '모임', ref: '성경 구절', tag: '주제·인물', date: '날짜', text: '원고 속 문장' };
  function hlText(t, ranges) {
    if (!ranges || !ranges.length) return esc(t);
    let o = '', at = 0;
    ranges.forEach(([a, b]) => { if (a < at) a = at; if (b <= a) return; o += esc(t.slice(at, a)) + '<mark>' + esc(t.slice(a, b)) + '</mark>'; at = b; });
    return o + esc(t.slice(at));
  }
  function findStart() {
    const recent = (ui.recentQ || []).slice(0, 8);
    const it0 = D.list[0], ref0 = D.list.find(x => x.main), m0 = [...D.meets.values()].sort((a, b) => b.arr.length - a.arr.length)[0];
    const ab = r => { const p = X.parseRef(r || ''); if (!p) return ''; const b = X.BOOKS.find(x => x[0] === p.book); return `${b && b[1] ? b[1] : p.book} ${p.ch}${p.v1 ? ':' + p.v1 : ''}`; };
    const ex = [
      it0 && [it0.title, '제목 일부만 써도 돼요'],
      ['작년 12월', '날짜로 좁혀요 (올해, 지난달, 2025.10.19도)'],
      ref0 && [ab(ref0.main), '성경 약어와 장절'],
      it0 && [S.choOf(it0.title).slice(0, 5), '초성만으로'],
      m0 && [`${m0.name} ${yearOf(m0.arr[0])}`, '모임과 연도를 함께'],
    ].filter(x => x && x[0]);
    return (recent.length ? `<section class="card"><h2>최근에 찾은 것</h2><div class="tags">${recent.map(q => `<button type="button" class="tag" data-fq="${esc(q)}">${esc(q)}</button>`).join('')}</div></section>` : '') +
      `<section class="card"><h2>이렇게 찾을 수 있어요</h2><div class="exlist">${ex.map(([q, d]) => `<button type="button" class="ex" data-fq="${esc(q)}"><b>${esc(q)}</b><span>${esc(d)}</span></button>`).join('')}</div><p class="hint">띄어쓰기가 달라도, 한두 글자 틀려도 찾아요.</p></section>`;
  }
  function findCard(g, words) {
    const r0 = g[0], it = r0.it, arr = g.slice().sort((a, b) => byDateDesc(a.it, b.it));
    const why = [...new Set(g.flatMap(r => (r.hits || []).filter(Boolean).map(h => h.fuzzy ? '비슷한 글자' : WHY[h.f])))].filter(Boolean);
    const th = g.flatMap(r => r.hits || []).find(h => h && h.f === 'text');
    let snip = '';
    if (th) { const tr = g.find(r => (r.hits || []).some(h => h && h.f === 'text')); const cand = [words.join(' ')].concat(words), w = cand.find(w => S.snippet(tr.it.text, w)); const sn = w && S.snippet(tr.it.text, w); if (sn) snip = `<p class="fsnip">${esc(sn.pre)}<mark>${esc(sn.hit)}</mark>${esc(sn.post)}</p>`; }
    const pl = r => `<button type="button" class="tp" data-id="${esc(r.it.id)}"><i class="dot d-${C(r.it).sec}"></i>${esc(placeName(r.it))} <small>${esc(yearOf(r.it).slice(2))}.${esc(md(r.it.date))}</small></button>`;
    const refs = [...new Set(arr.map(r => r.it.main).filter(Boolean))];
    const meta = [arr.length > 1 ? `<b>${arr.length}번 전함</b>` : '', ...refs.map(esc)].filter(Boolean);
    return `<article class="fres" data-ids="${esc(arr.map(r => r.it.id).join(','))}"><button type="button" class="tti" data-id="${esc(arr[0].it.id)}">${hlText(it.title || '제목 없음', S.titleRanges(r0))}</button>
      ${meta.length ? `<p class="fmeta">${meta.join(' · ')}</p>` : ''}${snip}
      ${(() => { const cut = arr.length <= 8 ? arr.length : 6; /* 남은 곳이 한두 곳이면 접지 않음 */ return `<div class="tps">${arr.slice(0, cut).map(pl).join('')}</div>${arr.length > cut ? `<details class="more"><summary>${arr.length - cut}곳 더 보기</summary><div class="tps">${arr.slice(cut).map(pl).join('')}</div></details>` : ''}`; })()}
      ${why.length ? `<p class="fwhy">찾은 곳 · ${why.map(esc).join(', ')}</p>` : ''}</article>`;
  }
  function renderFind() {
    const out = $('findOut'), q = $('qFind').value.trim();
    if (!items.length) { out.innerHTML = '<div class="empty"><b>아직 원고가 없어요</b><a href="#add">원고 넣기</a>에서 한글이나 워드 원고를 올려 주세요.</div>'; return; }
    if (!q) { $('findLead').textContent = '제목, 모임, 날짜, 성경 구절, 원고 속 문장까지 한 칸에서 찾아요.'; out.innerHTML = findStart(); return; }
    const r = find(q), p = r.parsed; let alt = null, altList = [];
    const base = r.results.length ? r.results : [];
    const secCnt = {}, yCnt = {};
    const isFz = x => (x.hits || []).some(h => h && h.fuzzy), baseX = base.filter(x => !isFz(x)), nFz = base.length - baseX.length;
    (baseX.length ? baseX : base).forEach(x => { const s0 = C(x.it).sec; secCnt[s0] = (secCnt[s0] || 0) + 1; const y = yearOf(x.it); if (y) yCnt[y] = (yCnt[y] || 0) + 1; });
    if (ui.fSec && !secCnt[ui.fSec]) ui.fSec = ''; if (ui.fYear && !yCnt[ui.fYear]) ui.fYear = '';
    let list = base.filter(x => (!ui.fSec || C(x.it).sec === ui.fSec) && (!ui.fYear || yearOf(x.it) === ui.fYear));
    if (ui.fSort === 'date') list = list.slice().sort((a, b) => byDateDesc(a.it, b.it));
    const exact = list.filter(x => !(x.hits || []).some(h => h && h.fuzzy)), fuzzy = list.filter(x => (x.hits || []).some(h => h && h.fuzzy));
    const groups = l => [...groupBy(l, x => squash(x.it.title) || x.it.id).values()];
    const und = [p.dateLabel && `${p.dateLabel}에 전한 말씀`, ...p.refs.map(x => `본문이 ${x.book} ${x.ch}${x.v1 ? ':' + x.v1 + (x.v2 && x.v2 !== x.v1 ? '-' + x.v2 : '') : '장'}인 말씀`)].filter(Boolean);
    $('findLead').textContent = baseX.length ? `${baseX.length}편을 찾았어요 · 제목 ${groups(baseX).length}가지${nFz ? ` · 글자가 비슷한 말씀 ${nFz}편 따로` : ''}` : base.length ? `글자가 비슷한 말씀 ${base.length}편` : '찾는 말씀이 없어요';
    // 오타를 고쳐 찾은 경우: 무엇으로 고쳤는지
    const fix = new Map();
    base.forEach(x => (x.hits || []).forEach((hh, i) => { if (hh && hh.fuzzy && hh.f === 'title' && !fix.has(p.words[i])) { const rg = S.titleRanges({ e: x.e, hits: [hh] })[0]; if (rg) fix.set(p.words[i], x.it.title.slice(rg[0], rg[1])); } }));
    const fixTxt = [...fix].filter(([a, b]) => squash(a) !== squash(b)).map(([a, b]) => `"${a}"${josa(a, '을', '를')} "${b}"${josa(b, '으로', '로', true)}`).join(', ');
    const info = [und.length ? `${und.join(', ')}${p.words.length ? `에서 "${p.words.join(' ')}"` : ''}만 보여 드려요` : '', fixTxt ? `${fixTxt} 고쳐서도 찾았어요` : ''].filter(Boolean);
    const wq = squash(p.words.join(''));
    const mHit = wq.length >= 2 ? [...D.meets.values()].filter(m => squash(meetLabel(m)).includes(wq) || squash(m.name).includes(wq)).sort((a, b) => b.arr.length - a.arr.length).slice(0, 3) : [];
    const meetTop = mHit.length ? `<div class="fmeets">${mHit.map(m => `<button type="button" class="fmeet" data-meet="${esc(m.key)}"><i class="dot d-${m.sec}"></i><span><b>${esc(meetLabel(m))}</b><small>${SECS[m.sec]} · ${m.arr.length}번 갔어요 · 마지막 ${esc(fmtDot(m.arr[0].date))} (${esc(agoText(m.arr[0].date))})</small></span><em>모임 보기 ›</em></button>`).join('')}</div>` : '';
    let h = meetTop + (base.length ? `<div class="ftop"><p class="fund">${info.length ? ic('info') + esc(info.join(' · ')) : ''}</p><span class="seg sm" role="group" aria-label="줄 세우기"><button type="button" data-fsort="score" aria-pressed="${ui.fSort !== 'date'}">맞는 순</button><button type="button" data-fsort="date" aria-pressed="${ui.fSort === 'date'}">최근 순</button></span></div>` : '');
    if (base.length) {
      const yk = Object.keys(yCnt).sort().reverse();
      h += `<div class="fbar"><div class="chips fscroll">${[['', '전체', baseX.length || base.length]].concat(SK.filter(k => secCnt[k]).map(k => [k, SECS[k], secCnt[k]])).map(([k, l, n]) => `<button type="button" class="chip sm" data-fsec="${k}" aria-pressed="${(ui.fSec || '') === k}">${k ? `<i class="sw d-${k}"></i>` : ''}${l}<small>${n}</small></button>`).join('')}</div>
        ${yk.length > 1 ? `<div class="chips fscroll">${yk.map(y => `<button type="button" class="chip sm" data-fyear="${y}" aria-pressed="${ui.fYear === y}">${y}<small>${yCnt[y]}</small></button>`).join('')}</div>` : ''}
      </div>`;
      const ge = groups(exact), gf = groups(fuzzy);
      const LIM = 40;
      if (ge.length) {
        h += `<div class="flist">${ge.slice(0, LIM).map(g => findCard(g, p.words)).join('')}</div>`;
        if (ge.length > LIM) h += `<p class="hint">제목 ${ge.length - LIM}가지가 더 있어요. 낱말을 더 넣거나 위에서 연도·구분을 골라 좁혀 보세요.</p>`;
        if (gf.length) h += `<h2 class="fsub">글자가 비슷한 말씀 <span>${fuzzy.length}편</span></h2><div class="flist">${gf.slice(0, 20).map(g => findCard(g, p.words)).join('')}</div>`;
      } else if (gf.length) h += `<div class="flist">${gf.slice(0, LIM).map(g => findCard(g, p.words)).join('')}</div>`;
      else h += `<div class="empty"><b>고른 조건에 맞는 말씀이 없어요</b>위에서 "전체"를 눌러 보세요.</div>`;
    } else if (p.dateLabel && (p.words.length || p.refs.length) && (alt = find([...p.words, ...p.refs.map(x => x.src || '')].join(' ').trim() || p.words.join(' '))).results.length) {
      const ga = groups(alt.results);
      h += `<div class="empty soft2"><b>${esc(p.dateLabel)}에는 "${esc(p.words.join(' ') || q)}"${josa(p.words.join(' ') || q, '으로', '로', true)} 전한 말씀이 없어요</b><span>날짜를 빼면 ${alt.results.length}편이 있어요. ${esc([...new Set(alt.results.map(x => yearOf(x.it)).filter(Boolean))].sort().reverse().join(', '))}년에 전했어요.${D.nameOnly ? ` 본문이 아직 없는 원고 ${D.nameOnly}편은 제목·모임 이름으로만 확인한 결과예요.` : ''}</span></div><div class="flist">${ga.slice(0, 20).map(g => findCard(g, p.words)).join('')}</div>`;
      altList = alt.results;
      $('findLead').textContent = `${p.dateLabel}에는 없어요 · 날짜를 빼면 ${alt.results.length}편`;
    } else if (p.dateLabel && !p.words.length && !p.refs.length && items.length) {
      // 날짜만 찾았는데 그때 기록이 없음 (예: 새해 첫날 '올해')
      const last = D.list.find(x => isDate(x.date)), ty = todayStr().slice(0, 4), thisYear = /올해|이번/.test(q) || p.dateLabel.includes(ty);
      h += `<div class="empty"><b>${esc(p.dateLabel)}에 전한 말씀은 아직 없어요</b>${last ? `<span>가장 최근 기록은 ${esc(fmtDot(last.date))} ${esc(placeName(last))}의 "${esc(last.title || '제목 없음')}"이에요.</span>` : ''}${thisYear ? `<button type="button" class="btn ghost" data-fq="작년">작년에 전한 말씀 보기</button>` : ''}</div>`;
      $('findLead').textContent = `${p.dateLabel}에는 아직 없어요`;
    } else {
      h += `<div class="empty"><b>"${esc(q)}"에 맞는 말씀이 없어요</b>${r.suggest ? `<button type="button" class="btn ghost" data-fq="${esc(r.suggest)}">혹시 "${esc(r.suggest)}"?</button>` : ''}<span>낱말을 줄이거나, 날짜는 "2025년 10월", 성경은 "잠 3:5"처럼 써 보세요.</span></div>`;
      if (r.partial.length) h += `<h2 class="fsub">일부 낱말만 맞은 말씀 <span>${r.partial.length}편</span></h2><div class="flist">${groups(r.partial).slice(0, 12).map(g => findCard(g, p.words)).join('')}</div>`;
    }
    const firstId = (exact[0] || fuzzy[0] || r.partial[0] || altList[0]) ? (exact[0] || fuzzy[0] || r.partial[0] || altList[0]).it.id : '';
    if (wideFind() && firstId) {
      if (!ui.fSel || !list.concat(r.partial, altList).some(x => x.it.id === ui.fSel)) ui.fSel = firstId;
      out.innerHTML = `<div class="fwrap"><div class="fleft">${h}</div><aside class="fpane" id="fPane" aria-label="고른 말씀"></aside></div>`;
      renderFindPane(); markSel();
    } else out.innerHTML = h;
  }
  const wideFind = () => window.matchMedia('(min-width:1100px)').matches;
  function renderFindPane() {
    const pn = $('fPane'); if (!pn) return;
    const it = ui.fSel && items.find(x => x.id === ui.fSel);
    pn.innerHTML = it ? sermonHtml(it, true) : '<div class="empty"><b>말씀을 고르세요</b>왼쪽에서 고르면 여기에 이력과 원고가 나와요.</div>';
    pn.scrollTop = 0;
  }
  function markSel() { document.querySelectorAll('#findOut .fres').forEach(a => a.classList.toggle('sel', a.dataset.ids.split(',').includes(ui.fSel))); }
  function rememberFind() {
    const q = $('qFind').value.trim(); if (!q || q.length < 2) return;
    ui.recentQ = [q].concat((ui.recentQ || []).filter(x => x !== q)).slice(0, 8); saveUi();
  }

  function renderTopics() {
    $('topicList0').hidden = !!ui.topic; $('topicOne').hidden = !ui.topic;
    const { list, cnt } = topicList();
    const { tm, sermons } = topicData(list);
    if (ui.topic) return renderTopicOne(ui.topic, tm);
    const person = ui.topMode === 'person';
    document.querySelectorAll('#topMode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tm === (person ? 'person' : 'topic')));
    selOptions($('topYear'), D.years, ui.topYear, '모든 연도');
    secChips($('topSecs'), cnt, ui.topSec, 'tsec');
    const t = terms($('qTop').value);
    let names = [...tm.keys()].sort((a, b) => tm.get(b).length - tm.get(a).length || ko(a, b));
    if (t.length) names = names.filter(n => t.every(x => squash(n).includes(x) || tm.get(n).some(sm => squash(sm.title).includes(x))));
    const out = $('topOut');
    const word = person ? '성경 인물' : '주제', ga = person ? '성경 인물이' : '주제가', reul = person ? '성경 인물을' : '주제를';
    if (!items.length) { out.innerHTML = `<div class="empty"><b>아직 ${ga} 없어요</b>원고를 넣으면 내용에서 ${reul} 뽑아 묶어 드려요.</div>`; return; }
    if (!names.length) { out.innerHTML = `<div class="empty"><b>맞는 ${ga} 없어요</b>다른 낱말로 찾아보세요.</div>`; return; }
    const none = sermons.filter(sm => !sm.topics.length).length;
    const topN = Math.max(1, ...names.map(n => tm.get(n).length));
    const gs = person ? 0 : sermons.filter(sm => sm.guess && sm.topics.length).length;
    out.innerHTML = `<p class="hint">${word} ${names.length}가지 · 말씀 ${sermons.length}가지 중 ${sermons.length - none}가지에 ${ga} 붙었어요. 숫자는 말씀 수이고, 많이 전한 ${word}일수록 카드 색이 짙어요.</p>${gs ? `<p class="tnote">${ic('info')}<span>본문이 아직 없는 말씀 ${gs}가지는 제목만 보고 주제를 짐작했어요. 원고 파일을 넣으면 내용으로 다시 뽑아요.</span></p>` : ''}<div class="topgrid">` +
      names.map((n, i) => { const sms = tm.get(n); const lv = sms.length >= topN * 0.6 ? 3 : sms.length >= topN * 0.3 ? 2 : 1; return `<button type="button" class="topic lv${lv}" data-topic="${esc(n)}"><span class="nm"><b>${esc(n)}</b><span>${sms.length}<small>편</small></span></span><p>${esc(sms.slice(0, 3).map(s => s.title).join(' · '))}</p></button>`; }).join('') + '</div>';
  }
  function renderTopicOne(name, tm) {
    const person = ui.topMode === 'person';
    const sms = (tm.get(name) || []).slice().sort((a, b) => byDateDesc(a.arr[0], b.arr[0]));
    const all = [...tm.keys()].sort((a, b) => tm.get(b).length - tm.get(a).length || ko(a, b));
    const ci = Math.max(0, all.indexOf(name)) % 7;
    const co = {}; sms.forEach(sm => sm.topics.forEach(t => { if (t !== name) co[t] = (co[t] || 0) + 1; }));
    const coTop = Object.entries(co).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const times = sms.reduce((s2, sm) => s2 + sm.arr.length, 0);
    const word = person ? '인물' : '주제';
    $('topicOne').innerHTML = `<button type="button" class="btn ghost back" data-back="topic">${ic('back')}${person ? '성경 인물' : '주제'} 목록</button>
      <section class="hero t${ci}"><h1>${esc(name)}</h1>
        <div class="stats"><div class="stat"><b>${sms.length}가지</b><span>말씀</span></div><div class="stat"><b>${times}번</b><span>전한 횟수</span></div>
        <div class="stat"><b>${sms.length ? esc(agoText(sms[0].arr[0].date)) : '-'}</b><span>가장 최근</span></div><div class="stat"><b>${coTop.length}가지</b><span>함께 나온 ${word}</span></div></div>
        ${coTop.length ? `<div class="tags">${coTop.map(([t, n]) => `<button type="button" class="tag" data-topic="${esc(t)}">${esc(t)} <b>${n}</b></button>`).join('')}</div>` : ''}
        ${!person && sms.some(x => x.guess) ? '<p class="hint" style="color:inherit">본문이 아직 없는 말씀은 제목으로 짐작해 넣었어요. 틀리면 원고를 열어 주제를 고쳐 주세요.</p>' : ''}
      </section>
      ${sms.length ? `<div class="tlist">${sms.map(sm => titleCard(sm.arr, false)).join('')}</div>` : '<div class="empty"><b>이 조건에서는 말씀이 없어요</b>목록에서 연도나 구분을 바꿔 보세요.</div>'}`;
  }

  // ---------- 원고 넣기 ----------
  const FIELDS = [['cat', '구분', 'select'], ['date', '날짜', 'date'], ['group', '소속 (교구·교회)'], ['meeting', '모임'], ['area', '연합 지역'], ['title', '제목', '', 'w2'], ['main', '본문'], ['people', '대상 가정'], ['topics', '주제 (쉼표로 구분)', '', 'w2'], ['keywords', '주제어 (쉼표로 구분)', '', 'w2']];
  function fieldInputs(it, prefix) {
    return `<div class="fields">` + FIELDS.filter(([k]) => k !== 'area' || it.area || /연합/.test(it.meeting || '')).map(([k, l, t, w]) => {
      const v = k === 'keywords' ? (it.keywords || []).join(', ') : k === 'topics' ? topicsOfItem(it).join(', ') : (it[k] || '');
      if (t === 'select') { const auto = classify(Object.assign({}, it, { cat: '' })).sec; return `<label>${l}<select data-f="${k}" id="${prefix}-${k}">` + [['', '자동 (' + SECS[auto] + ')']].concat(Object.entries(SECS)).map(([o, n]) => `<option value="${o}"${(it.cat || '') === o ? ' selected' : ''}>${n}</option>`).join('') + `</select></label>`; }
      const lab = classify(it).sec === 'sunday' && k === 'group' ? '교회' : l;
      return `<label class="${w || ''}">${lab}<input data-f="${k}" id="${prefix}-${k}" type="${t || 'text'}" value="${esc(v)}" autocomplete="off"></label>`;
    }).join('') + `</div>`;
  }
  function readInputs(root, it) {
    root.querySelectorAll('[data-f]').forEach(inp => { const k = inp.dataset.f, v = inp.value.trim(); it[k] = k === 'keywords' ? kwList(v) : k === 'topics' ? commaList(v) : v; });
    return it;
  }
  // 원고(한글·워드) 읽기 도구는 파일을 넣을 때만 불러옴 (첫 화면을 가볍게)
  let libsP = null;
  function loadLibs() {
    if (window.CFB && window.pako && window.JSZip) return Promise.resolve();
    if (!libsP) libsP = ['lib/cfb.min.js', 'lib/pako.min.js', 'lib/jszip.min.js'].reduce((pr, src) => pr.then(() => new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('원고 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); document.head.appendChild(sc);
    })), Promise.resolve()).catch(e => { libsP = null; throw e; });
    return libsP;
  }
  let renderTimer = null, working = false, saving = null;
  const scheduleRender = () => { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; renderPending(); }, 150); };
  const tick = () => new Promise(r => setTimeout(r, 0));
  const pkey = p => (p.date || '') + '|' + squash(p.title);
  async function handleFiles(fileList) {
    const all = [...fileList];
    const files = all.filter(f => /\.(hwpx?|docx?)$/i.test(f.name) && !/^~\$/.test(f.name));
    if (!files.length) { setNote(all.length ? '한글(.hwp, .hwpx)이나 워드(.docx) 파일만 넣을 수 있어요.' : ''); return; }
    if (location.hash !== '#add') location.hash = 'add';
    const seen = new Set(pending.map(p => p.file + '|' + p.size));
    for (const f of files) {
      if (seen.has(f.name + '|' + f.size)) continue; seen.add(f.name + '|' + f.size);
      const path = f.webkitRelativePath || f._path || '';
      pending.push({ key: 'p' + Math.random().toString(36).slice(2), file: f.name, path, fromFolder: !!path || files.length > 30, size: f.size, blob: f, status: 'queued' });
    }
    const other = all.length - files.length;
    if (other) setNote(`한글·워드 파일이 아닌 ${other}개는 빼고 넣었어요.`);
    scheduleRender();
    if (working) return; working = true;
    try { await loadLibs(); } catch (e) { pending.forEach(p => { if (p.status === 'queued') { p.status = 'error'; p.error = e.message; } }); working = false; renderPending(); return; }
    for (const r of pending) {
      if (r.status !== 'queued') continue;
      r.status = 'reading'; scheduleRender();
      try {
        if (!r.size) throw new Error('파일이 비어 있어요. OneDrive에서 아직 내려받지 않은 파일일 수 있어요. Finder에서 받은 뒤 다시 넣어 주세요.');
        const text = await H.extractText(new Uint8Array(await r.blob.arrayBuffer()));
        Object.assign(r, X.parse(text, r.file), { text, status: 'ready', include: true });
        r.id = makeId(r);
        const ex = items.find(x => x.id === r.id) || items.find(x => x.date && x.date === r.date && squash(x.title) && squash(x.title) === squash(r.title));
        const twin = pending.find(q => q !== r && q.status === 'ready' && q.include && pkey(q) === pkey(r) && r.title);
        if (ex && ex.needsText) { r.fill = true; r.id = ex.id; r.cat = ex.cat || ''; }
        else if (ex) { r.exists = true; r.include = false; }
        if (twin) { r.twin = twin.file; r.include = false; }
        // 폴더째 넣을 때: 이름만 있던 기록 채우기만 기본으로 고르고, 새 원고·날짜가 안 지난 것·제목 없는 것은 기본으로 빼 둠
        if (!r.fill && !r.exists && !r.twin) { if (isDate(r.date) && r.date > todayStr()) { r.future = true; r.include = false; } else if (!r.title) r.include = false; else if (r.fromFolder) { r.optIn = true; r.include = false; } }
        if (!text.trim()) { r.status = 'error'; r.error = '글자를 찾지 못했어요. 그림으로만 된 원고일 수 있어요.'; }
      } catch (e) { r.status = 'error'; r.error = e.message || String(e); }
      r.blob = null;
      scheduleRender(); await tick();
    }
    working = false; renderPending();
  }
  const pkind = p => p.status === 'error' ? 'fail' : p.status === 'savefail' ? 'fail' : p.status === 'saved' ? 'saved' : (p.status === 'queued' || p.status === 'reading') ? 'wait' : p.exists || p.twin || p.future ? 'skip' : !p.include ? (p.optIn ? 'opt' : 'skip') : p.fill ? 'fill' : 'new';
  const PK = { fill: '본문 채우기', new: '새 원고', opt: '새 원고 (고르면 넣음)', skip: '건너뜀', fail: '읽지 못함', saved: '저장됨', wait: '읽는 중' };
  function renderAddStat() {
    const box = $('addStat'); $('drop').classList.toggle('compact', items.length > 0);
    if (!items.length) { box.hidden = true; return; }
    const all = D.list.length, filled = all - D.nameOnly, pct = Math.round(filled / Math.max(1, all) * 100);
    const recent = D.list.slice().sort((a, b) => String(b.addedAt || '').slice(0, 10).localeCompare(String(a.addedAt || '').slice(0, 10)) || byDateDesc(a, b)).slice(0, 5);
    const lack = D.list.filter(x => x.needsText).sort(byDateDesc);
    const li = (it, added) => `<li><button type="button" class="lnk" data-id="${esc(it.id)}">${esc(it.title || '제목 없음')}</button><span>${esc(fmtDot(it.date))} · ${esc(placeName(it))}${added && isDate(String(it.addedAt || '').slice(0, 10)) ? ` · ${esc(fmtDot(String(it.addedAt).slice(0, 10)))} 들어옴` : ''}</span>${it.file ? `<small>${esc(it.file)}</small>` : ''}</li>`;
    box.hidden = false;
    box.innerHTML = `<h2 id="h-addstat">원고 현황</h2>
      <div class="asrow"><div><b>${filled}</b><span>/ ${all}편 본문까지 있음</span></div><div class="bar big"><i style="width:${Math.max(1, pct)}%"></i></div><span class="aspct">${pct}%</span></div>
      <div class="asgrid">
        <div><p class="subh">최근 들어온 원고${D.newList.length ? ` · 새로 ${D.newList.length}편` : ''}</p><ol class="aslist">${recent.map(it => li(it, true)).join('')}</ol></div>
        <div><p class="subh">아직 본문이 없는 원고 ${lack.length}편 · 최근 것부터</p>${lack.length ? `<ol class="aslist">${lack.slice(0, 5).map(it => li(it)).join('')}</ol>${lack.length > 5 ? `<details class="more2"><summary>나머지 ${lack.length - 5}편</summary><ol class="aslist">${lack.slice(5, 200).map(it => li(it)).join('')}</ol></details>` : ''}<p class="hint">위 칸에 이 원고 파일(한글이나 워드)을 넣으면 본문과 주제가 채워져요. ${lack.some(x => x.source === 'onedrive') ? 'OneDrive 말씀 폴더에서 매일 이름으로 들어온 원고예요. ' : ''}여러 개를 한꺼번에 골라도 되고, 이미 본문이 있는 원고는 건너뛰어요.</p>` : '<p class="hint">모든 원고에 본문이 있어요.</p>'}</div>
      </div>`;
  }
  function renderPending() {
    if (!D) return;
    renderAddStat();
    $('addNote').hidden = !D.nameOnly;
    $('addNote').textContent = `이름만 들어와 있는 원고가 ${D.nameOnly}편 있어요. 그 원고 파일(한글이나 워드)을 한꺼번에 넣으면 본문과 주제가 채워지고, 이미 내용이 있는 원고는 건너뛰어요.`;
    const box = $('pending');
    box.querySelectorAll('.prow[data-k] .fields').forEach(el => { const p = pending.find(x => x.key === el.closest('.prow').dataset.k); if (p && p.status === 'ready') readInputs(el, p); });
    if (!pending.length) { box.innerHTML = ''; renderNavOnly(); return; }
    const cnt = { new: 0, fill: 0, opt: 0, skip: 0, fail: 0, saved: 0, wait: 0 };
    pending.forEach(p => cnt[pkind(p)]++);
    const done = pending.length - cnt.wait, ready = pending.filter(p => p.status === 'ready' && p.include).length;
    const f = ui.pf && cnt[ui.pf] ? ui.pf : '';
    const list = pending.filter(p => !f || pkind(p) === f);
    const shown = list.slice(0, 400);
    const prog = saving ? `저장하는 중 ${saving.n} / ${saving.total}` : cnt.wait ? `읽는 중 ${done} / ${pending.length}` : !ready && !cnt.saved && cnt.skip === pending.length ? `${pending.length}개 모두 이미 들어와 있어요` : `다 읽었어요 · ${pending.length}개`;
    const pct = saving ? saving.n / Math.max(1, saving.total) : done / pending.length;
    box.innerHTML = `<div class="pendbar"><div class="pb-top"><b>${prog}</b><span class="msg" id="pendMsg">${esc(ui.pendMsg || '')}</span></div>
      <div class="bar big"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
      <div class="chips">${[['', '전체', pending.length]].concat(Object.keys(PK).filter(k => cnt[k]).map(k => [k, PK[k], cnt[k]])).map(([k, l, n]) => `<button type="button" class="chip" data-pf="${k}" aria-pressed="${f === k}">${l}<small>${n}</small></button>`).join('')}</div>
      ${!cnt.wait && !saving && (cnt.fill || cnt.new || cnt.opt) ? `<p class="psum0">본문 없는 원고 ${D.nameOnly}편 가운데 <b>${cnt.fill}편이 채워지고</b>, 새로 생기는 것은 <b>${cnt.new}편</b>${cnt.opt ? `(고르면 ${cnt.opt}편 더)` : ''}, 건너뛰는 것은 ${cnt.skip + cnt.fail}편이에요. 고친 제목·모임·주제는 그대로 둬요.</p>` : ''}
      <div class="actions">${ready || cnt.wait || saving ? `<button type="button" class="btn primary" id="saveAll" ${ready && !saving && !cnt.wait ? '' : 'disabled'}>${ready}편 저장하기</button>` : ''}${cnt.fail && pending.some(p => p.status === 'savefail') ? '<button type="button" class="btn" id="retryAll">실패한 것 다시 저장</button>' : ''}<button type="button" class="btn ghost" id="clearPend" ${saving ? 'disabled' : ''}>목록 비우기</button></div></div>
      <div class="list plist">${shown.map(p => {
        const k = pkind(p);
        const why = p.status === 'error' ? p.error : p.status === 'savefail' ? '저장하지 못했어요: ' + p.error : p.exists ? '이미 본문까지 있는 원고예요' : p.twin ? '같은 날짜·제목 파일이 목록에 있어요: ' + p.twin : p.future ? '날짜가 아직 안 지났어요' : p.optIn && !p.include ? '앱에 없는 새 원고예요. 넣으려면 왼쪽을 고르세요' : p.fill ? '이름만 있던 기록에 본문을 채워요' : k === 'new' ? '새 원고로 저장해요' : k === 'saved' ? '저장했어요' : k === 'skip' ? '저장하지 않아요' : '';
        const warn = p.status === 'ready' ? [!p.title && '제목 없음', !p.main && '본문 구절 없음', p.docDate && p.date && p.docDate !== p.date && '원고 안 날짜 ' + fmtDot(p.docDate)].filter(Boolean) : [];
        const sum = p.status === 'ready' || p.status === 'saved' || p.status === 'savefail' ? [fmtDot(p.date), [p.group, p.meeting].filter(Boolean).join(' '), p.title || '제목 없음', p.main].filter(Boolean).join(' · ') : '';
        const editable = p.status === 'ready' && !p.exists;
        return `<div class="prow k-${k}" data-k="${esc(p.key)}"><div class="ph">${editable ? `<label class="check"><input type="checkbox" data-inc ${p.include ? 'checked' : ''} aria-label="저장"></label>` : `<span class="pst st-${k}"></span>`}
          <div class="pm"><span class="pfile">${esc(p.file)}</span>${sum ? `<span class="psum">${esc(sum)}</span>` : ''}<span class="pwhy">${esc(why)}${warn.length ? ' · ' + esc(warn.join(', ')) : ''}</span></div>
          ${editable ? `<button type="button" class="btn ghost small" data-open>${p.open ? '닫기' : '고치기'}</button>` : ''}</div>
          ${p.open && editable ? fieldInputs(p, p.key) : ''}</div>`;
      }).join('')}${list.length > shown.length ? `<p class="hint center">나머지 ${list.length - shown.length}개는 위에서 고른 뒤 보여요.</p>` : ''}</div>`;
    renderNavOnly();
  }
  // 방금 넣은 것 되돌리기: 채운 원고는 넣기 전 그대로, 새로 생긴 원고는 저장소에서 없앰
  let lastBatch = null;
  async function undoBatch() {
    const b = lastBatch; if (!b) return; lastBatch = null; let n = 0;
    for (const x of b) { try { if (x.prev) { const c = Object.assign({}, x.prev); delete c.updatedAt; await putItem(c); } else if (mode === 'db') await col.doc(x.created).delete(); else { items = items.filter(y => y.id !== x.created); saveLocal(); dataChanged(); } n++; } catch (e) { /* 하나 실패해도 나머지 계속 */ } }
    setNote(n === b.length ? `넣기 전으로 ${n}편을 되돌렸어요.` : `${b.length}편 중 ${n}편을 되돌렸어요. 나머지는 인터넷 연결을 확인한 뒤 다시 해 주세요.`);
    pending = []; renderPending();
  }
  async function saveAll(retry) {
    const todo = pending.filter(p => retry ? p.status === 'savefail' : (p.status === 'ready' && p.include));
    if (!todo.length) return;
    saving = { n: 0, total: todo.length }; ui.pendMsg = ''; renderPending();
    let ok = 0, bad = 0, stop = ''; const batch = [];
    for (const p of todo) {
      const it = { id: p.fill ? p.id : makeId(p), cat: p.cat || '', file: p.file, date: p.date, docDate: p.docDate || '', group: p.group, meeting: p.meeting, area: p.area || '', people: p.people, title: p.title, main: p.main, refs: p.refs || [], points: p.points || [], keywords: p.keywords || [], topics: p.topics || [], text: p.text, addedAt: new Date().toISOString() };
      let prev = null;
      if (p.fill) { const ex = items.find(x => x.id === p.id); if (ex) { prev = Object.assign({}, ex); if (ex.sourceId) { it.source = ex.source || ''; it.sourceId = ex.sourceId; } if (ex.addedAt) it.addedAt = ex.addedAt; if (ex.topicsBy === 'user') { it.topics = ex.topics; it.topicsBy = 'user'; } if (ex.cat && !p.cat) it.cat = ex.cat;
        // 사용자가 고친 제목·모임·날짜·본문 구절은 그대로 (고친 표시가 있거나, 파일 이름에서 읽은 값과 다르면 고친 것으로 봄)
        const fn = ex.file ? X.parseFileName(ex.file, '') : null;
        ['title', 'group', 'meeting', 'date', 'area', 'main'].forEach(k => { const mine = (ex.userFields || []).includes(k) || (fn && ex[k] && fn[k] !== undefined && String(fn[k] || '') !== String(ex[k])); if (mine) it[k] = ex[k]; });
        if (ex.userFields) it.userFields = ex.userFields; } }
      try { await putItem(it); p.status = 'saved'; p.text = ''; ok++; batch.push(prev ? { prev } : { created: it.id }); }
      catch (e) { p.status = 'savefail'; p.error = e && e.code === 'quota_exceeded' ? '저장 공간이 가득 찼어요' : (e && (e.code || e.message)) || '오류'; bad++; if (e && e.code === 'quota_exceeded') { stop = '저장 공간이 가득 차서 멈췄어요.'; break; } }
      saving.n++; scheduleRender(); if (saving.n % 5 === 0) await tick();
    }
    saving = null;
    ui.pendMsg = stop || `${ok}편 저장했어요.${bad ? ` ${bad}편은 저장하지 못했어요. 다시 저장을 눌러 보세요.` : ''}`;
    if (batch.length) { lastBatch = batch; setNoteHtml(`${ok}편을 넣었어요. <button type="button" class="linkbtn" data-undobatch="1">방금 넣은 것 되돌리기</button>`); }
    renderPending();
  }

  // ---------- 자세히 (서랍) ----------
  let lastFocus = null;
  function openSheet(s) {
    if (!ui.sheet) lastFocus = document.activeElement;
    ui.sheet = s; ui.edit = false;
    $('sheet').hidden = false; $('scrim').hidden = false; document.body.style.overflow = 'hidden';
    renderSheet();
    const sh = $('sheet'); sh.setAttribute('tabindex', '-1'); sh.focus({ preventScroll: true });
  }
  function closeSheet() {
    ui.sheet = null; $('sheet').hidden = true; $('scrim').hidden = true; document.body.style.overflow = '';
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }
  // 모임 이름이 여러 곳에 있으면(예: 임원모임) 소속을 앞에 붙임
  function meetLabel(m) { if (!D.dupName.has(m.name)) return m.name; const g = m.place || (m.sec === 'campus' ? '대학선교부' : m.arr[0].group) || ''; return g && !m.name.includes(g) ? `${g} ${m.name}` : m.name; }
  function placeName(it) { const c = C(it); const g = it.group && !String(c.name).includes(it.group) ? it.group : (c.place || ''); return (D.dupName.has(c.name) && g) ? `${g} ${c.name}` : c.name; }
  // 원고 글을 읽기 좋게: 문단, 번호 줄은 굵게, 성경 구절 줄은 따로
  // 머리말 모양: b0 ■●◆▶, b1 ◎○□, r Ⅰ, o 첫째, d 1., p 1), c ①
  function headKind(l) {
    if (!l || l.length >= 80) return '';
    if (/^[■●◆▶▣❖]\s*[가-힣A-Za-z0-9]/.test(l)) return 'b0';
    if (/^[◎○□◇▷]\s*[가-힣A-Za-z0-9]/.test(l)) return 'b1';
    if (/^[ⅠⅡⅢⅣⅤ]\.?\s*\S/.test(l)) return 'r';
    if (/^(첫째|둘째|셋째|넷째|다섯째)\s*\S/.test(l)) return 'o';
    if (/^\d{1,2}\.\s*\S/.test(l) && !/^\d{1,2}\.\d/.test(l)) return 'd';
    if (/^\d{1,2}\)\s*\S/.test(l)) return 'p';
    if (/^[①-⑩]\s*\S/.test(l)) return 'c';
    return '';
  }
  // 차례의 단계: ■ > ◎ > 번호(처음 나온 순서). 위 단계 없이 나오면 한 단계만 들여씀. 모양이 하나뿐이면 들여쓰지 않음
  function tocLevels(kinds) {
    const fixed = { b0: 0, b1: 1 }, order = [];
    kinds.forEach(k => { if (!(k in fixed) && !order.includes(k)) order.push(k); });
    const rank = k => k in fixed ? fixed[k] : 2 + order.indexOf(k);
    if (new Set(kinds).size < 2) return kinds.map(() => 0);
    const out = [], stack = [];
    kinds.forEach(k => { const r = rank(k); while (stack.length && stack[stack.length - 1].r >= r) stack.pop(); const lv = stack.length ? stack[stack.length - 1].lv + 1 : 0; stack.push({ r, lv }); out.push(Math.min(lv, 2)); });
    return out;
  }
  function readHtml(text) {
    let lines = String(text || '').replace(/\r/g, '').split('\n').map(x => x.trim());
    let o = '', buf = [], cite = '';
    // 첫머리(파일 이름·날짜·모임·제목)는 위에 이미 있으니 접어 둠. 글자는 그대로 둠.
    const ne = lines.map((l, i) => l ? i : -1).filter(i => i >= 0);
    const bi = ne.slice(0, 8).find(i => /^본문\s*(말씀)?\s*[:：]/.test(lines[i]));
    if (bi !== undefined) {
      const head = lines.slice(0, bi).filter(Boolean);
      if (head.length) o += `<details class="rfold"><summary>원고 첫머리 · 날짜, 모임, 제목</summary><div>${head.map(esc).join('<br>')}</div></details>`;
      lines = lines.slice(bi);
    }
    const flush = () => { if (buf.length) { o += `<p>${buf.map(esc).join(' ')}</p>`; buf = []; } };
    const VN = /^([\[(（]\s*\d{1,3}\s*[\])）])\s*/;
    const splitV = l => { const parts = l.split(/(?=[\[(（]\s*\d{1,3}\s*[\])）])/).map(x => x.trim()).filter(Boolean); return parts.length > 1 && parts.every(x => VN.test(x)) ? parts : [l]; };
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (!l) { flush(); continue; }
      const bm = l.match(/^(본문\s*(?:말씀)?\s*[:：]\s*)(.*)$/);
      if (bm) {
        flush();
        // 본문 줄 뒤에 붙은 절도 나눔: [1] … [2] …, (1) …, 1 …
        let first = bm[2], refPart = first, after = [];
        const at = first.search(/[\[(（]\s*\d{1,3}\s*[\])）]/);
        if (at > 0 && X.parseRef(first.slice(0, at))) { refPart = first.slice(0, at).trim(); after = splitV(first.slice(at).trim()); }
        const vv = after.slice();
        let num = null;
        while (k + 1 < lines.length && lines[k + 1]) {
          const nx = lines[k + 1];
          if (VN.test(nx)) { vv.push(...splitV(nx)); k++; continue; }
          const nm = nx.match(/^(\d{1,3})\s+\S/);
          if (nm && (num === null ? vv.length === 0 : +nm[1] === num + 1)) { num = +nm[1]; vv.push(nx); k++; continue; }
          break;
        }
        const vh = vv.map(v => { const m = v.match(VN) || v.match(/^(\d{1,3})\s+/); return m ? `<p><sup>${esc(m[1].trim())}</sup>${esc(v.slice(m[0].length))}</p>` : `<p>${esc(v)}</p>`; });
        const body = vh.length > 7 ? vh.slice(0, 5).join('') + `<details class="rmore"><summary>본문 ${vh.length - 5}절 더 보기</summary>${vh.slice(5).join('')}</details>` : vh.join('');
        o += `<div class="rpass"><cite>${esc(bm[1].trim())} ${esc(refPart)}</cite>${body}</div>`; continue;
      }
      // 머리말: ■·◎ 같은 표시와 1. 1) ① 첫째 Ⅰ 번호. 바로 아래 줄도 번호면 머리말이 아니라 나열(목록)로 봄
      const hk = headKind(l);
      if (hk) {
        flush();
        const runPrev = k > 0 && lines[k - 1] && headKind(lines[k - 1]) === hk && /^[dpcor]$/.test(hk), runNext = k + 1 < lines.length && lines[k + 1] && headKind(lines[k + 1]) === hk && /^[dpcor]$/.test(hk);
        o += runPrev || runNext ? `<p class="rli">${esc(l)}</p>` : `<h4 data-st="${hk}">${esc(l)}</h4>`; continue;
      }
      if (/^[\(（]?\s*[가-힣]{1,6}\s?\d{1,3}\s*[:장]\s*\d{0,3}/.test(l) && X.parseRef(l) && l.length < 140) {
        flush(); const rest = l.replace(/^[\(（]?\s*[가-힣]{1,6}\s?\d{1,3}\s*[:장]\s*[\d\-~절\s]*[\)）]?\s*/, '');
        if (!/[가-힣]/.test(rest)) { if (cite) o += `<blockquote><cite>${esc(cite)}</cite></blockquote>`; cite = l; continue; }
        if (rest.length > 12 && !/(입니다|이다|합니다|습니다)\.?$/.test(l)) { if (cite) { o += `<blockquote><cite>${esc(cite)}</cite></blockquote>`; cite = ''; } o += `<blockquote>${esc(l)}</blockquote>`; continue; }
      }
      if (cite) { o += `<blockquote><cite>${esc(cite)}</cite>${esc(l)}</blockquote>`; cite = ''; continue; }
      buf.push(l); if (/[\.\?!다요]$/.test(l) && buf.join('').length > 160) flush();
    }
    flush(); if (cite) o += `<blockquote><cite>${esc(cite)}</cite></blockquote>`;
    return o;
  }
  // 같은 제목 원고끼리 달라진 곳 (본문이 있는 원고끼리만). 머리(날짜·모임·가정)는 빼고, 거의 같은 줄은 바뀐 낱말만
  function diffHtml(it, all) {
    if (!it.text) return '';
    const others = all.filter(x => x.id !== it.id && x.text); if (!others.length) return '';
    const body = t => { const L = String(t).split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length > 1); const k = L.findIndex(x => /본문\s*말씀|본문\s*:/.test(x)); return k > 0 ? L.slice(k) : L.slice(3); };
    const words = x => x.split(' ');
    const sim = (a, b) => { const A = new Set(words(a)), B = new Set(words(b)); let n = 0; A.forEach(w => { if (B.has(w)) n++; }); return n / Math.max(A.size, B.size); };
    const B = body(it.text), Bs = new Set(B);
    const cmp = o => {
      const O = body(o.text), Os = new Set(O);
      let add = O.filter(x => !Bs.has(x)), del = B.filter(x => !Os.has(x));
      const subs = new Map(), used = new Set();
      if (add.length * del.length > 3000) return { o, add, del, subs: [] }; // 거의 다른 원고면 낱말 짝짓기는 건너뜀(느려지지 않게)
      add = add.filter(a => { let best = -1, bs = 0; del.forEach((d, k) => { if (used.has(k)) return; const v = sim(a, d); if (v > bs) { bs = v; best = k; } }); if (bs >= 0.5) { used.add(best); const aw = words(a), dw = words(del[best]); const dS = new Set(dw), aS = new Set(aw); const na = aw.filter(w => !dS.has(w)).join(' '), nd = dw.filter(w => !aS.has(w)).join(' '); if (na || nd) { const key = nd + '→' + na; subs.set(key, (subs.get(key) || 0) + 1); } return false; } return true; });
      del = del.filter((d, k) => !used.has(k));
      return { o, add, del, subs: [...subs.entries()] };
    };
    const rows = others.map(cmp);
    const cut = x => esc(x.length > 110 ? x.slice(0, 110) + '…' : x);
    const li = (arr, cls) => arr.slice(0, 5).map(x => `<li class="${cls}">${cut(x)}</li>`).join('') + (arr.length > 5 ? `<li class="dm">외 ${arr.length - 5}줄</li>` : '');
    return `<section class="diffs"><p class="subh">원고마다 달라진 곳</p><p class="hint">이 원고(${esc(fmtDot(it.date))} ${esc(placeName(it))})와 본문이 있는 같은 제목 원고 ${others.length}편을 비교했어요. 머리(날짜·모임·가정)는 빼고 봐요.</p>
      ${rows.map(r => { const n = r.subs.length + r.add.length + r.del.length; return `<details class="dr"><summary><b>${esc(fmtDot(r.o.date))} ${esc(placeName(r.o))}</b><span>${n ? [r.subs.length && `낱말 바뀜 ${r.subs.reduce((a, x) => a + x[1], 0)}곳`, r.add.length && `더한 줄 ${r.add.length}`, r.del.length && `뺀 줄 ${r.del.length}`].filter(Boolean).join(' · ') : '본문이 똑같아요'}</span></summary>${n ? `<ul class="dfl">${r.subs.slice(0, 8).map(([k, c]) => { const [a, b] = k.split('→'); return `<li class="ds"><del>${esc(a || '(없음)')}</del> → <ins>${esc(b || '(없음)')}</ins>${c > 1 ? ` <small>${c}곳</small>` : ''}</li>`; }).join('')}${li(r.add, 'da')}${li(r.del, 'dd')}</ul>` : ''}<button type="button" class="linkbtn" data-id="${esc(r.o.id)}">그 원고 열기</button></details>`; }).join('')}</section>`;
  }
  function sermonHtml(it, pane) {
    const c = C(it), tk = squash(it.title);
    const all = tk ? D.list.filter(x => squash(x.title) === tk).sort(byDateDesc) : [it];
    const withText = it.text ? it : all.find(x => x.text);
    const r0 = X.parseRef(it.main || '');
    const sameRef = r0 ? D.list.filter(x => !all.includes(x) && X.overlap(r0, X.parseRef(x.main || '')) === 2) : [];
    const near = tk ? D.list.filter(x => !all.includes(x) && titleSim(x.title, it.title) >= SIM) : [];
    const tps = topicsOfItem(it), pps = peopleOfItem(it);
    const mains = [...new Set(all.map(x => x.main).filter(Boolean))];
    const chip = x => `<button type="button" class="tp" data-id="${esc(x.id)}"><i class="dot d-${C(x).sec}"></i>${esc(placeName(x))} <small>${esc(yearOf(x).slice(2))}.${esc(md(x.date))}</small></button>`;
    const simIds = new Set();
    const todo = (() => {
      if (c.sec !== 'parish' || !tk) return '';
      const doneK = new Set(all.map(x => C(x).key)); const mine = all.map(C);
      const cand = [...D.meets.values()].filter(m => m.sec === 'parish' && !doneK.has(m.key) && mine.some(cc => peerOf(m, cc))).sort((a, b) => ko(a.name, b.name));
      const simAt = m => m.arr.find(x => squash(x.title) !== tk && titleSim(x.title, it.title) >= SIM);
      const t = cand.filter(m => !simAt(m)), sim = cand.filter(m => simAt(m)); sim.forEach(m => simIds.add(simAt(m).id));
      return (t.length ? `<div><p class="subh">같은 차례 모임 중 아직 안 전한 곳 ${t.length}곳</p><div class="places">${t.map(m => `<button type="button" class="place todo" data-meet="${esc(m.key)}" data-goview="meetings">${esc(m.name)} <small>아직</small></button>`).join('')}</div></div>` : '') +
        (sim.length ? `<div><p class="subh">비슷한 제목으로 전한 곳 ${sim.length}곳</p><div class="tps">${sim.map(m => { const x = simAt(m); return `<button type="button" class="tp" data-id="${esc(x.id)}"><i class="dot d-${C(x).sec}"></i>${esc(m.name)} <small>"${esc(x.title)}" · ${esc(yearOf(x).slice(2))}.${esc(md(x.date))}</small></button>`; }).join('')}</div></div>` : '');
    })();
    const hist = all.length > 1 ? `<section class="hist"><p class="subh">이 말씀을 전한 이력 · ${all.length}번${all.length > 2 ? ` · ${esc(fmtDot(all[all.length - 1].date))}부터` : ''}</p><ol class="tl">${all.map(x => `<li${x.id === it.id ? ' class="on" aria-current="true"' : ''}><button type="button" data-id="${esc(x.id)}"><span class="tld">${esc(fmtDot(x.date))}</span><span class="tlp"><i class="dot d-${C(x).sec}"></i>${esc(placeName(x))}</span>${x.text ? '<span class="tlt">원고</span>' : ''}</button></li>`).join('')}</ol></section>` : '';
    const reading = withText ? `<section class="reader"><div class="rhead"><p class="subh">원고 읽기${withText !== it ? ` · ${esc(placeName(withText))} ${esc(fmtDot(withText.date))} 원고` : ''}</p><span class="hint">${withText.text.length.toLocaleString()}자 · 약 ${Math.max(1, Math.round(withText.text.length / 500))}분</span></div>
      <div class="rtools" role="group" aria-label="읽기 글자 크기"><button type="button" class="btn small" data-rsize="-1" aria-label="글자 작게"${ui.readSize <= 0 ? ' disabled' : ''}>가−</button><button type="button" class="btn small" data-rsize="1" aria-label="글자 크게"${ui.readSize >= 3 ? ' disabled' : ''}>가+</button><button type="button" class="btn small" data-readmode="${esc(withText.id)}">${ic('book')}크게 읽기</button></div>
      <div class="rtext rs${ui.readSize}${withText.text.length > 1800 ? ' clip' : ''}" id="rText">${readHtml(withText.text)}</div>${withText.text.length > 1800 ? '<button type="button" class="btn ghost small" data-readall="1">끝까지 읽기</button>' : ''}</section>` :
      `<div class="soft"><b>본문은 아직 들어오지 않았어요</b><p>파일 이름에서 날짜, 모임, 제목만 가져온 기록이에요. 이 원고 파일(한글이나 워드)을 원고 넣기에 넣으면 본문과 주제가 채워져요.</p><a class="btn small" href="#add" data-closego="1">원고 넣기로 가기</a></div>`;
    return `<div class="shead"><div class="chips"><span class="badge s-${c.sec}">${SECS[c.sec]}</span><span class="badge" style="background:var(--soft)">${esc(agoText(it.date))}</span>${pane ? `<button type="button" class="btn ghost small" data-id="${esc(it.id)}" data-sheet="1">자세히 · 고치기</button>` : ''}</div>
      <h2 class="st" id="${pane ? 'pTitle2' : 'sTitle'}">${esc(it.title || '제목 없음')}</h2>
      <p class="meta"><span class="nw"><i class="dot d-${c.sec}"></i>${esc(fmtLong(it.date))}</span> · ${esc(metaLine(it))}${mains.length ? mains.map(m => ` <span class="ref">${esc(m)}</span>`).join('') : ''}${mains.length && !it.text && X.parseRef(it.title || '') ? ' <small class="rfrom">본문 구절은 제목에서 읽었어요</small>' : ''}</p></div>
      ${hist}
      ${tps.length || pps.length ? `<div class="tagrow">${tps.map(t => `<button type="button" class="tag${guessed(it) ? ' guess' : ''}" data-topicgo="${esc(t)}">${esc(t)}</button>`).join('')}${pps.map(t => `<button type="button" class="tag person" data-persongo="${esc(t)}">${esc(t)}</button>`).join('')}${guessed(it) ? '<span class="hint">제목으로 짐작한 주제</span>' : ''}</div>` : ''}
      ${diffHtml(it, all)}
      ${pointsHtml(it.points)}
      ${reading}
      ${todo}
      ${(near2 => near2.length ? `<div><p class="subh">제목이 비슷한 말씀 ${near2.length}편</p><div class="tps">${near2.slice(0, 8).map(x => `<button type="button" class="tp" data-id="${esc(x.id)}">${esc(x.title)} <small>${esc(placeName(x))} · ${esc(yearOf(x).slice(2))}.${esc(md(x.date))}</small></button>`).join('')}</div></div>` : '')(near.filter(x => !simIds.has(x.id)))}
      ${sameRef.length ? `<div><p class="subh">같은 본문으로 전한 다른 말씀 ${sameRef.length}편</p><div class="tps">${sameRef.slice(0, 8).map(x => `<button type="button" class="tp" data-id="${esc(x.id)}">${esc(x.title)} <small>${esc(placeName(x))} · ${esc(yearOf(x).slice(2))}.${esc(md(x.date))}</small></button>`).join('')}</div></div>` : ''}
      <dl class="kv">${it.people ? `<dt>대상 가정</dt><dd>${esc(it.people)}</dd>` : ''}${it.docDate && it.docDate !== it.date ? `<dt>원고 안 날짜</dt><dd>${esc(fmtDot(it.docDate))}</dd>` : ''}${(it.refs || []).length ? `<dt>인용 구절</dt><dd>${esc(it.refs.slice(0, 12).join(', '))}${it.refs.length > 12 ? ` 외 ${it.refs.length - 12}곳` : ''}</dd>` : ''}${it.file ? `<dt>파일</dt><dd class="file">${esc(it.file)}</dd>` : ''}</dl>`;
  }
  function renderSheet() {
    const s = ui.sheet; if (!s) return;
    const body = $('sBody');
    if (s.day) {
      const arr = D.byDay.get(s.day) || [];
      $('sEdit').hidden = true; $('sCrumb').textContent = '그날 전한 말씀';
      body.innerHTML = `<h2 class="st" id="sTitle">${esc(fmtLong(s.day))}</h2><p class="meta">말씀 ${arr.length}편</p><div class="prepout">${arr.map(it => matchBtn(it)).join('')}</div>`;
      return;
    }
    const it = items.find(x => x.id === s.id);
    if (!it) { closeSheet(); return; }
    const c = C(it);
    $('sEdit').hidden = false; $('sEdit').textContent = ui.edit ? '취소' : '고치기';
    $('sCrumb').textContent = [SECS[c.sec], c.place, c.name].filter(Boolean).join(' › ');
    if (ui.edit) {
      body.innerHTML = `<h2 class="st" id="sTitle">원고 고치기</h2>${fieldInputs(it, 'd')}
        <p class="hint">주제를 고치면 제목이 같은 다른 원고의 주제도 같이 바뀌어요.</p>
        <div class="actions"><button type="button" class="btn primary" id="dSave">저장</button><button type="button" class="btn" id="dCancel">취소</button><span class="msg" id="dMsg" role="status"></span></div>
        <div class="delzone"><button type="button" class="btn danger small" id="dDel">이 원고 지우기</button><p class="hint">지운 원고는 목록에서만 빠지고 저장소에 남아요. 원고 넣기 화면의 '최근 지운 원고'에서 어느 기기에서나 되살릴 수 있어요.</p></div>`;
      editBase = JSON.stringify(readInputs(body, Object.assign({}, it)));
      return;
    }
    body.innerHTML = sermonHtml(it);
  }
  // 요점: 번호가 1부터 빠짐없이 이어질 때만 보여 줌(확실하지 않으면 감추고 원고 전체 보기로)
  function pointsHtml(points) {
    const P = (points || []).map(x => { const m = String(x).match(/^\s*(\d{1,2})\s*([\)\.])\s*(.*)$/); return m ? { n: +m[1], st: m[2], t: m[3].trim() } : null; });
    if (P.length < 2 || P.some(p => !p || !p.t)) return '';
    const st1 = P[0].st, styles = new Set(P.map(p => p.st));
    if (styles.size > 2) return '';
    let n1 = 0, n2 = 0, ok = true; const tree = [];
    for (const p of P) {
      if (p.st === st1) { if (p.n !== n1 + 1) { ok = false; break; } n1 = p.n; n2 = 0; tree.push({ t: p.t, kids: [] }); }
      else { if (p.n !== n2 + 1 || !tree.length) { ok = false; break; } n2 = p.n; tree[tree.length - 1].kids.push(p.t); }
    }
    if (!ok) return '';
    return `<div><p class="subh">요점</p><ol class="points">${tree.map(x => `<li>${esc(x.t)}${x.kids.length ? `<ol class="sub">${x.kids.map(k => `<li>${esc(k)}</li>`).join('')}</ol>` : ''}</li>`).join('')}</ol></div>`;
  }
  let editBase = '';
  const editDirty = () => { if (!ui.edit || !ui.sheet) return false; const it = items.find(x => x.id === ui.sheet.id); return !!it && JSON.stringify(readInputs($('sBody'), Object.assign({}, it))) !== editBase; };
  function askDiscard(then) { if (!editDirty()) { then(); return true; } const m = $('dMsg'); if (m && m.dataset.armed) { delete m.dataset.armed; then(); return true; } if (m) { m.dataset.armed = '1'; m.textContent = '고친 내용이 아직 저장되지 않았어요. 버리려면 한 번 더 누르세요.'; } return false; }
  async function saveSheet() {
    const it = items.find(x => x.id === ui.sheet.id); if (!it) return;
    const before = JSON.stringify(topicsOfItem(it));
    const copy = readInputs($('sBody'), Object.assign({}, it));
    const changed = JSON.stringify(copy.topics || []) !== before;
    if (changed) copy.topicsBy = 'user'; // 직접 고친 주제는 다시 짐작으로 덮지 않음
    const uf = new Set(it.userFields || []); ['title', 'group', 'meeting', 'date', 'area', 'main'].forEach(k => { if (String(copy[k] || '') !== String(it[k] || '')) uf.add(k); }); if (uf.size) copy.userFields = [...uf]; // 고친 칸은 원고를 넣어도 덮지 않음
    try {
      await putItem(copy); // 기록 번호는 그대로 둠 (자동 가져오기와 짝이 맞도록)
      const tk = squash(copy.title), tp = JSON.stringify(copy.topics || []);
      const same = changed && tk ? items.filter(x => x.id !== copy.id && squash(x.title) === tk && JSON.stringify(topicsOfItem(x)) !== tp) : [];
      for (const x of same) await putItem(Object.assign({}, x, { topics: copy.topics || [], topicsBy: 'user' }));
      ui.edit = false; renderSheet();
      setNote(same.length ? `저장했어요. 제목이 같은 원고 ${same.length}편의 주제도 같이 바꿨어요.` : '');
    } catch (e) { $('dMsg').textContent = '저장하지 못했어요.'; }
  }

  // ---------- 크게 읽기 (강단에서 아이폰·아이패드로) ----------
  let wakeLock = null, readBack = null, lastPlanGone = null;
  async function openReadMode(id) {
    const it = items.find(x => x.id === id); if (!it || !it.text) return;
    readBack = document.activeElement;
    const box = $('readMode');
    box.innerHTML = `<div class="rmbar"><button type="button" class="iconbtn" data-readclose="1" aria-label="크게 읽기 닫기">${ic('close')}</button><b>${esc(it.title || '')}</b><span class="rtools"><button type="button" class="btn small" data-rsize="-1" aria-label="글자 작게"${ui.readSize <= 0 ? ' disabled' : ''}>가−</button><button type="button" class="btn small" data-rsize="1" aria-label="글자 크게"${ui.readSize >= 3 ? ' disabled' : ''}>가+</button><button type="button" class="btn small" data-rdark="1" aria-pressed="${ui.readDark}">${ui.readDark ? '밝은 바탕' : '어두운 바탕'}</button></span></div><div class="rmbody"><h1>${esc(it.title || '')}</h1><p class="rmmeta">${esc(fmtLong(it.date))} · ${esc(placeName(it))}${it.main ? ' · ' + esc(it.main) : ''}</p><div class="rtext rs${ui.readSize + 2}">${readHtml(it.text)}</div></div>`;
    box.classList.toggle('dark', ui.readDark); box.dataset.id = id;
    box.hidden = false; document.body.style.overflow = 'hidden';
    const pos = readPos()[id];
    if (pos && pos > 0.02) { requestAnimationFrame(() => { box.scrollTop = pos * (box.scrollHeight - box.clientHeight); }); box.querySelector('.rmbody').insertAdjacentHTML('afterbegin', `<p class="rmresume">읽던 곳에서 이어서 보여 드려요. <button type="button" class="linkbtn" data-readtop="1">처음부터</button></p>`); }
    box.querySelectorAll('details').forEach(d => { if (!d.classList.contains('rfold')) d.open = true; });
    const hs = [...box.querySelectorAll('.rmbody .rtext h4')];
    if (hs.length >= 2) {
      hs.forEach((h, i) => { h.id = 'rmh' + i; });
      const lv = tocLevels(hs.map(h => h.dataset.st || 'd'));
      box.querySelector('.rmbody .rmmeta').insertAdjacentHTML('afterend', `<details class="rmtoc"${hs.length <= 6 ? ' open' : ''}><summary>차례 ${hs.length}</summary><nav aria-label="원고 차례">${hs.map((h, i) => `<button type="button" class="tocb lv${lv[i]}" data-rmgo="rmh${i}">${esc(h.textContent.trim().replace(/^[■●◆▶▣❖◎○□◇▷]\s*/, '').slice(0, 44))}</button>`).join('')}</nav></details>`);
    }
    box.focus();
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { wakeLock = null; }
  }
  const POS_KEY = 'sermon-readpos-v1';
  function readPos() { try { return JSON.parse(localStorage.getItem(POS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  let posTimer = null;
  function saveReadPos() { const box = $('readMode'); if (box.hidden || !box.dataset.id) return; clearTimeout(posTimer); posTimer = setTimeout(() => { const all = readPos(); const f = box.scrollTop / Math.max(1, box.scrollHeight - box.clientHeight); all[box.dataset.id] = Math.round(f * 1000) / 1000; const keys = Object.keys(all); if (keys.length > 60) delete all[keys[0]]; try { localStorage.setItem(POS_KEY, JSON.stringify(all)); } catch (e) { /* 괜찮음 */ } }, 400); }
  function closeReadMode() {
    const box = $('readMode'); if (box.hidden) return;
    box.hidden = true; box.innerHTML = ''; document.body.style.overflow = ui.sheet ? 'hidden' : '';
    try { wakeLock && wakeLock.release(); } catch (e) { /* 괜찮음 */ } wakeLock = null;
    if (readBack && document.contains(readBack)) readBack.focus();
  }

  document.getElementById('readMode') && document.getElementById('readMode').addEventListener('scroll', saveReadPos, { passive: true });
  window.addEventListener('beforeunload', e => { if (saving) { e.preventDefault(); e.returnValue = ''; } });
  // ---------- 백업 ----------
  const csvCell = v => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function backupCsv() {
    const head = ['날짜', '요일', '구분', '소속', '모임', '연합 지역', '제목', '본문', '주제', '성경 인물', '대상 가정', '본문 있음', '파일', '기록 번호'];
    const rows = D.list.map(it => { const c = C(it); return [it.date, isDate(it.date) ? dow(it.date) : '', SECS[c.sec], c.sec === 'parish' ? c.place : (it.group || ''), c.name, it.area || '', it.title, it.main, topicsOfItem(it).join(', '), peopleOfItem(it).join(', '), it.people, it.needsText ? '아니요' : '예', it.file, it.id]; });
    // 아래에 따로: 준비하는 말씀 (원고 표와 섞이지 않게 빈 줄 뒤)
    const extra = [[], ['[준비하는 말씀]'], ['날짜', '모임', '제목', '상태']].concat(plans.slice().sort(planSort).map(pl => [pl.date, planMeetName(pl), pl.title, planState(pl).txt]));
    return '\ufeff' + [head].concat(rows, extra).map(r => r.map(csvCell).join(',')).join('\r\n');
  }
  async function download(kind) {
    const msg = $('bkMsg'); msg.textContent = '';
    const day = todayStr();
    const file = kind === 'csv' ? { filename: `말씀원고_${day}.csv`, data: new Blob([backupCsv()], { type: 'text/csv;charset=utf-8' }) } :
      { filename: `말씀원고_전체백업_${day}.json`, data: new Blob([JSON.stringify({ app: '말씀 원고 관리', savedAt: new Date().toISOString(), count: items.length, sermons: items, deleted: trashed, settings: { mine: prefs || null, plans } }, null, 1)], { type: 'application/json' }) };
    try {
      const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (dl) { await dl.save(file); msg.textContent = `${file.filename}을 내려받았어요.`; return; }
    } catch (e) { if (e && /cancel|declin|abort/i.test(String(e.code || e.message))) { msg.textContent = '내려받기를 취소했어요.'; return; } }
    try { await navigator.clipboard.writeText(kind === 'csv' ? backupCsv() : JSON.stringify(items)); msg.textContent = '여기서는 내려받기가 안 돼서 대신 복사했어요. 엑셀이나 메모장에 붙여 넣어 저장하세요.'; }
    catch (e) { msg.textContent = '내려받지 못했어요. 잠시 뒤 다시 눌러 주세요.'; }
  }

  // ---------- 그리기 ----------
  function renderNavOnly() { if (D) renderNav(); }
  function renderView() {
    if (!D) D = derive();
    VIEWS.forEach(([v]) => { $('v-' + v).hidden = v !== ui.view; });
    renderNav();
    if (ui.view === 'home') renderHome();
    else if (ui.view === 'find') renderFind();
    else if (ui.view === 'meetings') renderMeetings();
    else if (ui.view === 'library') renderLibrary();
    else if (ui.view === 'topics') renderTopics();
    else if (ui.view === 'year') renderYear();
    else if (ui.view === 'mine') renderMine();
    else if (ui.view === 'plan') renderPlan();
    else { renderPending(); renderTrash(); }
  }
  // 저장소가 바뀔 때마다 다시 그리되, 한꺼번에 저장할 때는 몰아서 한 번에 (빠르게)
  let dcTimer = null, dcFirst = true;
  function dataChangedNow() { dcTimer = null; D = derive(); renderView(); if (ui.sheet) renderSheet(); warmSearch(); }
  // 찾기 색인은 쉬는 틈에 미리 만들어 둠 (본문이 많아도 첫 찾기가 바로 되게)
  function warmSearch() { const d0 = D, go = () => { if (D === d0 && items.length) { try { void D.sidx; } catch (e) { /* 다음에 */ } } }; if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500); }
  function dataChanged() {
    if (dcFirst) { dcFirst = false; return dataChangedNow(); }
    if (!dcTimer) dcTimer = setTimeout(dataChangedNow, saving ? 900 : 120);
  }
  function route() {
    const h = location.hash.replace('#', '');
    ui.view = VIEWS.some(v => v[0] === h) ? h : 'home';
    renderView();
    window.scrollTo(0, 0);
  }

  // ---------- 이벤트 ----------
  window.addEventListener('hashchange', route);
  // 자정이 지나면(사용자 기기 날짜 기준) 오늘 날짜·"몇 주 전"을 다시 셈
  let lastDay = todayStr();
  const dayTick = () => { const t = todayStr(); if (t !== lastDay) { lastDay = t; if (D) { D = derive(); renderView(); } } };
  setInterval(dayTick, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) dayTick(); });
  $('files').addEventListener('change', e => { handleFiles(e.target.files); e.target.value = ''; });
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  // 폴더째 끌어 놓기: 하위 폴더까지 읽어 한글(.hwp·.hwpx)·워드(.docx)만
  async function filesFromDrop(dt) {
    const ents = [...(dt.items || [])].map(i => i.webkitGetAsEntry ? i.webkitGetAsEntry() : null).filter(Boolean);
    if (!ents.some(e => e.isDirectory)) return [...dt.files];
    const out = [];
    const walk = async (ent, path) => {
      if (ent.isFile) { try { const f = await new Promise((res, rej) => ent.file(res, rej)); try { f._path = path + ent.name; } catch (e) { /* 읽기 전용 */ } out.push(f); } catch (e) { /* 읽지 못한 파일 */ } return; }
      if (!ent.isDirectory) return; const rd = ent.createReader(); let got;
      do { got = await new Promise((res, rej) => rd.readEntries(res, rej)).catch(() => []); for (const c of got) await walk(c, path + ent.name + '/'); } while (got.length);
    };
    setNote('폴더 안의 한글·워드 파일을 찾는 중이에요…');
    for (const e of ents) await walk(e, '');
    return out;
  }
  const onDrop = e => { const dt = e.dataTransfer; if (!dt) return; if ((dt.items && dt.items.length) || dt.files.length) filesFromDrop(dt).then(handleFiles); };
  drop.addEventListener('drop', e => { e.stopPropagation(); onDrop(e); });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); onDrop(e); });
  if ('webkitdirectory' in document.createElement('input') && !/iPhone|iPad|iPod/.test(navigator.userAgent)) { $('folderBtn').hidden = false; $('folder').addEventListener('change', e => { handleFiles(e.target.files); e.target.value = ''; }); }
  $('pTitle').addEventListener('input', renderPrep);
  $('prepForm').addEventListener('submit', e => e.preventDefault());
  $('qMeet').addEventListener('input', renderMeetings);
  $('qLib').addEventListener('input', renderLibrary);
  let fT = null;
  $('qFind').addEventListener('input', () => { clearTimeout(fT); fT = setTimeout(renderFind, D && D.list.length > 1500 ? 120 : 40); });
  $('qFind').addEventListener('keydown', e => { if (e.key === 'Enter') { rememberFind(); e.target.blur(); } });
  $('qFind').addEventListener('change', rememberFind);
  $('qTop').addEventListener('input', renderTopics);
  $('libYear').addEventListener('change', e => { ui.libYear = e.target.value; renderLibrary(); });
  $('libSort').addEventListener('change', e => { ui.libSort = e.target.value; saveUi(); renderLibrary(); });
  $('topYear').addEventListener('change', e => { ui.topYear = e.target.value; renderTopics(); });
  $('libMode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; if (b.dataset.m === 'topic') { location.hash = '#topics'; return; } ui.libMode = b.dataset.m; saveUi(); renderLibrary(); });
  $('planForm').addEventListener('submit', e => { e.preventDefault();
    const title = $('plTitle').value.trim(), sel = $('plMeet').value, date = $('plDate').value, newName = $('plNew').value.trim();
    if (!title) { $('plMsg').textContent = '제목을 써 주세요.'; $('plTitle').focus(); return; }
    if (sel === '__new' && !newName) { $('plMsg').textContent = '새 모임 이름을 써 주세요. 예: 남양주오남교회'; $('plNew').focus(); return; }
    const meet = sel === '__new' ? '' : sel, m = D.meets.get(meet);
    const row = { id: ui.planEdit || 'p' + Date.now().toString(36), title, meet, meetName: m ? meetLabel(m) : newName, date: isDate(date) ? date : '', at: new Date().toISOString() };
    const was = ui.planEdit; ui.planEdit = '';
    savePlans(was ? plans.map(x => x.id === was ? Object.assign({}, x, row) : x) : plans.concat(row));
    $('plTitle').value = ''; $('plDate').value = ''; $('plNew').value = ''; $('plMsg').textContent = `${was ? '고쳤어요' : '정해 두었어요'}: ${title}`; renderPlanCheck(); });
  $('plCancel').addEventListener('click', () => { ui.planEdit = ''; $('plTitle').value = ''; $('plDate').value = ''; $('plNew').value = ''; $('plMsg').textContent = ''; renderPlanCheck(); });
  $('plTitle').addEventListener('input', renderPlanCheck); $('plMeet').addEventListener('change', renderPlanCheck);
  $('minePick').addEventListener('change', e => { if (e.target.id !== 'mineSel') return; ui.mineM = e.target.value; ui.mineAll = false; ui.mineSec = ''; renderMine(); });
  $('libGroup').addEventListener('change', e => { ui.libGroup = e.target.checked; saveUi(); renderLibrary(); });
  $('main').addEventListener('input', e => {
    if (e.target.id === 'mTitle') { ui.mt = e.target.value; renderMeetCheck(); }
  });
  $('pending').addEventListener('click', e => {
    const t = e.target;
    if (t.id === 'saveAll') saveAll(false);
    if (t.id === 'retryAll') saveAll(true);
    if (t.id === 'clearPend') { pending = pending.filter(p => p.status === 'queued' || p.status === 'reading'); ui.pendMsg = ''; ui.pf = ''; renderPending(); }
    const pf = t.closest('[data-pf]'); if (pf) { ui.pf = pf.dataset.pf; renderPending(); }
    const op = t.closest('[data-open]'); if (op) { const p = pending.find(x => x.key === op.closest('.prow').dataset.k); if (p) { const fl = op.closest('.prow').querySelector('.fields'); if (fl) readInputs(fl, p); p.open = !p.open; renderPending(); } }
  });
  $('pending').addEventListener('change', e => {
    if (!e.target.matches('[data-inc]')) return;
    const p = pending.find(x => x.key === e.target.closest('.prow').dataset.k);
    if (p) { p.include = e.target.checked; renderPending(); }
  });
  document.addEventListener('click', e => {
    const t = e.target;
    const nav = t.closest('.nav a, .tabbar a');
    if (nav) { if (nav.dataset.v === 'meetings') ui.meet = null; if (nav.dataset.v === 'topics') ui.topic = null; if (nav.dataset.v === ui.view) { e.preventDefault(); renderView(); window.scrollTo(0, 0); } return; }
    const yb = t.closest('[data-year]'); if (yb) { ui.mapYear = yb.dataset.year; renderYear(); return; }
    const dayb = t.closest('[data-day]'); if (dayb) { const arr = D.byDay.get(dayb.dataset.day) || []; if (arr.length === 1) openSheet({ id: arr[0].id }); else openSheet({ day: dayb.dataset.day }); return; }
    const gs = t.closest('[data-gosec]'); if (gs) { ui.libSec = gs.dataset.gosec; ui.libYear = gs.dataset.goyear || ''; ui.libMode = 'date'; $('qLib').value = ''; return; }
    const ra = t.closest('[data-readall]'); if (ra) { const r = ra.parentElement.querySelector('.rtext'); if (r) r.classList.remove('clip'); ra.remove(); return; }
    if (t.closest('[data-reload]')) { location.reload(); return; }
    if (t.closest('[data-noteclose]')) { setNote(''); return; }
    if (t.closest('[data-undobatch]')) { undoBatch(); return; }
    const gx = t.closest('[data-gpx]'); if (gx) { const g = gx.parentElement; g.classList.remove('clip'); gx.remove(); const nx = g.querySelector('.gp:nth-child(4)'); if (nx) nx.focus(); return; }
    const pdl = t.closest('[data-plandel]'); if (pdl) { const gone = plans.find(x => x.id === pdl.dataset.plandel); savePlans(plans.filter(x => x.id !== pdl.dataset.plandel)).then(ok => { if (ok && gone) setNoteHtml(`'${esc(gone.title)}'을 준비 목록에서 뺐어요. <button type="button" class="linkbtn" data-planundo="${esc(gone.id)}">되돌리기</button>`); lastPlanGone = gone; }); return; }
    const ped = t.closest('[data-planedit]'); if (ped) { const pl = plans.find(x => x.id === ped.dataset.planedit); if (pl) { ui.planEdit = pl.id; $('plTitle').value = pl.title; $('plMeet').value = pl.meet || (pl.meetName ? '__new' : ''); $('plNew').value = pl.meet ? '' : (pl.meetName || ''); $('plDate').value = pl.date || ''; $('plMsg').textContent = `'${pl.title}'을 고치는 중이에요.`; renderPlanCheck(); window.scrollTo(0, 0); $('plDate').focus(); } return; }
    const plk = t.closest('[data-planlink]'); if (plk) { savePlans(plans.map(x => x.id === plk.dataset.planlink ? Object.assign({}, x, { linkId: plk.dataset.planrec }) : x)); return; }
    const pnl = t.closest('[data-plannolink]'); if (pnl) { savePlans(plans.map(x => x.id === pnl.dataset.plannolink ? Object.assign({}, x, { noLink: (x.noLink || []).concat(pnl.dataset.planrec) }) : x)); return; }
    const pun = t.closest('[data-planundo]'); if (pun) { if (lastPlanGone && lastPlanGone.id === pun.dataset.planundo && !plans.some(x => x.id === lastPlanGone.id)) savePlans(plans.concat(lastPlanGone)); setNote(''); return; }
    const pa = t.closest('[data-planadd]'); if (pa) { ui.planMeet = pa.dataset.planmeet || ''; location.hash = '#plan'; setTimeout(() => { $('plTitle').value = pa.dataset.planadd; if (ui.planMeet) $('plMeet').value = ui.planMeet; renderPlanCheck(); (ui.planMeet ? $('plDate') : $('plMeet')).focus(); }, 60); return; }
    const mg0 = t.closest('[data-minego]'); if (mg0) { ui.mineM = mg0.dataset.minego; ui.mineAll = false; location.hash = '#mine'; return; }
        const mm0 = t.closest('[data-minem]'); if (mm0) { ui.mineM = mm0.dataset.minem; ui.mineAll = false; renderMine(); return; }
    const msc = t.closest('[data-minesec]'); if (msc) { ui.mineSec = msc.dataset.minesec; ui.mineAll = false; renderMine(); return; }
    if (t.closest('[data-mineall]')) { ui.mineAll = true; renderMine(); return; }
    if (t.closest('[data-minereset]')) { saveMine(null); return; }
    const mra = t.closest('[data-minereadd]'); if (mra) { saveMine(mineList().map(m => m.key).concat(mra.dataset.minereadd)); return; }
    if (t.closest('[data-mineclear]')) { saveMine([]); return; }
    const mt0 = t.closest('[data-minetoggle]'); if (mt0) { const k = mt0.dataset.minetoggle, cur = mineList().map(m => m.key); saveMine(cur.includes(k) ? cur.filter(x => x !== k) : cur.concat(k)).then(ok => { if (ok) setNote(cur.includes(k) ? '맡은 모임에서 뺐어요.' : '맡은 모임에 넣었어요. 홈에서 먼저 보여요.'); }); return; }
    const rz = t.closest('[data-rsize]'); if (rz) { ui.readSize = Math.min(3, Math.max(0, ui.readSize + +rz.dataset.rsize)); saveUi(); document.querySelectorAll('.rtext').forEach(el => { el.className = el.className.replace(/\brs\d\b/, 'rs' + (el.closest('#readMode') ? ui.readSize + 2 : ui.readSize)); }); document.querySelectorAll('[data-rsize]').forEach(bt => { bt.disabled = +bt.dataset.rsize < 0 ? ui.readSize <= 0 : ui.readSize >= 3; }); return; }
    const rm = t.closest('[data-readmode]'); if (rm) { openReadMode(rm.dataset.readmode); return; }
    if (t.closest('[data-readclose]')) { closeReadMode(); return; }
    const rg = t.closest('[data-rmgo]'); if (rg) { const el = document.getElementById(rg.dataset.rmgo); if (el) el.scrollIntoView({ block: 'start' }); return; }
    if (t.closest('[data-readtop]')) { $('readMode').scrollTop = 0; const r0 = t.closest('.rmresume'); if (r0) r0.remove(); return; }
    const rd = t.closest('[data-rdark]'); if (rd) { ui.readDark = !ui.readDark; saveUi(); $('readMode').classList.toggle('dark', ui.readDark); rd.setAttribute('aria-pressed', ui.readDark); rd.textContent = ui.readDark ? '밝은 바탕' : '어두운 바탕'; return; }
    const rs = t.closest('[data-restore]'); if (rs) { rs.disabled = true; restoreItem(rs.dataset.restore).then(ok => { setNote(ok ? '원고를 되살렸어요.' : '되살릴 원고를 찾지 못했어요.'); renderTrash(); }, () => { rs.disabled = false; setNote('되살리지 못했어요. 다시 눌러 주세요.'); }); return; }
    if (t.closest('[data-print]')) { window.print(); return; }
    const gm = t.closest('[data-gomonth]'); if (gm) { const [yy, mm] = gm.dataset.gomonth.split('-'); ui.libYear = yy; ui.libSec = ''; ui.libMode = 'date'; $('qLib').value = ''; location.hash = '#library'; setTimeout(() => { const el = document.getElementById(`m-${yy}-${mm}`); if (el) el.scrollIntoView({ block: 'start' }); }, 120); return; }
    const gl = t.closest('[data-golib]'); if (gl) { ui.libMode = gl.dataset.golib; saveUi(); location.hash = '#library'; return; }
    const lg = t.closest('[data-lgroup]'); if (lg) { ui.libGroup = lg.dataset.lgroup === '1'; saveUi(); renderLibrary(); return; }
    const mj = t.closest('[data-mjump]'); if (mj) { const el = document.getElementById(mj.dataset.mjump); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
    const fq = t.closest('[data-fq]'); if (fq) { if (ui.view !== 'find') location.hash = '#find'; $('qFind').value = fq.dataset.fq; ui.fSec = ''; ui.fYear = ''; rememberFind(); renderFind(); return; }
    const fs0 = t.closest('[data-fsec]'); if (fs0) { ui.fSec = fs0.dataset.fsec; renderFind(); return; }
    const fy = t.closest('[data-fyear]'); if (fy) { ui.fYear = ui.fYear === fy.dataset.fyear ? '' : fy.dataset.fyear; renderFind(); return; }
    const fso = t.closest('[data-fsort]'); if (fso) { ui.fSort = fso.dataset.fsort === 'date' ? 'date' : ''; saveUi(); renderFind(); return; }
    const gsc = t.closest('[data-gosec]'); if (gsc) { ui.meetSec = gsc.dataset.gosec; ui.meet = null; saveUi(); location.hash = '#meetings'; return; }
    const ms = t.closest('[data-msec]'); if (ms) { ui.meetSec = ms.dataset.msec; saveUi(); renderMeetings(); return; }
    const mc = t.closest('[data-meet]'); if (mc) { if (ui.sheet) closeSheet(); ui.meet = mc.dataset.meet; ui.mt = ''; const m = D.meets.get(ui.meet); if (m) ui.meetSec = m.sec; if (location.hash !== '#meetings') location.hash = 'meetings'; else renderMeetings(); window.scrollTo(0, 0); return; }
    const bk = t.closest('[data-back]'); if (bk) { if (bk.dataset.back === 'meet') { ui.meet = null; renderMeetings(); } else { ui.topic = null; renderTopics(); } window.scrollTo(0, 0); return; }
    const ls = t.closest('[data-lsec]'); if (ls) { ui.libSec = ls.dataset.lsec; renderLibrary(); return; }
    const ts = t.closest('[data-tsec]'); if (ts) { ui.topSec = ts.dataset.tsec; renderTopics(); return; }
    const tg = t.closest('[data-topicgo]'); if (tg) { ui.topMode = 'topic'; ui.topic = tg.dataset.topicgo; ui.topSec = ''; ui.topYear = ''; closeSheet(); if (location.hash === '#topics') renderTopics(); else location.hash = 'topics'; window.scrollTo(0, 0); return; }
    const tp = t.closest('[data-topic]'); if (tp) { ui.topic = tp.dataset.topic; renderTopics(); window.scrollTo(0, 0); return; }
    const pg = t.closest('[data-persongo]'); if (pg) { ui.topMode = 'person'; ui.topic = pg.dataset.persongo; ui.topSec = ''; ui.topYear = ''; closeSheet(); if (location.hash === '#topics') renderTopics(); else location.hash = 'topics'; window.scrollTo(0, 0); return; }
    const mt2 = t.closest('[data-mt2]'); if (mt2) { ui.meetTable = mt2.dataset.mt2 === 'table'; saveUi(); renderMeetings(); return; }
    const bkb = t.closest('[data-bk]'); if (bkb) { const d = $('bk-' + bkb.dataset.bk); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    const qr = t.closest('[data-qref]'); if (qr) { $('qLib').value = qr.dataset.qref; ui.libSec = ''; ui.libYear = ''; ui.libMode = 'date'; closeSheet(); if (location.hash === '#library') renderLibrary(); else location.hash = 'library'; return; }
    const tmb = t.closest('[data-tm]'); if (tmb) { ui.topMode = tmb.dataset.tm; ui.topic = null; saveUi(); renderTopics(); return; }
    const jp = t.closest('[data-jump]'); if (jp) { e.preventDefault(); const el = document.getElementById(jp.dataset.jump); if (el) el.scrollIntoView({ block: 'start' }); return; }
    if (t.closest('[data-closego]')) { closeSheet(); return; }
    const idb = t.closest('[data-id]');
    if (idb && !idb.dataset.sheet && t.closest('#v-find') && wideFind()) { ui.fSel = idb.dataset.id; renderFindPane(); markSel(); return; }
    if (idb && !t.closest('#pending')) { openSheet({ id: idb.dataset.id }); return; }
  });
  $('bkCsv').addEventListener('click', () => download('csv'));
  $('bkJson').addEventListener('click', () => download('json'));
  // 백업 파일 가져오기: 전체 백업(JSON)의 원고를 넣음. 이미 있는 기록 번호는 건너뛰고(덮어쓰지 않음), 기록 번호는 그대로
  $('bkIn').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    const msg = $('bkMsg'); msg.textContent = '백업 파일을 읽는 중이에요…';
    try {
      const j = JSON.parse(await f.text());
      const list = (Array.isArray(j) ? j : [].concat(j.sermons || [], j.deleted || [])).filter(x => x && x.id && (x.kind === 'sermon' || x.title !== undefined));
      if (!list.length) { msg.textContent = '이 파일에서 원고를 찾지 못했어요. 앱에서 내려받은 전체 백업 파일인지 확인해 주세요.'; return; }
      const have = new Set(items.concat(trashed).map(x => x.id)), add = list.filter(x => !have.has(x.id));
      if (!add.length) { msg.textContent = `백업의 ${list.length}편이 모두 이미 들어와 있어요.`; return; }
      if (!confirm(`백업 파일의 원고 ${list.length}편 가운데 없는 ${add.length}편을 넣을까요? 이미 있는 ${list.length - add.length}편은 그대로 둬요.`)) { msg.textContent = '가져오기를 그만뒀어요.'; return; }
      let n = 0;
      if (mode === 'db' && col.setMany) { await col.setMany(add.map(x => { const c = Object.assign({}, x); delete c.id; c.kind = 'sermon'; c.text = String(c.text || '').slice(0, MAX_TEXT); return [x.id, c]; })); n = add.length; }
      else for (const x of add) { await putItem(x); n++; if (n % 20 === 0) msg.textContent = `넣는 중이에요… ${n}/${add.length}편`; }
      msg.textContent = `${n}편을 넣었어요. 이제 모두 ${have.size + n}편이에요.`;
    } catch (err) { msg.textContent = '가져오지 못했어요: ' + (err && err.message || err) + ' 이미 넣은 원고는 그대로 있어요.'; }
  });
  const tryClose = () => askDiscard(() => { ui.edit = false; closeSheet(); });
  $('sClose').addEventListener('click', tryClose);
  $('scrim').addEventListener('click', tryClose);
  $('sEdit').addEventListener('click', () => { if (ui.edit) askDiscard(() => { ui.edit = false; renderSheet(); }); else { ui.edit = true; renderSheet(); } });
  $('sBody').addEventListener('click', async e => {
    if (e.target.id === 'dSave') saveSheet();
    if (e.target.id === 'dCancel') askDiscard(() => { ui.edit = false; renderSheet(); });
    if (e.target.id === 'dDel') {
      const b = e.target;
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = '정말 지울까요? 한 번 더 누르세요'; return; }
      const gone = items.find(x => x.id === ui.sheet.id);
      try { await removeItem(ui.sheet.id); closeSheet(); ui.edit = false; setNoteHtml(`"${esc(gone && gone.title || '원고')}"${josa(gone && gone.title || '원고', '을', '를')} 지웠어요. <button type="button" class="linkbtn" data-restore="${esc(gone ? gone.id : '')}">되살리기</button>`); } catch (x) { $('dMsg').textContent = '지우지 못했어요.'; }
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('readMode').hidden) { closeReadMode(); return; }
    if (e.key === 'Escape' && ui.sheet) { tryClose(); return; }
    if (e.key === 'Tab' && (ui.sheet || !$('readMode').hidden)) { // 서랍·크게 읽기 안에서만 돌기
      const f = [...$($('readMode').hidden ? 'sheet' : 'readMode').querySelectorAll('button,a[href],input,select,summary')].filter(x => !x.hidden && x.offsetParent !== null);
      if (f.length) { const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !ui.sheet) {
      const id = { home: 'pTitle', find: 'qFind', meetings: 'qMeet', library: 'qLib', topics: 'qTop' }[ui.view];
      if (id && $(id).offsetParent) { e.preventDefault(); $(id).focus(); }
    }
  });

  // 새 버전이 열려도 보던 화면과 적던 내용 유지
  const hot = window.claude && window.claude.hot;
  const FORM_IDS = ['qFind', 'pTitle', 'qMeet', 'qLib', 'qTop'];
  if (hot && hot.snapshot) hot.snapshot(() => ({ f: FORM_IDS.map(i => $(i).value), u: { mapYear: ui.mapYear, meetSec: ui.meetSec, meet: ui.meet, libSec: ui.libSec, libYear: ui.libYear, libMode: ui.libMode, libSort: ui.libSort, topSec: ui.topSec, topYear: ui.topYear, topic: ui.topic, topMode: ui.topMode, mt: ui.mt } }));
  function start(d) {
    paintIcons(document);
    if (d && d.f) FORM_IDS.forEach((i, n) => { if (d.f[n]) $(i).value = d.f[n]; });
    if (d && d.u) Object.assign(ui, d.u);
    D = derive(); route(); initStore();
  }
  if (hot && hot.ready) hot.ready(start); else start({});
})();
