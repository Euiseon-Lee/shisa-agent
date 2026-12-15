import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planFromWhen, parseDateHint } from "./todo-when.ts";
import { addrList, parseMail } from "./mail-mime.ts";
import { recipientsNote } from "./mail-sync.ts";
import { addScheduleDays } from "./todo-schedule.ts";
import { Agent, type SlackPort } from "./core.ts";
import { Bus } from "./bus.ts";
import { Store, kstDay } from "./store.ts";
import { loadConfig } from "./config.ts";

const T = "2026-12-15";

test("when 판별: 확실한 날짜만 저장, 그날/그때까지/참석만/확인 필요", () => {
  // 그날 하는 일
  assert.deepEqual(planFromWhen({ kind: "on", date: "2026-12-16", role: "owner", sure: true, evidence: "일시: 12/16 13:30" }, T),
    { scheduledDate: "2026-12-16", hint: { kind: "on", role: "owner", sure: true, date: "2026-12-16", evidence: "일시: 12/16 13:30" } });
  // 그때까지 끝낼 일 → 등록한 날 ~ 마감일
  const by = planFromWhen({ kind: "by", date: "2026-12-25", role: "owner", sure: true }, T);
  assert.deepEqual(by.schedule, { mode: "range", start: T, end: "2026-12-25" });
  assert.equal(by.hint.deadline, true);
  assert.equal(by.hint.needsPick, undefined);
  // 마감이 오늘이면 하루짜리(기간은 시작<종료여야 한다)
  const today = planFromWhen({ kind: "by", date: T, role: "owner", sure: true }, T);
  assert.equal(today.scheduledDate, T);
  assert.equal(today.schedule, undefined);
  assert.equal(today.hint.deadline, true);
  // 참석만: 우선순위 3, 확인 필요로 만들지 않는다
  const att = planFromWhen({ kind: "on", date: "2026-12-18", role: "attendee", sure: true }, T);
  assert.equal(att.priority, 3);
  assert.equal(att.scheduledDate, "2026-12-18");
  const attUnsure = planFromWhen({ kind: "on", date: "2026-12-18", role: "attendee", sure: false }, T);
  assert.equal(attUnsure.priority, 3);
  assert.equal(attUnsure.scheduledDate, undefined);
  assert.equal(attUnsure.hint.needsPick, undefined);
  // 내 일인데 애매함, 지난 날짜, 날짜 모름, when 없음 → 날짜 없이 확인 필요
  for (const w of [
    { kind: "on", date: "2026-12-16", role: "owner", sure: false },
    { kind: "on", date: "2026-12-14", role: "owner", sure: true },
    { kind: "none", role: "owner", sure: true },
    { kind: "by", role: "owner", sure: true },
    undefined,
  ]) {
    const p = planFromWhen(w as any, T);
    assert.equal(p.scheduledDate, undefined, JSON.stringify(w));
    assert.equal(p.schedule, undefined);
    assert.equal(p.hint.needsPick, true);
  }
  // 이상한 값은 버린다
  const bad = planFromWhen({ kind: "on", date: "2026-02-30", role: "boss", sure: "yes", evidence: "  " } as any, T);
  assert.deepEqual(bad.hint, { kind: "on", role: "owner", sure: false, needsPick: true });
  assert.deepEqual(parseDateHint(JSON.stringify(by.hint)), by.hint);
  assert.equal(parseDateHint("{\"kind\":\"x\"}"), undefined);
  assert.equal(parseDateHint("깨진"), undefined);
});

test("메일 받는 사람/참조: 주소만 읽고 요약에는 사람 수와 나 포함 여부만", () => {
  assert.deepEqual(addrList('"홍, 길동" <Hong@A.com>, kim@a.com; =?UTF-8?B?7J207Jew?= <lee@a.com>, 이상한값'), ["hong@a.com", "kim@a.com", "lee@a.com"]);
  const p = parseMail("From: a@b.com\r\nTo: me@x.com, you@x.com\r\nCc: all@x.com\r\nSubject: s\r\n\r\nbody");
  assert.deepEqual(p.to, ["me@x.com", "you@x.com"]);
  assert.deepEqual(p.cc, ["all@x.com"]);
  assert.deepEqual(parseMail("From: a@b.com\r\nSubject: s\r\n\r\nbody").to, []);
  assert.equal(recipientsNote({ to: ["me@x.com"], account: "Me@x.com" }), "받는 사람 1명(나 포함)");
  assert.equal(recipientsNote({ to: ["boss@x.com"], cc: ["me@x.com", "a@x.com"], account: "me@x.com" }), "받는 사람 1명(나 없음), 참조 2명(나 포함)");
  assert.equal(recipientsNote({ to: ["all@x.com"], account: "me@x.com" }), "받는 사람 1명(나 없음), 배포 목록 주소 있음, 나는 받는 사람과 참조에 없음(배포 목록이나 숨은 참조로 받음)");
  assert.equal(recipientsNote({ to: ["dev-team@x.com"] }), "받는 사람 1명, 배포 목록 주소 있음");
  assert.equal(recipientsNote({ account: "me@x.com" }), "");
});

function agentWith(todos: any[]) {
  const root = mkdtempSync(join(tmpdir(), "cy-when-"));
  const cfg = { ...loadConfig(), repoRoots: [root], claudeProjectsDir: join(root, "none"), codexSessionsDir: join(root, "none") };
  const store = new Store(":memory:");
  const bus = new Bus();
  bus.bubble = (b) => b.id ?? "x";
  let n = 0;
  const slack: SlackPort = { post: async () => ({ channel: "D1", ts: String(++n) }), update: async () => {} };
  const agent = new Agent(cfg, store, bus, slack, {
    think: async () => ({ bubble: "", reply_md: "", todos, done_todo_ids: [], proposals: [] }),
    runFix: async () => ({ ok: false, summary: "", log: [] } as any), mergePr: () => "", git: async () => [],
  });
  return { agent, store };
}

test("브리핑: 메일 할 일은 when 대로 저장, 다른 출처와 이미 있는 할 일은 그대로", async () => {
  const today = kstDay(Date.now()), d3 = addScheduleDays(today, 3), d10 = addScheduleDays(today, 10);
  const s = agentWith([
    { key: "mail:on", title: "교육 참석", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "owner", sure: true, evidence: "일시" } },
    { key: "mail:by", title: "강의 수강", source: "mail", priority: 2, when: { kind: "by", date: d10, role: "owner", sure: true } },
    { key: "mail:att", title: "입사자 발표", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "attendee", sure: true } },
    { key: "mail:pick", title: "세션 초대 응답", source: "mail", priority: 2, when: { kind: "by", date: d3, role: "owner", sure: false } },
    { key: "slack:1", title: "슬랙 요청", source: "slack", priority: 2, when: { kind: "on", date: d3, role: "owner", sure: true } },
  ]);
  await s.agent.runBriefing();
  const get = (id: string) => s.store.getTodo(id)!;
  assert.equal(get("mail:on").scheduledDate, d3);
  assert.equal(get("mail:on").dateHint?.evidence, "일시");
  assert.deepEqual(get("mail:by").schedule, { mode: "range", start: today, end: d10 });
  assert.equal(get("mail:by").dateHint?.deadline, true);
  assert.equal(get("mail:att").priority, 3);
  assert.equal(get("mail:att").scheduledDate, d3);
  assert.equal(get("mail:pick").scheduledDate, undefined);
  assert.equal(get("mail:pick").dateHint?.needsPick, true);
  assert.equal(get("mail:pick").dateHint?.date, d3); // 고를 때 미리 채울 날짜
  assert.equal(get("slack:1").scheduledDate, undefined); // 1차는 메일만
  assert.equal(get("slack:1").dateHint, undefined);
  for (const id of ["mail:on", "mail:by", "mail:att"]) assert.deepEqual(get(id).userEdited ?? [], [], id); // 사용자가 고친 걸로 치지 않는다
});

test("브리핑: 이미 있는 메일 할 일은 다시 와도 날짜를 바꾸지 않는다", async () => {
  const today = kstDay(Date.now()), d3 = addScheduleDays(today, 3), d5 = addScheduleDays(today, 5);
  const s = agentWith([{ key: "mail:x", title: "교육 참석", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "owner", sure: true } }]);
  await s.agent.runBriefing();
  s.store.editTodo("mail:x", { scheduledDate: d5 });
  await s.agent.runBriefing();
  assert.equal(s.store.getTodo("mail:x")!.scheduledDate, d5);
});

test("확인 필요 풀기: 종류를 고르면 needsPick 이 풀리고 그때까지 끝낼 일은 마감 대상", async () => {
  const { parsePatch } = await import("./todos.ts");
  assert.equal(parsePatch({ datePick: "by" }).ok, true);
  assert.equal(parsePatch({ datePick: "later" }).ok, false);
  const today = kstDay(Date.now()), d3 = addScheduleDays(today, 3);
  const s = agentWith([
    { key: "mail:a", title: "세션 초대 응답", source: "mail", priority: 2, when: { kind: "by", date: d3, role: "owner", sure: false } },
    { key: "mail:b", title: "보안 교육 이수", source: "mail", priority: 2, when: { kind: "none", role: "owner", sure: false } },
    { key: "mail:c", title: "자료 검토", source: "mail", priority: 2, when: { kind: "none", role: "owner", sure: false } },
  ]);
  await s.agent.runBriefing();
  // 고르기 전: 초대 메일 추정 날짜(todo-event-date)를 붙이지 않는다
  assert.equal(s.store.getTodo("mail:a")!.scheduledDate, undefined);
  s.store.editTodo("mail:a", { schedule: { mode: "range", start: today, end: d3 }, scheduledDate: today, datePick: "by" });
  const a = s.store.getTodo("mail:a")!;
  assert.deepEqual(a.schedule, { mode: "range", start: today, end: d3 });
  assert.equal(a.dateHint?.needsPick, undefined);
  assert.equal(a.dateHint?.deadline, true);
  assert.equal(a.dateHint?.kind, "by");
  // 날짜 없이 두기: 종류만 바꾸고 사용자가 고친 것으로 치지 않는다
  s.store.editTodo("mail:b", { datePick: "none" });
  const b = s.store.getTodo("mail:b")!;
  assert.equal(b.dateHint?.needsPick, undefined);
  assert.equal(b.scheduledDate, undefined);
  assert.deepEqual(b.userEdited ?? [], []);
  // 고르지 않고 날짜를 직접 바꿔도 풀린다
  s.store.editTodo("mail:c", { scheduledDate: d3 });
  assert.equal(s.store.getTodo("mail:c")!.dateHint?.needsPick, undefined);
});

test("규칙 「참석만」: 확인 필요 대신 참석자로, 우선순위 3", async () => {
  const { parseRule, ruleSummary } = await import("./todo-rules.ts");
  const p = parseRule({ text: "입사자 발표는 참석만", match: { keywords: ["입사자 발표"], description: "입사자 발표" }, effect: { attendee: true } });
  assert.equal(p.ok, true);
  if (!p.ok) return;
  assert.match(ruleSummary(p.value), /참석만 하는 일/);
  assert.equal(parseRule({ text: "x", match: { keywords: ["x"], description: "x" }, effect: { attendee: "yes" } }).ok, false);
  const today = kstDay(Date.now()), d3 = addScheduleDays(today, 3);
  assert.equal(p.value.effect.priority, 3);
  assert.doesNotMatch(ruleSummary(p.value), /참고/);
  const s = agentWith([
    { key: "mail:r0", title: "10월 입사자 발표", source: "mail", priority: 2, when: { kind: "none", role: "owner", sure: false } },
    { key: "mail:r1", title: "11월 입사자 발표", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "owner", sure: false } },
    { key: "mail:r2", title: "12월 입사자 발표", source: "mail", priority: 2 },
  ]);
  await s.agent.runBriefing(); // r0·r1·r2 모두 들어온 뒤에 규칙 추가 → 이미 있는 것에도 적용
  for (const id of ["mail:r1", "mail:r2"]) s.store.db.prepare("DELETE FROM todos WHERE id = ?").run(id);
  s.agent.addRule(p.value);
  const r0 = s.store.getTodo("mail:r0")!;
  assert.equal(r0.priority, 3);
  assert.equal(r0.dateHint?.needsPick, undefined);
  assert.equal(r0.dateHint?.role, "attendee");
  await s.agent.runBriefing();
  for (const id of ["mail:r1", "mail:r2"]) {
    const t = s.store.getTodo(id)!;
    assert.equal(t.priority, 3, id);
    assert.equal(t.dateHint?.role, "attendee", id);
    assert.equal(t.dateHint?.needsPick, undefined, id);
  }
});

test("초대 메일 추정 날짜와 섞이지 않는다: 확인 필요 유지, 날짜 없이 두기 뒤에도 안 붙음, 실패한 저장은 안 풀림", () => {
  const s = new Store(":memory:");
  const t = s.addTodo({ title: "12/18 기술 세션 초대 응답" });
  assert.ok(s.getTodo(t.id)!.scheduledDate, "판별 전에는 기존 추정 날짜가 있다");
  s.applyWhenPlan(t.id, { hint: { kind: "by", role: "owner", sure: false, date: "2026-12-18", needsPick: true } });
  assert.equal(s.getTodo(t.id)!.dateHint?.needsPick, true);
  assert.equal(s.getTodo(t.id)!.scheduledDate, undefined);
  s.editTodo(t.id, { datePick: "none" });
  assert.equal(s.getTodo(t.id)!.scheduledDate, undefined);
  // 확실한 그때까지 끝낼 일은 추정 날짜가 아니라 기간으로
  const u = s.addTodo({ title: "12/24 송년회 참석 여부 회신" });
  s.applyWhenPlan(u.id, planFromWhen({ kind: "by", date: "2099-12-24", role: "owner", sure: true }, "2099-12-15"));
  assert.deepEqual(s.getTodo(u.id)!.schedule, { mode: "range", start: "2099-12-15", end: "2099-12-24" });
  // 잘못된 기간으로 실패하면 확인 필요가 그대로
  const v = s.addTodo({ title: "보고서 제출" });
  s.applyWhenPlan(v.id, { hint: { kind: "none", role: "owner", sure: false, needsPick: true } });
  assert.throws(() => s.editTodo(v.id, { schedule: { mode: "range", start: "2026-12-20", end: "2026-12-10" } as any, datePick: "by" }));
  assert.equal(s.getTodo(v.id)!.dateHint?.needsPick, true);
});

test("확인 필요 할 일을 「오늘」에 넣으면 확인 필요가 풀린다", () => {
  const s = new Store(":memory:");
  const v = s.addTodo({ title: "보고서 제출" });
  s.applyWhenPlan(v.id, { hint: { kind: "none", role: "owner", sure: false, needsPick: true } });
  s.editTodo(v.id, { today: true });
  assert.equal(s.getTodo(v.id)!.dateHint?.needsPick, undefined);
  assert.ok(s.getTodo(v.id)!.scheduledDate);
});

test("참석만 하는 일은 다음 브리핑에서 다시 들어와도 우선순위 3, 직접 고친 값은 그대로", async () => {
  const today = kstDay(Date.now()), d3 = addScheduleDays(today, 3);
  const s = agentWith([
    { key: "mail:att", title: "입사자 발표", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "attendee", sure: true } },
    { key: "mail:mine", title: "송년회 발표", source: "mail", priority: 2, when: { kind: "on", date: d3, role: "attendee", sure: true } },
  ]);
  await s.agent.runBriefing();
  s.store.editTodo("mail:mine", { priority: 1 });
  await s.agent.runBriefing();
  assert.equal(s.store.getTodo("mail:att")!.priority, 3);
  assert.equal(s.store.getTodo("mail:mine")!.priority, 1);
});
