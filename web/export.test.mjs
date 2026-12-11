// The downloads' writer (shared/export.js): what needs no page. The layout and Word parts read a drawn page, so the
// browser checks them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unzip, sheetCells, readChartWorkbook } from './chart-excel.js';
import './shared/export.js';

const X = globalThis.SheetExport;

test('crc32 matches the zip standard', () => {
  assert.equal(X.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('an xlsx reads back: text, numbers and merged cells', async () => {
  const bytes = X.xlsxBytes({
    name: 'Weekly: 1/2', cols: [10, 20], rows: [18],
    cells: [
      { r: 0, c: 0, c2: 1, t: 'TITLE & <more>', s: { b: true, fill: '#D9D9D9', border: true } },
      { r: 1, c: 0, t: 'Php 1,234.50', v: 1234.5, fmt: '"Php "#,##0.00', s: {} },
      { r: 1, c: 1, t: 'line 1\nline 2', s: { border: true } },
    ],
  });
  const files = await unzip(bytes);
  assert.ok(files['xl/workbook.xml'].includes('name="Weekly  1 2"'));
  const { cells, merges } = sheetCells(files['xl/worksheets/sheet1.xml'], []);
  const at = (r, c) => cells.get(r * 100000 + c)?.text;
  assert.equal(at(1, 1), 'TITLE & <more>');
  assert.equal(at(2, 1), '1234.5');
  assert.equal(at(2, 2), 'line 1\nline 2');
  assert.deepEqual(merges, [[1, 1, 1, 2]]);
  assert.ok(files['xl/styles.xml'].includes('formatCode="&quot;Php &quot;#,##0.00"'));
});

test('figures read as numbers with their format', () => {
  assert.deepEqual(X.numeric('Php 1,234.50'), { v: 1234.5, fmt: '"Php "#,##0.00' });
  assert.deepEqual(X.numeric('Php -20.00'), { v: -20, fmt: '"Php "#,##0.00' });
  assert.deepEqual(X.numeric('12.50%'), { v: 0.125, fmt: '0.00%' });
  assert.deepEqual(X.numeric('+1.50%'), { v: 0.015, fmt: '+0.00%;-0.00%;0.00%' });
  assert.deepEqual(X.numeric('370'), { v: 370, fmt: null });
  assert.deepEqual(X.numeric('1,370.5'), { v: 1370.5, fmt: '#,##0.0' });
  for (const text of ['15 c.d.', '', 'Php', '1.2.3', 'October 1, 2026']) assert.equal(X.numeric(text), null, text);
});

test('the bar chart download imports back as the same chart', async () => {
  const version = { label: 'Original', effective: '2026-01-05', items: [
    { name: 'Site works', amount: 100000, bars: [[1, 30]] },
    { name: 'Concrete works', amount: 300000, bars: [[11, 40], [56, 65]] },
  ] };
  const model = X.chartModel(version, {
    name: 'Original', durationDays: 120, rows: [['PROJECT TITLE', 'Sample', 'CONTRACT COST', 'Php 400,000.00']],
    signers: [['Prepared by:', 'A. Cruz', 'Engineer'], ['Checked by:', '', ''], ['Approved by:', '', '']],
  });
  const [sheet] = await readChartWorkbook(X.xlsxBytes(model));
  assert.deepEqual(sheet.items.map(i => [i.name, i.amount, i.bars]), [
    ['Site works', 100000, [[1, 30]]],
    ['Concrete works', 300000, [[11, 40], [56, 65]]],
  ]);
  assert.deepEqual(sheet.durations, { 'Site works': 30, 'Concrete works': 40 });
  // Four months: to the contract's 120 days. The cash flow: month 1 is all of site works and 20 of concrete's 40 days.
  const html = X.modelHtml(model);
  assert.ok(html.includes('>Month 4<') && !html.includes('>Month 5<'));
  assert.ok(html.includes('>250,000.00<'));
  assert.ok(html.includes('A. CRUZ'));
});

test('the banner goes in the workbook as a picture over its row', async () => {
  const png = `data:image/png;base64,${Buffer.from('not really a png').toString('base64')}`;
  const bytes = await X.xlsx({ name: 'Billing Abstract', cols: [10, 20], rows: [40], cells: [{ r: 1, c: 0, t: 'SUMMARY', s: {} }], pics: [{ r: 0, c: 0, w: 200, h: 33, src: png }] });
  const files = await unzip(bytes);
  assert.ok(files['xl/worksheets/sheet1.xml'].includes('<drawing r:id="rId1"/>'));
  assert.ok(files['xl/worksheets/_rels/sheet1.xml.rels'].includes('../drawings/drawing1.xml'));
  assert.ok(files['xl/drawings/drawing1.xml'].includes('<a:ext cx="1905000" cy="314325"/>'));
  // Pinned to the cells it covers: 200 px is column A (70 px) and 130 px into B; 33 px is all in row 1 (40 pt, 53 px).
  assert.ok(files['xl/drawings/drawing1.xml'].includes('<xdr:to><xdr:col>1</xdr:col><xdr:colOff>1238250</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>314325</xdr:rowOff></xdr:to>'));
  assert.ok(files['xl/drawings/_rels/drawing1.xml.rels'].includes('../media/image1.png'));
  assert.ok(Buffer.from(bytes).includes('xl/media/image1.pngnot really a png'));
  assert.ok(files['[Content_Types].xml'].includes('/xl/drawings/drawing1.xml'));
  // A picture that will not load leaves the sheet without it.
  const none = await unzip(await X.xlsx({ cols: [10], cells: [], pics: [{ r: 0, c: 0, w: 10, h: 10, src: 'data:text/plain,x' }] }));
  assert.ok(!('xl/drawings/drawing1.xml' in none));
});

test('the NHA banner is the page header on every printed page, and the table head repeats', async () => {
  const png = `data:image/png;base64,${Buffer.from('not really a png').toString('base64')}`;
  const bytes = await X.xlsx({ name: "Billing Abstract", cols: [10, 20], rows: [62, 20, 12, 12, 12],
    cells: [{ r: 1, c: 0, c2: 1, t: 'SUMMARY', s: {} }, { r: 3, c: 0, r2: 4, t: 'ITEM NO.', s: {} }], titles: [3, 4], pics: [{ r: 0, c: 0, w: 380, h: 62, src: png, banner: true }] });
  const files = await unzip(bytes), sheet = files['xl/worksheets/sheet1.xml'];
  // Its row goes: the title is the first row, the rest move up with it.
  assert.ok(sheet.includes('<row r="1" ht="20.00" customHeight="1"><c r="A1"') && sheet.includes('<mergeCell ref="A3:A4"/>'));
  assert.ok(sheet.includes('<oddHeader>&amp;C&amp;G</oddHeader>') && sheet.includes('<legacyDrawingHF r:id="rId2"/>') && !sheet.includes('<drawing '));
  assert.ok(sheet.includes('top="1.00" bottom="0.25" header="0.25"')); // room for the banner over the first row
  const vml = Buffer.from(bytes).toString('latin1'); // unzip reads .xml and .rels alone; the zip is stored, so the shape is in it as written
  assert.ok(vml.includes('<v:shape id="CH"') && vml.includes('width:285.0pt;height:46.5pt'));
  assert.ok(files['xl/drawings/_rels/vmlDrawing1.vml.rels'].includes('../media/header.png'));
  assert.ok(files['xl/worksheets/_rels/sheet1.xml.rels'].includes('vmlDrawing') && !('xl/drawings/drawing1.xml' in files));
  assert.ok(files['xl/workbook.xml'].includes(`<definedName name="_xlnm.Print_Titles" localSheetId="0">'Billing Abstract'!$3:$4</definedName>`));
});

test('the bar chart signers: the title, room to sign, the name in bold over a line of its own, the position', () => {
  const model = X.chartModel({ items: [{ name: 'Site works', amount: 1000, bars: [[1, 60]] }] }, {
    banner: 'blue-book-header.png',
    signers: [['Prepared by:', 'a. cruz', 'Contractor'], ['Checked by:', 'B. Reyes', 'Engineer\nNHA Bulacan'], ['Approved by:', '', '']],
  });
  assert.deepEqual(model.pics, [{ r: 0, c: 0, c2: model.cols.length - 1, share: 0.4, src: 'blue-book-header.png', banner: true }]);
  const name = model.cells.find(c => c.t === 'A. CRUZ'), title = model.cells.find(c => c.t === 'Prepared by:');
  assert.ok(name.s.b);
  assert.equal(name.r, title.r + 2);
  assert.ok(model.rows[title.r + 1] >= 20, 'room to sign');
  const lines = model.cells.filter(c => c.s.border === 'top').sort((a, b) => a.c - b.c);
  assert.equal(lines.length, 3);
  lines.slice(1).forEach((l, i) => assert.ok(l.c > lines[i].c2 + 1, 'each signer has a line of its own, a column apart'));
  assert.ok(model.cells.some(c => c.t === 'Engineer\nNHA Bulacan' && c.r === title.r + 4));
  const html = X.modelHtml(model);
  assert.ok(html.includes("<img src='blue-book-header.png'"));
  assert.ok(html.includes('border-top:0.6pt solid #000'));
});
