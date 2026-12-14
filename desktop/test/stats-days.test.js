// 통계의 센 날: 일하는 날은 기록이 없어도, 쉬는 날(주말·공휴일·연차)은 기록이 있을 때만. 오늘 뒤는 안 센다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statsSummary, statsBasisText, countedDay } from '../src/stats-days.js';

const day = (date, focus = 0, extra = {}) => ({ date, amSeconds: focus, pmSeconds: 0, completed: [], doing: [], ...extra });

test('주말·쉬는 날은 기록이 있을 때만 평균에 센다', () => {
  const days = [
    day('2026-12-01', 3600, { workday: true }),
    day('2026-12-02', 0, { workday: true }), // 일하는 날, 기록 없음 → 센다
    day('2026-12-03', 0, { workday: false, offLabel: '연차' }), // 연차, 기록 없음 → 안 센다
    day('2026-12-05', 1800, { workday: false }), // 토요일에 일함 → 센다
    day('2026-12-06', 0, { workday: false }), // 일요일 → 안 센다
    day('2026-12-07', 0, { workday: true }), // 오늘 뒤 → 안 센다
  ];
  const s = statsSummary(days, '2026-12-06');
  assert.equal(s.counted, 3);
  assert.equal(s.focus, 5400);
  assert.equal(s.avg, 1800);
  assert.equal(s.focusDays, 2);
});

test('기준 문구: 끝난 기간은 근무일 수, 진행 중인 기간은 「현재까지」와 그 기간 전체 근무일', () => {
  const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => day(d, 0, { workday: true }))
    .concat([day('2026-12-05', 0, { workday: false }), day('2026-12-06', 0, { workday: false })]);
  const now = statsSummary(week, '2026-12-02');
  assert.equal(now.counted, 3);
  assert.equal(now.planned, 5);
  assert.equal(statsBasisText(now), '평균은 현재까지 근무일 3일 기준이에요(이번 기간 근무일 5일). 주말, 공휴일, 쉬는 날은 기록이 있을 때만 포함됩니다.');
  const done = statsSummary(week, '2026-12-10');
  assert.equal(statsBasisText(done), '평균은 근무일 5일 기준이에요. 주말, 공휴일, 쉬는 날은 기록이 있을 때만 포함됩니다.');
});

test('완료한 할 일만 있어도 기록으로 본다 · workday 가 없으면(예전 데몬) 일하는 날', () => {
  assert.equal(countedDay(day('2026-12-06', 0, { workday: false, completed: [{ id: 'a' }] }), '2026-12-06'), true);
  assert.equal(countedDay(day('2026-12-06'), '2026-12-06'), true);
});

// 0.5.5 회귀: 설정 창 메인 프로세스 필터(sanitizeSettingsPatch)가 쉬는 날(offDays)을 막아 저장이 아무 반응 없이 실패하던 것
import { sanitizeSettingsPatch } from '../src/settings.js';
test('설정 저장 필터: 쉬는 날(offDays)을 통과시키고 다듬는다', () => {
  assert.deepEqual(sanitizeSettingsPatch({ offDays: [{ date: '2026-12-24', label: '연차' }, '2026-12-31'] }), { offDays: [{ date: '2026-12-24', label: '연차' }, { date: '2026-12-31' }] });
  assert.deepEqual(sanitizeSettingsPatch({ offDays: [] }), { offDays: [] }, '모두 빼기');
  assert.equal(sanitizeSettingsPatch({ offDays: '2026-12-24' }), null, '배열이 아니면 막는다');
});

// 쉬는 날 목록 보기: 이어진 날 묶기 · 근무 요일만 세기 · 올해 요약 · 지난 해 연도별
import { offDayGroups, offDaysView, offWorkDayCount, offDaysRemoveMany } from '../src/settings.js';
const offs = [
  { date: '2025-08-04', label: '여름휴가' }, { date: '2025-08-05', label: '여름휴가' }, { date: '2025-08-06', label: '여름휴가' },
  { date: '2026-03-02', label: '연차' },
  { date: '2026-12-21', label: '연말' }, { date: '2026-12-22', label: '연말' }, // 월·화
  { date: '2026-12-24', label: '연차' },
  { date: '2026-12-26', label: '휴가' }, { date: '2026-12-27', label: '휴가' }, { date: '2026-12-28', label: '휴가' }, // 토·일·월
];
test('쉬는 날 요약: 주말만 있는 구간도 합계가 일치하고 근무 요일이 없으면 0일', () => {
  const dates = ['2026-12-26', '2026-12-27', '2026-12-28'];
  assert.equal(offWorkDayCount(dates.slice(0, 2)), 0);
  assert.equal(offWorkDayCount(dates, []), 0);
  assert.deepEqual(offDaysView(dates, '2026-12-28').year, { y: 2026, total: 1, past: 0, left: 1 });
  assert.deepEqual(offDaysView(dates, '2026-12-27', [0, 6]).year, { y: 2026, total: 2, past: 1, left: 1 });
});
test('쉬는 날 요약: 연도를 넘는 휴가는 연도별로 나누고 삭제도 해당 연도만', () => {
  const list = [{date:'2025-12-31',label:'휴가'}, {date:'2026-01-01',label:'휴가'}];
  const v = offDaysView(list, '2027-01-04');
  assert.deepEqual(v.olderYears.map(yr => [yr.y, yr.days, yr.groups[0].dates]), [
    [2026, 1, ['2026-01-01']], [2025, 1, ['2025-12-31']],
  ]);
  assert.deepEqual(offDaysRemoveMany(list, v.olderYears[0].groups[0].dates), [list[0]]);
  const during = offDaysView(list, '2026-01-01');
  assert.deepEqual(during.upcoming[0].dates, ['2026-01-01']);
  assert.equal(during.olderYears[0].y, 2025);
});
test('쉬는 날 묶기: 하루 차이이고 이름표가 같으면 한 묶음', () => {
  const g = offDayGroups(offs);
  assert.deepEqual(g.map((x) => [x.from, x.to, x.label, x.dates.length]), [
    ['2025-08-04', '2025-08-06', '여름휴가', 3], ['2026-03-02', '2026-03-02', '연차', 1], ['2026-12-21', '2026-12-22', '연말', 2],
    ['2026-12-24', '2026-12-24', '연차', 1], ['2026-12-26', '2026-12-28', '휴가', 3],
  ]);
  assert.equal(offWorkDayCount(['2026-12-26', '2026-12-27', '2026-12-28']), 1, '주말을 끼운 기간은 근무 요일만');
  assert.deepEqual(offDaysRemoveMany(offs, ['2026-12-26', '2026-12-27', '2026-12-28']).map((o) => o.date).includes('2026-12-27'), false);
});
test('쉬는 날 화면: 올해 요약, 앞으로 묶음, 올해 지난 묶음, 그 전 해는 연도별', () => {
  const v = offDaysView(offs, '2026-12-22');
  assert.deepEqual(v.year, { y: 2026, total: 5, past: 2, left: 3 }); // 3/2, 12/21 지남 · 12/22, 12/24, 12/28 남음(주말 둘은 안 셈)
  assert.deepEqual(v.upcoming.map((g) => g.from), ['2026-12-21', '2026-12-24', '2026-12-26'], '오늘이 걸친 묶음은 앞으로 쪽');
  assert.deepEqual(v.pastThisYear.map((g) => g.from), ['2026-03-02']);
  assert.deepEqual(v.olderYears.map((y) => [y.y, y.days, y.groups.length]), [[2025, 3, 1]]);
});

// 같은 날을 다시 설정할 때: 이름을 비우면 그대로, 다른 이름이면 바꾸고 알리고, 바뀌는 게 없으면 저장 안 함
import { offDaysAdd, offAddedText, josaRo } from '../src/settings.js';
test('쉬는 날 다시 설정: 덮어쓰기 규칙', () => {
  const have = [{ date: '2026-12-24', label: '연차' }, { date: '2026-12-25' }];
  const same = offDaysAdd(have, '2026-12-24', '', '연차');
  assert.equal(same.exists, true, '같은 날 같은 이름 → 저장 안 함');
  assert.equal(same.error, '이미 설정한 날이에요.');
  const blank = offDaysAdd(have, '2026-12-24', '2026-12-26', '');
  assert.deepEqual(blank.offDays, [{ date: '2026-12-24', label: '연차' }, { date: '2026-12-25' }, { date: '2026-12-26' }], '이름을 비우면 원래 이름 그대로, 새 날만 더한다');
  assert.deepEqual([blank.added, blank.renamed], [1, 0]);
  const rename = offDaysAdd(have, '2026-12-23', '2026-12-25', '휴가');
  assert.deepEqual(rename.offDays.map((o) => o.label), ['휴가', '휴가', '휴가']);
  assert.deepEqual([rename.added, rename.renamed], [1, 2]);
  assert.equal(offAddedText(rename, '휴가'), '쉬는 날을 설정했어요. 이미 있던 2일은 이름을 「휴가」로 바꿨어요.');
  assert.equal(offAddedText({ added: 0, renamed: 1 }, '출장'), '이미 있던 1일은 이름을 「출장」으로 바꿨어요.');
  assert.equal(offAddedText({ added: 2, renamed: 0 }, ''), '쉬는 날을 설정했어요.');
  assert.deepEqual([josaRo('연차'), josaRo('연말'), josaRo('출장'), josaRo('PTO')], ['로', '로', '으로', '(으)로']);
});
