// 메일에서 뽑은 할 일의 날짜·종류·역할(두뇌의 when) → 저장할 날짜와 우선순위, 판별 기록(date_hint).
// 설계: docs/design/mail-todo-dates.md. 새로 생기는 할 일에만 쓴다(core.ts addTodos). 사용자가 고친 할 일은 건드리지 않는다.
//  - 확실(sure)하고 오늘 이후 날짜면: on → 그날 하루, by → 기간(등록한 날 ~ 마감일, 마감일이 오늘이면 하루).
//  - 참석만(attendee)은 우선순위 3(참고). 날짜는 같은 규칙으로 넣고, 확인 필요로 만들지 않는다.
//  - 내 일(owner)인데 날짜를 모르거나 애매하거나 지난 날짜면 날짜를 넣지 않고 needsPick(확인 필요).
import { validDay, type TodoSchedule } from "./todo-schedule.ts";

export type TodoWhenInput = { kind?: unknown; date?: unknown; role?: unknown; sure?: unknown; evidence?: unknown };
// 할 일에 남기는 판별 기록. needsPick 은 사용자가 고르면 지운다(2단계 화면)
export type DateHint = {
  kind: "on" | "by" | "none";
  role: "owner" | "attendee";
  sure: boolean;
  date?: string;
  evidence?: string;
  deadline?: boolean;   // 그때까지 끝낼 일로 저장했다(마감 알림 대상, 3단계)
  needsPick?: boolean;  // 날짜를 사용자가 골라야 한다
};
export type WhenPlan = { scheduledDate?: string; schedule?: TodoSchedule; priority?: number; hint: DateHint };

export function planFromWhen(when: TodoWhenInput | undefined, today: string): WhenPlan {
  const kind = when?.kind === "on" || when?.kind === "by" ? when.kind : "none";
  const role = when?.role === "attendee" ? "attendee" : "owner";
  const sure = when?.sure === true;
  const date = validDay(when?.date) ? when!.date as string : undefined;
  const evidence = typeof when?.evidence === "string" && when.evidence.trim() ? when.evidence.trim().slice(0, 120) : undefined;
  const hint: DateHint = { kind, role, sure, ...(date ? { date } : {}), ...(evidence ? { evidence } : {}) };
  const priority = role === "attendee" ? 3 : undefined;
  const usable = sure && kind !== "none" && !!date && date >= today;
  if (!usable) return { ...(priority ? { priority } : {}), hint: role === "owner" ? { ...hint, needsPick: true } : hint };
  if (kind === "on" || date === today) return { scheduledDate: date, ...(priority ? { priority } : {}), hint: kind === "by" ? { ...hint, deadline: true } : hint };
  return { schedule: { mode: "range", start: today, end: date! }, scheduledDate: today, ...(priority ? { priority } : {}), hint: { ...hint, deadline: true } };
}

export function parseDateHint(v: unknown): DateHint | undefined {
  try {
    const x = typeof v === "string" ? JSON.parse(v) : v;
    if (!x || typeof x !== "object") return undefined;
    if (!["on", "by", "none"].includes(x.kind) || !["owner", "attendee"].includes(x.role) || typeof x.sure !== "boolean") return undefined;
    return x as DateHint;
  } catch { return undefined; }
}
