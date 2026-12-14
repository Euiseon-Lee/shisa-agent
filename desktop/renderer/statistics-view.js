import { metricLabel } from './metric-label.js';
import { numericDate, dateRange } from '../src/date-format.js';
import { calendarToolbar } from './calendar-toolbar.js';
import { localDay, rangeOf, shiftAnchor, monthGrid, addDays, parseDay, fmtDuration } from '../src/focus.js';
import { statsSummary, statsBasisText, isOffDay, hasRecord } from '../src/stats-days.js';

// Both charts and the detail card share one range and one selected date.
export function createStatisticsView({h,cy,root}) {
  let period='week', anchor=localDay(Date.now()), picked=anchor, data=null, error='', seq=0, pending=false;
  const today=()=>localDay(Date.now());
  const label=d=>numericDate(d,{weekday:true,compact:true});
  const button=(text,fn,props={})=>h('button',{type:'button',text,onclick:fn,...props});
  const sized=(selector,property,value,...children)=>{const el=h(selector,null,...children);el.style[property]=value;return el;};
  const metric=(title,value,cls='')=>{
    const number=h('strong',{text:String(value)});
    return h('div.card.stat-metric'+cls,null,metricLabel(h,title),number);
  };
  async function refresh() {
    const ticket=++seq, r=rangeOf(period,anchor);pending=true;error='';draw();
    try {
      const res=await cy.focusStats?.(r.from,r.to);
      if(ticket!==seq)return;
      if(!res?.ok||!res.data?.activity)throw Error('unavailable');
      data=res.data;
    } catch {if(ticket!==seq)return;data=null;error='기록을 불러오지 못했어요. 다시 시도해 주세요.';}
    pending=false;draw();
  }
  function change(nextPeriod,nextAnchor) {
    period=nextPeriod;anchor=nextAnchor;
    const r=rangeOf(period,anchor);
    if(picked<r.from||picked>r.to)picked=r.to<today()?r.to:today();
    data=null;refresh();
  }
  function draw() {
    const r=rangeOf(period,anchor), now=today(), days=data?.activity.days||[];
    const byDay=new Map(days.map(d=>[d.date,d]));
    const cells=period==='month'?monthGrid(r.from,r.to).flat():Array.from({length:7},(_,i)=>addDays(r.from,i));
    const focusMax=8*3600; // Fixed daily reference across all weeks.
    function donut(d,hidden) {
      const am=d?.amSeconds||0,pm=d?.pmSeconds||0,total=am+pm;
      const denominator=Math.max(focusMax,total),amEnd=am/denominator*100,end=total/denominator*100;
      const ring=h('span.activity-donut'+(hidden?'.empty':''),{'aria-hidden':'true'},h('span.activity-percent',{text:hidden?'':(Math.round(total/focusMax*1000)/10)+'%'}));
      ring.style.backgroundImage='conic-gradient(var(--focus-am) 0% '+amEnd+'%, var(--focus-pm) '+amEnd+'% '+end+'%, var(--focus-ring-track) '+end+'% 100%)';
      return ring;
    }
    function completionChart() {
      let total=0;
      const points=cells.map((date,index)=>{
        const count=byDay.get(date)?.completed.length||0;
        if(date<=now)total+=count;
        return {date,index,count,total,visible:date<=now&&!!data};
      });
      const scale=Math.max(1,...points.filter(p=>p.visible).map(p=>p.count));
      const y=p=>116-p.count/scale*82;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 700 150');svg.setAttribute('preserveAspectRatio','none');
      svg.setAttribute('class','completion-line');svg.setAttribute('aria-hidden','true');
      const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
      line.setAttribute('points',points.filter(p=>p.visible).map(p=>(50+p.index*100)+','+y(p)).join(' '));
      line.setAttribute('vector-effect','non-scaling-stroke');svg.append(line);
      return h('section.card.activity-chart',{'aria-label':'할 일 완료 기록'},
        h('div.activity-chart-heading',null,h('h3',{text:'할 일 완료 기록'}),h('span.muted.small',{text:data?'총 완료 '+total+'개':''})),
        h('div.activity-scroll',{role:'region','aria-label':'할 일 완료 날짜별 기록',tabindex:'0'},h('div.completion-plot',null,svg,h('div.activity-grid.week.completion-grid',null,points.map(p=>{
          const marker=h('span.completion-marker',null,h('span.completion-node-value',{text:p.count+'개'}),h('span.completion-dot'));
          marker.style.top=(y(p)/150*100)+'%';
          return h('button.activity-day.completion-day'+(p.date===picked?'.selected':'')+(p.date>now?'.future':''),{
            type:'button',disabled:!p.visible,'data-stat-date':p.date,'data-chart':'done','data-daily-count':p.visible?String(p.count):'',
            'aria-pressed':String(p.date===picked),'aria-label':label(p.date)+(p.visible?' 완료 '+p.count+'개':''),
            title:p.visible?'완료 '+p.count+'개':label(p.date),onclick:()=>{picked=p.date;draw();}
          },h('span.completion-node-area',null,p.visible?marker:null),h('span.activity-date',{text:label(p.date)}));
        })))));
    }
    function chart(kind,title) {
      return h('section.card.activity-chart',{'aria-label':title},h('div.activity-chart-heading',null,h('h3',{text:title}),h('span.muted.small',{text:'하루 8시간 기준 / 오전: 빨강 / 오후: 노랑'})),
        h('div.activity-scroll',{role:'region','aria-label':title+' 날짜별 기록',tabindex:'0'},h('div.activity-grid.focus-grid.'+period,null,cells.map(date=>{
          if(!date)return h('div.activity-placeholder',{'aria-hidden':'true'});
          const d=byDay.get(date), future=date>now, value=(d?.amSeconds||0)+(d?.pmSeconds||0);
          // 쉬는 날(주말·공휴일·연차)인데 기록이 없으면 흐리게 — 평균에도 안 센다
          const rest=!!data&&!future&&isOffDay(d)&&!hasRecord(d), restText=rest?(d.offLabel||'쉬는 날'):'';
          const valueText=future||!data?'':rest?restText:fmtDuration(value);
          return h('button.activity-day'+(date===picked?'.selected':'')+(future?'.future':'')+(rest?'.offday':''),{type:'button',disabled:future||!data,'data-stat-date':date,'data-chart':kind,'aria-pressed':String(date===picked),title:d?.offLabel||undefined,'aria-label':label(date)+(future?'':` ${valueText}`)+(!future&&data&&!rest?` 8시간 기준 ${Math.round(value/focusMax*1000)/10}%`:'')+(period==='month'&&!future&&data?` 완료 ${d?.completed.length||0}개`:''),onclick:()=>{picked=date;draw();}},
            donut(d,future||!data||rest),h('span.activity-value',{text:valueText}),
            period==='month'?h('span.activity-month-focus',{text:future||!data?'':`완료 ${d?.completed.length||0}개`}):null,h('span.activity-date',{text:label(date)}));
        }))));
    }
    const d=byDay.get(picked), sum=statsSummary(days,now), completed=sum.completed, focus=sum.focus;
    const list=(title,items,empty)=>h('section.activity-task-list',null,h('h4',{text:`${title} ${items.length}개`}),items.length?h(items.length>10?'ul.scrolls':'ul',null,items.map(t=>h('li',null,h('span',{text:t.title}),t.doneAt?h('time.muted.small',{text:new Date(t.doneAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false})}):null))):h('p.muted.small',{text:empty}));
    root.replaceChildren(
      calendarToolbar({h,stat:true,title:period==='month'?`${Number(r.from.slice(0,4))}년 ${Number(r.from.slice(5,7))}월`:dateRange(r.from,r.to,{long:true}),
        today:'오늘',previous:'이전 기간',next:'다음 기간',viewLabel:'통계 기간',views:[{id:'week',label:'주'},{id:'month',label:'월'}],view:period,
        onToday:()=>{picked=now;change(period,now);},onPrevious:()=>change(period,shiftAnchor(period,anchor,-1)),onNext:()=>change(period,shiftAnchor(period,anchor,1)),
        onView:p=>change(p,picked),nextDisabled:rangeOf(period,shiftAnchor(period,anchor,1)).from>now}),
      // 요약 카드(.stats-metrics)는 #sec-statistics 바로 아래여야 좁은 창 배치(panel.css 「> .stats-metrics」)가 먹는다 — 감싸지 않고 기준 줄은 형제로
      ...(pending?[h('p.muted.small',{role:'status',text:'기록을 불러오고 있어요.'})]:error?[h('div',{role:'alert'},h('span',{text:error}),button('다시 시도',refresh))]:[h('div.stats-metrics',null,metric('총 완료 개수',`${completed}개`),metric('총 집중 시간',fmtDuration(focus)),metric('집중 기록이 있는 날',`${sum.focusDays}일`),metric('하루 평균 집중 시간',fmtDuration(sum.avg))),
        h('p.muted.small.stats-basis',{text:statsBasisText(sum)})]),
      period==='month'?chart('focus','월간 활동 기록'):completionChart(),...(period==='month'?[]:[chart('focus','집중 기록')]),
      h('section.card.activity-detail',{'aria-label':'일별 기록'},h('h3',{text:`${numericDate(picked,{weekday:true})} 하루 기록`}),
        !d?h('p.muted',{text:pending?'기록을 불러오고 있어요.':'기록을 불러온 뒤 확인할 수 있어요.'}):
        // 쉬는 날이고 기록이 없으면 0분 카드와 빈 목록 대신 한 줄로 알린다(위 그래프에서 흐리게 둔 것과 맞춤)
        isOffDay(d)&&!hasRecord(d)?h('div.activity-rest',null,h('p.muted',{text:`쉬는 날${d.offLabel?`(${d.offLabel})`:''}이라 집중 기록과 완료한 할 일이 없어요.`}),
          d.doing.length?h('div.activity-tasks',null,list('진행 중',d.doing,'')):null):h('div',null,
          h('div.activity-halves',null,metric('오전 집중 시간',fmtDuration(d.amSeconds),'.focus-am-card'),metric('오후 집중 시간',fmtDuration(d.pmSeconds),'.focus-pm-card')),
          h('div.activity-tasks',null,list('완료',d.completed,'이날 완료한 할 일이 없어요.'),list('진행 중',d.doing,'이날 진행 중으로 기록된 할 일이 없어요.')),
          h('p.muted.small',{text:`진행 중인 할 일을 ${picked===now?'오늘':'이날'} 완료했다면 완료 목록에만 표시돼요.`}),
          null)));
  }
  // Focus events are frequent. Batch them, and only refresh the visible statistics.
  let timer=null;
  cy.onFocus?.(()=>{if(timer)return;timer=setTimeout(()=>{timer=null;if(!root.hidden&&root.offsetParent!==null)refresh();},1000);});
  return {refresh, show() { anchor=today(); picked=anchor; data=null; return refresh(); }};
}
