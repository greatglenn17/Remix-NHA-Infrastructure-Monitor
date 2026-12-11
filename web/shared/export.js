// Downloads of a Blue Book sheet, for the website's print pages (app.js) and the phone's print preview (PrintPreview,
// which loads this file from the app's assets: app/build.gradle.kts adds web/shared to them). One copy serves both.
//  - Excel (.xlsx, layout + xlsxBytes): the sheet as laid out on the screen. Its tables' text goes in the cells where it
//    stands, merged as drawn, with the bold, fills, borders and row heights; the right-aligned figures (td.n) become
//    numbers, and the NHA banner as a picture over its row.
//  - Word (.doc, doc): the sheet as a single-file web page (MHTML), which Word opens as a document. Every picture is in
//    it (the weather clocks as images), and the styles are inline.
//  - The bar chart's Excel from the chart itself (chartModel): an item a row and its bars as filled 5-day cells under
//    Month 1, Month 2..., as the contractors draw it, so Import from Excel (chart-excel.js, BarChartExcel.kt) reads it back.
// A classic script with no imports, so the phone's WebView runs it as is: it sets globalThis.SheetExport.
(() => {
  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let c = -1;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  const utf8 = s => new TextEncoder().encode(s);

  /** [[name, text or bytes]] as one zip, stored (not compressed): Excel reads it. */
  function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    for (const [name, content] of files) {
      const data = typeof content === 'string' ? utf8(content) : content, path = utf8(name), crc = crc32(data);
      const local = new Uint8Array(30 + path.length), l = new DataView(local.buffer);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); // UTF-8 names
      l.setUint16(12, 0x21, true); // 1 January 1980
      l.setUint32(14, crc, true); l.setUint32(18, data.length, true); l.setUint32(22, data.length, true); l.setUint16(26, path.length, true);
      local.set(path, 30);
      const entry = new Uint8Array(46 + path.length), e = new DataView(entry.buffer);
      e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(14, 0x21, true);
      e.setUint32(16, crc, true); e.setUint32(20, data.length, true); e.setUint32(24, data.length, true); e.setUint16(28, path.length, true);
      e.setUint32(42, offset, true);
      entry.set(path, 46);
      parts.push(local, data); central.push(entry);
      offset += local.length + data.length;
    }
    const size = central.reduce((n, p) => n + p.length, 0), end = new Uint8Array(22), d = new DataView(end.buffer);
    d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, size, true); d.setUint32(16, offset, true);
    const out = new Uint8Array(offset + size + 22);
    let at = 0;
    for (const p of [...parts, ...central, end]) { out.set(p, at); at += p.length; }
    return out;
  }

  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // XML text: characters XML cannot hold are dropped.
  const x = v => String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const colName = c => (c >= 26 ? colName(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));

  /**
   * A sheet model as .xlsx bytes. model: { name, cols: [width in characters], rows: [height in pt or null], landscape,
   * cells: [{ r, c, r2?, c2? (0-based, the last row and column it is merged to), t (text) or v (number) with fmt,
   * s: { b, i, u, sz (pt), fill and color ('#RRGGBB'), ha, va, border (true all round, or 'top', the line to sign on) } }],
   * pics: [{ r, c, x (px into column c), w, h (px), type, bytes }] (the NHA banner) }. Cells must not overlap.
   */
  function xlsxBytes(model) {
    const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fmts = [], xfs = [];
    const add = (list, item) => { const i = list.indexOf(item); return i < 0 ? list.push(item) - 1 : i; };
    const font = s => `<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.u ? '<u/>' : ''}<sz val="${s.sz || 9}"/><color rgb="FF${(s.color || '#000000').slice(1).toUpperCase()}"/><name val="Arial"/></font>`;
    fonts.push(font({ sz: 10 })); // the Normal style's: column widths are measured in it
    xfs.push('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
    const style = (s = {}, fmt) => {
      const fontId = add(fonts, font(s));
      const fillId = s.fill ? add(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill.slice(1).toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const numFmtId = fmt ? 164 + add(fmts, fmt) : 0;
      return add(xfs, `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${s.border === 'top' ? 2 : s.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
        + `<alignment${s.ha ? ` horizontal="${s.ha}"` : ''} vertical="${s.va || 'top'}" wrapText="1"/></xf>`);
    };
    const grid = new Map(), merges = [];
    for (const cell of model.cells) {
      const id = style(cell.s, cell.fmt), r2 = cell.r2 ?? cell.r, c2 = cell.c2 ?? cell.c, ref = `${colName(cell.c)}${cell.r + 1}`;
      // Every cell of a merged range carries the style, so its borders and fill go all round.
      for (let r = cell.r; r <= r2; r++) for (let c = cell.c; c <= c2; c++) grid.set(r * 16384 + c, { r, c, xml: `<c r="${colName(c)}${r + 1}" s="${id}"/>` });
      grid.set(cell.r * 16384 + cell.c, {
        r: cell.r, c: cell.c,
        xml: Number.isFinite(cell.v) ? `<c r="${ref}" s="${id}"><v>${cell.v}</v></c>`
          : cell.t ? `<c r="${ref}" s="${id}" t="inlineStr"><is><t xml:space="preserve">${x(cell.t)}</t></is></c>` : `<c r="${ref}" s="${id}"/>`,
      });
      if (r2 > cell.r || c2 > cell.c) merges.push(`<mergeCell ref="${ref}:${colName(c2)}${r2 + 1}"/>`);
    }
    const byRow = new Map();
    for (const g of [...grid.values()].sort((a, b) => a.r - b.r || a.c - b.c)) {
      if (!byRow.has(g.r)) byRow.set(g.r, []);
      byRow.get(g.r).push(g.xml);
    }
    const rows = model.rows || [], count = Math.max(rows.length, 0, ...[...byRow.keys()].map(r => r + 1));
    let data = '';
    for (let r = 0; r < count; r++) {
      if (!byRow.has(r) && !rows[r]) continue;
      data += `<row r="${r + 1}"${rows[r] ? ` ht="${rows[r].toFixed(2)}" customHeight="1"` : ''}>${(byRow.get(r) || []).join('')}</row>`;
    }
    const pics = model.pics || [], emu = px => Math.round(px * 9525), ext = p => (/png/.test(p.type) ? 'png' : 'jpeg');
    // The banner as the page header, at its size on the sheet (px at 96 dpi) but no wider than the A4 page between
    // its 0.25" margins, over the page's top margin.
    const head = model.header, fit = head ? Math.min(1, ((model.landscape ? 11.69 : 8.27) - 0.5) * 96 / head.w) : 1;
    const top = head ? 0.25 + head.h * fit / 96 + 0.1 : 0.25;
    // Where a picture ends, as the cell and how far into it, by the columns' and rows' own sizes: as Excel writes an
    // inserted picture. With a size alone (oneCellAnchor) some spreadsheet apps cut the banner off at its row's bottom.
    const colPx = c => Math.max(0.3, model.cols?.[c] ?? 8.43) * 7, rowPx = r => (rows[r] || 12.75) / 0.75;
    const reach = (i, off, size, px) => { let left = off + size; while (left > px(i) + 0.5) left -= px(i++); return [i, emu(Math.max(0, left))]; };
    const anchorTo = p => { const [c, cOff] = reach(p.c, p.x || 0, p.w, colPx), [r, rOff] = reach(p.r, 0, p.h, rowPx);
      return `<xdr:to><xdr:col>${c}</xdr:col><xdr:colOff>${cOff}</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>${rOff}</xdr:rowOff></xdr:to>`; };
    const cols = (model.cols || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(0.3, w).toFixed(2)}" customWidth="1"/>`).join('');
    const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="12.75"/>'
      + (cols ? `<cols>${cols}</cols>` : '') + `<sheetData>${data}</sheetData>`
      + (merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '')
      + `<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="${top.toFixed(2)}" bottom="0.25" header="${head ? 0.25 : 0}" footer="0"/>`
      + `<pageSetup paperSize="9" orientation="${model.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
      + (head ? '<headerFooter scaleWithDoc="0" alignWithMargins="0"><oddHeader>&amp;C&amp;G</oddHeader></headerFooter>' : '')
      + `${pics.length ? '<drawing r:id="rId1"/>' : ''}${head ? '<legacyDrawingHF r:id="rId2"/>' : ''}</worksheet>`;
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + (fmts.length ? `<numFmts count="${fmts.length}">${fmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`).join('')}</numFmts>` : '')
      + `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>`
      + '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>'
      + '<border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>'
      + '<border><left/><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const rels = (list) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('') + '</Relationships>';
    const drawing = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + pics.map((p, i) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${p.c}</xdr:col><xdr:colOff>${emu(p.x || 0)}</xdr:colOff><xdr:row>${p.r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>${anchorTo(p)}`
        + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Picture ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
        + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(p.w)}" cy="${emu(p.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`).join('')
      + '</xdr:wsDr>';
    // A header picture is a VML shape named for its place: CH, the header's centre.
    const vml = head && '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">'
      + '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>'
      + '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/>'
      + '<v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas>'
      + '<v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>'
      + `<v:shape id="CH" o:spid="_x0000_s1025" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:${(head.w * fit * 0.75).toFixed(1)}pt;height:${(head.h * fit * 0.75).toFixed(1)}pt;z-index:1">`
      + '<v:imagedata o:relid="rId1" o:title="National Housing Authority"/><o:lock v:ext="edit" rotation="t"/></v:shape></xml>';
    const sheetRels = [...(pics.length ? [['rId1', 'drawing', '../drawings/drawing1.xml']] : []), ...(head ? [['rId2', 'vmlDrawing', '../drawings/vmlDrawing1.vml']] : [])];
    const withHead = head ? [['xl/drawings/vmlDrawing1.vml', vml], ['xl/drawings/_rels/vmlDrawing1.vml.rels', rels([['rId1', 'image', `../media/header.${ext(head)}`]])], [`xl/media/header.${ext(head)}`, head.bytes]] : [];
    const withPics = pics.length ? [
      ['xl/drawings/drawing1.xml', drawing],
      ['xl/drawings/_rels/drawing1.xml.rels', rels(pics.map((p, i) => [`rId${i + 1}`, 'image', `../media/image${i + 1}.${ext(p)}`]))],
      ...pics.map((p, i) => [`xl/media/image${i + 1}.${ext(p)}`, p.bytes]),
    ] : [];
    const name = String(model.name || 'Sheet1').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet1';
    // The table's header rows (a thead) print at the top of every page, as the sheet prints them.
    const titles = model.titles ? `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${x(name).replace(/'/g, "''")}'!$${model.titles[0] + 1}:$${model.titles[1] + 1}</definedName></definedNames>` : '';
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>'
        + (pics.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : '')
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + `<sheets><sheet name="${x(name)}" sheetId="1" r:id="rId1"/></sheets>${titles}</workbook>`],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', sheet],
      ['xl/styles.xml', styles],
      ...(sheetRels.length ? [['xl/worksheets/_rels/sheet1.xml.rels', rels(sheetRels)]] : []),
      ...withPics,
      ...withHead,
    ]);
  }

  /** "Php 1,234.50", "12.34%", "+1.50%", "1,234.56" or "370" as a number and its Excel format; null for other text. */
  function numeric(text) {
    const m = /^(Php\s*)?([-+]?)(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d+))?(%?)$/.exec(text);
    if (!m || (m[3] == null && m[4] == null)) return null;
    const d = (m[4] || '').length, dec = d ? `.${'0'.repeat(d)}` : '';
    const v = Number(`${m[2] === '-' ? '-' : ''}${(m[3] || '0').replace(/,/g, '')}.${m[4] || '0'}`);
    if (m[5]) return { v: v / 100, fmt: m[2] === '+' ? `+0${dec}%;-0${dec}%;0${dec}%` : `0${dec}%` };
    if (m[1]) return { v, fmt: `"Php "#,##0${dec}` };
    return { v, fmt: m[3]?.includes(',') || d ? `#,##0${dec}` : null };
  }

  /** '#RRGGBB' of a CSS colour; null when it is see-through or white (nothing to fill). */
  function hex(css) {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(css || '');
    if (!m || (m[4] != null && Number(m[4]) === 0)) return null;
    const h = `#${[m[1], m[2], m[3]].map(n => Math.round(Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    return h === '#FFFFFF' ? null : h;
  }

  /** The sheet's paper turns sideways: its @page rule says landscape (the website's print pages and the phone's forms both write one). */
  const isLandscape = () => [...document.querySelectorAll('style')].some(s => /size:\s*A\d\s+landscape/i.test(s.textContent));

  /** How much bigger the sheet is than the screen shows it (a zoomed page): its CSS width over its drawn width. */
  function scaleOf(root) {
    const css = getComputedStyle(root), width = parseFloat(css.width) + (css.boxSizing === 'border-box' ? 0 : parseFloat(css.paddingLeft) + parseFloat(css.paddingRight));
    return width / root.getBoundingClientRect().width || 1;
  }

  /** An element's text as printed: <br> and blocks as new lines, spaces run together; nested tables and pictures left out. */
  function textOf(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('table, svg, img, style, script, .no-print').forEach(n => n.remove());
    copy.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
    copy.querySelectorAll('div, p, li, h1, h2, h3, h4, tr').forEach(n => n.append('\n'));
    return copy.textContent.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }

  /**
   * The sheet `root` as laid out on the screen, as a model for xlsxBytes. Every table row, and every block of text
   * outside the tables, is a row (with an empty row for a gap between them); the cells' left and right edges, those
   * within 4px as one, are the columns, so each cell spans the columns it covers on the screen. A picture standing on
   * its own (the NHA banner) is a row with the picture over it. A signer (table.sig) is a row for each of its lines,
   * so the space to sign, the name in bold and the line under it stay as printed.
   */
  function layout(root) {
    const box = root.getBoundingClientRect(), k = scaleOf(root);
    const rows = [], cells = [], rowOf = new Map(), pics = [], heads = [];
    const hidden = el => el.matches('.no-print, .again, script, style, img, svg, br') || getComputedStyle(el).display === 'none';
    const addRow = el => { rowOf.set(el, rows.length); return rows.push(el) - 1; };
    // The signers' lines at one height share a row: a row here is any of them, standing for all.
    const signers = tr => {
      const lines = [];
      for (const td of tr.cells) {
        if (hidden(td)) continue;
        const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n; (n = walker.nextNode());) {
          const text = n.textContent.replace(/\s+/g, ' ').trim(), range = document.createRange();
          if (!text || n.parentElement.closest('.no-print')) continue;
          range.selectNodeContents(n);
          lines.push({ el: range, xEl: td, styleEl: n.parentElement, text, y: range.getBoundingClientRect().top });
        }
        for (const rule of td.querySelectorAll('div')) {
          const st = getComputedStyle(rule);
          if (!rule.textContent.trim() && st.borderTopStyle !== 'none' && parseFloat(st.borderTopWidth) > 0) lines.push({ el: rule, xEl: rule, styleEl: rule, text: '', rule: true, y: rule.getBoundingClientRect().top });
        }
      }
      // A line to sign on is a row of its own, even with the position written just under it.
      const made = [];
      for (const line of lines.sort((a, b) => a.y - b.y)) {
        let row = made.find(m => m.rule === !!line.rule && Math.abs(line.y - m.y) <= 3);
        if (!row) made.push(row = { y: line.y, rule: !!line.rule, r: addRow(line.el) });
        const same = cells.find(c => c.r === row.r && c.xEl === line.xEl && !c.rule && !line.rule);
        if (same) same.text += ` ${line.text}`;
        else cells.push({ ...line, r: row.r });
      }
    };
    const table = t => {
      for (const tr of t.rows) {
        if (hidden(tr)) continue;
        if (t.matches('table.sig')) { signers(tr); continue; }
        const r = addRow(tr);
        if (tr.parentElement.tagName === 'THEAD') heads.push(r);
        for (const td of tr.cells) {
          if (hidden(td)) continue;
          // A cell holding a table and no text of its own is only room for that table's cells.
          const text = textOf(td), holder = !!td.querySelector('table');
          if (!holder || text) cells.push({ el: td, r, last: t.rows[Math.min(t.rows.length, tr.rowIndex + Math.max(1, td.rowSpan)) - 1], text, holder, num: td.classList.contains('n') });
        }
        // A table inside a cell (the weekly report's weather clocks) takes the rows under its cell's.
        for (const td of tr.cells) for (const inner of td.querySelectorAll('table')) if (inner.parentElement.closest('table') === t && !hidden(inner)) table(inner);
      }
    };
    const walk = el => {
      for (const child of el.children) {
        if (child.tagName === 'IMG' && !child.matches('.no-print') && getComputedStyle(child).display !== 'none' && child.getBoundingClientRect().width > 0) {
          pics.push({ el: child, r: addRow(child), src: child.currentSrc || child.src, banner: child.matches('.banner') });
          continue;
        }
        if (hidden(child)) continue;
        // A table only there to print the sheet's top over every page: its cells' content as the sheet's own, its
        // head's rows repeating on every printed page.
        if (child.matches('table.pages')) {
          for (const tr of child.rows) {
            const from = rows.length;
            for (const td of tr.cells) walk(td);
            if (tr.parentElement.tagName === 'THEAD') for (let r = from; r < rows.length; r++) heads.push(r);
          }
          continue;
        }
        if (child.tagName === 'TABLE') table(child);
        else if (child.querySelector('table')) walk(child);
        else { const text = textOf(child); if (text) cells.push({ el: child, r: addRow(child), text }); }
      }
    };
    walk(root);
    const at = el => { const b = el.getBoundingClientRect(); return { x1: (b.left - box.left) * k, x2: (b.right - box.left) * k, y1: (b.top - box.top) * k, y2: (b.bottom - box.top) * k }; };
    for (const c of cells) { Object.assign(c, at(c.el)); if (c.xEl) { const x = at(c.xEl); c.x1 = x.x1; c.x2 = x.x2; } }
    for (const p of pics) Object.assign(p, at(p.el));
    const edges = [];
    for (const e of [...cells, ...pics].flatMap(c => [c.x1, c.x2]).sort((a, b) => a - b)) if (!edges.length || e - edges[edges.length - 1] > 4) edges.push(e);
    const col = v => edges.reduce((best, e, i) => (Math.abs(e - v) < Math.abs(edges[best] - v) ? i : best), 0);
    // Row heights in points, top to bottom; a row ends where the next starts (a row holding a table ends where the
    // table's first row starts). Rows starting at the very same height share a line: a table beside other cells (the
    // abstracts' contract duration and dates) has its rows between theirs. A signer's line and the position just under
    // it are rows apart, never one.
    const spans = rows.map(at), line = [], heights = [], tops = [];
    const order = spans.map((_, i) => i).sort((a, b) => spans[a].y1 - spans[b].y1 || a - b);
    let bottom = spans.length ? spans[order[0]].y1 : 0;
    order.forEach((i, k) => {
      const s = spans[i], first = order.findIndex(j => Math.abs(spans[j].y1 - s.y1) < 0.5);
      if (first < k) { line[i] = line[order[first]]; return; }
      const mates = order.filter(j => Math.abs(spans[j].y1 - s.y1) < 0.5), next = order.find(j => spans[j].y1 >= s.y1 + 0.5);
      if (s.y1 - bottom > 6) heights.push((s.y1 - bottom) * 0.75);
      line[i] = heights.length;
      tops.push([heights.length, s.y1]);
      const end = Math.min(Math.max(...mates.map(j => spans[j].y2)), next == null ? Infinity : spans[next].y1);
      heights.push(Math.max(1, end - s.y1) * 0.75);
      bottom = Math.max(bottom, end);
    });
    // The last line a cell reaches down to: a long project name over two of the lines beside it.
    const lastLine = cell => tops.reduce((n, [l, y]) => (y < cell.y2 - 2 && y >= cell.y1 - 2 ? Math.max(n, l) : n), line[cell.r]);
    const taken = new Set(), out = [];
    const free = (r1, r2, c1, c2) => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (taken.has(r * 16384 + c)) return false; return true; };
    for (const cell of cells) {
      const r = line[cell.r], c1 = col(cell.x1);
      let r2 = cell.last ? line[rowOf.get(cell.last) ?? cell.r] : r, c2 = Math.max(c1, col(cell.x2) - 1);
      if (!cell.holder) r2 = Math.max(r2, lastLine(cell));
      // Cells that would overlap on the grid (drawn over each other) keep only their first cell.
      if (!free(r, r2, c1, c2)) { r2 = r; c2 = c1; if (!free(r, r, c1, c1)) continue; }
      for (let y = r; y <= r2; y++) for (let z = c1; z <= c2; z++) taken.add(y * 16384 + z);
      const el = cell.styleEl || cell.el, st = getComputedStyle(el), isCell = el.matches('td, th');
      const n = cell.num ? numeric(cell.text) : null;
      out.push({
        r, c: c1, r2, c2, t: cell.text, ...(n && { v: n.v, fmt: n.fmt }),
        s: {
          b: Number(st.fontWeight) >= 600, i: st.fontStyle === 'italic', u: st.textDecorationLine.includes('underline'),
          sz: Math.round(parseFloat(st.fontSize) * 0.75 * 2) / 2, fill: hex(st.backgroundColor), color: hex(st.color),
          ha: { center: 'center', right: 'right', end: 'right' }[st.textAlign] || 'left',
          va: isCell ? ({ middle: 'center', bottom: 'bottom' }[st.verticalAlign] || 'top') : 'center',
          border: cell.rule ? 'top' : isCell && st.borderTopStyle !== 'none' && parseFloat(st.borderTopWidth) > 0,
        },
      });
    }
    return {
      cols: edges.slice(1).map((e, i) => (e - edges[i]) / 7), rows: heights, cells: out, landscape: isLandscape(),
      pics: pics.map(p => ({ r: line[p.r], c: col(p.x1), w: p.x2 - p.x1, h: p.y2 - p.y1, src: p.src, ...(p.banner && { banner: true }) })),
      ...(heads.length && { titles: [Math.min(...heads.map(r => line[r])), Math.max(...heads.map(r => line[r]))] }),
    };
  }

  /**
   * A sheet model whose pictures are still addresses (pics: [{ r, c, c2?, src, w?, h? }]) as .xlsx bytes. A picture
   * with no size takes the width of its columns c to c2 (or `share` of it, centred) and sets its row's height. One
   * that will not load is left out. The NHA banner (banner: true) is the page header instead, on every printed page,
   * and its row goes.
   */
  async function workbook(model) {
    const rows = [...(model.rows || [])], pics = [];
    let header = null, gone = null;
    for (const p of model.pics || []) {
      try {
        const [type, bytes] = await load(p.src);
        if (!/png|jpe?g/.test(type)) continue;
        let { w, h, c } = p, x = 0;
        if (!w) {
          const img = await createImageBitmap(new Blob([bytes], { type })), px = model.cols.map(n => n * 7);
          const across = px.slice(p.c, (p.c2 ?? p.c) + 1).reduce((t, n) => t + n, 0);
          w = across * (p.share || 1);
          h = w * img.height / img.width;
          rows[p.r] = h * 0.75;
          // Centred over its columns: the column it starts in, and how far into it.
          x = (across - w) / 2;
          while (x >= px[c] && c < (p.c2 ?? p.c)) x -= px[c++];
        }
        if (p.banner) { header = { w, h, type, bytes }; gone = p.r; } else pics.push({ r: p.r, c, x, w, h, type, bytes });
      } catch { /* the sheet goes without it */ }
    }
    let { cells, titles } = model;
    if (gone != null) {
      const up = r => (r > gone ? r - 1 : r);
      rows.splice(gone, 1);
      cells = cells.map(c => ({ ...c, r: up(c.r), ...(c.r2 != null && { r2: up(c.r2) }) }));
      pics.forEach(p => { p.r = up(p.r); });
      titles = titles?.map(up);
    }
    return xlsxBytes({ ...model, rows, cells, pics, header, titles });
  }

  /** The sheet `root` (or a sheet model, the bar chart's) as .xlsx bytes, its tab named `name`. */
  const xlsx = (root, name) => workbook(Array.isArray(root.cells) ? root : { ...layout(root), name });

  /** A picture's [type, bytes], from a data URI or its address. */
  async function load(src) {
    const m = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(src);
    if (m) return [m[1], m[2] ? Uint8Array.from(atob(m[3]), ch => ch.charCodeAt(0)) : utf8(decodeURIComponent(m[3]))];
    // Range: bytes=0- keeps a download manager in the browser (IDM) from taking the request over.
    const r = await fetch(src, { headers: { Range: 'bytes=0-' } });
    if (!r.ok) throw new Error(`${r.status}`);
    const blob = await r.blob();
    return [blob.type || 'image/jpeg', new Uint8Array(await blob.arrayBuffer())];
  }

  /** A picture as an MHTML part ([where, type, base64]) added to `pics`; returns where the page finds it. */
  async function picture(src, pics) {
    const [type, bytes] = await load(src);
    const where = `file:///C:/nha/picture${pics.length + 1}.${(type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\W.*/, '')}`;
    pics.push([where, type, base64(bytes)]);
    return where;
  }

  /** A drawing (the weather clocks) as a PNG data URI `w` by `h` px, drawn twice as fine. */
  async function rasterize(svg, w, h) {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * 2)); canvas.height = Math.max(1, Math.round(h * 2));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  /**
   * The sheet `root` as a Word document: an MHTML web page Word opens as one, A4 (landscape when the sheet's @page says
   * so) with the sheet's padding as its margins, every element's look written on it and every picture inside.
   */
  async function doc(root, title) {
    const k = scaleOf(root), pt = px => `${(px * k * 0.75).toFixed(1)}pt`, pics = [];
    // The copy lives in a document of its own, so its pictures never load from their file:/// places.
    const inert = document.implementation.createHTMLDocument('');
    const copy = inert.importNode(root, true), from = [...root.querySelectorAll('*')], to = [...copy.querySelectorAll('*')];
    for (let i = 0; i < from.length; i++) {
      const el = from[i], out = to[i], st = getComputedStyle(el), b = el.getBoundingClientRect();
      if (el.parentElement?.closest('svg')) continue; // drawn with its svg
      if (el.matches('.no-print, script, style') || st.display === 'none') { out.remove(); continue; }
      if (el.tagName.toLowerCase() === 'svg' || el.tagName === 'IMG') {
        const src = el.tagName === 'IMG' ? el.currentSrc || el.src : await rasterize(el, b.width * k, b.height * k).catch(() => null);
        const where = src && b.width > 0 && await picture(src, pics).catch(() => null);
        if (!where) { out.remove(); continue; }
        const img = inert.createElement('img');
        img.setAttribute('src', where);
        img.setAttribute('width', String(Math.round(b.width * k)));
        img.setAttribute('height', String(Math.round(b.height * k)));
        out.replaceWith(img);
        continue;
      }
      const style = [`font-size:${pt(parseFloat(st.fontSize))}`, `font-weight:${Number(st.fontWeight) >= 600 ? 'bold' : 'normal'}`, `font-style:${st.fontStyle}`,
        `text-align:${{ start: 'left', end: 'right' }[st.textAlign] || st.textAlign}`, `color:${hex(st.color) || '#000000'}`];
      if (st.textDecorationLine !== 'none') style.push(`text-decoration:${st.textDecorationLine}`);
      const fill = hex(st.backgroundColor), empty = !el.children.length && !el.textContent.trim();
      // Word draws no empty box: a colour swatch (the weather legend's) becomes a square of its colour.
      if (empty && fill && st.display === 'inline-block') { out.textContent = '■'; style[4] = `color:${fill}`; }
      else if (fill) style.push(`background:${fill}`);
      // Word drops the margin after an inline piece (the legend's names), so a space stands for it.
      if (st.display.startsWith('inline') && parseFloat(st.marginRight) > 0) out.append('  ');
      if (el.matches('td, th')) {
        style.push(`vertical-align:${st.verticalAlign}`, `width:${pt(b.width)}`);
        for (const side of ['top', 'right', 'bottom', 'left']) {
          const w = parseFloat(st.getPropertyValue(`border-${side}-width`));
          style.push(st.getPropertyValue(`border-${side}-style`) === 'none' || !w ? `border-${side}:none` : `border-${side}:${Math.max(0.5, w * 0.75).toFixed(1)}pt solid ${hex(st.getPropertyValue(`border-${side}-color`)) || '#000000'}`);
          style.push(`padding-${side}:${pt(parseFloat(st.getPropertyValue(`padding-${side}`)))}`);
        }
      } else {
        style.push(`margin-top:${pt(parseFloat(st.marginTop))}`, `margin-bottom:${pt(parseFloat(st.marginBottom))}`);
        if (el.tagName === 'TABLE') style.push('border-collapse:collapse', `width:${pt(b.width)}`);
        // A rule drawn as a border (the line to sign on), with a space in it so Word keeps the empty line.
        else if (st.borderTopStyle !== 'none' && parseFloat(st.borderTopWidth) > 0 && st.display === 'block') {
          style.push(`border-top:${Math.max(0.5, parseFloat(st.borderTopWidth) * 0.75).toFixed(1)}pt solid ${hex(st.borderTopColor) || '#000000'}`, `width:${pt(b.width)}`, 'font-size:2pt');
          if (empty) out.textContent = ' ';
        }
      }
      if (st.breakBefore === 'page') style.push('page-break-before:always');
      out.removeAttribute('class');
      out.setAttribute('style', style.join(';'));
    }
    const landscape = isLandscape(), css = getComputedStyle(root), margin = pt(parseFloat(css.paddingLeft) || 22);
    const html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">'
      + `<head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><title>${x(title)}</title>`
      + '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->'
      + `<style>@page Sheet { size: ${landscape ? '841.9pt 595.3pt' : '595.3pt 841.9pt'}; mso-page-orientation: ${landscape ? 'landscape' : 'portrait'}; margin: ${margin}; }`
      + ' div.Sheet { page: Sheet; } body { font-family: Arial, Helvetica, sans-serif; } table { border-collapse: collapse; } p, div, h1 { margin: 0; }</style></head>'
      + `<body><div class="Sheet">${copy.innerHTML}</div></body></html>`;
    const line = s => s.replace(/.{76}/g, '$&\r\n');
    const B = `----=_NhaSheet_${Date.now()}`, part = (where, type, data) => `--${B}\r\nContent-Type: ${type}\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${where}\r\n\r\n${line(data)}\r\n`;
    return `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${B}"; type="text/html"\r\n\r\n`
      + part('file:///C:/nha/sheet.htm', 'text/html; charset="utf-8"', base64(utf8(html)))
      + pics.map(p => part(...p)).join('') + `--${B}--\r\n`;
  }

  const MONTH = 30, CELL = 5, BAR = '#4472C4';
  const money = n => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /**
   * One bar chart version (the saved JSON's: items of { name, amount, bars: [[from day, to day]] }) as a sheet model:
   * the title, `info.name`, `info.rows` ([label, value, label, value]) and the ITEM NO. / DESCRIPTION / Amount / % WT /
   * Duration header with Month 1... as six 5-day cells each, to the last bar or `info.durationDays`; an item a row with
   * its bars filled, the TOTAL, the monthly and cumulative accomplishment and cash flow, and `info.signers`
   * ([title, name, position]). Each item's amount is spread evenly over its bars' days, as on the chart (BarChart.months).
   * shortcut: the website's coloured days (suspensions) are not drawn; add them as a legend when someone needs them.
   */
  function chartModel(version, info = {}) {
    const items = version.items || [], FIX = 5;
    const total = items.reduce((t, i) => t + (Number(i.amount) || 0), 0);
    const lastDay = Math.max(0, ...items.flatMap(i => (i.bars || []).map(b => b[1])));
    const months = Math.max(1, Math.ceil(lastDay / MONTH), Math.ceil((Number(info.durationDays) || 0) / MONTH)), last = FIX + months * 6 - 1;
    const days = item => (item.bars || []).reduce((n, [a, b]) => n + Math.max(0, b - a + 1), 0);
    const share = (item, day) => { const all = days(item); return all ? (item.bars || []).reduce((n, [a, b]) => n + Math.min(Math.max(Math.min(day, b) - a + 1, 0), Math.max(0, b - a + 1)), 0) / all : 0; };
    const cells = [], heights = [];
    let r = 0;
    const put = (c, t, s = {}, more = {}) => cells.push({ r, c, t, s, ...more });
    const num = (c, v, fmt, t, s = {}, more = {}) => cells.push({ r, c, v, fmt, t, s: { border: true, ha: 'right', ...s }, ...more });
    const head = { b: true, border: true, ha: 'center', va: 'center', fill: '#D9D9D9' };
    // The banner centred over 40% of the sheet's width, as the abstracts print it.
    const pics = info.banner ? [{ r: r++, c: 0, c2: last, share: 0.4, src: info.banner, banner: true }] : [];
    heights[r] = 20; put(0, info.title || 'BAR CHART/S-CURVE WITH CASH FLOW', { b: true, sz: 13, ha: 'center' }, { c2: last }); r++;
    if (info.name) { put(0, info.name, { b: true, ha: 'center' }, { c2: last }); r++; }
    for (const [a, b, c, d] of info.rows || []) { put(0, `${a}: ${b ?? ''}`, { b: false }, { c2: 1 }); if (c) put(2, `${c}: ${d ?? ''}`, {}, { c2: last }); r++; }
    r++;
    ['ITEM NO.', 'DESCRIPTION', 'Amount', '% WT', 'Duration'].forEach((t, c) => put(c, t, head, { r2: r + 1 }));
    for (let m = 0; m < months; m++) put(FIX + m * 6, `Month ${m + 1}`, head, { c2: FIX + m * 6 + 5 });
    r++;
    for (let m = 0; m < months; m++) for (let k = 0; k < 6; k++) put(FIX + m * 6 + k, String((k + 1) * CELL), { ...head, sz: 7 });
    r++;
    items.forEach((item, i) => {
      const amount = Number(item.amount) || 0, bars = item.bars || [];
      put(0, String(i + 1), { border: true, ha: 'center' });
      put(1, item.name || '', { border: true });
      num(2, amount, '#,##0.00', money(amount));
      num(3, total ? amount / total : 0, '0.00%', `${(total ? amount / total * 100 : 0).toFixed(2)}%`);
      num(4, days(item), '0', String(days(item)));
      for (let k = 0; k < months * 6; k++) {
        const a = k * CELL + 1, b = a + CELL - 1;
        put(FIX + k, '', { border: true, ...(bars.some(([from, to]) => from <= b && to >= a) && { fill: BAR }) });
      }
      r++;
    });
    const tot = { b: true, border: true };
    put(0, '', tot); put(1, 'TOTAL', tot); num(2, total, '#,##0.00', money(total), tot); num(3, total ? 1 : 0, '0.00%', total ? '100.00%' : '0.00%', tot); put(4, '', tot);
    put(FIX, '', { border: true }, { c2: last });
    r++;
    let before = 0;
    const plan = Array.from({ length: months }, (_, m) => {
      const cash = items.reduce((t, it) => t + (Number(it.amount) || 0) * share(it, (m + 1) * MONTH), 0), row = [cash - before, cash];
      before = cash;
      return row;
    });
    for (const [label, k, pct] of [['Monthly accomplishment (%)', 0, true], ['Cumulative accomplishment (%)', 1, true], ['Monthly cash flow (PHP)', 0, false], ['Cumulative cash flow (PHP)', 1, false]]) {
      put(0, label, { b: true, border: true }, { c2: 4 });
      plan.forEach((p, m) => {
        const v = pct ? (total ? p[k] / total : 0) : p[k];
        num(FIX + m * 6, v, pct ? '0.00%' : '#,##0.00', pct ? `${(v * 100).toFixed(2)}%` : money(v), { sz: 8 }, { c2: FIX + m * 6 + 5 });
      });
      r++;
    }
    const signers = info.signers || [];
    if (signers.length) {
      r++;
      // The first signer under ITEM NO./DESCRIPTION; the rest share % WT to the last month, Amount left as a gap.
      const spans = [[0, 1]], rest = signers.length - 1, from = 3, width = last - from + 1;
      for (let i = 0; i < rest; i++) spans.push([from + Math.floor(i * width / rest), from + Math.floor((i + 1) * width / rest) - 1]);
      // Rows as printed: the title, room to sign, the name in bold, the line, the position and office.
      heights[r + 1] = 26; heights[r + 3] = 3; heights[r + 4] = 24;
      signers.slice(0, spans.length).forEach(([title, name, position], i) => {
        const [a, b] = spans[i];
        if (b < a) return;
        cells.push({ r, c: a, c2: b, t: title || '', s: {} });
        if (name) cells.push({ r: r + 2, c: a, c2: b, t: name.toUpperCase(), s: { b: true, va: 'bottom' } });
        // Stops a column short of the next signer's, so each has a line of its own.
        cells.push({ r: r + 3, c: a, c2: i && b > a ? b - 1 : b, t: '', s: { border: 'top' } });
        if (position) cells.push({ r: r + 4, c: a, c2: b, t: position, s: {} });
      });
      r += 5;
    }
    return { name: 'Bar chart', cols: [7, 42, 15, 8, 9, ...Array(months * 6).fill(3)], rows: heights, cells, pics, landscape: true };
  }

  const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** A sheet model as an HTML table, as Excel would show it: the phone's preview and PDF of the bar chart. */
  function modelHtml(model) {
    const first = new Map(), covered = new Set();
    let rows = model.rows?.length || 0;
    for (const c of model.cells) {
      first.set(c.r * 16384 + c.c, c);
      rows = Math.max(rows, (c.r2 ?? c.r) + 1);
      for (let r = c.r; r <= (c.r2 ?? c.r); r++) for (let k = c.c; k <= (c.c2 ?? c.c); k++) if (r !== c.r || k !== c.c) covered.add(r * 16384 + k);
    }
    const px = w => Math.round(w * 7), width = model.cols.reduce((t, w) => t + px(w), 0);
    let h = `<table class='xl' style='border-collapse:collapse;table-layout:fixed;width:${width}px'><colgroup>${model.cols.map(w => `<col style='width:${px(w)}px'>`).join('')}</colgroup>`;
    for (let r = 0; r < rows; r++) {
      const pic = model.pics?.find(p => p.r === r && p.src);
      if (pic) { h += `<tr><td colspan='${model.cols.length}' style='padding:0'><img src='${escHtml(pic.src)}' alt='National Housing Authority' style='display:block;width:100%'></td></tr>`; continue; }
      h += `<tr style='height:${model.rows?.[r] || 15}pt'>`;
      for (let k = 0; k < model.cols.length; k++) {
        const key = r * 16384 + k;
        if (covered.has(key)) continue;
        const c = first.get(key);
        if (!c) { h += '<td></td>'; continue; }
        const s = c.s || {}, span = `${c.c2 > c.c ? ` colspan='${c.c2 - c.c + 1}'` : ''}${c.r2 > c.r ? ` rowspan='${c.r2 - c.r + 1}'` : ''}`;
        const css = [`font-size:${s.sz || 9}pt`, s.b && 'font-weight:bold', s.i && 'font-style:italic', s.u && 'text-decoration:underline', s.fill && `background:${s.fill}`,
          s.border && (s.border === 'top' ? 'border-top:0.6pt solid #000' : 'border:0.6pt solid #000'), `text-align:${s.ha || 'left'}`, `vertical-align:${s.va === 'center' ? 'middle' : s.va || 'top'}`].filter(Boolean).join(';');
        h += `<td${span} style='${css}'>${escHtml(c.t ?? '').replace(/\n/g, '<br>')}</td>`;
      }
      h += '</tr>';
    }
    return `${h}</table>`;
  }

  globalThis.SheetExport = { zip, crc32, base64, xlsxBytes, numeric, layout, xlsx, doc, chartModel, modelHtml };
})();
