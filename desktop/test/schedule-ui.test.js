import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadPage,fakeCy} from './fake-dom.js';
import {sidebarPrefs,OPTIONAL_TABS} from '../src/sidebar.js';
import {localDay} from '../src/todos.js';
globalThis.CSS ??= {escape:value=>String(value)};
const timer=setInterval;globalThis.setInterval=(...args)=>{const h=timer(...args);h.unref();return h;};

test('monthly picker loads, validates short ranges, saves monthly and switches back to weekdays',async()=>{
 const today=localDay();
 const task={id:'monthly-one',title:'월간 보고',source:'user',priority:2,scheduledDate:today,
   schedule:{mode:'repeat',frequency:'monthly',monthDay:31,start:today,end:'9999-12-31'}};
 const raw={generatedAt:new Date().toISOString(),todos:[task],projects:[],today:{date:today,items:[{...task,done:false}]}};
 const cy=fakeCy({getLang:'ko',getDashboard:()=>({ok:true,data:raw}),todoEdit:()=>({ok:true}),getCharacter:'shisa'});
 const page=await loadPage('panel',{cy});await page.settle();
 page.click('#nav button[data-section="todos"]');await page.settle();
 page.click('.row-today');
 const dialog=page.$('.todo-date-dialog');
 const [frequency,,monthBy,monthDay]=dialog.querySelectorAll('select'); // 반복 주기, 반복할 달(매년), 반복 기준(날짜/요일), 날짜, 주, 요일
 assert.equal(monthBy.value,'day');
 assert.equal(frequency.value,'monthly');assert.equal(monthDay.value,'31');
 assert.equal(dialog.querySelector('.schedule-weekly').hidden,true);
 assert.match(dialog.querySelector('.schedule-monthly').textContent,/말일/);
 const [start,end]=dialog.querySelectorAll('.schedule-dates input');
 start.value='2028-02-01';end.value='2028-02-10';
 const apply=()=>page.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='적용'));
 apply();assert.match(dialog.querySelector('.date-error').textContent,/반복할 날짜가 없습니다/);
 assert.equal(cy.__calls.some(([name])=>name==='todoEdit'),false);
 end.value='2028-02-29';apply();await page.settle();
 const saved=cy.__calls.find(([name])=>name==='todoEdit');
 // 예정일은 시작일이 아니라 첫 회차(31일 → 2월은 말일)
 assert.deepEqual(saved[1],[task.id,{scheduledDate:'2028-02-29',schedule:{mode:'repeat',start:'2028-02-01',end:'2028-02-29',frequency:'monthly',monthDay:31}}]);
 page.click('.row-today');const again=page.$('.todo-date-dialog');
 const weekly=again.querySelector('select');
 weekly.value='weekly';weekly.dispatchEvent(new Event('change'));
 assert.equal(again.querySelector('.schedule-monthly').hidden,true);
 page.click([...again.querySelectorAll('button')].find(b=>b.textContent==='적용'));await page.settle();
 const last=cy.__calls.filter(([name])=>name==='todoEdit').at(-1)[1][1].schedule;
 assert.deepEqual(last.days,[1,2,3,4,5]);assert.equal(last.monthDay,undefined);assert.equal(last.frequency,undefined);
 assert.equal(page.errors.length,0);
});
test('monthly picker by weekday: loads 2nd Tuesday, switches to last Friday, validates and saves',async()=>{
 const today=localDay();
 const task={id:'monthly-wd',title:'월간 회의',source:'user',priority:2,scheduledDate:today,
   schedule:{mode:'repeat',frequency:'monthly',monthWeek:2,monthWeekday:2,start:today,end:'9999-12-31'}};
 const raw={generatedAt:new Date().toISOString(),todos:[task],projects:[],today:{date:today,items:[{...task,done:false}]}};
 const cy=fakeCy({getLang:'ko',getDashboard:()=>({ok:true,data:raw}),todoEdit:()=>({ok:true}),getCharacter:'shisa'});
 const page=await loadPage('panel',{cy});await page.settle();
 page.click('#nav button[data-section="todos"]');await page.settle();
 page.click('.row-today');
 const dialog=page.$('.todo-date-dialog');
 const [frequency,,monthBy,,monthWeek,monthWeekday]=dialog.querySelectorAll('select');
 assert.equal(frequency.value,'monthly');assert.equal(monthBy.value,'weekday');
 assert.equal(monthWeek.value,'2');assert.equal(monthWeekday.value,'2');
 assert.equal(dialog.querySelector('.schedule-month-day').hidden,true);
 assert.equal(dialog.querySelector('.schedule-month-weekday').hidden,false);
 monthWeek.value='-1';monthWeekday.value='5'; // 마지막 주 금요일
 const [start,end]=dialog.querySelectorAll('.schedule-dates input');
 const apply=()=>page.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='적용'));
 start.value='2028-02-01';end.value='2028-02-20';apply(); // 2월 마지막 금요일(25일)이 기간 밖
 assert.match(dialog.querySelector('.date-error').textContent,/반복할 날짜가 없습니다/);
 end.value='2028-02-28';apply();await page.settle();
 const saved=cy.__calls.find(([name])=>name==='todoEdit');
 assert.deepEqual(saved[1],[task.id,{scheduledDate:'2028-02-25',schedule:{mode:'repeat',start:'2028-02-01',end:'2028-02-28',frequency:'monthly',monthWeek:-1,monthWeekday:5}}]);
 assert.equal(page.errors.length,0);
});
test('monthly picker by weekday: a start date on the 29th~31st defaults to the last week',async()=>{
 const today=localDay();
 const task={id:'range-31',title:'기간 할 일',source:'user',priority:2,scheduledDate:today,schedule:{mode:'range',start:'2028-03-31',end:'2028-04-10'}};
 const raw={generatedAt:new Date().toISOString(),todos:[task],projects:[],today:{date:today,items:[{...task,done:false}]}};
 const page=await loadPage('panel',{cy:fakeCy({getLang:'ko',getDashboard:()=>({ok:true,data:raw}),getCharacter:'shisa'})});await page.settle();
 page.click('#nav button[data-section="todos"]');await page.settle();
 page.click('.row-today');
 const [,,,,monthWeek,monthWeekday]=page.$('.todo-date-dialog').querySelectorAll('select');
 assert.equal(monthWeek.value,'-1','3/31 금요일은 다섯째 금요일 = 마지막 주');
 assert.equal(monthWeekday.value,'5');
 page.click([...page.$('.todo-date-dialog').querySelectorAll('button')].find(b=>b.textContent==='취소'));await page.settle();
 assert.equal(page.errors.length,0);
});
test('yearly picker: month defaults to the start month, end is extended, saves the yearly rule',async()=>{
 const today=localDay();
 const task={id:'yearly-one',title:'연간 점검',source:'user',priority:2,scheduledDate:today,schedule:{mode:'range',start:'2027-03-10',end:'2027-03-20'}};
 const raw={generatedAt:new Date().toISOString(),todos:[task],projects:[],today:{date:today,items:[{...task,done:false}]}};
 const cy=fakeCy({getLang:'ko',getDashboard:()=>({ok:true,data:raw}),todoEdit:()=>({ok:true}),getCharacter:'shisa'});
 const page=await loadPage('panel',{cy});await page.settle();
 page.click('#nav button[data-section="todos"]');await page.settle();
 page.click('.row-today');
 const dialog=page.$('.todo-date-dialog');
 page.click([...dialog.querySelectorAll('.schedule-modes button')].find(b=>b.dataset.mode==='repeat'));
 const [frequency,yearMonth,monthBy,monthDay]=dialog.querySelectorAll('select');
 assert.equal(dialog.querySelector('.schedule-year-month').hidden,true,'매월, 매주에는 달 선택이 없다');
 frequency.value='yearly';frequency.dispatchEvent(new Event('change'));
 assert.equal(dialog.querySelector('.schedule-year-month').hidden,false);
 assert.equal(yearMonth.value,'3');assert.equal(monthBy.value,'day');assert.equal(monthDay.value,'10');
 const [start,end]=dialog.querySelectorAll('.schedule-dates input');
 assert.equal(end.value>='2030-03-01',true,'종료일이 1년이 안 되면 3년 뒤로');
 monthDay.value='15';
 page.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='적용'));await page.settle();
 const saved=cy.__calls.find(([name])=>name==='todoEdit');
 assert.deepEqual(saved[1],[task.id,{scheduledDate:'2027-03-15',schedule:{mode:'repeat',start:'2027-03-10',end:end.value,frequency:'yearly',yearMonth:3,monthDay:15}}]);
 assert.equal(start.value,'2027-03-10');
 await new Promise(r=>setTimeout(r,400));await page.settle(); // 저장 뒤 새로 고침(250ms)이 다음 테스트로 넘어가지 않게
 assert.equal(page.errors.length,0);
});
test('overview stays visible without Today tab; outside header, direct completion, ordered navigation and schedule picker',async()=>{
 const today=localDay(),task={id:'test-one',title:'UI schedule task',priority:2,source:'user',scheduledDate:today};
 const raw={generatedAt:new Date().toISOString(),todos:[task],projects:[],today:{date:today,items:[{...task,done:false}]}};
 const cy=fakeCy({getLang:'ko',getDashboard:()=>({ok:true,data:raw}),getSidebarPrefs:sidebarPrefs({today:false,order:['statistics',...OPTIONAL_TABS.filter(x=>x!=='statistics')]}),todoDone:()=>({ok:true}),getCharacter:'shisa'});
 const page=await loadPage('panel',{cy});await page.settle();
 const overview=page.$('.overview-today');assert.ok(overview);
 assert.equal(overview.querySelector('.overview-today-head').parentNode,overview);
 assert.ok(overview.querySelector('.overview-today-list'));
 assert.ok(overview.textContent.includes('잔여 1개 / 전체 1개'));
 const nav=[...page.$('#nav').children].map(b=>b.dataset.section);assert.ok(nav.indexOf('statistics')>nav.indexOf('overview'));assert.ok(nav.indexOf('statistics')<nav.indexOf('todos'));
 page.click('#nav button[data-section="todos"]');await page.settle();
 const dateTag=page.$('.add-date');
 dateTag.dispatchEvent(new page.document.defaultView.PointerEvent('pointerenter',{pointerType:'mouse'}));
 await new Promise(resolve=>setTimeout(resolve,350));
 assert.equal(page.$('.todo-date-dialog'),null,'hover must not open the date picker');
 page.click('.add-date');const dialog=page.$('.todo-date-dialog');assert.ok(dialog);
 page.click(dialog.querySelector('[data-mode="repeat"]'));
 assert.equal(dialog.querySelector('.schedule-single').hidden,true);assert.equal(dialog.querySelector('.schedule-none').hidden,true);
 assert.equal(dialog.querySelectorAll('.schedule-weekdays button[aria-pressed="true"]').length,5);
 const fields=dialog.querySelectorAll('.schedule-dates input');assert.equal(fields[0].value,today);assert.ok(fields[1].min>today);
 page.click(dialog.querySelector('[data-mode="once"]'));assert.equal(dialog.querySelector('.schedule-none').hidden,false);
 page.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='취소'));
 const checkbox=page.$('.overview-todo input');checkbox.dispatchEvent(new Event('change'));await page.settle();
 assert.ok(cy.__calls.some(([name,args])=>name==='todoDone'&&args[0]==='test-one'));
 assert.equal(page.errors.length,0);
});
