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
