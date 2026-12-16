// 반복 수정 범위(docs/design/recurring-edit-scope.md): 회차는 그 회차만, 원장은 앞으로 전부. 「이번만 건너뛰기」
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from './store.ts';
import {parsePatch} from './todos.ts';

const monthly={mode:'repeat',start:'2026-12-16',end:'2028-12-30',frequency:'monthly',monthWeek:4,monthWeekday:5} as const;
const setup=(ctx:any)=>{
 ctx.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T09:00:00+09:00')});
 const s=new Store(':memory:');ctx.after(()=>s.db.close());
 const first=s.addTodo({title:'경비청구',schedule:monthly});
 const rows=()=>(s.db.prepare("SELECT id, title, scheduled_date d, status, reminder, priority, note FROM todos WHERE series_id = ? ORDER BY d").all(first.seriesId!) as any[]);
 return {s,first,rows};
};

test('건너뛰기: 건너뜀 상태, 목록, 완료 기록에서 빠지고 되돌릴 수 있다',ctx=>{
 const {s,first,rows}=setup(ctx);
 assert.deepEqual(rows().map(r=>r.d),['2026-12-25','2027-01-22']);
 const skipped=s.editTodo(first.id,{skip:true})!;
 assert.equal(skipped.status,'skipped');assert.ok(skipped.skippedAt);
 assert.ok(!s.openTodos().some(t=>t.id===first.id),'열린 목록에서 빠진다');
 assert.ok(!s.doneTodos(100).some(t=>t.id===first.id),'완료 목록에도 없다');
 assert.equal((s.db.prepare('SELECT done_at FROM todos WHERE id = ?').get(first.id) as any).done_at,null,'완료 시각(통계)을 남기지 않는다');
 assert.ok(s.ledger({todoId:first.id}).some(e=>e.action==='skipped'),'일지에 건너뜀');
 const series=s.recurringTodos('2026-12-16')[0];
 assert.equal(series.nextDate,'2027-01-22','원장의 다음은 건너뛴 회차를 뺀다');
 assert.deepEqual(series.skipped,[{id:first.id,date:'2026-12-25'}]);
 // 같은 날은 다시 생기지 않는다
 s.materializeRepeats('2027-03-01');
 assert.equal(rows().filter(r=>r.d==='2026-12-25').length,1);
 // 건너뛴 사이 원장을 고치고 되돌리면 지금 원장 내용으로
 s.editTodo(first.seriesId!,{series:{title:'경비청구 제출',note:'영수증'}});
 const back=s.editTodo(first.id,{skip:false})!;
 assert.equal(back.status,'open');assert.equal(back.title,'경비청구 제출');assert.equal(back.note,'영수증');
 assert.ok(s.openTodos().some(t=>t.id===first.id));
 // 열린 회차가 아니면 건너뛸 수 없다
 s.editTodo(first.id,{status:'done'});
 assert.equal(s.editTodo(first.id,{skip:true}),undefined);
});

test('건너뛰어 다음 회차가 없으면 바로 만든다',ctx=>{
 const {s,rows}=setup(ctx);
 const ids=rows().map(r=>r.id);
 s.editTodo(ids[1],{skip:true});
 assert.deepEqual(rows().map(r=>[r.d,r.status]),[['2026-12-25','open'],['2027-01-22','skipped']],'열린 회차(12월)가 남아 있으면 더 만들지 않는다');
 s.editTodo(ids[0],{skip:true});
 assert.deepEqual(rows().map(r=>[r.d,r.status]),[['2026-12-25','skipped'],['2027-01-22','skipped'],['2027-02-26','open']]);
});

test('회차 알림과 날짜는 그 회차만, 옮긴 회차는 반복에 남는다',ctx=>{
 const {s,first,rows}=setup(ctx);
 s.editTodo(first.id,{reminder:{time:'09:00',daysBefore:0}});
 assert.deepEqual(rows().map(r=>!!r.reminder),[true,false],'다른 회차에 퍼지지 않는다');
 assert.equal(s.recurringTodos('2026-12-16')[0].template.reminder,undefined,'원장도 그대로');
 const moved=s.editTodo(first.id,{scheduledDate:'2026-12-23'})!;
 assert.equal(moved.seriesId,first.seriesId,'반복에 남는다');
 assert.ok(moved.userEdited?.includes('date'));
 s.materializeRepeats('2026-12-20');
 assert.deepEqual(rows().map(r=>r.d),['2026-12-23','2027-01-22'],'원래 날짜에 다시 생기지 않는다');
});

test('원장 수정: 내용은 손대지 않은 이후 회차와 새 회차에, 따로 고친 회차와 끝낸 회차는 그대로',ctx=>{
 const {s,first,rows}=setup(ctx);
 const jan=rows()[1].id;
 s.editTodo(first.id,{title:'경비청구(내가 고침)'});
 s.editTodo(first.seriesId!,{series:{title:'경비청구 제출',priority:1,note:'영수증 첨부',reminder:{time:'10:00',daysBefore:1}}});
 assert.deepEqual(rows().map(r=>r.title),['경비청구(내가 고침)','경비청구 제출']);
 assert.equal(rows()[1].id,jan,'내용만 고치면 회차 id 가 그대로');
 assert.equal(rows()[1].priority,1);assert.equal(rows()[1].note,'영수증 첨부');assert.ok(rows()[1].reminder);
 const series=s.recurringTodos('2026-12-16')[0];
 assert.equal(series.title,'경비청구 제출');assert.equal(series.template.note,'영수증 첨부');
 // 새로 생기는 회차도 새 내용
 s.materializeRepeats('2027-01-25');
 assert.equal(rows().at(-1)?.title,'경비청구 제출');assert.equal(rows().at(-1)?.note,'영수증 첨부');
 // 지우기(null)
 s.editTodo(jan,{series:{note:null}});
 assert.equal(rows()[1].note,null);
});

test('원장 수정: 반복 규칙을 바꾸면 손대지 않은 회차만 새 규칙으로, 건너뛴 회차와 고친 회차는 남는다',ctx=>{
 const {s,first,rows}=setup(ctx);
 const jan=rows()[1].id;
 s.editTodo(jan,{skip:true});
 s.editTodo(first.seriesId!,{series:{schedule:{...monthly,monthWeek:4,monthWeekday:4}}}); // 넷째 목요일
 assert.deepEqual(rows().map(r=>[r.d,r.status]),[['2026-12-24','open'],['2027-01-22','skipped']],'새 규칙 회차는 오늘부터 35일 앞(1/20)까지');
 assert.equal(rows().filter(r=>r.d==='2026-12-25').length,0,'손대지 않은 예전 규칙 회차는 지운다');
 assert.equal(s.recurringTodos('2026-12-16')[0].seriesId,first.seriesId,'반복 id 는 그대로');
 assert.throws(()=>s.editTodo(first.seriesId!,{series:{schedule:{mode:'repeat',start:'2026-12-16',end:'2026-12-17',days:[0]}}}),/반복할 날짜가 없/);
});

test('반복 종료는 반복 id 로도 되고, 패치 검사',ctx=>{
 const {s,first}=setup(ctx);
 assert.ok(s.editTodo(first.seriesId!,{stopRepeat:true}));
 assert.equal(s.recurringTodos('2026-12-16').length,0);
 assert.equal(parsePatch({skip:true,title:'x'}).ok,false);
 assert.equal(parsePatch({series:{schedule:{mode:'range',start:'2026-12-16',end:'2026-12-20'}}}).ok,false);
 assert.equal(parsePatch({series:{bogus:1}}).ok,false);
 assert.deepEqual(parsePatch({series:{title:' 새 제목 '}}),{ok:true,value:{series:{title:'새 제목'}}});
});
