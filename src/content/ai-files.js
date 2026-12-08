/* Файли для ШІ-помічника: читання DOCX/PPTX (текст), створення DOCX з Markdown,
 * друк у PDF. Без сторонніх бібліотек — лише вбудовані можливості браузера. */
(() => {
  const UUH = (window.UUH = window.UUH || {});

  /* ---------- ZIP: читання (deflate через DecompressionStream) ---------- */
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }

  async function unzip(buf, wanted) {
    const u = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a zip');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (!wanted(name)) continue;
      const lnl = dv.getUint16(lho + 26, true), lxl = dv.getUint16(lho + 28, true);
      const start = lho + 30 + lnl + lxl;
      const data = u.subarray(start, start + csize);
      files[name] = method === 0 ? data : await inflateRaw(data);
    }
    return files;
  }

  const xmlText = (xml, paraTag) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const out = [];
    for (const para of doc.getElementsByTagName(paraTag)) {
      const t = [...para.getElementsByTagName('*')].filter((n) => n.localName === 't' || n.localName === 'tab' || n.localName === 'br')
        .map((n) => (n.localName === 't' ? n.textContent : n.localName === 'tab' ? '\t' : '\n')).join('');
      if (t.trim()) out.push(t);
    }
    return out.join('\n');
  };

  UUH.docxToText = async (buf) => {
    const f = await unzip(buf, (n) => n === 'word/document.xml');
    if (!f['word/document.xml']) return '';
    return xmlText(new TextDecoder().decode(f['word/document.xml']), 'w:p');
  };

  UUH.pptxToText = async (buf) => {
    const f = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    return Object.keys(f).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10))
      .map((n, i) => `--- Слайд ${i + 1} ---\n` + xmlText(new TextDecoder().decode(f[n]), 'a:p')).join('\n\n');
  };

  /* ---------- ZIP: запис (без стиснення) ---------- */
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return (u) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = t[(c ^ u[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  })();

  function zipStore(entries) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    for (const [name, content] of entries) {
      const data = typeof content === 'string' ? enc.encode(content) : content;
      const nb = enc.encode(name);
      const crc = CRC(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(lh.buffer), nb, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nb);
      offset += 30 + nb.length + data.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  /* ---------- Markdown → блоки ---------- */
  function mdBlocks(md) {
    const lines = String(md).replace(/\r/g, '').split('\n');
    const blocks = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^\s*```/.test(l)) {
        const code = [];
        for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
        blocks.push({ type: 'code', text: code.join('\n') });
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(l)) {
        const rows = [];
        for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
          if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) continue;
          rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        }
        i--;
        blocks.push({ type: 'table', rows });
        continue;
      }
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)$/))) blocks.push({ type: 'h', level: m[1].length, text: m[2] });
      else if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) blocks.push({ type: 'li', text: '• ' + m[1] });
      else if ((m = l.match(/^\s*(\d+[.)])\s+(.*)$/))) blocks.push({ type: 'li', text: `${m[1]} ${m[2]}` });
      else if (l.trim()) blocks.push({ type: 'p', text: l.trim() });
    }
    return blocks;
  }
  // **жирний**, *курсив*, `код` → фрагменти
  function inlineRuns(text) {
    const runs = [];
    const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|`[^`]+`)/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) runs.push({ t: text.slice(last, m.index) });
      const s = m[0];
      if (s.startsWith('**') || s.startsWith('__')) runs.push({ t: s.slice(2, -2), b: true });
      else if (s.startsWith('`')) runs.push({ t: s.slice(1, -1), code: true });
      else runs.push({ t: s.slice(1, -1), i: true });
      last = m.index + s.length;
    }
    if (last < text.length) runs.push({ t: text.slice(last) });
    return runs;
  }

  /* ---------- DOCX (Times New Roman 14, інтервал 1,5, відступ 1,25 см, поля 30/15/20/20 мм) ---------- */
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function runXml(r, extra = '') {
    const pr = `${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${r.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="24"/>' : ''}${extra}`;
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`;
  }
  function paraXml(text, { style, center, indent = true, bold } = {}) {
    const ppr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}<w:jc w:val="${center ? 'center' : 'both'}"/>${indent && !center ? '<w:ind w:firstLine="709"/>' : ''}`;
    return `<w:p><w:pPr>${ppr}</w:pPr>${inlineRuns(text).map((r) => runXml(bold ? { ...r, b: true } : r)).join('')}</w:p>`;
  }

  UUH.markdownToDocx = (md) => {
    const body = mdBlocks(md).map((b) => {
      if (b.type === 'h') return paraXml(b.text, { style: `Heading${Math.min(b.level, 3)}`, center: b.level === 1, indent: false });
      if (b.type === 'li') return paraXml(b.text, { indent: true });
      if (b.type === 'code') return b.text.split('\n').map((l) => `<w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr>${runXml({ t: l || ' ', code: true })}</w:p>`).join('');
      if (b.type === 'table') {
        const cols = Math.max(...b.rows.map((r) => r.length));
        const rows = b.rows.map((r, ri) => `<w:tr>${Array.from({ length: cols }, (_, ci) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>${inlineRuns(r[ci] || '').map((x) => runXml(ri === 0 ? { ...x, b: true } : x, '<w:sz w:val="24"/>')).join('')}</w:p></w:tc>`).join('')}</w:tr>`).join('');
        return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders></w:tblPr>${rows}</w:tbl><w:p/>`;
      }
      return paraXml(b.text);
    }).join('');
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="uk-UA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:caps/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="120" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style></w:styles>`;
    return zipStore([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['word/document.xml', doc],
      ['word/styles.xml', styles]
    ]);
  };

  /* ---------- Markdown → безпечний HTML (для чату, друку й поля відповіді) ---------- */
  UUH.markdownToHtml = (md) => mdBlocks(md).map((b) => {
    const link = (html) => html
      .replace(/\[([^\]]+)\]\((https:\/\/vo\.uu\.edu\.ua\/[^)\s"]+)\)/g, '<a href="$2">$1</a>')
      .replace(/(^|[\s(])(https:\/\/vo\.uu\.edu\.ua\/[^\s<)"]+)/g, '$1<a href="$2">$2</a>');
    const inl = (t) => link(inlineRuns(t).map((r) => {
      const s = esc(r.t);
      return r.b ? `<strong>${s}</strong>` : r.i ? `<em>${s}</em>` : r.code ? `<code>${s}</code>` : s;
    }).join(''));
    if (b.type === 'h') return `<h${b.level + 1}>${inl(b.text)}</h${b.level + 1}>`;
    if (b.type === 'li') return `<p class="li">${inl(b.text)}</p>`;
    if (b.type === 'code') return `<pre><code>${esc(b.text)}</code></pre>`;
    if (b.type === 'table') return `<table>${b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${inl(c)}</td>` : `<th>${inl(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
    return `<p>${inl(b.text)}</p>`;
  }).join('\n');

  UUH.printPdf = (md, title) => {
    const w = window.open('', '_blank');
    if (!w) return UUH.toast?.('Дозвольте спливаючі вікна, щоб зберегти PDF', 'warn');
    w.document.write(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      @page { size: A4; margin: 20mm 15mm 20mm 30mm; }
      body { font: 14pt/1.5 "Times New Roman", Times, serif; color: #000; text-align: justify; }
      p { margin: 0; text-indent: 1.25cm; } p.li { text-indent: 0; padding-left: 1.25cm; }
      h2 { text-align: center; text-transform: uppercase; font-size: 14pt; } h3, h4, h5 { font-size: 14pt; }
      table { border-collapse: collapse; width: 100%; margin: 6pt 0; } td, th { border: 1px solid #000; padding: 2pt 4pt; font-size: 12pt; }
      pre { font: 11pt "Courier New", monospace; white-space: pre-wrap; }
    </style></head><body>${UUH.markdownToHtml(md)}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  };

  UUH.downloadBlob = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  };
})();
