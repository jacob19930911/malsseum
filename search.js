// 말씀 찾기: 낱말·띄어쓰기·오타·초성·성경 구절·날짜(작년 12월 등)를 한 번에 알아듣고, 맞는 정도로 줄 세움.
(function (root) {
  'use strict';
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const sq = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  const choOf = s => [...sq(s)].map(c => { const k = c.charCodeAt(0); return k >= 0xac00 && k <= 0xd7a3 ? CHO[Math.floor((k - 0xac00) / 588)] : c; }).join('');
  function jamo(s) {
    let o = '';
    for (const c of sq(s)) {
      const k = c.charCodeAt(0) - 0xac00;
      if (k >= 0 && k <= 11171) o += CHO[Math.floor(k / 588)] + JUNG[Math.floor((k % 588) / 28)] + JONG[k % 28];
      else o += c;
    }
    return o;
  }
  // 띄어쓰기를 뺀 글자 위치 → 원래 글자 위치
  function sqMap(s) { const map = []; let t = ''; s = String(s || ''); for (let i = 0; i < s.length; i++) if (!/\s/.test(s[i])) { t += s[i].toLowerCase(); map.push(i); } return { t, map }; }
  // 낱말 하나가 긴 글 안의 어느 부분과 가장 가까운지(자모 편집 거리)
  function nearSub(pat, txt, maxD) {
    const n = pat.length, m = txt.length; if (!n || !m) return null;
    let prev = new Array(n + 1), cur = new Array(n + 1), sp = new Array(n + 1), sc = new Array(n + 1);
    for (let i = 0; i <= n; i++) { prev[i] = i; sp[i] = 0; }
    let best = null;
    for (let j = 1; j <= m; j++) {
      cur[0] = 0; sc[0] = j;
      for (let i = 1; i <= n; i++) {
        const cost = pat[i - 1] === txt[j - 1] ? 0 : 1;
        let v = prev[i - 1] + cost, s = sp[i - 1];
        if (prev[i] + 1 < v) { v = prev[i] + 1; s = sp[i]; }
        if (cur[i - 1] + 1 < v) { v = cur[i - 1] + 1; s = sc[i - 1]; }
        cur[i] = v; sc[i] = s;
      }
      if (cur[n] <= maxD && (!best || cur[n] < best.d)) best = { d: cur[n], s: sc[n], e: j };
      [prev, cur] = [cur, prev]; [sp, sc] = [sc, sp];
    }
    return best;
  }

  let BOOKRE = null, BOOKNAME = {}, FULL = new Set();
  function books(X) {
    if (BOOKRE) return;
    (X.BOOKS || []).forEach(b => { FULL.add(b[0]); b.forEach(n => BOOKNAME[n] = b[0]); });
    Object.assign(BOOKNAME, { 계시록: '요한계시록', 요한1서: '요한일서', 요한2서: '요한이서', 요한3서: '요한삼서', 애가: '예레미야애가' });
    const names = Object.keys(BOOKNAME).sort((a, b) => b.length - a.length);
    BOOKRE = new RegExp('(?<![가-힣])(' + names.join('|') + ')\\s*(\\d{1,3})(?:\\s*(?:장|:|：)\\s*(?:(\\d{1,3})\\s*절?(?:\\s*[-~–]\\s*(\\d{1,3})\\s*절?)?)?)?(?![\\d가-힣])', 'g');
  }

  // 검색어 풀기: 날짜, 성경 구절, 나머지 낱말
  function parse(q, today, X) {
    books(X);
    const ty = +String(today).slice(0, 4), tm = +String(today).slice(5, 7);
    let s = ' ' + String(q || '').trim() + ' ';
    const out = { year: null, month: null, months: null, day: null, refs: [], words: [], dateLabel: '' };
    const take = (re, f) => { s = s.replace(re, (...a) => { f(...a); return ' '; }); };
    take(/재작년/g, () => { out.year = ty - 2; });
    take(/작년|지난\s*해|지난해/g, () => { out.year = ty - 1; });
    take(/올해|금년|이번\s*해/g, () => { out.year = ty; });
    // 계절: 봄 3~5월, 여름 6~8월, 가을 9~11월, 겨울 12~2월
    const SEASON = { 봄: [3, 4, 5], 여름: [6, 7, 8], 가을: [9, 10, 11], 겨울: [12, 1, 2] };
    take(/(?<![가-힣])(봄|여름|가을|겨울)(?:철|에|에는)?(?![가-힣])/g, (m, w) => { out.months = SEASON[w]; out.season = w; });
    take(/이번\s*달|이달/g, () => { out.year = ty; out.month = tm; });
    take(/지난\s*달|저번\s*달/g, () => { out.month = tm === 1 ? 12 : tm - 1; out.year = tm === 1 ? ty - 1 : ty; });
    take(/(?<![\d.])(20\d\d|19\d\d)\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?(?![\d])/g, (m, y, mo, d) => { out.year = +y; out.month = +mo; out.day = +d; });
    take(/(?<![\d.])(\d\d)\.(\d{1,2})\.(\d{1,2})\.?(?![\d])/g, (m, y, mo, d) => { out.year = 2000 + +y; out.month = +mo; out.day = +d; });
    take(/(?<![\d.])(20\d\d)\s*[.\-/]\s*(\d{1,2})\.?(?![\d.])/g, (m, y, mo) => { out.year = +y; out.month = +mo; });
    take(/(?<![\d가-힣])(20\d\d|19\d\d)\s*년?(?![\d])/g, (m, y) => { out.year = +y; });
    take(/(?<![\d가-힣])(\d\d)\s*년(?![\d가-힣])/g, (m, y) => { if (+y >= 15 && +y <= 39) out.year = 2000 + +y; else out.words.push(m.trim()); });
    take(/(?<![\d])(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, (m, mo, d) => { if (+mo <= 12) { out.month = +mo; out.day = +d; } });
    take(/(?<![\d가-힣])(\d{1,2})\s*월(?![가-힣])/g, (m, mo) => { if (+mo >= 1 && +mo <= 12) out.month = +mo; });
    // 성경: 약칭은 장 번호가 있어야, 정식 이름은 번호 없이도
    take(BOOKRE, (m, b, ch, v1, v2) => { out.refs.push({ book: BOOKNAME[b], ch: +ch, v1: v1 ? +v1 : null, v2: v2 ? +v2 : (v1 ? +v1 : null), src: m.trim() }); });
    take(/(?<![\d])(\d{1,2})\.(\d{1,2})(?![\d.])/g, (m, mo, d) => { if (+mo <= 12 && +d <= 31) { out.month = +mo; out.day = +d; } else out.words.push(m); });
    out.words = out.words.concat(s.split(/[\s,·]+/).map(w => w.replace(/^["'“”‘’()[\]]+|["'“”‘’()[\]]+$/g, '')).filter(w => w && !/^(말씀|원고|설교|에서|한|전한|때)$/.test(w)));
    // 정식 책 이름만 있으면(예: 요나) 낱말로 둠 → 제목·인물·본문 책에서 함께 찾음
    const parts = [];
    if (out.year) parts.push(out.year + '년');
    if (out.month) parts.push(out.month + '월'); else if (out.season) parts.push(out.season + '(' + out.months.map(x => x + '월').join('·') + ')');
    if (out.day) parts.push(out.day + '일');
    out.dateLabel = parts.join(' ');
    return out;
  }

  // 원고마다 찾기용 칸을 미리 만들어 둠
  function index(list, ctx) {
    X0 = ctx.X; books(ctx.X);
    return list.map(it => {
      const c = ctx.C(it);
      const tp = ctx.topics(it) || [], pp = ctx.people(it) || [];
      const meetRaw = [c.name, it.group, it.meeting, it.area, c.place, ctx.secLabel(c.sec)].filter(Boolean).join(' ');
      const refList = [it.main].concat(it.refs || []).filter(Boolean).map(r => X0.parseRef(r)).filter(Boolean);
      const refRaw = [it.main, ...(it.refs || []), ...refList.map(r => r.book)].filter(Boolean).join(' ');
      const tagRaw = tp.concat(pp, it.keywords || []).join(' ');
      return {
        it, c, refList,
        title: sqMap(it.title || ''), meet: sq(meetRaw), meetWords: meetRaw.toLowerCase(), ref: sq(refRaw), tag: sq(tagRaw), text: sq(it.text || ''),
        date: sq([it.date, ctx.fmtDot(it.date)].join(' ')),
        ct: choOf(it.title), cm: choOf(c.name), jt: jamo(it.title), jm: jamo(c.name),
        y: +(it.date || '').slice(0, 4) || 0, mo: +(it.date || '').slice(5, 7) || 0, d: +(it.date || '').slice(8, 10) || 0,
      };
    });
  }
  let X0 = null;

  // 낱말 하나를 원고 하나에 맞춰 보기: 가장 잘 맞은 칸과 점수
  const NUMW = { 한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5', 여섯: '6', 일곱: '7' };
  const NUMR = Object.fromEntries(Object.entries(NUMW).map(([k, v]) => [v, k]));
  function alt(ws) {
    const a = ws.replace(/(한|두|세|네|다섯|여섯|일곱)(가지|번|사람|단계)/g, (m, n, u) => NUMW[n] + u);
    const b = ws.replace(/([1-7])(가지|번|사람|단계)/g, (m, n, u) => NUMR[n] + u);
    return [a, b].filter(x => x !== ws);
  }
  function scoreWord(e, w) {
    const r = score1(e, w); if (r && !r.fuzzy) return r;
    for (const v of alt(sq(w))) { const r2 = score1(e, v); if (r2 && !r2.fuzzy) return r2; }
    return r;
  }
  function score1(e, w) {
    const ws = sq(w); if (!ws) return null;
    const t = e.title.t;
    if (t === ws) return { s: 100, f: 'title', w: ws };
    if (t.startsWith(ws)) return { s: 70, f: 'title', w: ws };
    if (t.includes(ws)) return { s: 60, f: 'title', w: ws };
    if (/^[ㄱ-ㅎ]+$/.test(ws)) {
      if (e.ct === ws) return { s: 95, f: 'title', cho: ws };
      if (e.ct.startsWith(ws)) return { s: 62, f: 'title', cho: ws };
      if (e.ct.includes(ws)) return { s: 55, f: 'title', cho: ws };
      if (e.cm.includes(ws)) return { s: 30, f: 'meet', cho: ws };
      return null;
    }
    const sqName = sq(e.c.name);
    if (sqName === ws) return { s: 50, f: 'meet', w: ws };
    if (e.meet.includes(ws)) return { s: 40, f: 'meet', w: ws };
    if (e.ref.includes(ws)) return { s: 35, f: 'ref', w: ws };
    if (e.tag.includes(ws)) return { s: 30, f: 'tag', w: ws };
    if (e.date.includes(ws)) return { s: 25, f: 'date', w: ws };
    // 모임 이름 끝말(부·팀·반)이 빠지거나 붙어 있어도: '감사부' ↔ '토요교제 감사'
    if (ws.length >= 3 && /[부팀반]$/.test(ws)) { const b0 = ws.slice(0, -1), mr = String(e.meetWords || ''); if (mr.split(' ').some(x => x === b0 || x.endsWith(b0) && x.length - b0.length <= 4)) return { s: 38, f: 'meet', w: b0 }; }
    if (e.text.includes(ws)) { let n = 0, i = -1; while ((i = e.text.indexOf(ws, i + 1)) >= 0 && n < 9) n++; return { s: 12 + n, f: 'text', w: ws }; }
    // 오타: 한글 낱말 두 글자 이상만
    if (/[가-힣]/.test(ws) && ws.length >= 2 && !/\d/.test(ws)) {
      const jw = jamo(ws), maxD = jw.length <= 4 ? 0 : jw.length <= 7 ? 1 : 2;
      if (maxD) {
        const a = nearSub(jw, e.jt, maxD); if (a) return { s: 45 - a.d * 8, f: 'title', fuzzy: true, js: a.s, je: a.e };
        const b = nearSub(jw, e.jm, maxD); if (b) return { s: 28 - b.d * 6, f: 'meet', fuzzy: true };
      }
    }
    return null;
  }

  // 자모 위치 → 원래 제목 글자 위치
  function jamoToSq(title, js, je) {
    let pos = 0, a = -1, b = -1; const t = sq(title);
    for (let i = 0; i < t.length; i++) { const len = jamo(t[i]).length; if (a < 0 && pos + len > js) a = i; if (pos < je) b = i; pos += len; }
    return [Math.max(a, 0), b + 1];
  }

  function search(idx, q, opt) {
    X0 = opt.X; books(opt.X);
    const p = parse(q, opt.today, opt.X);
    const hasDate = p.year || p.month || p.day || p.months;
    const pool = idx.filter(e => (!p.year || e.y === p.year) && (!p.month || e.mo === p.month) && (!p.months || p.months.includes(e.mo)) && (!p.day || e.d === p.day) &&
      (!p.refs.length || p.refs.every(r => e.refList.some(x => r.book === x.book && (!r.ch || (x.ch === r.ch && (!r.v1 || !x.v1 || Math.max(r.v1, x.v1) <= Math.min(r.v2, x.v2))))))));
    const words = p.words.length > 1 && p.words.every(w => /^[ㄱ-ㅎ]+$/.test(w)) ? [p.words.join('')] : p.words;
    const full = sq(words.join(''));
    const res = [], part = [];
    for (const e of pool) {
      const hits = words.map(w => scoreWord(e, w));
      const ok = hits.filter(Boolean);
      let s = ok.reduce((a, h) => a + h.s, 0);
      if (words.length > 1 && full && e.title.t.includes(full)) s += 40;
      if (p.refs.length) s += 30 + (p.refs.some(r => e.refList[0] && e.refList[0].book === r.book && e.refList[0].ch === r.ch) ? 20 : 0);
      const r = { e, it: e.it, s, hits };
      if (ok.length === words.length) res.push(r); else if (ok.length) { r.miss = words.filter((w, i) => !hits[i]); part.push(r); }
    }
    const byS = (a, b) => b.s - a.s || (b.it.date || '').localeCompare(a.it.date || '');
    res.sort(byS); part.sort((a, b) => b.hits.filter(Boolean).length - a.hits.filter(Boolean).length || byS(a, b));
    // 결과가 없을 때: 가장 가까운 제목 하나를 권함
    let suggest = null;
    if (!res.length && full && /[가-힣]/.test(full)) {
      const jq = jamo(full); let best = null;
      const seen = new Set();
      for (const e of idx) { const t = e.it.title || ''; if (!t || seen.has(t)) continue; seen.add(t); const a = nearSub(jq, e.jt, Math.max(1, Math.floor(jq.length / 3))); if (a && (!best || a.d < best.d)) best = { d: a.d, t, e, a }; }
      if (best) { const [x, y] = jamoToSq(best.t, best.a.s, best.a.e); const m = sqMap(best.t); suggest = best.t.slice(m.map[x], m.map[y - 1] + 1); }
    }
    return { parsed: p, hasDate, results: res, partial: res.length ? [] : part, suggest };
  }

  // 찾은 부분 표시: 제목 안의 글자 범위들(원래 글자 위치)
  function titleRanges(r) {
    const e = r.e, rs = [];
    (r.hits || []).forEach(h => {
      if (!h || h.f !== 'title') return;
      let a, b;
      if (h.w) { a = e.title.t.indexOf(h.w); if (a < 0) return; b = a + h.w.length; }
      else if (h.cho) { a = e.ct.indexOf(h.cho); b = a + h.cho.length; }
      else if (h.fuzzy) [a, b] = jamoToSq(e.it.title, h.js, h.je);
      if (a >= 0 && b > a) rs.push([e.title.map[a], e.title.map[b - 1] + 1]);
    });
    return rs.sort((x, y) => x[0] - y[0]);
  }
  // 본문 속에서 찾은 낱말 둘레 글
  function snippet(text, word, span) {
    const ws = sq(word); if (!ws || !text) return null;
    const m = sqMap(text); const i = m.t.indexOf(ws); if (i < 0) return null;
    const a = m.map[i], b = m.map[i + ws.length - 1] + 1, sp = span || 34;
    let s0 = Math.max(0, a - sp), s1 = Math.min(text.length, b + sp);
    const pre = text.slice(s0, a).replace(/\s+/g, ' '), hit = text.slice(a, b), post = text.slice(b, s1).replace(/\s+/g, ' ');
    return { pre: (s0 > 0 ? '…' : '') + pre.trimStart(), hit, post: post.trimEnd() + (s1 < text.length ? '…' : '') };
  }

  const api = { search, index, parse, titleRanges, snippet, jamo, choOf, nearSub };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SermonSearch = api;
})(this);
