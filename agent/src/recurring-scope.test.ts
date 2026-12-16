// 반복 회차 「이번만 건너뛰기」(docs/design/recurring-edit-scope.md)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from './store.ts';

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
 // 같은 날은 다시 생기지 않는다
 s.materializeRepeats('2027-03-01');
 assert.equal(rows().filter(r=>r.d==='2026-12-25').length,1);
 // 되돌리기
 assert.equal(s.editTodo(first.id,{skip:false})?.status,'open');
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
