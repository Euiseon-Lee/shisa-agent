import { t, language } from './i18n.js';
// 요일 이름(지금 언어, 「화요일」·「火曜日」). 2026-11-22 는 일요일
export const weekdayLong = (d) => new Intl.DateTimeFormat(language() === 'ja' ? 'ja-JP' : 'ko-KR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 22 + d)));
// 매월 반복 글: 날짜 기준 「매월 15일」 · 요일 기준 「매월 둘째 주 화요일」·「매월 마지막 주 금요일」
export function monthlyRuleText(schedule) {
 if(schedule?.monthWeek !== undefined)return t('panel.repeat_monthly_weekday',{week:t(schedule.monthWeek===-1?'panel.repeat_week_last':`panel.repeat_week_${schedule.monthWeek}`),day:weekdayLong(schedule.monthWeekday)});
 return t('panel.repeat_monthly',{day:schedule?.monthDay});
}
export function recurrenceLabel(schedule) {
 if(schedule?.frequency==='monthly')return monthlyRuleText(schedule);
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
