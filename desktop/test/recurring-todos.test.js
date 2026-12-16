import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dateTooltip} from '../src/todos.js';
import {recurrenceLabel,recurrenceSummary,firstRepeat} from '../src/recurring-todos.js';
import {groupScheduledTodos} from '../src/schedule-groups.js';
test('weekday labels and daily date suppression',()=>{
 for(const [days,label] of [[[1,2,3,4,5],'평일'],[[0,6],'주말'],[[0,1,2,3,4,5,6],'매일'],[[5],'매주 금요일'],[[5,1,3],'매주 월·수·금요일']])assert.equal(recurrenceLabel({days}),label);
 const daily={schedule:{days:[0,1,2,3,4,5,6],start:'2026-11-01'},nextDate:'2026-11-20'};
 assert.equal(recurrenceSummary(daily,'2026-11-19'),'매일');
 assert.equal(recurrenceSummary({...daily,schedule:{...daily.schedule,start:'2026-11-23'}},'2026-11-19'),'매일 · 시작 11/23');
 assert.equal(recurrenceSummary({...daily,schedule:{days:[5]}},'2026-11-19'),'매주 금요일 · 다음 11/20');
});
test('one recurring template after undated; actionable occurrences retained',()=>{
 const rows=[{id:'past',seriesId:'s',scheduledDate:'2026-11-18'},{id:'today',seriesId:'s',scheduledDate:'2026-11-19'},{id:'future',seriesId:'s',scheduledDate:'2026-11-20'},{id:'doing',seriesId:'s',scheduledDate:'2026-11-20',doing:true},{id:'stopped',seriesId:'old',scheduledDate:'2026-11-25'},{id:'none'}];
 const result=groupScheduledTodos([{items:rows}],'2026-11-19',[{id:'template',seriesId:'s'}]);
 assert.deepEqual(result.map(g=>g.bucket),['overdue','today','tomorrow','later','undated','repeat']);
 assert.deepEqual(result.flatMap(g=>g.items).map(t=>t.id),['past','today','future','doing','stopped','none','template']);
 assert.equal(groupScheduledTodos([{items:rows}],'2026-11-19').flatMap(g=>g.items).length,6);
});

test('PMS November 27 moves from tomorrow to today without duplicate occurrences',()=>{
 const item={id:'pms-27',seriesId:'pms',scheduledDate:'2026-11-27'};
 const rows=[{items:[item,item,{id:'weekly-26',scheduledDate:'2026-11-26',status:'done'}]}];
 assert.deepEqual(groupScheduledTodos(rows,'2026-11-26').map(g=>[g.bucket,g.items.length]),[['tomorrow',1]]);
 assert.deepEqual(groupScheduledTodos(rows,'2026-11-27').map(g=>[g.bucket,g.items.length]),[['today',1]]);
});
test('monthly repeat label, next date and tooltip explain the short-month policy',()=>{
 const schedule={mode:'repeat',frequency:'monthly',monthDay:31,start:'2028-01-01',end:'9999-12-31'};
 assert.equal(recurrenceLabel(schedule),'매월 31일');
 assert.equal(recurrenceSummary({schedule,nextDate:'2028-02-29'},'2028-02-01'),'매월 31일 · 다음 2/29');
 const tooltip=dateTooltip({schedule,scheduledDate:'2028-02-29'},'2028-02-01');
 assert.match(tooltip,/매월 31일/);assert.match(tooltip,/말일/);assert.match(tooltip,/종료일 없음/);
});
test('monthly by weekday: label and tooltip (no short-month note), short-month note only for 29~31',()=>{
 const wd={mode:'repeat',frequency:'monthly',monthWeek:2,monthWeekday:2,start:'2028-01-01',end:'9999-12-31'};
 assert.equal(recurrenceLabel(wd),'매월 둘째 주 화요일');
 assert.equal(recurrenceLabel({...wd,monthWeek:-1,monthWeekday:5}),'매월 마지막 주 금요일');
 const tip=dateTooltip({schedule:wd,scheduledDate:'2028-01-11'},'2028-01-01');
 assert.match(tip,/매월 둘째 주 화요일/);assert.doesNotMatch(tip,/말일/);
 assert.doesNotMatch(dateTooltip({schedule:{mode:'repeat',frequency:'monthly',monthDay:15,start:'2028-01-01',end:'9999-12-31'},scheduledDate:'2028-01-15'},'2028-01-01'),/말일/);
});
// 첫 회차와 쉬는 날 옮기기(데몬 todo-schedule.ts 와 같은 결과여야 한다)
test('firstRepeat: first occurrence from the start date, moved to the previous work day on days off',()=>{
 const cal={workDays:[1,2,3,4,5],offDates:['2026-12-25','2027-01-01','2027-01-15']};
 const r=(rule,start='2026-12-14',end='2028-12-30')=>({mode:'repeat',start,end,...rule});
 assert.deepEqual(firstRepeat(r({frequency:'monthly',monthWeek:4,monthWeekday:5}),cal,'2026-12-14'),{ruleDate:'2026-12-25',date:'2026-12-24'});
 assert.deepEqual(firstRepeat(r({frequency:'monthly',monthWeek:4,monthWeekday:4}),cal,'2026-12-14'),{ruleDate:'2026-12-24',date:'2026-12-24'});
 assert.deepEqual(firstRepeat(r({days:[4]}),cal,'2026-12-14'),{ruleDate:'2026-12-17',date:'2026-12-17'});
 assert.deepEqual(firstRepeat(r({frequency:'monthly',monthDay:10}),cal,'2026-12-14'),{ruleDate:'2027-01-10',date:'2027-01-08'},'일요일 → 금요일');
 assert.deepEqual(firstRepeat(r({days:[6]}),cal,'2026-12-14'),{ruleDate:'2026-12-19',date:'2026-12-19'},'토요일을 고른 반복은 그대로');
 assert.deepEqual(firstRepeat(r({frequency:'monthly',monthDay:10}),undefined,'2026-12-14'),{ruleDate:'2027-01-10',date:'2027-01-10'},'달력이 없으면 옮기지 않는다');
 assert.equal(firstRepeat(r({days:[4]},'2026-12-14','2026-12-16'),cal,'2026-12-14'),null);
});
test('date tooltip explains a repeat occurrence moved off a day off',()=>{
 const s={mode:'repeat',frequency:'monthly',monthWeek:4,monthWeekday:5,start:'2026-12-14',end:'2028-12-30'};
 const tip=dateTooltip({schedule:s,scheduledDate:'2026-12-24',repeatOn:'2026-12-25'},'2026-12-14');
 assert.match(tip,/쉬는 날이라 앞 근무일로 당겼어요\. \(원래 2026\/12\/25 \(금\)\)/);
 assert.doesNotMatch(dateTooltip({schedule:s,scheduledDate:'2027-01-22'},'2026-12-14'),/쉬는 날이라/);
});
test('yearly: labels, last-day note only when the day is missing, first occurrence moved off holidays',()=>{
 const y=(rule)=>({mode:'repeat',frequency:'yearly',start:'2026-12-14',end:'2030-12-31',...rule});
 assert.equal(recurrenceLabel(y({yearMonth:3,monthDay:15})),'매년 3월 15일');
 assert.equal(recurrenceLabel(y({yearMonth:5,monthWeek:2,monthWeekday:0})),'매년 5월 둘째 주 일요일');
 assert.match(dateTooltip({schedule:y({yearMonth:2,monthDay:29}),scheduledDate:'2027-02-26'},'2026-12-14'),/없는 해에는 그달 말일/);
 assert.doesNotMatch(dateTooltip({schedule:y({yearMonth:3,monthDay:31}),scheduledDate:'2027-03-31'},'2026-12-14'),/말일/);
 assert.match(dateTooltip({schedule:y({yearMonth:4,monthDay:31}),scheduledDate:'2027-04-30'},'2026-12-14'),/없는 해에는 그달 말일/);
 const cal={workDays:[1,2,3,4,5],offDates:['2027-03-01']};
 assert.deepEqual(firstRepeat(y({yearMonth:3,monthDay:1}),cal,'2026-12-14'),{ruleDate:'2027-03-01',date:'2027-02-26'});
 assert.deepEqual(firstRepeat(y({yearMonth:12,monthDay:20}),cal,'2026-12-14'),{ruleDate:'2026-12-20',date:'2026-12-18'},'일요일 → 금요일');
});

test('매월 반복은 가장 가까운 열린 회차만, 끝내면 다음 회차가 보인다',()=>{
 const m={mode:'repeat',start:'2026-12-14',end:'2028-12-30',frequency:'monthly',monthWeek:4,monthWeekday:5};
 const rows=[{id:'dec',seriesId:'exp',schedule:m,scheduledDate:'2026-12-24'},{id:'jan',seriesId:'exp',schedule:m,scheduledDate:'2027-01-22'},{id:'other',seriesId:'pms',schedule:m,scheduledDate:'2026-12-24'}];
 const ids=(r)=>groupScheduledTodos([{items:r}],'2026-12-16').flatMap(g=>g.items).map(t=>t.id);
 assert.deepEqual(ids(rows),['dec','other']);
 assert.deepEqual(ids([{...rows[0],status:'done'},rows[1],rows[2]]),['other','jan']);
 assert.deepEqual(ids([rows[0],{...rows[1],doing:true}]),['dec','jan'],'진행 중인 회차는 보인다');
});

test('반복 회차 건너뛰기와 원장 수정 패치는 IPC 에서 모양만 걸러 넘긴다',async()=>{
 const {sanitizeTodoPatch}=await import('../src/todos.js');
 assert.deepEqual(sanitizeTodoPatch({skip:true}),{skip:true});
 assert.deepEqual(sanitizeTodoPatch({skip:'yes'}),null);
 assert.deepEqual(sanitizeTodoPatch({series:{title:'경비청구',priority:1,note:null,link:'https://x',reminder:{time:'09:00',daysBefore:1},schedule:{mode:'repeat',start:'2026-12-16',end:'2028-12-30',frequency:'monthly',monthDay:25},bogus:1}}),
  {series:{title:'경비청구',priority:1,note:null,link:'https://x',reminder:{time:'09:00',daysBefore:1},schedule:{mode:'repeat',start:'2026-12-16',end:'2028-12-30',frequency:'monthly',monthDay:25}}});
 assert.deepEqual(sanitizeTodoPatch({series:{schedule:{mode:'range'},priority:9}}),null);
});

test('매월 반복: 앞 회차가 미완료로 남아도 오늘, 내일 회차는 보인다',()=>{
 const m={mode:'repeat',start:'2026-12-14',end:'2028-12-30',frequency:'monthly',monthWeek:4,monthWeekday:5};
 const rows=[{id:'dec',seriesId:'exp',schedule:m,scheduledDate:'2026-12-24'},{id:'jan',seriesId:'exp',schedule:m,scheduledDate:'2027-01-22'},{id:'feb',seriesId:'exp',schedule:m,scheduledDate:'2027-02-26'}];
 const ids=(day)=>groupScheduledTodos([{items:rows}],day).flatMap(g=>g.items).map(t=>t.id);
 assert.deepEqual(ids('2027-01-22'),['dec','jan'],'오늘 회차');
 assert.deepEqual(ids('2027-01-21'),['dec','jan'],'내일 회차(전날 알림)');
 assert.deepEqual(ids('2027-01-20'),['dec'],'그보다 먼 회차는 숨긴다');
});
