// frequency가 없는 기존 반복 일정은 매주 반복이다.
// 매월 반복은 둘 중 하나: 날짜 기준(monthDay 1~31, 그날이 없는 달은 말일) · 요일 기준(monthWeek 1~4 또는 -1 = 마지막, monthWeekday 0 일~6 토).
// 매년 반복은 yearMonth(1~12월)에서 매월과 같은 두 기준(2월 29일은 없는 해에 2월 28일).
// 다섯째 주는 없는 달이 많아 고르지 않는다(마지막 주로 고른다).
export type TodoSchedule = { mode: 'range' | 'repeat'; start: string; end: string; days?: number[]; frequency?: 'weekly' | 'monthly' | 'yearly'; yearMonth?: number; monthDay?: number; monthWeek?: number; monthWeekday?: number };
export const MONTH_WEEKS = [1, 2, 3, 4, -1] as const;
export function validDay(v: unknown): v is string { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v; }
export function addScheduleDays(day: string, n: number): string { const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.getUTCFullYear()>9999?'9999-12-32':d.toISOString().slice(0,10); }
export function parseSchedule(v: unknown): TodoSchedule | null {
 if(v===null)return null;
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid schedule');
 const s=v as TodoSchedule;
 if(!['range','repeat'].includes(s.mode)||!validDay(s.start)||!validDay(s.end)||s.end<=s.start)throw Error('종료일은 시작일 다음 날부터 선택해 주세요.');
 if(s.mode==='repeat' && s.frequency !== undefined && !['weekly','monthly','yearly'].includes(s.frequency))throw Error('반복 주기를 확인해 주세요.');
 if(s.mode==='repeat' && (s.frequency==='monthly' || s.frequency==='yearly')) {
  const yearly = s.frequency==='yearly', every = yearly ? '매년' : '매월';
  if(yearly && (!Number.isInteger(s.yearMonth)||s.yearMonth!<1||s.yearMonth!>12))throw Error('매년 반복할 달을 선택해 주세요.');
  const head = {mode:s.mode,start:s.start,end:s.end,frequency:s.frequency,...(yearly?{yearMonth:s.yearMonth}:{})};
  const byDay = s.monthDay !== undefined, byWeek = s.monthWeek !== undefined || s.monthWeekday !== undefined;
  if(byDay === byWeek)throw Error(`${every} 반복 기준을 날짜나 요일 중 하나로 선택해 주세요.`);
  if(byWeek) {
   if(!(MONTH_WEEKS as readonly unknown[]).includes(s.monthWeek))throw Error(`${every} 반복할 주를 첫째 주부터 넷째 주 또는 마지막 주로 선택해 주세요.`);
   if(!Number.isInteger(s.monthWeekday)||s.monthWeekday!<0||s.monthWeekday!>6)throw Error(`${every} 반복할 요일을 선택해 주세요.`);
   return {...head,monthWeek:s.monthWeek,monthWeekday:s.monthWeekday};
  }
  if(!Number.isInteger(s.monthDay)||s.monthDay!<1||s.monthDay!>31)throw Error(`${every} 반복할 날짜를 1일부터 31일 사이로 선택해 주세요.`);
  return {...head,monthDay:s.monthDay};
 }
 if(s.mode==='repeat'&&(!Array.isArray(s.days)||!s.days.length||s.days.some(d=>!Number.isInteger(d)||d<0||d>6)))throw Error('반복할 요일을 하나 이상 선택해 주세요.');
 return {mode:s.mode,start:s.start,end:s.end,...(s.mode==='repeat'?{days:[...new Set(s.days)].sort()}: {})};
}
export function scheduleMatchesDay(schedule: TodoSchedule, day: string): boolean {
 if(day < schedule.start || day > schedule.end)return false;
 const date = new Date(day+'T12:00:00Z');
 if(schedule.frequency === 'yearly' && date.getUTCMonth()+1 !== schedule.yearMonth)return false;
 if(schedule.frequency === 'monthly' || schedule.frequency === 'yearly') {
  if(schedule.monthWeek !== undefined) {
   if(date.getUTCDay() !== schedule.monthWeekday)return false;
   // 마지막 주: 7일 뒤가 다음 달이면 그달의 마지막 그 요일 · N번째: 1~7일이 첫째, 8~14일이 둘째 …
   if(schedule.monthWeek === -1)return addScheduleDays(day,7).slice(5,7) !== day.slice(5,7);
   return Math.ceil(date.getUTCDate()/7) === schedule.monthWeek;
  }
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return date.getUTCDate() === Math.min(schedule.monthDay!,last.getUTCDate());
 }
 return !!schedule.days?.includes(date.getUTCDay());
}
export function scheduledViewDate(schedule: TodoSchedule | undefined, date: string | undefined, today: string): string | undefined { return schedule?.mode==='range' ? today<schedule.start?schedule.start:today>schedule.end?schedule.end:today : date; }
// 반복 회차가 쉬는 날(근무 요일이 아닌 날, 공휴일, 설정한 쉬는 날)이면 앞 근무일로 당긴다. isWork 는 그날이 일하는 날인가(work-hours.ts isWorkDay)
// - 규칙이 요일을 직접 고른 경우(매주 토요일, 매월 마지막 주 일요일) 그 요일이 근무 요일이 아니면 일부러 고른 것이라 그대로 둔다
// - 앞 근무일이 시작일이나 from(오늘)보다 앞이면 다음 근무일로, 그것도 종료일을 넘으면 원래 날 그대로
export function repeatWorkDay(schedule: TodoSchedule, day: string, isWork: (day: string) => boolean, workDays: readonly number[], from: string): string {
 if(isWork(day))return day;
 const pickedWeekday = (schedule.frequency !== 'monthly' && schedule.frequency !== 'yearly') || schedule.monthWeek !== undefined;
 if(pickedWeekday && !workDays.includes(new Date(day+'T12:00:00Z').getUTCDay()))return day;
 const floor = from > schedule.start ? from : schedule.start;
 for(let d=addScheduleDays(day,-1),i=0;i<31&&d>=floor;d=addScheduleDays(d,-1),i++)if(isWork(d))return d;
 for(let d=addScheduleDays(day,1),i=0;i<31&&d<=schedule.end;d=addScheduleDays(d,1),i++)if(isWork(d))return d;
 return day;
}
