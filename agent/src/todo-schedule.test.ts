import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store,kstDay} from './store.ts';
import {addScheduleDays,parseSchedule,scheduleMatchesDay,repeatWorkDay,type TodoSchedule} from './todo-schedule.ts';
import {isWorkDay} from './work-hours.ts';
import {parseNew,parsePatch} from './todos.ts';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const today=kstDay(new Date().toISOString());
const repeat=(end=addScheduleDays(today,14)):TodoSchedule=>({mode:'repeat',start:today,end,days:[0,1,2,3,4,5,6]});
const monthly=(start='2028-01-01',end='2028-12-31',monthDay=31):TodoSchedule=>({mode:'repeat',frequency:'monthly',monthDay,start,end});

test('monthly API: validates the day, preserves old weekly schedules and clamps short months',()=>{
 assert.deepEqual(parseSchedule(monthly()),monthly());
 assert.deepEqual(parseSchedule(repeat()),repeat());
 assert.ok(parseNew({title:'월말 정산',schedule:monthly()}).ok);
 for(const monthDay of [0,32,1.5,'15',null,undefined])assert.equal(parsePatch({schedule:{...monthly(),monthDay}}).ok,false);
 assert.equal(parsePatch({schedule:{...monthly(),frequency:'yearly'}}).ok,false);
 for(const date of ['2028-01-31','2028-02-29','2028-04-30'])assert.equal(scheduleMatchesDay(monthly(),date),true);
 for(const date of ['2028-01-30','2028-02-28','2029-01-31'])assert.equal(scheduleMatchesDay(monthly(),date),false);
 assert.equal(scheduleMatchesDay(monthly('2027-01-01','2027-12-31'),'2027-02-28'),true);
});

test('monthly occurrences survive restart, complete independently and never regenerate deleted dates',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2027-12-01T03:00:00Z')});
 const file=join(mkdtempSync(join(tmpdir(),'shisa-monthly-')),'test.db');
 let s=new Store(file);
 const first=s.addTodo({title:'월말 정산',schedule:monthly()});
 assert.equal(first.scheduledDate,'2028-01-31');
 s.materializeRepeats('2028-03-31');
 assert.deepEqual(s.openTodos().map(t=>t.scheduledDate).sort(),['2028-01-31','2028-02-29','2028-03-31','2028-04-30']);
 s.editTodo(first.id,{status:'done'});
 const feb=s.openTodos().find(t=>t.scheduledDate==='2028-02-29')!;
 s.trashTodo(feb.id);s.deleteTodo(feb.id);s.db.close();s=new Store(file);
 s.materializeRepeats('2028-03-31');
 assert.equal(s.getTodo(first.id)?.status,'done');
 assert.equal(s.openTodos().some(t=>t.scheduledDate==='2028-02-29'),false);
 const count=s.openTodos().length;
 s.stopRepeating(first.id);s.materializeRepeats('2028-10-01');
 assert.equal(s.openTodos().length,count);s.db.close();
});

test('monthly schedule edits preserve completed and in-progress occurrences; invalid range rolls back',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2027-12-01T03:00:00Z')});
 const s=new Store(':memory:');
 const first=s.addTodo({title:'월간 업무',schedule:monthly()});
 s.materializeRepeats('2028-03-01');
 const feb=s.openTodos().find(t=>t.scheduledDate==='2028-02-29')!;
 const march=s.openTodos().find(t=>t.scheduledDate==='2028-03-31')!;
 s.editTodo(first.id,{status:'done'});s.editTodo(march.id,{doing:true});
 s.editTodo(feb.id,{schedule:monthly('2028-01-01','2028-12-31',15)});
 assert.equal(s.getTodo(first.id)?.status,'done');
 assert.equal(s.getTodo(march.id)?.doing,true);
 assert.equal(s.getTodo(feb.id)?.scheduledDate,'2028-03-15');
 const before=s.openTodos().map(t=>t.id).sort();
 assert.throws(()=>s.editTodo(feb.id,{schedule:monthly('2028-03-01','2028-03-02',31)}));
 assert.deepEqual(s.openTodos().map(t=>t.id).sort(),before);s.db.close();
});
test('API validates schedule dates, weekdays and accepts unbounded repeat sentinel',()=>{
 assert.ok(parseNew({title:'study',schedule:repeat()}).ok);
 assert.ok(parseNew({title:'study',schedule:repeat('9999-12-31')}).ok);
 for(const schedule of [{...repeat(),end:today},{...repeat(),days:[]},{...repeat(),days:[7]},{...repeat(),start:'2026-02-30'}])assert.equal(parsePatch({schedule}).ok,false);
 assert.equal(parseSchedule(null),null);
});
test('range is one task on every included date, completes once, reopens with schedule intact',()=>{
 const s=new Store(':memory:');
 const task=s.addTodo({title:'CAD',schedule:{mode:'range',start:today,end:addScheduleDays(today,14)}});
 assert.equal(s.openTodos().length,1);
 for(let i=0;i<=14;i++)assert.equal(s.todayTodos(addScheduleDays(today,i)).filter(t=>t.status==='open')[0]?.id,task.id);
 s.editTodo(task.id,{status:'done'});
 assert.equal(s.openTodos().length,0);
 assert.equal(s.todayTodos(addScheduleDays(today,1)).length,0);
 assert.equal(s.recentlyDone('2000-01-01').length,1);
 s.editTodo(task.id,{status:'open'});assert.equal(s.openTodos()[0].schedule?.mode,'range');
 s.editTodo(task.id,{schedule:null,scheduledDate:null});assert.equal(s.getTodo(task.id)?.schedule,undefined);assert.equal(s.getTodo(task.id)?.scheduledDate,undefined);s.db.close();
});
test('repeat instances complete, reopen, trash and purge independently without regeneration',()=>{
 const s=new Store(':memory:');const first=s.addTodo({title:'practice',schedule:repeat()});
 const tasks=s.openTodos();assert.equal(tasks.length,15);assert.equal(new Set(tasks.map(t=>t.id)).size,15);
 s.editTodo(first.id,{status:'done'});assert.equal(s.openTodos().length,14);
 s.editTodo(first.id,{status:'open'});assert.equal(s.openTodos().length,15);
 s.trashTodo(first.id);s.deleteTodo(first.id);s.materializeRepeats();assert.equal(s.openTodos().length,14);
 s.editTodo(tasks[1].id,{doing:true});assert.equal(s.getTodo(tasks[2].id)?.doing,undefined);s.db.close();
});
test('weekday selection, rolling generation, restart and stopping preserve history',()=>{
 const p=join(mkdtempSync(join(tmpdir(),'shisa-repeat-')),'test.db');
 let s=new Store(p);const task=s.addTodo({title:'work',schedule:{...repeat('9999-12-31'),days:[1,2,3,4,5]}});
 assert.ok(s.openTodos().length<=11);assert.ok(s.openTodos().every(t=>[1,2,3,4,5].includes(new Date(t.scheduledDate!+'T12:00:00Z').getUTCDay())));
 const ids=s.openTodos().map(t=>t.id);s.db.close();s=new Store(p);assert.deepEqual(s.openTodos().map(t=>t.id),ids);
 s.materializeRepeats(addScheduleDays(today,30));const count=s.openTodos().length;assert.ok(count>ids.length);
 s.editTodo(task.id,{stopRepeat:true});s.materializeRepeats(addScheduleDays(today,60));assert.equal(s.openTodos().length,count);s.db.close();
});
test('editing a repeated schedule preserves completed and in-progress occurrences without duplicates',()=>{
 const s=new Store(':memory:');const first=s.addTodo({title:'repeat',schedule:repeat()});const tasks=s.openTodos();
 s.editTodo(first.id,{status:'done'});s.editTodo(tasks[3].id,{doing:true});
 const current=tasks[1];s.editTodo(current.id,{schedule:repeat(addScheduleDays(today,20))});
 assert.equal(s.getTodo(first.id)?.status,'done');assert.equal(s.getTodo(tasks[3].id)?.doing,true);
 const all=[...s.openTodos(),...s.doneTodos(100)];
 assert.equal(all.filter(t=>t.scheduledDate===today).length,1);
 assert.equal(all.filter(t=>t.scheduledDate===tasks[3].scheduledDate).length,1);
 assert.equal(s.getTodo(current.id)?.scheduledDate,current.scheduledDate);s.db.close();
});
test('invalid recurrence edit rolls back existing series and occurrences',()=>{
 const s=new Store(':memory:');const t=s.addTodo({title:'repeat',schedule:repeat()});const ids=s.openTodos().map(x=>x.id);
 const weekday=new Date(today+'T12:00:00Z').getUTCDay();
 assert.throws(()=>s.editTodo(t.id,{schedule:{mode:'repeat',start:today,end:addScheduleDays(today,1),days:[(weekday+3)%7]}}));
 assert.deepEqual(s.openTodos().map(x=>x.id),ids);s.db.close();
});

// 매월 요일 기준: 둘째 주 화요일 · 마지막 주 금요일(다섯째 주가 있는 달은 다섯째) · 날짜 기준과 함께 못 씀
const byWeekday=(monthWeek:number,monthWeekday:number,start='2028-01-01',end='2028-12-31'):TodoSchedule=>({mode:'repeat',frequency:'monthly',monthWeek,monthWeekday,start,end});
test('monthly by weekday: validates week and weekday, never mixes with monthDay',()=>{
 assert.deepEqual(parseSchedule(byWeekday(2,2)),byWeekday(2,2));
 assert.deepEqual(parseSchedule(byWeekday(-1,5)),byWeekday(-1,5));
 for(const bad of [{monthWeek:5},{monthWeek:0},{monthWeek:'2'},{monthWeekday:7},{monthWeekday:-1},{monthWeekday:undefined},{monthDay:15}])
  assert.equal(parsePatch({schedule:{...byWeekday(2,2),...bad}}).ok,false,JSON.stringify(bad));
 assert.equal(parsePatch({schedule:{mode:'repeat',frequency:'monthly',start:'2028-01-01',end:'2028-12-31'}}).ok,false,'기준이 하나도 없으면');
});
test('monthly by weekday: Nth and last weekday of each month',()=>{
 const second=byWeekday(2,2); // 둘째 주 화요일
 for(const d of ['2028-01-11','2028-02-08','2028-03-14'])assert.equal(scheduleMatchesDay(second,d),true,d);
 for(const d of ['2028-01-04','2028-01-18','2028-02-01','2028-02-15'])assert.equal(scheduleMatchesDay(second,d),false,d);
 const lastFri=byWeekday(-1,5,'2027-01-01'); // 마지막 주 금요일
 assert.equal(scheduleMatchesDay(lastFri,'2028-02-25'),true);
 assert.equal(scheduleMatchesDay(lastFri,'2027-02-26'),true);
 assert.equal(scheduleMatchesDay(lastFri,'2028-02-18'),false);
 const lastTue=byWeekday(-1,2); // 화요일이 다섯 번인 달은 다섯째가 마지막
 assert.equal(scheduleMatchesDay(lastTue,'2028-02-29'),true);
 assert.equal(scheduleMatchesDay(lastTue,'2028-02-22'),false);
 assert.equal(scheduleMatchesDay(byWeekday(4,2),'2028-02-22'),true,'넷째 주는 다섯째가 있어도 넷째');
});
test('monthly by weekday: the next occurrence up to 35 days away is generated',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2028-12-20T03:00:00Z')});
 const s=new Store(':memory:');
 const first=s.addTodo({title:'첫째 주 월요일 회의',schedule:byWeekday(1,1,'2029-01-01','2029-12-31')});
 assert.equal(first.scheduledDate,'2029-01-01');
 s.materializeRepeats('2029-01-01');
 assert.deepEqual(s.openTodos().map(t=>t.scheduledDate).sort(),['2029-01-01','2029-02-05'],'1/1 → 2/5 는 35일 뒤');
 s.db.close();
});

// 반복 규칙 바꾸기: 매주 → 매월 요일 → 매월 날짜 → 매주. 끝낸 회차·하는 중인 회차는 남고, 같은 날 중복이나 끝낸 회차 재생성이 없어야 한다
test('editing a series between weekly, monthly-by-weekday and monthly-by-date keeps history without duplicates',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2028-01-02T03:00:00Z')});
 const s=new Store(':memory:');
 const open=()=>s.openTodos().filter(t=>t.title==='정기 업무');
 const dates=()=>open().map(t=>t.scheduledDate!).sort();
 const noDup=()=>{const all=[...open(),...s.doneTodos(100)].map(t=>t.scheduledDate);assert.equal(new Set(all).size,all.length,'같은 날 중복: '+all.sort().join(','));};
 // 매주 월·수·금
 const first=s.addTodo({title:'정기 업무',schedule:{mode:'repeat',start:'2028-01-03',end:'2028-06-30',days:[1,3,5]}});
 assert.equal(first.scheduledDate,'2028-01-03');
 s.editTodo(first.id,{status:'done'});
 const fri=open().find(t=>t.scheduledDate==='2028-01-07')!;s.editTodo(fri.id,{doing:true});
 const wed=open().find(t=>t.scheduledDate==='2028-01-05')!;
 // 매주 → 매월 둘째 주 화요일
 s.editTodo(wed.id,{schedule:byWeekday(2,2,'2028-01-03','2028-06-30')});
 assert.equal(s.getTodo(first.id)?.status,'done','끝낸 회차는 그대로');
 assert.equal(s.getTodo(fri.id)?.doing,true,'하는 중인 회차는 그대로');
 assert.equal(s.getTodo(wed.id)?.scheduledDate,'2028-01-11','고친 할 일은 첫 둘째 화요일로');
 assert.deepEqual(dates().filter(d=>d!=='2028-01-07'),['2028-01-11','2028-02-08'],'매주 회차는 사라지고 둘째 화요일만(첫 회차부터 35일 앞까지)');
 noDup();
 // 1/11 을 끝내고 한참 뒤까지 만들어도 끝낸 날은 다시 안 생긴다
 s.editTodo(wed.id,{status:'done'});
 s.materializeRepeats('2028-03-01');
 assert.deepEqual(dates().filter(d=>d!=='2028-01-07'),['2028-02-08','2028-03-14']);
 noDup();
 // 매월 요일 → 매월 31일(2월은 29일)
 const feb=open().find(t=>t.scheduledDate==='2028-02-08')!;
 s.editTodo(feb.id,{schedule:monthly('2028-01-03','2028-06-30',31)});
 assert.equal(s.getTodo(feb.id)?.scheduledDate,'2028-02-29');
 assert.ok(!dates().includes('2028-03-14'),'이전 규칙의 회차는 지운다');
 assert.equal(s.getTodo(wed.id)?.status,'done','이전 규칙에서 끝낸 회차는 남는다');
 noDup();
 // 매월 → 매주 화요일
 s.editTodo(feb.id,{schedule:{mode:'repeat',start:'2028-02-01',end:'2028-06-30',days:[2]}});
 assert.ok(dates().filter(d=>d!=='2028-01-07').every(d=>new Date(d+'T12:00:00Z').getUTCDay()===2),dates().join(','));
 assert.equal(s.getTodo(feb.id)?.schedule?.frequency,undefined,'매주로 돌아가면 매월 값이 남지 않는다');
 assert.equal(s.getTodo(feb.id)?.schedule?.monthDay,undefined);
 noDup();
 s.db.close();
});

// 쉬는 날이면 앞 근무일로: 공휴일(KR_HOLIDAYS), 설정한 쉬는 날, 근무 요일이 아닌 날
const WC={workDays:[1,2,3,4,5],offDays:['2027-01-15']};
const isWork=(d:string)=>isWorkDay(WC,d);
test('repeatWorkDay: holidays and off days move to the previous work day, picked weekend weekdays stay',()=>{
 const s=(rule:Partial<TodoSchedule>,start='2026-12-01'):TodoSchedule=>({mode:'repeat',start,end:'2028-12-31',...rule} as TodoSchedule);
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthWeek:4,monthWeekday:5}),'2026-12-25',isWork,WC.workDays,'2026-12-14'),'2026-12-24','성탄절(금) → 목');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthDay:15}),'2027-01-15',isWork,WC.workDays,'2026-12-14'),'2027-01-14','설정한 쉬는 날 → 전날');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthDay:16}),'2027-01-16',isWork,WC.workDays,'2026-12-14'),'2027-01-14','날짜 기준 토요일 → 금요일인데 쉬는 날이라 목요일');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthDay:1}),'2027-01-01',isWork,WC.workDays,'2026-12-14'),'2026-12-31','신정 → 전달 마지막 근무일');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthWeek:2,monthWeekday:2}),'2027-02-09',isWork,WC.workDays,'2026-12-14'),'2027-02-05','설날 연휴(토~화) → 그 앞 금요일');
 assert.equal(repeatWorkDay(s({days:[6]}),'2027-01-02',isWork,WC.workDays,'2026-12-14'),'2027-01-02','매주 토요일은 일부러 고른 요일이라 그대로');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthWeek:-1,monthWeekday:0}),'2026-12-27',isWork,WC.workDays,'2026-12-14'),'2026-12-27','마지막 주 일요일도 그대로');
 assert.equal(repeatWorkDay(s({days:[3]}),'2026-12-16',isWork,WC.workDays,'2026-12-14'),'2026-12-16','일하는 날은 그대로');
 assert.equal(repeatWorkDay(s({frequency:'monthly',monthDay:25},'2026-12-25'),'2026-12-25',isWork,WC.workDays,'2026-12-14'),'2026-12-28','시작일 앞으로는 못 당기니 다음 근무일');
});
test('repeats on days off: created on the previous work day, duplicates skipped, re-aligned when days off change',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2026-12-14T03:00:00Z')});
 const s=new Store(':memory:');
 const off:string[]=[];
 s.workCalendar=()=>({workDays:[1,2,3,4,5],offDays:off});
 // 매월 넷째 주 금요일: 12/25 성탄절 → 12/24
 const monthly=s.addTodo({title:'월간 보고',schedule:byWeekday(4,5,'2026-12-14','2027-12-31')});
 assert.equal(monthly.scheduledDate,'2026-12-24');
 assert.equal(s.getTodo(monthly.id)?.repeatOn,'2026-12-25');
 // 평일 반복: 12/25 는 12/24 와 겹치니 만들지 않는다
 s.addTodo({title:'평일 점검',schedule:{mode:'repeat',start:'2026-12-21',end:'2027-01-31',days:[1,2,3,4,5]}});
 const weekday=()=>s.openTodos().filter(t=>t.title==='평일 점검').map(t=>t.scheduledDate).sort();
 assert.deepEqual(weekday().slice(0,5),['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28']);
 // 나중에 12/23 을 쉬는 날로 설정: 평일 반복의 12/23 은 12/22 와 겹치니 지우고, 다른 회차는 그대로
 off.push('2026-12-23');
 s.materializeRepeats();
 assert.deepEqual(weekday().slice(0,4),['2026-12-21','2026-12-22','2026-12-24','2026-12-28']);
 // 12/24 를 쉬는 날로: 월간 보고(원래 12/25)는 12/22 로 다시 옮겨진다
 off.push('2026-12-24');
 s.materializeRepeats();
 assert.equal(s.getTodo(monthly.id)?.scheduledDate,'2026-12-22');
 // 쉬는 날을 빼면 원래 규칙대로 돌아온다(원래 날 12/25 는 여전히 공휴일이라 12/24)
 off.length=0;
 s.materializeRepeats();
 assert.equal(s.getTodo(monthly.id)?.scheduledDate,'2026-12-24');
 // 직접 날짜를 고친 회차는 다시 옮기지 않는다
 s.editTodo(monthly.id,{priority:1});
 off.push('2026-12-24');
 s.materializeRepeats();
 assert.equal(s.getTodo(monthly.id)?.scheduledDate,'2026-12-24','손댄 회차는 그대로');
 s.db.close();
});

// 매년 반복: 달 + 날짜 기준 또는 요일 기준. 2월 29일은 없는 해에 2월 28일. 다음 회차가 늘 있도록 1년 앞까지
const yearly=(rule:Partial<TodoSchedule>,start='2026-12-14',end='2030-12-31'):TodoSchedule=>({mode:'repeat',frequency:'yearly',start,end,...rule} as TodoSchedule);
test('yearly: validates month and basis, matches the month only',()=>{
 assert.deepEqual(parseSchedule(yearly({yearMonth:3,monthDay:15})),yearly({yearMonth:3,monthDay:15}));
 assert.deepEqual(parseSchedule(yearly({yearMonth:5,monthWeek:2,monthWeekday:0})),yearly({yearMonth:5,monthWeek:2,monthWeekday:0}));
 for(const bad of [{yearMonth:0,monthDay:1},{yearMonth:13,monthDay:1},{monthDay:1},{yearMonth:3},{yearMonth:3,monthDay:1,monthWeek:1,monthWeekday:1}])
  assert.equal(parsePatch({schedule:yearly(bad)}).ok,false,JSON.stringify(bad));
 const mar15=yearly({yearMonth:3,monthDay:15});
 assert.equal(scheduleMatchesDay(mar15,'2027-03-15'),true);
 assert.equal(scheduleMatchesDay(mar15,'2027-04-15'),false,'다른 달은 아니다');
 const feb29=yearly({yearMonth:2,monthDay:29});
 assert.equal(scheduleMatchesDay(feb29,'2027-02-28'),true,'윤년이 아니면 2/28');
 assert.equal(scheduleMatchesDay(feb29,'2028-02-29'),true);
 assert.equal(scheduleMatchesDay(feb29,'2028-02-28'),false);
 const mothers=yearly({yearMonth:5,monthWeek:2,monthWeekday:0}); // 5월 둘째 주 일요일
 assert.equal(scheduleMatchesDay(mothers,'2027-05-09'),true);
 assert.equal(scheduleMatchesDay(mothers,'2027-06-13'),false);
});
test('yearly: next year occurrence is created ahead, holidays move to the previous work day',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2026-12-14T03:00:00Z')});
 const s=new Store(':memory:');
 s.workCalendar=()=>({workDays:[1,2,3,4,5],offDays:[]});
 // 매년 3월 1일(삼일절): 2027-03-01 은 월요일 공휴일 → 2/26(금)
 const t=s.addTodo({title:'연간 점검',schedule:yearly({yearMonth:3,monthDay:1})});
 assert.equal(t.scheduledDate,'2027-02-26');
 assert.equal(s.getTodo(t.id)?.repeatOn,'2027-03-01');
 // 이번 회차 날이 되면 내년 회차(2028-03-01 수)도 이미 있다
 ctx.mock.timers.setTime(new Date('2027-02-26T03:00:00Z').getTime());s.materializeRepeats();
 assert.deepEqual(s.openTodos().filter(x=>x.title==='연간 점검').map(x=>x.scheduledDate).sort(),['2027-02-26','2028-03-01']);
 s.db.close();
});
