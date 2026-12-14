import { t, language } from './i18n.js';
// 요일 이름(지금 언어, 「화요일」·「火曜日」). 2026-11-22 는 일요일
export const weekdayLong = (d) => new Intl.DateTimeFormat(language() === 'ja' ? 'ja-JP' : 'ko-KR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 22 + d)));
// 매월, 매년 반복 글: 「매월 15일」, 「매월 둘째 주 화요일」, 「매년 3월 15일」, 「매년 5월 둘째 주 일요일」
export function monthlyRuleText(schedule) {
 const yearly = schedule?.frequency === 'yearly', month = schedule?.yearMonth;
 if(schedule?.monthWeek !== undefined) {
  const week = t(schedule.monthWeek===-1?'panel.repeat_week_last':`panel.repeat_week_${schedule.monthWeek}`), day = weekdayLong(schedule.monthWeekday);
  return yearly ? t('panel.repeat_yearly_weekday',{month,week,day}) : t('panel.repeat_monthly_weekday',{week,day});
 }
 return yearly ? t('panel.repeat_yearly',{month,day:schedule?.monthDay}) : t('panel.repeat_monthly',{day:schedule?.monthDay});
}
// 「날짜가 없는 달(해)은 말일」 안내가 필요한가: 날짜 기준이고 고른 날이 어떤 달(그 달)에 없을 때
export function needsLastDayNote(schedule) {
 if(schedule?.monthWeek !== undefined || !schedule?.monthDay) return false;
 if(schedule.frequency === 'yearly') return schedule.monthDay > (schedule.yearMonth === 2 ? 28 : [4,6,9,11].includes(schedule.yearMonth) ? 30 : 31);
 return schedule.frequency === 'monthly' && schedule.monthDay > 28;
}
export function recurrenceLabel(schedule) {
 if(schedule?.frequency==='monthly'||schedule?.frequency==='yearly')return monthlyRuleText(schedule);
 const days=[1,2,3,4,5,6,0].filter(d=>schedule?.days?.includes(d));
 if(days.length===7)return '매일';
 if(days.join(',')==='1,2,3,4,5')return '평일';
 if(days.join(',')==='6,0')return '주말';
 return days.length ? '매주 '+days.map(d=>['일','월','화','수','목','금','토'][d]).join('·')+'요일' : '반복';
}
export function recurrenceSummary(t,today) {
 const label=recurrenceLabel(t.schedule);
 const short=date=>Number(date.slice(5,7))+'/'+Number(date.slice(8,10));
 if(label==='매일')return label+(t.schedule.start>today?' · 시작 '+short(t.schedule.start):'');
 return label+(t.nextDate?' · 다음 '+short(t.nextDate):'');
}

// ---- 반복 첫 회차(예정일 선택 창, 할 일 입력칸 태그). 데몬 todo-schedule.ts 의 scheduleMatchesDay, repeatWorkDay 와 같은 규칙 ----
const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function repeatMatches(s, day) {
 if (day < s.start || day > s.end) return false;
 const date = new Date(day + 'T12:00:00Z');
 if (s.frequency === 'yearly' && date.getUTCMonth() + 1 !== s.yearMonth) return false;
 if (s.frequency === 'monthly' || s.frequency === 'yearly') {
  if (s.monthWeek !== undefined) {
   if (date.getUTCDay() !== s.monthWeekday) return false;
   return s.monthWeek === -1 ? addDays(day, 7).slice(5, 7) !== day.slice(5, 7) : Math.ceil(date.getUTCDate() / 7) === s.monthWeek;
  }
  const last = new Date(date); last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return date.getUTCDate() === Math.min(s.monthDay, last.getUTCDate());
 }
 return !!s.days?.includes(date.getUTCDay());
}
// 쉬는 날이면 앞 근무일로(요일을 직접 고른 규칙의 비근무 요일은 그대로, 시작일이나 오늘 앞으로는 못 당기면 다음 근무일)
export function repeatWorkDay(s, day, cal, from) {
 if (!cal) return day;
 const isWork = (d) => cal.workDays.includes(new Date(d + 'T12:00:00Z').getUTCDay()) && !cal.offDates.includes(d);
 if (isWork(day)) return day;
 const picked = (s.frequency !== 'monthly' && s.frequency !== 'yearly') || s.monthWeek !== undefined;
 if (picked && !cal.workDays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) return day;
 const floor = from > s.start ? from : s.start;
 for (let d = addDays(day, -1), i = 0; i < 31 && d >= floor; d = addDays(d, -1), i++) if (isWork(d)) return d;
 for (let d = addDays(day, 1), i = 0; i < 31 && d <= s.end; d = addDays(d, 1), i++) if (isWork(d)) return d;
 return day;
}
// 첫 회차: 시작일부터 규칙에 맞는 첫날(ruleDate)과 쉬는 날을 피해 옮긴 날(date). 기간 안에 없으면 null
export function firstRepeat(s, cal, today) {
 for (let d = s.start, i = 0; i < 400 && d <= s.end; d = addDays(d, 1), i++) if (repeatMatches(s, d)) return { ruleDate: d, date: repeatWorkDay(s, d, cal, today) };
 return null;
}
