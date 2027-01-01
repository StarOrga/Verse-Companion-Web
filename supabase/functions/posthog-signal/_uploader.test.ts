import { test } from 'node:test';
import assert from 'node:assert/strict';
import { affectedOf, causeOf, causesOf, parseTranscript, uploaderItem, type JobReport, type StepRun } from './_uploader.ts';

// The run of 2027-01-01 (uploader 0.92.0): four parts, one cause, and a tail the line cap cut at four different places.
const timeout = (part: string, mesh: string, tail: string) =>
  `part Data/Objects/Characters/Human/${part}: TimeoutExpired: Command '['C:\\\\Users\\\\<user>\\\\AppData\\\\Roaming\\\\tools\\\\cgf-converter-2.0.0-sc.1.exe', 'Data/Objects/Characters/Human/${mesh}', '-glb', '-objectdir', 'C:\\\\Program Files\\\\Roberts Space Industries\\\\${tail}`;
const LOG = [
  `+55:57 [warn] ${timeout('backpack/rsi/rsi_utility_heavy_backpack_02.cga', 'backpack/rsi/rsi_utility_heavy_backpack_02.cga', 'StarCitizen\\\\LIVE\\\\.')}`,
  `+193:53 [warn] ${timeout('male_v7/armor/srvl/m_srvl_helmet_01_06.cdf', 'male_v7/armor/srvl/m_srvl_helmet_01_hair_prop.skin', 'StarCitizen\\\\LIV')}`,
  `+230:24 [warn] ${timeout('male_v7/armor/srvl/m_srvl_undersuit_helmet_01.cdf', 'male_v7/armor/srvl/m_srvl_undersuit_helmet_01_prop.skin', 'StarCitizen')}`,
  `+255:08 [warn] ${timeout('male_v7/armor/syfb/syfb_flightsuit_helmet_01_01_01.cdf', 'male_v7/armor/syfb/m_syfb_flightsuit_helmet_01_prop.skin', 'StarCitize')}`,
].join('\n');
const report = (over: Partial<JobReport> = {}): JobReport => ({ at: '2027-01-01T17:20:13.494Z', install: 'pc', version: '0.92.0', kind: 'skin', ...parseTranscript(LOG), ...over });
const step = (over: Partial<StepRun> = {}): StepRun => ({ at: '2027-01-01T17:20:13.496Z', install: 'pc', phase: 'skin_build', outcome: 'ok', channel: 'LIVE', patch: '5.0.0', ...over });

test('four timeouts are one cause that names the four parts', () => {
  const [c, ...rest] = causesOf([report()], [step()]);
  assert.equal(rest.length, 0);
  assert.equal(c.ref, 'uploader:skin:part-path-timeoutexpired');
  assert.equal(c.count, 4);
  assert.deepEqual(c.affected, ['rsi_utility_heavy_backpack_02', 'm_srvl_helmet_01_06', 'm_srvl_undersuit_helmet_01', 'syfb_flightsuit_helmet_01_01_01']);
  const item = uploaderItem(c);
  assert.equal(item.title, 'Data Uploader, 3D-Modelle: Zeitlimit überschritten, nicht gebaut');
  const text = [item.title, item.problem, ...item.numbers, item.line].join('\n');
  assert.match(text, /Betroffene Inhalte \(4\): rsi_utility_heavy_backpack_02, /);
  assert.match(text, /Uploader 0\.92\.0, LIVE 5\.0\.0/);
  assert.ok(!/Users|Program Files/.test(text), 'no path of the PC');
});

test('the wording is the same from the log, from a newer uploader and from a finding without names', () => {
  const same = causeOf(parseTranscript(LOG).lines[0].message);
  assert.equal(same, 'part <path>: TimeoutExpired');
  assert.equal(causeOf('part Data/a/b_01.cdf: ConverterTimeout: timed out after 612 s (3 s of CPU)'), same);
  assert.equal(causeOf("part <path>: TimeoutExpired: Command '['<path>', '<path>', '-glb', '-objectdir', '<path> Files\\\\Roberts"), same);
});

test('a timeout the next run got over is no item, any other cause stays', () => {
  const later = step({ at: '2027-01-02T02:40:00Z' });
  assert.equal(causesOf([report()], [later, step()]).length, 0);
  assert.equal(causesOf([report()], [step({ at: '2027-01-02T02:40:00Z', channel: 'PTU' }), step()]).length, 1, 'another channel proves nothing');
  assert.equal(causesOf([report()], [step({ at: '2027-01-02T02:40:00Z', outcome: 'cancelled' }), step()]).length, 1);
  assert.equal(causesOf([report()], [step({ at: '2027-01-02T02:40:00Z', install: 'other' }), step()]).length, 1);
  const broken = parseTranscript('+00:10 [warn] part Data/a/b_01.cgf: RuntimeError: cgf-converter produced no glb (rc=1)');
  assert.equal(causesOf([report(broken)], [later, step()]).length, 1, 'a part the converter refuses is remembered, later runs are silent about it');
});

test('the packages a run lost belong to its parts, they are no cause of their own', () => {
  const log = `${LOG}\n+258:00 [warn] packages not built: srvl_helmet_01_06_01, srvl_helmet_01_07_01, +3 more`;
  const causes = causesOf([report(parseTranscript(log))], [step()]);
  assert.equal(causes.length, 1);
  assert.deepEqual(causes[0].packages, ['srvl_helmet_01_06_01', 'srvl_helmet_01_07_01']);
  assert.ok(uploaderItem(causes[0]).numbers.some((n) => n.startsWith('Nicht neu gebaute Pakete (mindestens 2): srvl_helmet_01_06_01')));
});

test('a list of ships is one cause from patch to patch and names the ships', () => {
  const a = 'hardpoints: 322 ship(s) with ports resolved only to the hull origin (no position emitted): AEGS_Reclaimer (35), AEGS_Idris_M (25), ANVL_Carrack (9)';
  assert.equal(causeOf(a), causeOf(a.replace('322', '7').replace(', ANVL_Carrack (9)', '')));
  assert.deepEqual(affectedOf(a), ['AEGS_Reclaimer', 'AEGS_Idris_M', 'ANVL_Carrack']);
  const cut = `${a}, ${'AEGS_Javelin (1), '.repeat(20)}`.slice(0, 394) + 'AEG_Ja';
  assert.equal(cut.length, 400);
  assert.ok(!affectedOf(cut).includes('AEG_Ja'), 'half a name is left out');
});

test('the newest run speaks for a cause, errors come first', () => {
  const old = report({ at: '2026-12-31T10:00:00Z', version: '0.91.0', lines: [{ level: 'warn', message: 'armor: bad record in X_01', count: 9 }] });
  const now = report({ lines: [{ level: 'warn', message: 'armor: bad record in Y_02', count: 1 }, { level: 'error', message: 'DataCore unreadable', count: 1 }] });
  const causes = causesOf([old, now], []);
  assert.deepEqual(causes.map((c) => [c.cause, c.version, c.affected]), [['DataCore unreadable', '0.92.0', []], ['armor: bad record in <name>', '0.92.0', ['Y_02']]]);
});

test('transcript: omitted lines and continuation lines', () => {
  const t = parseTranscript('+00:05 [warn] a\n  b\n… 12 line(s) omitted …\n+02:05 [err] c\n');
  assert.deepEqual(t, { partial: true, lines: [{ level: 'warn', message: 'a b', count: 1 }, { level: 'error', message: 'c', count: 1 }] });
  assert.deepEqual(parseTranscript(''), { lines: [], partial: false });
});
