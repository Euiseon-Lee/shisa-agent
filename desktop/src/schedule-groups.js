import { t as pt } from './i18n.js';
// Local calendar dates; weeks run Monday through Sunday.
import { parseDay, addDays, weekRange } from './focus.js';
export function scheduleGroup(date, today) {
 if (!parseDay(date)) return 'undated';
 if (date < today) return 'overdue';
 if (date === today) return 'today';
 if (date === addDays(today,1)) return 'tomorrow';
 return date <= weekRange(today).to ? 'week' : 'later';
}
export function dateDistance(date, today) {
 if (!parseDay(date) || !parseDay(today)) return 6;
 for (let i=1;i<=6;i++) if (date <= addDays(today,i)) return i;
 return 6;
}
export function effectiveDate(t,today) { return t.schedule?.mode==='range' ? today<t.schedule.start?t.schedule.start:today>t.schedule.end?t.schedule.end:today : t.scheduledDate || null; }
export const scheduleOrder = (a,b) => (a.scheduleSort ?? Number.MAX_SAFE_INTEGER) - (b.scheduleSort ?? Number.MAX_SAFE_INTEGER);
export function reorderScheduleLocal(todos,id,beforeId,today) {
 const current=todos.find(t=>t.id===id); if(!current)return todos;
 const group=todos.filter(t=>effectiveDate(t,today)===effectiveDate(current,today)).sort(scheduleOrder);
 const rest=group.filter(t=>t.id!==id),at=beforeId==null?rest.length:rest.findIndex(t=>t.id===beforeId);
 if(at<0)return todos;
 const ranks=new Map([...rest.slice(0,at),current,...rest.slice(at)].map((t,i)=>[t.id,i]));
 return todos.map(t=>ranks.has(t.id)?{...t,scheduleSort:ranks.get(t.id)}:t);
}
export function scheduleKeyMove(todos,id,key,today) {
 if(!['ArrowUp','ArrowDown'].includes(key))return null;
 const cur=todos.find(t=>t.id===id); if(!cur)return null;
 const group=todos.filter(t=>effectiveDate(t,today)===effectiveDate(cur,today)).sort(scheduleOrder),i=group.findIndex(t=>t.id===id);
 if(key==='ArrowUp')return i>0?{beforeId:group[i-1].id}:null;
 return i<group.length-1?{beforeId:group[i+2]?.id??null}:null;
}
export function groupScheduledTodos(groups,today,recurring=[]) {
 const seen=new Set();
 const labels={overdue:pt("personal.미완료"),today:pt("personal.오늘"),tomorrow:pt('date.tomorrow'),week:pt("personal.이번주"),later:pt("personal.다음 주부터"),undated:pt("personal.일정 미정"),repeat:pt("personal.반복")};
 const buckets=Object.fromEntries(Object.keys(labels).map(k=>[k,[]]));
 // 매월, 매년 반복은 가장 가까운 열린 회차만 보인다(35일 앞까지 미리 만들어 두어 다음 달 회차가 같이 보이던 것). 끝내면 다음 회차가 나타난다.
 // 매일, 매주 반복은 그대로(어제 못 한 회차가 있어도 오늘 회차를 할 수 있게). 진행 중인 회차, 오늘이나 내일 회차는 늘 보인다(알림, 업무 시작 요약이 말하는 할 일이 목록에 있게)
 const open=[];
 for (const group of groups || []) for (const item of group.items || []) {
   if(item.status==='done' || item.done || seen.has(item.id))continue;
   seen.add(item.id);
   open.push({...item,scheduledDate:effectiveDate(item,today)});
 }
 const monthly=item=>item.seriesId && item.scheduledDate && ['monthly','yearly'].includes(item.schedule?.frequency);
 const sparse=item=>monthly(item) && !item.doing && item.scheduledDate>addDays(today,1);
 const nearest=new Map();
 for(const item of open) if(monthly(item)){const cur=nearest.get(item.seriesId);if(!cur||item.scheduledDate<cur.scheduledDate)nearest.set(item.seriesId,item);}
 for(const item of open) {
   if(sparse(item) && nearest.get(item.seriesId)!==item)continue;
   buckets[scheduleGroup(item.scheduledDate,today)].push(item);
 }
 buckets.repeat=recurring;
 return Object.entries(labels).filter(([k])=>buckets[k].length).map(([bucket,label])=>({bucket,label,
   items:buckets[bucket].sort((a,b)=>(a.scheduledDate||'').localeCompare(b.scheduledDate||'') || scheduleOrder(a,b))}));
}
