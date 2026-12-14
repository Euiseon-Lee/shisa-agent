// frequency가 없는 기존 반복 일정은 매주 반복이다.
// 매월 반복은 둘 중 하나: 날짜 기준(monthDay 1~31, 그날이 없는 달은 말일) · 요일 기준(monthWeek 1~4 또는 -1 = 마지막, monthWeekday 0 일~6 토).
// 다섯째 주는 없는 달이 많아 고르지 않는다(마지막 주로 고른다).
export type TodoSchedule = { mode: 'range' | 'repeat'; start: string; end: string; days?: number[]; frequency?: 'weekly' | 'monthly'; monthDay?: number; monthWeek?: number; monthWeekday?: number };
export const MONTH_WEEKS = [1, 2, 3, 4, -1] as const;
export function validDay(v: unknown): v is string { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v; }
export function addScheduleDays(day: string, n: number): string { const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.getUTCFullYear()>9999?'9999-12-32':d.toISOString().slice(0,10); }
export function parseSchedule(v: unknown): TodoSchedule | null {
 if(v===null)return null;
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid schedule');
 const s=v as TodoSchedule;
 if(!['range','repeat'].includes(s.mode)||!validDay(s.start)||!validDay(s.end)||s.end<=s.start)throw Error('종료일은 시작일 다음 날부터 선택해 주세요.');
 if(s.mode==='repeat' && s.frequency !== undefined && !['weekly','monthly'].includes(s.frequency))throw Error('반복 주기를 확인해 주세요.');
 if(s.mode==='repeat' && s.frequency==='monthly') {
  const byDay = s.monthDay !== undefined, byWeek = s.monthWeek !== undefined || s.monthWeekday !== undefined;
  if(byDay === byWeek)throw Error('매월 반복 기준을 날짜나 요일 중 하나로 선택해 주세요.');
  if(byWeek) {
   if(!(MONTH_WEEKS as readonly unknown[]).includes(s.monthWeek))throw Error('매월 반복할 주를 첫째 주부터 넷째 주 또는 마지막 주로 선택해 주세요.');
   if(!Number.isInteger(s.monthWeekday)||s.monthWeekday!<0||s.monthWeekday!>6)throw Error('매월 반복할 요일을 선택해 주세요.');
   return {mode:s.mode,start:s.start,end:s.end,frequency:'monthly',monthWeek:s.monthWeek,monthWeekday:s.monthWeekday};
  }
  if(!Number.isInteger(s.monthDay)||s.monthDay!<1||s.monthDay!>31)throw Error('매월 반복할 날짜를 1일부터 31일 사이로 선택해 주세요.');
  return {mode:s.mode,start:s.start,end:s.end,frequency:'monthly',monthDay:s.monthDay};
 }
 if(s.mode==='repeat'&&(!Array.isArray(s.days)||!s.days.length||s.days.some(d=>!Number.isInteger(d)||d<0||d>6)))throw Error('반복할 요일을 하나 이상 선택해 주세요.');
 return {mode:s.mode,start:s.start,end:s.end,...(s.mode==='repeat'?{days:[...new Set(s.days)].sort()}: {})};
}
export function scheduleMatchesDay(schedule: TodoSchedule, day: string): boolean {
 if(day < schedule.start || day > schedule.end)return false;
 const date = new Date(day+'T12:00:00Z');
 if(schedule.frequency === 'monthly') {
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
