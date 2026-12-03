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
