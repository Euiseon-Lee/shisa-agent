// 근무 시간(설정 창 「근무 시간」): 출근·점심·퇴근 시각(HH:MM, 이 맥의 시간대)과 요일, 알림 셋.
//  - 출근 인사(startAlert, 기본 켬): 출근 시각부터 퇴근 시각 전까지, 그날 처음 확인할 때 한 번 아침 인사(local.morning, 영상 없음)
//    로컬 뇌 브리핑의 아침 인사와 같은 기록(start)을 나눠 써서 하루에 두 번 뜨지 않는다(main.ts morningOnce)
//  - 점심(lunchAlert, 기본 켬): 점심 시각부터 한 시간 안에 한 번 점심 영상 + 점심 인사(예전 「12시대」와 같다)
//  - 퇴근(leaveAlert, 기본 켬): 퇴근 10분 전부터 퇴근 시각 전까지 한 번 일정 알림(plan) 영상 + 퇴근 인사(local.leave, {mins} = 남은 분)
// 자정을 넘기는 근무는 다루지 않는다(출근 < 퇴근, 퇴근 10분 전이 0시보다 앞이면 0시부터).
// 하루 한 번은 파일(~/.cy-agent/lunch.json { last: 점심 날짜, start, leave, 날씨 알림 weatherMorning·weatherLeave·weather@HH:MM })에 남겨 같은 날 다시 켜도 또 뜨지 않는다.
// 쉬는 날(offDays, 설정 창 「근무 시간」의 「쉬는 날」): 연차·휴가·임시공휴일처럼 근무 요일이지만 일하지 않는 날.
// 「일하는 날」= 근무 요일 · 공휴일(KR_HOLIDAYS) 아님 · 쉬는 날 아님 — 출근·퇴근 인사, 할 일 알림, 정기 브리핑, 통계가 모두 이 하나를 본다(isWorkDay)
import { readFileSync, mkdirSync } from "node:fs";
import { stripBom, writeFileAtomic } from "./fs-atomic.ts";
import { dirname } from "node:path";
import { KR_HOLIDAYS } from "./calendar.ts";

export type OffDay = { date: string; label?: string };
export type WorkHours = {
  workStart: string; // "09:00"
  lunchTime: string; // "12:00"
  workEnd: string; // "18:00"
  workDays: number[]; // 0 = 일 … 6 = 토
  startAlert: boolean;
  lunchAlert: boolean;
  leaveAlert: boolean;
  offDays: string[]; // 쉬는 날 "YYYY-MM-DD"(작은 것부터)
};
export const OFF_DAYS_MAX = 5000; // 연차 1년 15일이면 300년치 — 사실상 지우지 않는다(지우면 그해 통계 평균이 바뀐다)
export const OFF_LABEL_MAX = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s: string) => { const [y, m, d] = s.split("-").map(Number); const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d; };
// 쉬는 날 목록 다듬기: 「YYYY-MM-DD」 또는 { date, label? }. 틀린 날짜는 버리고, 겹치면 하나, 날짜순. 배열이 아니면 null
export function cleanOffDays(v: unknown): OffDay[] | null {
  if (!Array.isArray(v)) return null;
  const by = new Map<string, OffDay>();
  for (const x of v) {
    const date = typeof x === "string" ? x : x && typeof x === "object" ? (x as any).date : undefined;
    if (typeof date !== "string" || !DAY_RE.test(date) || !realDay(date)) continue;
    const raw = x && typeof x === "object" && typeof (x as any).label === "string" ? (x as any).label.trim().slice(0, OFF_LABEL_MAX) : "";
    by.set(date, raw ? { date, label: raw } : { date });
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-OFF_DAYS_MAX);
}
export const WORK_DEFAULTS: Readonly<WorkHours> = Object.freeze({
  workStart: "09:00", lunchTime: "12:00", workEnd: "18:00", workDays: [1, 2, 3, 4, 5], startAlert: true, lunchAlert: true, leaveAlert: true, offDays: [],
});
export const LEAVE_BEFORE_MIN = 10; // 퇴근 몇 분 전에 인사할지
export const LUNCH_SPAN_MIN = 60; // 점심 시각부터 이만큼 안에 한 번
export const WORK_KEYS = ["workStart", "lunchTime", "workEnd", "workDays", "startAlert", "leaveAlert"] as const;
export const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"] as const;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isHhmm = (v: unknown): v is string => typeof v === "string" && HHMM.test(v);
export const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
// 요일 목록 다듬기: 0~6 정수만, 겹치면 하나, 작은 것부터. 이상하면 null
export function cleanDays(v: unknown): number[] | null {
  if (!Array.isArray(v) || !v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
  return [...new Set(v as number[])].sort((a, b) => a - b);
}
const alertOf = (v: unknown) => v !== false;

// config.json 값 → 근무 시간(빠지거나 이상한 값은 기본값). 출근이 퇴근보다 늦으면 둘 다 기본값
export function workHoursOf(f: Record<string, unknown> = {}): WorkHours {
  let workStart = isHhmm(f.workStart) ? f.workStart : WORK_DEFAULTS.workStart;
  let workEnd = isHhmm(f.workEnd) ? f.workEnd : WORK_DEFAULTS.workEnd;
  if (minutesOf(workStart) >= minutesOf(workEnd)) { workStart = WORK_DEFAULTS.workStart; workEnd = WORK_DEFAULTS.workEnd; }
  return {
    workStart, workEnd,
    lunchTime: isHhmm(f.lunchTime) ? f.lunchTime : WORK_DEFAULTS.lunchTime,
    workDays: cleanDays(f.workDays) ?? [...WORK_DEFAULTS.workDays],
    startAlert: alertOf(f.startAlert), lunchAlert: alertOf(f.lunchAlert), leaveAlert: alertOf(f.leaveAlert),
    offDays: (cleanOffDays(f.offDays) ?? []).map((o) => o.date),
  };
}

export type WorkAlert = "start" | "lunch" | "leave";
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nowMin = (d: Date) => d.getHours() * 60 + d.getMinutes();

// 지금 그 알림의 시간 안인가(요일·켜기와 상관없이 시각만). 순수 함수
export function inWindow(kind: WorkAlert, wh: Pick<WorkHours, "workStart" | "lunchTime" | "workEnd">, now: Date): boolean {
  const m = nowMin(now);
  const start = minutesOf(wh.workStart), end = minutesOf(wh.workEnd);
  if (kind === "start") return m >= start && m < end;
  if (kind === "lunch") { const l = minutesOf(wh.lunchTime); return m >= l && m < l + LUNCH_SPAN_MIN; }
  return m >= Math.max(0, end - LEAVE_BEFORE_MIN) && m < end;
}
// 마감 알림 날짜(영업일 기준, docs/design/mail-todo-dates.md 6.1): 마감일이 쉬는 날이면 앞 영업일을 알림 기준일로 정하고
// 그 날(당일), 그 앞 영업일(전 영업일), 3영업일 앞(3영업일 전)을 준다. 영업일을 못 찾으면(근무 요일이 없는 설정 등) null
export function deadlineAlertDays(wh: Pick<WorkHours, "workDays"> & Partial<Pick<WorkHours, "offDays">>, deadline: string): { anchor: string; before1: string; before3: string } | null {
  const shift = (ymd: string, n: number) => { const [y, m, d] = ymd.split("-").map(Number); const x = new Date(Date.UTC(y, m - 1, d + n)); return x.toISOString().slice(0, 10); };
  const back = (from: string, n: number): string | null => { let d = from; for (let left = n, guard = 0; left > 0; guard++) { if (guard > 400) return null; d = shift(d, -1); if (isWorkDay(wh, d)) left--; } return d; };
  let anchor = deadline;
  for (let guard = 0; !isWorkDay(wh, anchor); guard++) { if (guard > 60) return null; anchor = shift(anchor, -1); }
  const before1 = back(anchor, 1), before3 = back(anchor, 3);
  return before1 && before3 ? { anchor, before1, before3 } : null;
}
// 일하는 날인가: 근무 요일이고, 공휴일·쉬는 날이 아님. day 는 Date 또는 로컬 "YYYY-MM-DD"
export function isWorkDay(wh: Pick<WorkHours, "workDays"> & Partial<Pick<WorkHours, "offDays">>, day: Date | string): boolean {
  const ymd = typeof day === "string" ? day : localDay(day);
  const [y, m, d] = ymd.split("-").map(Number);
  if (!wh.workDays.includes(new Date(y, m - 1, d).getDay())) return false;
  return !(ymd in KR_HOLIDAYS) && !(wh.offDays ?? []).includes(ymd);
}
// 통계용 그날 정보: 일하는 날인가 + 쉬는 까닭 이름(공휴일 이름·쉬는 날 이름표). 주말은 이름 없이 workday:false
export function dayInfo(wh: Pick<WorkHours, "workDays">, offDays: readonly OffDay[], ymd: string): { workday: boolean; offLabel?: string } {
  const off = offDays.find((o) => o.date === ymd);
  const workday = isWorkDay({ workDays: wh.workDays, offDays: offDays.map((o) => o.date) }, ymd);
  if (workday) return { workday };
  const label = off ? (off.label || undefined) : KR_HOLIDAYS[ymd];
  return label ? { workday, offLabel: label } : { workday };
}
// 지금 근무 시간 안인가(일하는 날 · 출근~퇴근) — 정기 브리핑
export function inWorkTime(wh: WorkHours, now: Date): boolean {
  return isWorkDay(wh, now) && inWindow("start", wh, now);
}
// 퇴근까지 남은 분(올림). 근무일 퇴근 전이 아니면 null
export function minsToLeave(wh: Pick<WorkHours, "workEnd" | "workDays"> & Partial<Pick<WorkHours, "offDays">>, now: Date): number | null {
  if (!isWorkDay(wh, now)) return null;
  const left = minutesOf(wh.workEnd) * 60 - (nowMin(now) * 60 + now.getSeconds());
  return left > 0 ? Math.ceil(left / 60) : null;
}

const KEY: Record<WorkAlert, string> = { lunch: "last", start: "start", leave: "leave" }; // 점심은 예전 모양(last) 그대로
export class WorkAlerts {
  private path: string;
  private now: () => Date;
  constructor(path: string, opts: { now?: () => Date } = {}) {
    this.path = path;
    this.now = opts.now ?? (() => new Date());
  }
  private read(): Record<string, unknown> {
    try { const v = JSON.parse(stripBom(readFileSync(this.path, "utf8"))); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
  // 오늘 그 알림을 띄웠나
  done(kind: WorkAlert): boolean { return this.doneKey(KEY[kind]); }
  // 오늘 처음이면 남기고 날짜를, 이미 했거나 못 남기면 null(1분마다 또 뜨지 않게)
  claim(kind: WorkAlert): string | null { return this.claimKey(KEY[kind]); }
  // 다른 하루 한 번 알림도 같은 파일에(날씨 알리미: weatherMorning·weatherLeave·weather@HH:MM)
  doneKey(key: string): boolean { return this.read()[key] === localDay(this.now()); }
  claimKey(key: string): string | null {
    const day = localDay(this.now());
    const cur = this.read();
    if (cur[key] === day) return null;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileAtomic(this.path, JSON.stringify({ ...cur, [key]: day }), { mode: 0o600 });
    } catch { return null; }
    return day;
  }
  // 지금 띄울 때인가: 켜져 있고, 근무일이고, 그 시간 안이고, 오늘 아직 안 띄웠으면 남기고 날짜를. 아니면 null
  // busy: 일정 알림 춤이 도는 중. 영상이 있는 점심·퇴근은 그 영상·말풍선을 덮지 않게 이번엔 건너뛴다(남기지 않으니 다음 확인 때 뜬다)
  due(kind: WorkAlert, wh: WorkHours, busy = false): string | null {
    const on = kind === "start" ? wh.startAlert : kind === "lunch" ? wh.lunchAlert : wh.leaveAlert;
    const now = this.now();
    if (!on || !isWorkDay(wh, now) || !inWindow(kind, wh, now)) return null;
    if (busy && kind !== "start") return null;
    return this.claim(kind);
  }
}

// AI 맥락 한 줄: 「근무: 월~금 09:00–18:00 · 점심 12:00 · 퇴근까지 1시간 5분」
export function workHoursLine(wh: WorkHours, now: Date): string {
  const d = wh.workDays;
  const days = d.join() === "1,2,3,4,5" ? "월~금" : d.length === 7 ? "매일" : d.length ? d.map((x) => DAY_NAMES[x]).join("·") : "요일 없음";
  const left = minsToLeave(wh, now);
  const tail = left === null ? "" : minutesOf(wh.workStart) > nowMin(now) ? ` · 아직 출근 전` : ` · 퇴근까지 ${left >= 60 ? `${Math.floor(left / 60)}시간 ` : ""}${left % 60 ? `${left % 60}분` : ""}`.trimEnd();
  return `- 근무: ${days} ${wh.workStart}~${wh.workEnd} · 점심 ${wh.lunchTime}${tail}`;
}
