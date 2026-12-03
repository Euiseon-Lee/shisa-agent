// 통계에서 「센 날」: 회사에서 쓰는 기준 — 일하는 날(근무 요일·공휴일·쉬는 날은 데몬이 판정, day.workday)은 기록이 없어도 세고,
// 주말·공휴일·쉬는 날은 기록(집중·완료)이 있을 때만 센다. 오늘 뒤의 날은 세지 않는다.
// day: GET /focus/stats 의 activity.days 한 줄 { date, amSeconds, pmSeconds, completed[], workday?, offLabel? }
export const focusOf = (d) => (d?.amSeconds || 0) + (d?.pmSeconds || 0);
export const hasRecord = (d) => focusOf(d) > 0 || (d?.completed?.length || 0) > 0;
// workday 가 없으면(예전 데몬) 일하는 날로 본다 — 예전처럼 모든 날을 센다
export const isOffDay = (d) => d?.workday === false;
export const countedDay = (d, today) => !!d && d.date <= today && (!isOffDay(d) || hasRecord(d));

// counted = 지금까지 센 날(평균의 분모) · planned = 그 기간 전체의 근무일(앞으로 올 날 포함) · ongoing = 오늘이 든 기간(아직 안 끝남)
export function statsSummary(days, today) {
  const list = Array.isArray(days) ? days : [];
  const focus = list.reduce((n, d) => n + focusOf(d), 0);
  const completed = list.reduce((n, d) => n + (d.completed?.length || 0), 0);
  const counted = list.filter((d) => countedDay(d, today)).length;
  const planned = list.filter((d) => d.date > today ? !isOffDay(d) : countedDay(d, today)).length;
  const ongoing = list.some((d) => d.date >= today) && list.some((d) => d.date <= today);
  return { focus, completed, focusDays: list.filter((d) => focusOf(d) > 0).length, counted, planned, ongoing, avg: Math.floor(focus / Math.max(1, counted)) };
}
// 평균 기준 한 줄: 끝난 기간은 「근무일 N일 기준」, 아직 안 끝난 기간은 「현재까지 N일 기준(이번 기간 근무일 M일)」
export function statsBasisText(s) {
  const tail = '주말, 공휴일, 쉬는 날은 기록이 있을 때만 포함됩니다.';
  return s.ongoing
    ? `평균은 현재까지 근무일 ${s.counted}일 기준이에요(이번 기간 근무일 ${s.planned}일). ${tail}`
    : `평균은 근무일 ${s.counted}일 기준이에요. ${tail}`;
}
