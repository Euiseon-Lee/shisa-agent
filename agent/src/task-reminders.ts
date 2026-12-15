import type {Store,Todo} from './store.ts';
import {todayReminderOf, type TodayReminder} from './daily-plan.ts';
import {workHoursOf,minutesOf,isWorkDay,deadlineAlertDays,LEAVE_BEFORE_MIN} from './work-hours.ts';
import {localDate} from './calendar.ts';
import {addScheduleDays,scheduledViewDate} from './todo-schedule.ts';
import {todoListMd, type TodoLike, type TodoDateTone} from './reactions.ts';
import {language} from './lang.ts';
import {randomUUID} from 'node:crypto';

export type TaskReminderKind='start'|'end'|'midday';
type ReminderConfig={todayReminder?:TodayReminder;workStart?:string;workEnd?:string;workDays?:number[];offDays?:unknown};
// 할 일 알림의 기준일: 기간 업무는 시작 전이면 시작일, 이미 시작했으면 종료일(마감) — 시작한 뒤에 건 알림이 영영 안 울리던 것
export function reminderBase(t:Pick<Todo,'schedule'|'scheduledDate'>,day:string):string|undefined {
 if(t.schedule?.mode==='range') return day<=t.schedule.start?t.schedule.start:t.schedule.end;
 return t.scheduledDate;
}
export type TaskNotice={id:string;text:string;detail:string;kind:'todo';ttlMs:number;open:{section:'todos';id?:string}};

// Claims live in the same database as occurrences. Restarting or reconnecting the
// overlay cannot replay an already delivered slot. Preview never claims a slot.
export class TaskReminders {
 private store:Store;
 private now:()=>Date;
 constructor(store:Store,now:()=>Date=()=>new Date()) {
  this.store=store;this.now=now;
  store.db.exec('CREATE TABLE IF NOT EXISTS task_reminder_claims (key TEXT PRIMARY KEY, day TEXT NOT NULL)');
 }
 private claim(key:string,day:string) {
  return this.store.db.prepare('INSERT OR IGNORE INTO task_reminder_claims(key,day) VALUES (?,?)').run(key,day).changes>0;
 }
 private tasks(day:string):Todo[] {
  return this.store.openTodos().filter(t=>!!t.scheduledDate).map(t=>({...t,scheduledDate:scheduledViewDate(t.schedule,t.scheduledDate,day)}))
   .sort((a,b)=>a.scheduledDate!.localeCompare(b.scheduledDate!));
 }
 preview(kind:TaskReminderKind):TaskNotice {
  const notice=this.summary(kind,localDate(this.now()),this.tasks(localDate(this.now())),true)!;
  return {...notice,id:notice.id+':'+randomUUID()};
 }
 private summary(kind:TaskReminderKind,day:string,tasks:Todo[],preview=false):TaskNotice|null {
  const ja=language()==='ja';
  // 「업무 시작 시 할 일 3개」「퇴근 전 확인할 일 2개」(퇴근 전에는 내일 할 일도 들어가서 「확인할 일」)
  const when=ja?{start:'業務開始時',end:'退勤前',midday:'業務中'}:{start:'업무 시작 시',end:'퇴근 전',midday:'업무 중'};
  const noun=ja?{start:'タスク',end:'確認するタスク',midday:'タスク'}:{start:'할 일',end:'확인할 일',midday:'할 일'};
  const tomorrow=addScheduleDays(day,1);
  const items=tasks.filter(t=>t.scheduledDate! <= (kind==='end'?tomorrow:day));
  const count=items.length;
  if(!count&&!preview)return null;
  return {id:`task-summary:${kind}:${day}${preview?':preview':''}`,kind:'todo',ttlMs:60e3,open:{section:'todos'},
   text:(preview?(ja?'[プレビュー] ':'[미리보기] '):'')+(count?(ja?`${when[kind]}の${noun[kind]} ${count}件`:`${when[kind]} ${noun[kind]} ${count}개`):(ja?`${when[kind]}の予定はありません。`:`${when[kind]} 예정된 할 일이 없어요.`)),
   detail:this.details(items,t=>t.scheduledDate!<day?'red':t.scheduledDate===day?'purple':'blue') || (ja?'予定のあるタスクを表示します。':'예정일이 있는 할 일을 표시합니다.')};
 }
 private details(tasks:Todo[],tone?:TodoDateTone | ((item:TodoLike)=>TodoDateTone)) {
  return todoListMd(tasks.map(t=>({...t,title:(t.dateKind==='recommended'?(language()==='ja'?'[推奨対応日] ':'[권장 처리일] '):'')+t.title})),'user',tasks.length,true,tone);
 }
 tick(config:ReminderConfig):TaskNotice[] {
  const cfg=todayReminderOf(config.todayReminder);
  if(cfg.mode==='off')return [];
  const now=this.now(),day=localDate(now),minute=now.getHours()*60+now.getMinutes();
  const wh=workHoursOf(config as Record<string,unknown>),start=minutesOf(wh.workStart),end=minutesOf(wh.workEnd);
  const tasks=this.tasks(day),out:TaskNotice[]=[];
  const fire=(kind:TaskReminderKind,key:string)=>{
   if(this.claim(`${day}:${key}`,day)) {const notice=this.summary(kind,day,tasks);if(notice)out.push(notice);}
  };
  if(isWorkDay(wh,day) && minute>=start && minute<end) { // 일하는 날(공휴일·쉬는 날 빼고, work-hours.ts)
   const leaving=minute>=Math.max(start,end-LEAVE_BEFORE_MIN);
   if(leaving && cfg.workEnd) fire('end','end');
   else if(!leaving && cfg.workStart) fire('start','start');
   if(cfg.midday && !leaving) {
    const slots=cfg.times.filter(time=>{const at=minutesOf(time);return at>=start && at<end-LEAVE_BEFORE_MIN && minute>=at && minute-at<5;});
    const interval=cfg.everyHours*60;
    if(interval>0 && minute>=start+interval) {
     const slot=Math.floor((minute-start)/interval),at=start+slot*interval;
     if(minute-at<5)slots.push(`every:${slot}`);
    }
    // A start summary already covers these tasks at the same tick.
    let claimed=false;
    for(const slot of slots) claimed=this.claim(`${day}:midday:${slot}`,day)||claimed;
    if(claimed&&!out.length) {const notice=this.summary('midday',day,tasks);if(notice)out.push({...notice,id:notice.id+':'+slots.join(',')});}
   }
  }
  // 마감 알림(그때까지 끝낼 일, dateHint.deadline): 영업일 기준 3영업일 전, 전 영업일, 당일. 그날 근무 시간 안 첫 확인 때 한 번
  if(isWorkDay(wh,day) && minute>=start && minute<end) {
   const ja=language()==='ja',due:{t:Todo;label:string}[]=[];
   for(const t of this.store.openTodos()) {
    if(!t.dateHint?.deadline)continue;
    const deadline=t.schedule?.mode==='range'?t.schedule.end:t.scheduledDate;
    if(!deadline||deadline<day)continue;
    const at=deadlineAlertDays(wh,deadline);
    if(!at)continue;
    const tier=at.anchor===day&&cfg.deadline0?0:at.before1===day&&cfg.deadline1?1:at.before3===day&&cfg.deadline3?3:null;
    if(tier===null||!this.claim(`deadline:${t.id}:${deadline}:${tier}`,day))continue;
    const label=tier===3?(ja?'締め切り3営業日前':'마감 3영업일 전'):tier===1?(ja?'次の営業日が締め切り':'다음 영업일 마감'):at.anchor===deadline?(ja?'今日が締め切り':'오늘 마감'):(ja?'締め切り前の最終営業日':'마감 전 마지막 영업일');
    due.push({t,label});
   }
   // 같은 확인에서 업무 시작 요약이 나가면 그 말풍선에 붙인다(출근 시각에 말풍선 두 개가 뜨지 않게).
   // 목록은 하나로: 요약에 이미 있는 할 일은 제목 앞에 [마감]만 붙이고, 없는 마감 할 일만 뒤에 더한다
   const start=out.find(n=>n.id.startsWith('task-summary:start:'));
   if(due.length && start) {
    start.text+=ja?`、締め切り ${due.length}件`:`, 마감 ${due.length}개`;
    const mark=ja?'[締め切り] ':'[마감] ',ids=new Set(due.map(x=>x.t.id));
    const listed=tasks.filter(t=>t.scheduledDate!<=day);
    const rows=[...listed,...due.map(x=>x.t).filter(t=>!listed.some(l=>l.id===t.id))].map(t=>ids.has(t.id)?{...t,title:mark+t.title}:t);
    start.detail=this.details(rows,t=>t.scheduledDate!<day?'red':t.scheduledDate===day?'purple':'blue');
   } else if(due.length) {
    const one=due.length===1;
    out.push({id:`task-deadline:${day}:${due.map(x=>x.t.id).join(',')}`,kind:'todo',ttlMs:60e3,open:{section:'todos',...(one?{id:due[0].t.id}:{})},
     text:one?`${due[0].label} 〈${due[0].t.title}〉`:(ja?`締め切り通知 ${due.length}件`:`마감 알림 ${due.length}개`),
     detail:this.details(due.map(x=>({...x.t,title:`[${x.label}] ${x.t.title}`})))});
   }
  }
  for(const t of tasks) {
   if(!t.reminder)continue;
   const base=reminderBase(t,day);
   if(!base || addScheduleDays(base,-t.reminder.daysBefore)!==day)continue;
   const at=minutesOf(t.reminder.time);
   if(minute<at || minute-at>=5)continue;
   if(!this.claim(`item:${t.id}:${base}:${t.reminder.daysBefore}:${t.reminder.time}`,day))continue;
   const ja=language()==='ja';
   out.push({id:`task-item:${t.id}:${base}:${t.reminder.daysBefore}:${t.reminder.time}`,kind:'todo',ttlMs:60e3,open:{section:'todos',id:t.id},
    text:(t.dateKind==='recommended'?(ja?'推奨対応日':'권장 처리일'):(t.reminder.daysBefore?(ja?'明日の予定':'내일 예정'):(ja?'今日の予定':'오늘 예정')))+` 〈${t.title}〉`,detail:this.details([t])});
  }
  this.store.db.prepare('DELETE FROM task_reminder_claims WHERE day < ?').run(addScheduleDays(day,-90));
  return out;
 }
}
