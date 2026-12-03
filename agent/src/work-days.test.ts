// 0.5.5: 일하는 날(근무 요일·공휴일·쉬는 날) 하나로 인사·알림·브리핑·통계 · 반복·초대·기간 알림 고친 것
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanOffDays, dayInfo, inWorkTime, isWorkDay, workHoursOf } from "./work-hours.ts";
import { reminderBase } from "./task-reminders.ts";
import { invitationDates } from "./todo-event-date.ts";
import { Store, kstDay } from "./store.ts";
import { addScheduleDays } from "./todo-schedule.ts";

test("쉬는 날 다듬기: 문자열·객체 모두, 틀린 날짜는 버리고 날짜순, 이름표는 30자", () => {
  assert.deepEqual(cleanOffDays(["2026-12-24", { date: "2026-12-03", label: " 연차 " }, "2026-02-30", { date: "x" }]), [
    { date: "2026-12-03", label: "연차" }, { date: "2026-12-24" },
  ]);
  assert.equal(cleanOffDays("2026-12-03"), null);
  assert.equal(cleanOffDays([{ date: "2026-12-03", label: "가".repeat(40) }])![0].label!.length, 30);
});

test("일하는 날: 근무 요일 · 공휴일 아님 · 쉬는 날 아님", () => {
  const wh = workHoursOf({ workDays: [1, 2, 3, 4, 5], offDays: [{ date: "2026-12-03", label: "연차" }] });
  assert.equal(isWorkDay(wh, "2026-12-02"), true); // 수
  assert.equal(isWorkDay(wh, "2026-12-03"), false); // 연차
  assert.equal(isWorkDay(wh, "2026-12-05"), false); // 토
  assert.equal(isWorkDay(wh, "2026-12-25"), false); // 성탄절
  assert.deepEqual(dayInfo(wh, [{ date: "2026-12-03", label: "연차" }], "2026-12-03"), { workday: false, offLabel: "연차" });
  assert.deepEqual(dayInfo(wh, [], "2026-12-25"), { workday: false, offLabel: "성탄절" });
  assert.deepEqual(dayInfo(wh, [], "2026-12-05"), { workday: false });
  assert.deepEqual(dayInfo(wh, [], "2026-12-02"), { workday: true });
});

test("정기 브리핑 시간: 일하는 날의 출근~퇴근만", () => {
  const wh = workHoursOf({ workStart: "08:00", workEnd: "16:40", offDays: ["2026-12-03"] });
  assert.equal(inWorkTime(wh, new Date(2026, 11, 2, 9, 0)), true);
  assert.equal(inWorkTime(wh, new Date(2026, 11, 2, 17, 0)), false); // 퇴근 뒤
  assert.equal(inWorkTime(wh, new Date(2026, 11, 2, 7, 59)), false); // 출근 전
  assert.equal(inWorkTime(wh, new Date(2026, 11, 3, 9, 0)), false); // 쉬는 날
  assert.equal(inWorkTime(wh, new Date(2026, 11, 5, 9, 0)), false); // 토요일
});

test("기간 업무 알림 기준일: 시작 전이면 시작일, 시작했으면 종료일(마감)", () => {
  const t = { schedule: { mode: "range" as const, start: "2026-12-01", end: "2026-12-10" }, scheduledDate: "2026-12-03" };
  assert.equal(reminderBase(t, "2026-11-30"), "2026-12-01");
  assert.equal(reminderBase(t, "2026-12-03"), "2026-12-10");
  assert.equal(reminderBase({ scheduledDate: "2026-12-05" }, "2026-12-03"), "2026-12-05");
});

test("초대 연도: 만든 날보다 두 달 넘게 앞인 월/일은 내년", () => {
  const r = invitationDates({ title: "신년회(1/5) 참석 여부 회신", created: "2026-11-20T01:00:00.000Z" });
  assert.equal(r.eventDate, "2027-01-05");
  const same = invitationDates({ title: "송년회(12/15) 참석 여부 회신", created: "2026-11-20T01:00:00.000Z" });
  assert.equal(same.eventDate, "2026-12-15");
});

test("지난 반복 항목에서 반복을 바꿔도 지난 날짜 항목을 다시 만들지 않는다", () => {
  const s = new Store(":memory:");
  try {
    const today = kstDay(new Date().toISOString());
    const start = addScheduleDays(today, -14);
    s.addTodo({ title: "주간 점검", schedule: { mode: "repeat", start, end: addScheduleDays(today, 30), days: [0, 1, 2, 3, 4, 5, 6] } });
    const past = s.openTodos().filter((t) => t.title === "주간 점검").sort((a, b) => a.scheduledDate!.localeCompare(b.scheduledDate!))[0];
    assert.equal(past.scheduledDate, start);
    const before = s.openTodos().filter((t) => t.scheduledDate! < today).length;
    s.editTodo(past.id, { schedule: { mode: "repeat", start, end: addScheduleDays(today, 30), days: [1, 3] } });
    const after = s.openTodos().filter((t) => t.scheduledDate! < today);
    assert.ok(after.length <= before, `지난 항목이 늘면 안 된다: ${before} → ${after.length}`);
    const edited = s.getTodo(past.id)!;
    assert.ok(edited.scheduledDate! >= today, "바꾼 항목은 오늘 이후 첫 날로");
  } finally { s.db.close(); }
});

test("반복 종료: 앞으로의 항목을 모두 휴지통에 넣어도 멈춘다", () => {
  const s = new Store(":memory:");
  try {
    const today = kstDay(new Date().toISOString());
    s.addTodo({ title: "주 1회", schedule: { mode: "repeat", start: addScheduleDays(today, 1), end: addScheduleDays(today, 30), days: [new Date(addScheduleDays(today, 1) + "T12:00:00Z").getUTCDay()] } });
    for (const t of s.openTodos()) s.trashTodo(t.id);
    const series = s.recurringTodos(today);
    assert.equal(series.length, 1);
    assert.ok(s.editTodo(series[0].id, { stopRepeat: true }), "성공으로 돌려준다");
    assert.equal(s.recurringTodos(today).length, 0);
  } finally { s.db.close(); }
});
