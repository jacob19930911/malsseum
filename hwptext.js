// 한글 파일(.hwp 5.x / .hwpx)에서 본문 글자만 뽑는 모듈.
// 브라우저: 전역 CFB, pako, JSZip 필요. Node: require로 주입.
(function (root) {
  'use strict';
  function libs() {
    if (typeof module !== 'undefined' && module.exports && typeof require === 'function' && !root.CFB) {
      return { CFB: require('cfb'), pako: require('pako'), JSZip: require('jszip') };
    }
    return { CFB: root.CFB, pako: root.pako, JSZip: root.JSZip };
  }

  // ---------- HWP 5.x (복합 파일 + 압축된 레코드) ----------
  const TAG_PARA_TEXT = 0x10 + 51; // 67
  const SINGLE = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);

  function paraText(u8, off, len) {
    const dv = new DataView(u8.buffer, u8.byteOffset + off, len);
    const n = len >> 1;
    let s = '';
    for (let i = 0; i < n; i++) {
      const c = dv.getUint16(i * 2, true);
      if (c >= 32) { s += String.fromCharCode(c); continue; }
      if (SINGLE.has(c)) {
        if (c === 10) s += '\n';
        else if (c === 30 || c === 31) s += ' ';
        else if (c === 24) s += '-';
        continue; // 0, 13(문단 끝) 등은 무시
      }
      if (c === 9) s += '\t';
      i += 7; // 확장/인라인 컨트롤: 8 글자 차지
    }
    return s;
  }

  function readRecords(u8, out) {
    let p = 0;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    while (p + 4 <= u8.length) {
      const h = dv.getUint32(p, true); p += 4;
      const tag = h & 0x3ff;
      let size = (h >>> 20) & 0xfff;
      if (size === 0xfff) { size = dv.getUint32(p, true); p += 4; }
      if (p + size > u8.length) break;
      if (tag === TAG_PARA_TEXT) out.push(paraText(u8, p, size));
      p += size;
    }
  }

  function hwp5(u8) {
    const { CFB, pako } = libs();
    const sig = new TextDecoder('latin1').decode(u8.subarray(0, 17));
    if (sig === 'HWP Document File') throw new Error('아주 옛날 한글(3.0) 파일이에요. 한글에서 다른 이름으로 저장(.hwp 또는 .hwpx)한 뒤 넣어 주세요.');
    const cfb = CFB.read(u8, { type: 'array' });
    const fh = CFB.find(cfb, 'FileHeader');
    if (!fh && CFB.find(cfb, 'WordDocument')) throw new Error('예전 워드(.doc) 파일은 읽지 못해요. 워드에서 "다른 이름으로 저장"으로 .docx로 저장한 뒤 넣어 주세요.');
    if (!fh) throw new Error('한글 파일 머리글을 찾지 못했어요.');
    const fhd = Uint8Array.from(fh.content);
    const flags = new DataView(fhd.buffer).getUint32(36, true);
    const compressed = (flags & 1) !== 0;
    if (flags & 2) throw new Error('암호가 걸린 파일이라 읽을 수 없어요.');
    if (flags & 4) throw new Error('배포용 문서라 글자를 꺼낼 수 없어요. 한글에서 일반 문서로 다시 저장해 주세요.');
    const secs = cfb.FileIndex
      .map((e, i) => ({ e, path: cfb.FullPaths[i] }))
      .filter(x => /BodyText\/Section(\d+)$/i.test(x.path))
      .sort((a, b) => (+a.path.match(/(\d+)$/)[1]) - (+b.path.match(/(\d+)$/)[1]));
    if (!secs.length) throw new Error('본문을 찾지 못했어요.');
    const paras = [];
    for (const { e } of secs) {
      let d = Uint8Array.from(e.content);
      if (compressed) d = pako.inflateRaw(d);
      readRecords(d, paras);
    }
    return paras.join('\n');
  }

  // ---------- HWPX (zip + XML) ----------
  function decodeEnt(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
      const k = e.toLowerCase();
      if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'amp') return '&';
      if (k === 'quot') return '"'; if (k === 'apos') return "'";
      return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    });
  }
  function sectionXmlToText(xml) {
    const re = /<(\/?)(?:[\w-]+:)?(p|t|tab|lineBreak)\b[^>]*?(\/?)>|([^<]+)|<[^>]*>/g;
    let m, inT = 0, cur = '', out = [];
    while ((m = re.exec(xml))) {
      if (m[4] !== undefined) { if (inT) cur += decodeEnt(m[4]); continue; }
      const close = m[1] === '/', name = m[2], self = m[3] === '/';
      if (!name) continue;
      if (name === 't') { if (self) continue; inT += close ? -1 : 1; if (inT < 0) inT = 0; }
      else if (name === 'tab' && inT) cur += '\t';
      else if (name === 'lineBreak' && inT) cur += '\n';
      else if (name === 'p' && (close || self)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
    return out.join('\n');
  }
  async function hwpx(u8) {
    const { JSZip } = libs();
    const zip = await JSZip.loadAsync(u8);
    const names = Object.keys(zip.files)
      .filter(n => /^Contents\/section\d+\.xml$/i.test(n))
      .sort((a, b) => (+a.match(/(\d+)\.xml$/i)[1]) - (+b.match(/(\d+)\.xml$/i)[1]));
    if (!names.length) throw new Error('hwpx 안에서 본문을 찾지 못했어요.');
    const parts = [];
    for (const n of names) parts.push(sectionXmlToText(await zip.file(n).async('string')));
    return parts.join('\n');
  }

  // ---------- 워드 DOCX (zip + XML) ----------
  function docxXmlToText(xml) {
    const body = xml.replace(/<w:(delText|instrText)\b[^>]*>[\s\S]*?<\/w:\1>/g, '');
    const re = /<(\/?)w:(p|t|tab|br|cr)\b[^>]*?(\/?)>|([^<]+)|<[^>]*>/g;
    let m, inT = 0, cur = '', out = [];
    while ((m = re.exec(body))) {
      if (m[4] !== undefined) { if (inT) cur += decodeEnt(m[4]); continue; }
      const close = m[1] === '/', name = m[2], self = m[3] === '/';
      if (!name) continue;
      if (name === 't') { if (self) continue; inT += close ? -1 : 1; if (inT < 0) inT = 0; }
      else if (name === 'tab' && !close) cur += '\t';
      else if ((name === 'br' || name === 'cr') && !close) cur += '\n';
      else if (name === 'p' && (close || self)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
    return out.join('\n');
  }
  async function docx(zip) {
    const f = zip.file('word/document.xml');
    if (!f) throw new Error('워드 파일 안에서 본문을 찾지 못했어요.');
    return docxXmlToText(await f.async('string'));
  }
  async function zipText(u8) {
    const { JSZip } = libs();
    const zip = await JSZip.loadAsync(u8);
    if (zip.file('word/document.xml')) return docx(zip);
    return hwpx(u8);
  }

  async function extractText(u8) {
    if (u8[0] === 0x50 && u8[1] === 0x4b) return zipText(u8);       // PK.. zip: 워드 docx 또는 한글 hwpx
    if (u8[0] === 0xd0 && u8[1] === 0xcf) return hwp5(u8);          // OLE 복합 파일
    const sig = new TextDecoder('latin1').decode(u8.subarray(0, 17));
    if (sig === 'HWP Document File') return hwp5(u8);
    throw new Error('한글(.hwp, .hwpx)이나 워드(.docx) 파일이 아닌 것 같아요.');
  }

  const api = { extractText, sectionXmlToText, docxXmlToText, _hwp5: hwp5, _hwpx: hwpx };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HwpText = api;
})(typeof self !== 'undefined' ? self : this);
