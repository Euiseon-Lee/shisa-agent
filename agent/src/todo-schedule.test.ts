import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store,kstDay} from './store.ts';
import {addScheduleDays,parseSchedule,scheduleMatchesDay,type TodoSchedule} from './todo-schedule.ts';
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
