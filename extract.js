// 원고 글에서 날짜·모임·제목·성경 본문·요점·주제어를 뽑는 규칙.
(function (root) {
  'use strict';
  // [정식 이름(개역한글), 약칭...]
  const BOOKS = [
    ['창세기','창'],['출애굽기','출'],['레위기','레'],['민수기','민'],['신명기','신'],['여호수아','수'],['사사기','삿'],['룻기','룻'],
    ['사무엘상','삼상'],['사무엘하','삼하'],['열왕기상','왕상'],['열왕기하','왕하'],['역대상','대상'],['역대하','대하'],['에스라','스'],['느헤미야','느'],
    ['에스더','에'],['욥기','욥'],['시편','시'],['잠언','잠'],['전도서','전'],['아가','아'],['이사야','사'],['예레미야','렘'],['예레미야애가','애'],
    ['에스겔','겔'],['다니엘','단'],['호세아','호'],['요엘','욜'],['아모스','암'],['오바댜','옵'],['요나','욘'],['미가','미'],['나훔','나'],
    ['하박국','합'],['스바냐','습'],['학개','학'],['스가랴','슥'],['말라기','말'],
    ['마태복음','마'],['마가복음','막'],['누가복음','눅'],['요한복음','요'],['사도행전','행'],['로마서','롬'],['고린도전서','고전'],['고린도후서','고후'],
    ['갈라디아서','갈'],['에베소서','엡'],['빌립보서','빌'],['골로새서','골'],['데살로니가전서','살전'],['데살로니가후서','살후'],['디모데전서','딤전'],
    ['디모데후서','딤후'],['디도서','딛'],['빌레몬서','몬'],['히브리서','히'],['야고보서','약'],['베드로전서','벧전'],['베드로후서','벧후'],
    ['요한일서','요일'],['요한이서','요이'],['요한삼서','요삼'],['유다서','유'],['요한계시록','계'],
  ];
  const NAME = {}, ORDER = {};
  BOOKS.forEach((b, i) => { ORDER[b[0]] = i; b.forEach(n => NAME[n] = b[0]); });
  // 흔한 다른 이름
  Object.assign(NAME, { '시편': '시편', '계시록': '요한계시록', '요한1서': '요한일서', '요한2서': '요한이서', '요한3서': '요한삼서', '룻': '룻기', '욥': '욥기', '애가': '예레미야애가' });
  const names = Object.keys(NAME).sort((a, b) => b.length - a.length).map(n => n.replace(/\d/g, '\\d'));
  // 책 이름 앞에 한글이 붙어 있으면(예: "자신" 안의 "신") 책으로 보지 않음
  const REF = new RegExp('(?<![가-힣])(' + names.join('|') + ')\\s*(\\d{1,3})\\s*(?:[:：]\\s*(\\d{1,3})(?:\\s*[-~–]\\s*(\\d{1,3}))?|장(?:\\s*(\\d{1,3})\\s*(?:절)?(?:\\s*[-~–]\\s*(\\d{1,3})\\s*절?)?)?)', 'g');
  const CH_ONLY_ABBR = /^.{1}$/; // 한 글자 약칭은 "장" 표기만으로는 오인이 많아 절이 있을 때만 인정

  function findRefs(text) {
    const out = [];
    let m;
    REF.lastIndex = 0;
    while ((m = REF.exec(text))) {
      const raw = m[1], book = NAME[raw];
      const ch = +m[2];
      let v1 = m[3] ? +m[3] : (m[5] ? +m[5] : null);
      let v2 = m[3] ? (m[4] ? +m[4] : v1) : (m[6] ? +m[6] : v1);
      if (!book || ch < 1 || ch > 150) continue;
      if (v1 === null && CH_ONLY_ABBR.test(raw)) continue;
      if (v2 !== null && v2 < v1) v2 = v1;
      out.push({ book, ch, v1, v2, at: m.index, src: m[0].trim() });
    }
    return out;
  }
  function refLabel(r) {
    if (!r) return '';
    return r.book + ' ' + r.ch + (r.v1 ? ':' + r.v1 + (r.v2 && r.v2 !== r.v1 ? '-' + r.v2 : '') : '장');
  }
  function parseRef(s) { return findRefs(s)[0] || null; }
  function overlap(a, b) {
    if (!a || !b || a.book !== b.book || a.ch !== b.ch) return 0;
    if (!a.v1 || !b.v1) return 1; // 같은 장
    return Math.max(a.v1, b.v1) <= Math.min(a.v2, b.v2) ? 2 : 1; // 2: 절까지 겹침
  }

  // ---------- 날짜 ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function okDate(y, m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100; }
  function findDate(text) {
    const pats = [
      /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/,
      /(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/,
      /(?<!\d)(\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)/,
      /(?<!\d)(\d{2})(\d{2})(\d{2})(?!\d)/,
    ];
    for (const p of pats) {
      const m = text.match(p);
      if (m) {
        let y = +m[1]; if (y < 100) y += 2000;
        if (okDate(y, +m[2], +m[3])) return y + '-' + pad(+m[2]) + '-' + pad(+m[3]);
      }
    }
    return '';
  }

  // ---------- 주제어 ----------
  const STOP = new Set('우리 하나님 예수님 예수 그리스도 주님 성도 여러분 말씀 오늘 그리고 그러나 그런데 그래서 하지만 이것 저것 그것 때문 사람 무엇 어떻게 있습니다 합니다 됩니다 입니다 했습니다 것입니다 하는 있는 없는 되는 하여 하고 하면 하지 것이 것은 것을 이런 저런 그런 모든 정말 바로 다시 함께 위해 대해 통해 가운데 같이 이제 아니라 하나 제목 본문 들어가며 마치며 결론 서론 기도 아멘 너희 그들 그는 내가 네가 우리가 저는 제가 있고 있으며 있게 없고 새로운 이렇게 그렇게 어떤 많은 가장 항상 생각 마음으로 오늘은 여호와 마음 자기 성경 감사함'.split(' '));
  const JOSA = /(에게서|께서는|께서|께는|으로써|으로서|에게서|에서는|으로는|이라는|에게는|이었다|입니다|으로|에서|에게|께서|까지|부터|처럼|보다|이라|라는|하고|이며|이고|이나|께|은|는|이|가|을|를|의|에|와|과|도|만|로|여|야)$/;
  function keywords(text, n = 6) {
    const cnt = {};
    for (let w of text.match(/[가-힣]{2,}/g) || []) {
      w = /^그리스도/.test(w) ? w.replace(/^(그리스도인?).*/, '$1') : w.replace(JOSA, '');
      if (w.length < 2 || STOP.has(w) || NAME[w] || /(하|되|있|없|었|았|겠|시|고|며|면|지|게|니|서|던|라|자|요|죠|다|한|운|은|는|던|를|을)$/.test(w)) continue;
      cnt[w] = (cnt[w] || 0) + 1;
    }
    return Object.entries(cnt).filter(e => e[1] >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);
  }


  // ---------- 주제 ----------
  // [주제 이름, 찾는 말(정규식 조각)]
  const THEMES = [
    ['믿음', '믿음|믿는|믿고|믿으|신앙'], ['신뢰', '신뢰|의뢰|의지하|맡기'], ['겸손', '겸손|낮아지|낮추'], ['교만', '교만|거만|자고'],
    ['회개', '회개|돌이키|뉘우'], ['감사', '감사'], ['기도', '기도|간구|부르짖'], ['말씀', '말씀을 읽|말씀 묵상|성경 읽|말씀과|말씀으로|말씀대로'],
    ['은혜', '은혜|은총'], ['구원', '구원|구속|건지시'], ['사랑', '사랑'], ['소망', '소망|장래|미래|기대'],
    ['순종', '순종|복종|따르'], ['거룩', '거룩|성결|정결', '깨끗'], ['성령', '성령|성신'], ['고난과 시련', '고난|환난|시련|연단|곤란|고통', '광야|정금|금을 만드'],
    ['새 출발', '새로운 시작|새롭게|새해|시작', '새로운 기회|전환점'], ['경외', '경외|두려워하', '지식의 근본'], ['지혜', '지혜|명철|분별'], ['전도와 선교', '전도|선교|복음을 전', '열방|이방'],
    ['예배', '예배|찬양|경배', '번제|화목제'], ['섬김', '섬기|섬김|봉사|헌신'], ['용서', '용서|죄를 사하|사하여 주|사함', '악을 선으로'], ['성찬', '성찬|떡과 잔|주의 만찬'],
    ['십자가', '십자가|보혈'], ['부활', '부활'], ['재림과 종말', '재림|종말|마지막 날', '깨어있|깨어 있|예비하라'], ['가정', '가정|부부|자녀|부모'],
    ['절제', '절제|탐식|술 취|술을|술에|음주|음행|탐심|정욕', '음란'], ['인내', '인내|참음|오래 참', '기다리신|포기하지 않'], ['기쁨', '기쁨|기뻐|즐거'], ['평안', '평안|평강|화평'],
    ['기억', '기억하|기념|잊지'], ['하나님의 인도', '인도하|지도하|길을 지도', '가는 길|우연히|섭리'],
    ['회복', '회복', '돌아옴|돌아오|일어나라'], ['성실과 근면', '근면|부지런|근실|성실', '열심'], ['동역', '동역'],
    ['하나님의 보호', '보호하|피난처|선한 손', '도우심|도우신|보호하심'], ['영적 싸움', '전신갑주|영적 싸움|영적 전쟁', '승리|결박|멍에'],
    ['그리스도인의 삶', '예절|자존감|성숙한 그리스도인', '그리스도인'], ['비전과 사명', '비젼|비전|사명', '부르심|일꾼|목표|기둥'],
    ['결혼과 이성', '결혼|이성관|배우자'], ['심판과 멸망', '멸망|심판', '오래참으심이 끝'], ['교회', '교회를 세우|몸 된 교회|교회 공동체', '교회|모이자'],
    ['온유', '온유함|온유하|온유한 마음'], ['빛', '빛 가운데|빛의 자녀|빛을 발|세상의 빛', '빛되신|온빛|^빛'], ['마음 지킴', '마음을 지키|마음 지키', '마음 지키|생각이 많'],
    ['주님 안에 거함', '내 안에 거하|안에 거하|붙어 있', '포도나무|붙잡|잡아야'], ['헌신', '헌신', '죽으면 죽으리라|드리는 삶'],
    ['하나님을 앎', '살아계신 하나님|하나님의 살아계심', '살아계|경험하'],
  ];
  const THEME_RE = THEMES.map(([n, p, t]) => [n, new RegExp(p, 'g'), new RegExp(p + (t ? '|' + t : ''), 'g')]);
  function topicsOf(text, title, n = 4) {
    // 부서 이름(화평부, 순종부, 감사부 …)은 주제로 세지 않음
    const DEPT = /(?:(?:온유|순종|화평|은혜|은총|감사|사랑|영광|충성|열매|경건|기쁨|소망|믿음|하나|평강|희락|자비|양선|절제)\s*[&·,]\s*)*(?:온유|순종|화평|은혜|은총|감사|사랑|영광|충성|열매|경건|기쁨|소망|믿음|하나|평강|희락|자비|양선|절제)부/g;
    const body = String(text || '').replace(DEPT, ' '), t = String(title || '').replace(DEPT, ' ');
    const per = Math.max(1, body.length / 1000);
    const scored = THEME_RE.map(([name, re, tre]) => {
      const b = (body.match(re) || []).length; re.lastIndex = 0;
      const h = (t.match(tre) || []).length; tre.lastIndex = 0;
      return { name, b, score: h * 6 + b / per };
    }).filter(x => x.b >= 3 || (x.score >= 6 && (x.b >= 1 || !body))).sort((a, b) => b.score - a.score);
    return scored.slice(0, n).map(x => x.name);
  }

  // ---------- 성경 인물 ----------
  const PEOPLE = ['아브라함', '이삭', '리브가', '야곱', '요셉', '모세', '아론', '여호수아', '갈렙', '기드온', '삼손', '드보라', '룻', '한나', '사무엘', '사울', '다윗', '요나단', '솔로몬', '엘리야', '엘리사', '여호야다', '히스기야', '요시야', '요나', '다니엘', '에스더', '모르드개', '느헤미야', '에스라', '이사야', '예레미야', '에스겔', '아모스', '호세아', '하박국', '욥', '노아', '레아', '라헬', '세례요한', '베드로', '바울', '디모데', '바나바', '스데반', '빌립', '도마', '삭개오', '니고데모', '마르다', '나사로', '막달라 마리아', '수로보니게 여인', '혈루증 여인', '사마리아 여인', '브리스길라', '아굴라', '루디아', '고넬료', '디도', '오네시모'];
  const ALIAS = { '리브라': '리브가', '세례 요한': '세례요한', '사도바울': '바울', '사도 바울': '바울' };
  function peopleOf(text, title) {
    let t = String(title || ''); const body = String(text || '');
    for (const [a, b] of Object.entries(ALIAS)) t = t.split(a).join(b);
    const out = [];
    for (const p of PEOPLE) {
      const esc = p.replace(/\s+/g, '\\s*');
      const re = new RegExp((p === '사울' ? '(?<!바)' : '') + esc + (p === '요나' ? '(?!단)' : '') + '(?![전후]?서)', 'g');
      const inT = re.test(t); re.lastIndex = 0;
      const nb = p.length >= 2 ? (body.match(re) || []).length : 0;
      if (inT || nb >= 5) out.push({ p, s: (inT ? 100 : 0) + nb });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.p);
  }

  // ---------- 원고 한 편 ----------
  const MEET_WORDS = /(구역|교구|선교부|예배|청년부|학생부|대학부|주일학교|수요|금요|새벽|철야|부흥회|수련회|특강|조모임|성경공부|심방|기도회|헌신예배|세미나)/;
  function labelValue(lines, labels) {
    for (const l of lines) {
      const m = l.match(new RegExp('^\\s*[\\[\\(<「]?\\s*(?:' + labels + ')\\s*[\\]\\)>」]?\\s*[:：]?\\s*(.+)$'));
      if (m && m[1].trim()) return m[1].trim();
    }
    return '';
  }
  // 파일 이름 양식: "2026.12.15 12월 서초교구 342구역모임(신뢰와 겸손)" 등
  function titleFromParens(s) {
    // 끝의 ")"와 짝인 "("를 찾고, 그 앞에 닫히지 않은 "("가 있으면 거기서부터 제목으로 봄
    if (!/\)\s*$/.test(s)) return null;
    const t = s.replace(/\s+$/, '');
    let depth = 0, i = t.length - 1;
    for (; i >= 0; i--) { if (t[i] === ')') depth++; else if (t[i] === '(') { depth--; if (depth === 0) break; } }
    if (i < 0) { const f = t.indexOf('('); if (f < 0) return null; i = f; return { at: i, title: t.slice(i + 1, -1).trim() }; }
    let start = i, open = 0;
    for (let j = 0; j < i; j++) { if (t[j] === '(') open++; else if (t[j] === ')') open = Math.max(0, open - 1); }
    if (open > 0) { // 닫히지 않은 괄호: 그 첫 위치부터 (안쪽 괄호는 살림)
      let d = 0; for (let j = i - 1; j >= 0; j--) { if (t[j] === ')') d++; else if (t[j] === '(') { if (d === 0) { start = j; open--; if (open === 0) break; } else d--; } }
      let tt = t.slice(start + 1).trim();
      const cnt = c => (tt.match(new RegExp('\\' + c, 'g')) || []).length;
      while (/\)$/.test(tt) && cnt(')') > cnt('(')) tt = tt.slice(0, -1).trim();
      return { at: start, title: tt };
    }
    return { at: i, title: t.slice(i + 1, -1).trim() };
  }
  const NAME_TAG = /[가-힣]{2,4}[bsd](\s*[&,]\s*[가-힣]{2,4}[bsd])*/;
  // "563 구역모임", "563구역 구역모임", "구역모임 563구역", "562조 조모임" → "563구역모임", "562조모임"
  function normMeeting(m) {
    const tk = String(m || '').split(' ').filter(Boolean);
    const num = (String(m).match(/(?<!\d)(\d{3})(?!\d)/) || [])[1];
    if (num && tk.length && tk.every(t => /^(\d{3}(구역|조)?(모임)?|구역모임|조모임|구역|조|모임)$/.test(t))) return num + (/구역/.test(m) ? '구역모임' : '조모임');
    return String(m || '').trim();
  }
  // 대학선교부 연합모임: "동부연합 모임", "중부연합", "연합모임 남서부연합" → 대학선교부 · 연합모임 (지역은 area에)
  const UNION_AREA = /((?:남동|남서|북동|북서|동|서|남|북|중)부)\s*연합/;
  function unionFix(r) {
    const m = r.meeting || '', g = r.group || '';
    r.area = r.area || '';
    if (!/연합/.test(m) || /조모임|구역|\d{3}조/.test(m) || /교구|교회/.test(g)) return r;
    const a = m.match(UNION_AREA);
    if (!a && !/대학선교부|대학부/.test(g)) return r;
    r.group = '대학선교부'; r.meeting = '연합모임'; if (a) r.area = a[1] + '연합';
    return r;
  }
  // 사용자가 같은 모임이라고 한 이름 (2026.12.30)
  function meetAlias(r) {
    const g = String(r.group || '').trim(), m = String(r.meeting || '').trim();
    if (g === '백운교구' && /^임원(\s*모임)?$/.test(m)) r.meeting = '임원모임';
    else if (g === '대학선교부' && /^임원(\s*모임)?$/.test(m)) r.meeting = '임원모임';
    else if (g === '백운교구' && m === '청년') r.meeting = '청년모임';
    else if (!g && /^주일\s*청년\s*교제$/.test(m)) r.meeting = '주일청년교제';
    else if ((!g || g === '백운교구') && /^연합\s*조\s*모임$/.test(m)) { r.group = '백운교구'; r.meeting = '연합조모임'; }
    else if (!g && /^직장\s*조\s*모임$/.test(m)) { r.group = '백운교구'; r.meeting = '직장조모임'; }
    return r;
  }
  function parseFileName(fileName, title) {
    let base = fileName.replace(/^.*[\\/]/, '');
    while (/\.(hwpx?|docx?|txt)$/i.test(base)) base = base.replace(/\.(hwpx?|docx?|txt)$/i, '');
    base = base.replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\s+/g, ' ').trim();
    const r = { date: '', group: '', meeting: '', title: '' };
    const m = base.match(/^(\d{4})\s*[.\-_]\s*(\d{1,2})\s*[.\-_]\s*(\d{1,2})\.?\s*/);
    if (m && okDate(+m[1], +m[2], +m[3])) { r.date = m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]); base = base.slice(m[0].length); }
    base = base.replace(/^\d{4}\s*\.\s*\d{1,2}\s+/, '').replace(/^(\d{1,2}\s*월\s*)+/, '');
    // 끝에 붙은 군더더기: 복사본, 축소, _최종, 사람 이름(_홍길동d&...)
    base = base.replace(/\s*_\s*(최종|수정)\s*$/, '').replace(/\s+(복사본|축소|최종|수정본?)\s*$/, '').replace(/\s*_\s*[A-Za-z]+\s*$/, '');
    base = base.replace(new RegExp('\\s*_\\s*' + NAME_TAG.source + '\\s*$'), '').trim();
    const p = titleFromParens(base);
    if (p && p.title) { r.title = p.title.replace(new RegExp('_' + NAME_TAG.source + '$'), '').trim(); base = base.slice(0, p.at); }
    else if (title) { const i = base.lastIndexOf(title.replace(/\s+/g, ' ').trim()); if (i > 0) base = base.slice(0, i); }
    else if (/_/.test(base)) { const k = base.lastIndexOf('_'); const tt = base.slice(k + 1).trim(); if (tt.length >= 2 && !NAME_TAG.test(tt)) { r.title = tt; base = base.slice(0, k); } }
    else if (/\?$/.test(base)) { r.title = base; base = ''; }
    base = base.replace(/\s*말씀\s*_\s*/, ' ').replace(/[_\-\s]+$/, '').replace(/\s*말씀\s*$/, '').replace(/말씀$/, '').replace(/[_\-\s]+$/, '').trim();
    base = base.replace(/\s*_\s*/g, ' ').replace(/\s+말씀\s+/g, ' ').replace(/\s+/g, ' ').trim();
    let sp = base.split(' ').filter(Boolean);
    const glued = sp[0] && sp[0].match(/^([가-힣]+(?:교구|선교부))([가-힣]+)$/); // 백운교구임원모임 → 백운교구 + 임원모임
    if (glued) sp = [glued[1], glued[2]].concat(sp.slice(1));
    if (sp.length >= 1 && /(교구|교회|선교부|청년회|대학부)$/.test(sp[0])) { r.group = sp[0]; r.meeting = sp.slice(1).join(' '); }
    else r.meeting = sp.join(' ');
    r.meeting = normMeeting(r.meeting);
    return meetAlias(unionFix(r));
  }
  function parse(text, fileName = '') {
    const lines = text.split(/\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const head = lines.slice(0, 15);
    const headText = head.join('\n');
    const base = fileName.replace(/\.(hwpx?|docx?|txt)$/i, '');

    const docDate = findDate(headText);

    let title = labelValue(head, '제\\s*목|설교\\s*제목|말씀\\s*제목');
    if (!title) {
      const q = headText.match(/[「『“"]([^」』”"]{2,40})[」』”"]/);
      if (q) title = q[1];
    }

    const scriptLine = labelValue(head, '본문\\s*말씀|본\\s*문|성경\\s*본문|말씀\\s*본문|성\\s*경');
    const all = findRefs(text);
    let main = (scriptLine && parseRef(scriptLine)) || findRefs(headText)[0] || all[0] || null;

    const fn = parseFileName(fileName, title);
    if (!title && fn.title) title = fn.title;
    const date = fn.date || docDate;
    let group = fn.group;
    let meeting = fn.meeting || labelValue(head, '모\\s*임|장\\s*소|집\\s*회|예\\s*배');
    if (!meeting) {
      const l = head.find(x => MEET_WORDS.test(x) && x.length <= 40);
      if (l) meeting = l.replace(/(\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일\s*(\([^)]*\))?/g, '').replace(/\d{2,4}[.\-/]\d{1,2}[.\-/]\d{1,2}/g, '').trim();
    }
    if (!meeting) { const m = base.match(MEET_WORDS); if (m) meeting = base.replace(/\d{2,8}[.\-_ ]*/g, ' ').replace(/\s+/g, ' ').trim(); }
    const uf = meetAlias(unionFix({ group, meeting, area: fn.area }));
    group = uf.group; meeting = uf.meeting; const area = uf.area;

    if (!title) {
      const skip = l => findDate(l) || REF.test(l) || (meeting && l.includes(meeting)) || l.length > 40;
      title = (head.find(l => { REF.lastIndex = 0; return !skip(l); }) || base || '').trim();
      REF.lastIndex = 0;
    }

    // 대상 가정: "박형건b&곽혜영s" 같은 줄
    const people = (head.find(l => /[가-힣]{2,4}\s*[bsd](?![a-z])/.test(l) && l.length <= 60 && !/[:：]/.test(l)) || '').trim();

    const points = lines.filter(l => /^(\d{1,2}\s*[.)]|[①-⑩]|[ⅠⅡⅢⅣⅤⅥ]\s*[.]?|(첫|둘|셋|넷|다섯)째\s*[,.]?)\s*\S/.test(l) && l.length <= 40).slice(0, 8);

    const seen = new Set(), refs = [];
    for (const r of all) { const k = refLabel(r); if (!seen.has(k)) { seen.add(k); refs.push(k); } }

    return {
      date, docDate, group, meeting, area, people, title,
      main: refLabel(main),
      refs: refs.slice(0, 30),
      points,
      keywords: keywords(text),
      topics: topicsOf(text, title),
      chars: text.length,
    };
  }

  // 구분 규칙 (앱과 매일 가져오기가 함께 씀 · 2026-12-31 사용자가 정함)
  // 비젼팀·비전팀·신앙학습반 → 대학선교부, 중믿음~고사랑 공과·중2 공과·초등교사·고3 수련회 → 교회학교
  const CAMPUS_X = /비[젼전]팀|신앙학습반|하나부|차장단|찬양팀|교무팀|주일\s*청년\s*교제|토요\s*교제|사무엘\s*학교|경건부|(?:열매|감사|희생|온유|절제|순종|충성|화평|은혜|은총|영광|양선|인내|희락|자비|겸손|사랑)\s*(?:부|&)|&\s*(?:열매|감사|희생|온유|절제|순종|충성|화평|은혜|은총|영광|양선|인내|희락|자비|겸손|사랑)/;
  const SUNDAY_CH = /^(옥천|단양)교회$/; // 이 교회 말씀은 모두 주일 설교 (사용자 말, 2027-01-01)
  const YOUTH_X = /청년/; // '청년'이 든 모임은 대학선교부. 단 교구 안 청년 모임(백운교구 청년교제 등)은 교구 그대로
  const SCHOOL_RE = /교회학교|공과|초등교사|고3\s*수련회|(^|[\s(])[중고](믿음|소망|사랑)/;
  function secHint(group, meeting) { const t = (group || '') + ' ' + (meeting || ''); if (SUNDAY_CH.test((group || '').trim())) return 'sunday'; if (CAMPUS_X.test(t) || (YOUTH_X.test(t) && !/교구/.test(t))) return 'campus'; if (SCHOOL_RE.test(t) && !/교구|구역|조모임|\d{3}조/.test(t)) return 'school'; return ''; }
  const api = { secHint, CAMPUS_X, YOUTH_X, SUNDAY_CH, SCHOOL_RE, parse, meetAlias, topicsOf, peopleOf, PEOPLE, THEMES, parseFileName, findRefs, parseRef, refLabel, overlap, findDate, keywords, BOOKS, ORDER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SermonExtract = api;
})(typeof self !== 'undefined' ? self : this);
