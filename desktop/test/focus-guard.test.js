// 집중 자동 멈춤: 잠금·절전은 마지막 입력 시각(직접 잠그면 지금), 입력 없음은 기준을 넘으면 마지막 입력 시각으로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockPauseAt, idlePauseAt, returnAt, IDLE_PAUSE_SEC, RETURN_SEC } from '../src/focus-guard.js';

const NOW = 1_800_000_000_000;
const run = (since = NOW - 3600e3) => ({ active: { id: 'fs-1', paused: false, since } });

test('잠금·절전: 직접 잠그면 지금, 자동 잠금이면 입력이 없던 만큼 거슬러', () => {
  assert.equal(lockPauseAt(0, NOW), NOW);
  assert.equal(lockPauseAt(600, NOW), NOW - 600e3, '10분 입력 없이 자동 잠금 → 10분 전');
  assert.equal(lockPauseAt(NaN, NOW), NOW);
});

test('돌아옴: 저절로 멈춘 집중만, 최근 입력이 있으면 그 입력 시각부터', () => {
  const auto = { active: { id: 'fs-1', paused: true, since: null, autoPaused: 'idle' } };
  const manual = { active: { id: 'fs-1', paused: true, since: null, autoPaused: null } };
  assert.equal(returnAt(auto, 3, NOW), NOW - 3000);
  assert.equal(returnAt(auto, RETURN_SEC + 1, NOW), null, '아직 입력 없음');
  assert.equal(returnAt(manual, 3, NOW), null, '직접 멈춘 것은 그대로');
  assert.equal(returnAt(run(), 3, NOW), null, '돌고 있으면 아무것도 안 함');
});

test('입력 없음: 기준 넘으면 마지막 입력 시각으로 거슬러 멈춘다', () => {
  assert.equal(idlePauseAt(run(), IDLE_PAUSE_SEC - 1, NOW), null);
  assert.equal(idlePauseAt(run(), IDLE_PAUSE_SEC, NOW), NOW - IDLE_PAUSE_SEC * 1000);
  assert.equal(idlePauseAt(run(), 16 * 3600, NOW), NOW - 3600e3, '구간 시작보다 앞으로는 안 간다');
  assert.equal(idlePauseAt({ active: { id: 'fs-1', paused: true, since: null } }, 99999, NOW), null);
  assert.equal(idlePauseAt(null, 99999, NOW), null);
  assert.equal(idlePauseAt(run(), NaN, NOW), null);
});

test('입력 없이 잠금을 풀고 다시 시작해도(얼굴 인식 등) 바로 또 멈추지 않는다', () => {
  // 점심 동안 40분 입력이 없었고, 10초 전 잠금 해제로 다시 시작 → 윈도우의 입력 없는 시간은 아직 40분
  assert.equal(idlePauseAt(run(NOW - 10e3), 40 * 60, NOW), null);
  // 다시 시작한 뒤에도 15분 동안 아무 입력이 없으면 그때는 멈춘다(다시 시작한 시각으로)
  assert.equal(idlePauseAt(run(NOW - IDLE_PAUSE_SEC * 1000), 55 * 60, NOW), NOW - IDLE_PAUSE_SEC * 1000);
});
