import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeTodoPatch, dateTooltip } from '../src/todos.js';

test('확인 필요 고르기: datePick 은 on, by, none 만 넘긴다', () => {
  assert.deepEqual(sanitizeTodoPatch({ datePick: 'by' }), { datePick: 'by' });
  assert.equal(sanitizeTodoPatch({ datePick: 'soon' }), null);
});

test('날짜 툴팁: 그때까지 끝낼 일과 메일 근거를 보여 준다', () => {
  const t = { scheduledDate: '2026-12-15', schedule: { mode: 'range', start: '2026-12-15', end: '2026-12-18' }, dateHint: { kind: 'by', role: 'owner', sure: true, deadline: true, evidence: '회신 기한: 12/18' } };
  const lines = dateTooltip(t, '2026-12-15').split('\n');
  assert.ok(lines.includes('마감일까지 끝낼 일이에요.'), lines.join(' | '));
  assert.ok(lines.includes('메일 근거: 회신 기한: 12/18'), lines.join(' | '));
  assert.ok(!dateTooltip({ scheduledDate: '2026-12-15' }, '2026-12-15').includes('메일 근거'));
});

test('마감 알림 설정: 세 개를 켜고 끌 수 있고 기본은 켬', async () => {
  const { cleanReminder } = await import('../src/settings.js');
  const d = cleanReminder({});
  assert.deepEqual([d.deadline3, d.deadline1, d.deadline0], [true, true, true]);
  assert.equal(cleanReminder({ deadline1: false }).deadline1, false);
  assert.equal(cleanReminder({ deadline0: 'no' }), null);
});
