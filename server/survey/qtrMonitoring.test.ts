/**
 * آزمون پایش ایمنی و یادگیری (server/survey/qtrMonitoring.ts): اعتبارسنجی، تجمیع صادق (Σصورت/Σمخرج)،
 * آخرین ثبت برنده، ابطال افزایشی، و شکل ورودی kernel.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as M from './qtrMonitoring';

// مسیر داده هنگام فراخوانی خوانده میشود (serverDataDir())، پس تنظیم پس از import کافی است
process.env.ARA_SERVER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-qmon-'));
const ID = 'tehran:m605';
const by = { recordedBy: 'ناظر آزمون' };

test('validation rejects impossible or incomplete records with explicit reasons', () => {
  assert.ok(M.validateMonitoring({ kind: 'si', period: '1403', interventionId: 'IV1', before: 10, retained: 12, ...by }).some((e) => e.includes('بیشتر')));
  assert.ok(M.validateMonitoring({ kind: 'gi', period: '1403', women: 5, men: 0, ...by }).some((e) => e.includes('men')));
  assert.ok(M.validateMonitoring({ kind: 'learning', period: '1403', capital: 'G', S: 50, I: 50, F: 50, A: 50, ...by }).some((e) => e.includes('M')));
  assert.ok(M.validateMonitoring({ kind: 'learning', period: '1403', capital: 'Z', S: 1, I: 1, F: 1, A: 1, M: 101, ...by }).length >= 2);
  assert.ok(M.validateMonitoring({ kind: 'problems', period: '۱۴۰۳', generated: 3, solved: 1, ...by }).some((e) => e.includes('دوره')));
  assert.ok(M.validateMonitoring({ kind: 'iri', period: '1403', internal: 1, total: 2, recordedBy: '' }).some((e) => e.includes('ثبت')));
  assert.deepEqual(M.validateMonitoring({ kind: 'gi', period: '1403-07', women: 12, men: 30, coReads: { hours: '18-21' }, ...by }), []);
  assert.ok(M.validateMonitoring({ kind: 'gi', period: '1403-07', women: 1, men: 3, coReads: { mood: 'x' } as never, ...by }).length === 1);
});

test('empty neighborhood → no kernel inputs (never zero-filled)', () => {
  const s = M.summarizeMonitoring('tehran:empty');
  assert.equal(s.si, null); assert.equal(s.gi, null); assert.equal(s.iri, null);
  assert.deepEqual(s.kernelInputs, {});
});

test('SI aggregates Σretained/Σbefore over the latest record of each intervention', () => {
  const r = M.addMonitoringRecords(ID, [
    { kind: 'si', period: '1402', interventionId: 'IV1', before: 100, retained: 70, ...by },
    { kind: 'si', period: '1403', interventionId: 'IV1', before: 100, retained: 95, ...by },
    { kind: 'si', period: '1403', interventionId: 'IV2', before: 50, retained: 40, ...by },
    { kind: 'si', period: '1403', interventionId: 'IV3', before: 0, retained: 0, ...by },
  ]);
  assert.equal(r.stored, 3);
  assert.equal(r.errors[0].index, 3);
  const s = M.summarizeMonitoring(ID);
  assert.deepEqual(s.kernelInputs.safeguard_inputs?.si, { before: 150, retained: 135 });
  assert.equal(s.si?.interventions.length, 2);
});

test('GI sums all counts of the latest period and forwards co-reads as flags', () => {
  M.addMonitoringRecords(ID, [
    { kind: 'gi', period: '1403-05', site: 'پارک', women: 99, men: 1, ...by },
    { kind: 'gi', period: '1403-07', site: 'پارک', women: 10, men: 30, coReads: { hours: '18-21', perceived_safety: 3 }, ...by },
    { kind: 'gi', period: '1403-07', site: 'بازارچه', women: 20, men: 30, ...by },
  ]);
  const gi = M.summarizeMonitoring(ID).kernelInputs.safeguard_inputs?.gi;
  assert.deepEqual(gi, { women: 30, men: 60, co_reads: { hours: true, perceived_safety: true } });
});

test('learning keeps the latest assessment per capital; problems form an ordered series', () => {
  M.addMonitoringRecords(ID, [
    { kind: 'learning', period: '1402', capital: 'G', S: 10, I: 10, F: 10, A: 10, M: 10, ...by },
    { kind: 'learning', period: '1403', capital: 'G', S: 80, I: 70, F: 35, A: 75, M: 80, ...by },
    { kind: 'problems', period: '1403', generated: 14, solved: 9, ...by },
    { kind: 'problems', period: '1402', generated: 10, solved: 8, ...by },
  ]);
  const k = M.summarizeMonitoring(ID).kernelInputs;
  assert.deepEqual(k.learning?.G, { S: 80, I: 70, F: 35, A: 75, M: 80 });
  assert.deepEqual(k.problem_series, [['1402', 10, 8], ['1403', 14, 9]]);
});

test('void is append-only and removes the record from the kernel input', () => {
  const { ids } = M.addMonitoringRecords('tehran:m1', [{ kind: 'iri', period: '1403', internal: 6, total: 10, ...by }]);
  assert.deepEqual(M.summarizeMonitoring('tehran:m1').kernelInputs.safeguard_inputs?.iri, { internal: 6, total: 10 });
  assert.equal(M.voidMonitoringEntry('tehran:m1', ids[0], ''), false, 'ابطال بدون نام ثبتکننده ممنوع');
  assert.equal(M.voidMonitoringEntry('tehran:m1', 'QM-nope', 'x'), false);
  assert.equal(M.voidMonitoringEntry('tehran:m1', ids[0], 'ناظر'), true);
  assert.equal(M.summarizeMonitoring('tehran:m1').iri, null);
  const raw = fs.readFileSync(path.join(process.env.ARA_SERVER_DATA_DIR!, 'qtr-monitoring', 'tehran_m1.jsonl'), 'utf8').trim().split('\n');
  assert.equal(raw.length, 2, 'ثبت اصلی حذف نمیشود');
});
