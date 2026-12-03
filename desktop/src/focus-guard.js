// 집중 자동 멈춤(순수 로직): 집중을 켜 둔 채 자리를 떠나면 그 시간이 계속 쌓이던 것을 막는다.
// - 화면 잠금·절전: 그 순간 멈춘다. 자동 잠금(입력 없이 몇 분 뒤)이면 마지막 입력 시각으로 거슬러 멈춘다.
// - 입력 없음: 키보드·마우스 입력이 IDLE_PAUSE_SEC 넘게 없으면 마지막 입력 시각으로 거슬러 멈춘다(자리 비운 시간은 기록에서 빠진다).
// 멈추기만 한다. 다시 시작은 사용자가 말풍선의 「다시 시작」으로. 데몬이 구간 시작보다 이른 시각은 시작으로 맞춘다.
export const IDLE_PAUSE_SEC = 15 * 60;
export const IDLE_POLL_MS = 60e3;

const running = (focus) => {
  const a = focus?.active;
  return !!a && !a.paused && Number.isFinite(a.since);
};
const lastInput = (idleSec, now) => now - (Number.isFinite(idleSec) && idleSec > 0 ? idleSec * 1000 : 0);

// 잠금·절전 → 멈출 시각(ms, 마지막 입력 시각). 집중 상태와 무관하게 늘 보낸다(데몬은 집중 중이 아니면 아무것도 안 한다 —
// 데스크톱이 가진 상태가 낡았어도 놓치지 않게)
export function lockPauseAt(idleSec, now = Date.now()) {
  return lastInput(idleSec, now);
}

// 자동 다시 시작(돌아옴): 데몬이 「저절로 멈춤」으로 표시한 집중(autoPaused)만, 최근 RETURN_SEC 안에 입력이 있었으면
// → 돌아온 시각(마지막 입력 시각, ms), 아니면 null. 화면이 잠긴 동안은 데스크톱이 부르지 않는다.
// 비운 시간·근무 시간 검사는 데몬이 한다(focus.ts resume auto)
export const RETURN_SEC = IDLE_POLL_MS / 1000 + 5;
export function returnAt(focus, idleSec, now = Date.now()) {
  const a = focus?.active;
  if (!a || !a.paused || !a.autoPaused || !Number.isFinite(idleSec) || idleSec > RETURN_SEC) return null;
  return lastInput(idleSec, now);
}

// 입력 없는 초(powerMonitor.getSystemIdleTime) → 멈출 시각(ms, 마지막 입력 시각), 아직이면 null
export function idlePauseAt(focus, idleSec, now = Date.now(), limitSec = IDLE_PAUSE_SEC) {
  if (!running(focus) || !Number.isFinite(idleSec) || idleSec < limitSec) return null;
  return Math.max(focus.active.since, lastInput(idleSec, now));
}
