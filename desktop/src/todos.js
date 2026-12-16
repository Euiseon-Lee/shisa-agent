import { numericDate, dateRange } from './date-format.js';
import { reorderScheduleLocal } from './schedule-groups.js';
// 할 일 편집 — 순수 로직. 낙관적 반영(대기 중인 변경을 서버 목록 위에 겹쳐 보기)과 입력 검증.
import { isSafeLink } from './bubbles.js';
import { reorderLocal } from './todo-rows.js';
import { language, t as tr } from './i18n.js';
import { monthlyRuleText, needsLastDayNote } from './recurring-todos.js';


// 화면에 보이는 우선순위 이름(데이터는 1~4 그대로 — 모델 프롬프트는 P1~P4 로 쓴다)
export const PRIORITIES = [
  { value: 1, get label() { return tr('panel.p1'); } },
  { value: 2, get label() { return tr('panel.p2'); } },
  { value: 3, get label() { return tr('panel.p3'); } },
  { value: 4, get label() { return tr('panel.p4'); } }, // 기한 없고 안 중요(예전 「백로그」)
];

const str = (v) => (typeof v === 'string' ? v : '');

// 제목: 공백 정리, 비었으면 null
export function cleanTitle(v) {
  const s = str(v).replace(/\s+/g, ' ').trim();
  return s || null;
}

// 링크: 빈 값은 지우기(null), http(s)·slack 만. 잘못되면 undefined
export function cleanLink(v) {
  const s = str(v).trim();
  if (!s) return null;
  return /^(https?|slack):\/\/\S+$/i.test(s) && isSafeLink(s) ? s : undefined;
}

export function cleanNote(v) {
  const s = str(v).trim();
  return s || null;
}

export function clampPriority(p) {
  const n = Math.round(Number(p));
  return Number.isFinite(n) ? Math.min(4, Math.max(1, n)) : 2;
}

// 상세 편집(링크·메모) 저장 시 바뀐 필드만. 오류면 { error }
export function detailPatch(todo, draft) {
  const link = cleanLink(draft.link);
  if (link === undefined) return { error: tr('panel.err_link') };
  const note = cleanNote(draft.note);
  const patch = {};
  if (link !== (todo.linkRaw || null)) patch.link = link;
  if (note !== (todo.note || null)) patch.note = note;
  return { patch };
}

// 새 할 일 입력 → POST /todos 본문. 제목이 없으면 null
export function newTodoBody(title, priority) {
  const t = cleanTitle(title);
  return t ? { title: t, priority: clampPriority(priority) } : null;
}

// 서버 목록(raw todos) 위에 아직 응답 안 온 변경을 겹친다.
// op: { kind: 'add', tempId, body } | { kind: 'edit', id, patch } | { kind: 'remove', id } (remove = 완료·삭제)
//   | { kind: 'reorder', id, priority, beforeId } (끌어서 순서·우선순위)
export function overlayTodos(todos, ops) {
  let out = Array.isArray(todos) ? todos.filter((t) => t && typeof t === 'object') : [];
  for (const op of ops ?? []) {
    if (op.kind === 'add') {
      if (!out.some((t) => t.id === op.tempId)) out = [{ id: op.tempId, source: 'user', priority: 2, ...op.body, userEdited: false, pending: true }, ...out];
    } else if (op.kind === 'edit') {
      // 규칙이 바꾸는 건(op.rule) 사용자 편집 표시를 달지 않는다
      out = out.map((t) => (t.id === op.id ? { ...applyPatch(t, op.patch), userEdited: op.rule ? t.userEdited : true, pending: true } : t));
    } else if (op.kind === 'remove') {
      out = out.filter((t) => t.id !== op.id);
    } else if (op.kind === 'schedule-order') {
      out = reorderScheduleLocal(out,op.id,op.beforeId,op.today).map(t=>t.id===op.id?{...t,pending:true}:t);
    } else if (op.kind === 'reorder') {
      out = reorderLocal(out, op.id, op.priority, op.beforeId).map((t) => (t.id === op.id ? { ...t, pending: true } : t));
    }
  }
  return out;
}

function applyPatch(t, patch) {
  const next = { ...t };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next;
}

// IPC 로 넘어온 값 거르기(메인 프로세스): 아는 키·타입만 남긴다. 쓸 게 없으면 null
export function sanitizeTodoPatch(v, { allowStatus = true } = {}) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  if(v.reminder===null)out.reminder=null;
  else if(v.reminder && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.reminder.time) && [0,1].includes(v.reminder.daysBefore))out.reminder={time:v.reminder.time,daysBefore:v.reminder.daysBefore};
  if(v.schedule === null || (v.schedule && ['range','repeat'].includes(v.schedule.mode))) out.schedule = v.schedule;
  if(v.stopRepeat === true) out.stopRepeat = true;
  if(typeof v.skip === 'boolean') out.skip = v.skip; // 「이번만 건너뛰기」·되돌리기(반복 회차)
  // 「반복 일정 수정」: 원장 내용과 반복 규칙. 모양만 거르고 값 검사는 데몬이
  if(v.series && typeof v.series === 'object' && !Array.isArray(v.series)) {
    const s = {};
    if(typeof v.series.title === 'string') s.title = v.series.title;
    if([1, 2, 3, 4].includes(v.series.priority)) s.priority = v.series.priority;
    for(const k of ['note', 'link']) if(v.series[k] === null || typeof v.series[k] === 'string') s[k] = v.series[k];
    if(v.series.reminder === null) s.reminder = null;
    else if(v.series.reminder && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.series.reminder.time) && [0,1].includes(v.series.reminder.daysBefore)) s.reminder = {time:v.series.reminder.time,daysBefore:v.series.reminder.daysBefore};
    if(v.series.schedule && v.series.schedule.mode === 'repeat') s.schedule = v.series.schedule;
    if(Object.keys(s).length) out.series = s;
  }
  if(['on','by','none'].includes(v.datePick)) out.datePick = v.datePick;
  if (v.scheduledDate === null || (typeof v.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.scheduledDate))) out.scheduledDate = v.scheduledDate;
  if (typeof v.irrelevant === 'boolean') out.irrelevant = v.irrelevant;
  if (typeof v.title === 'string') out.title = v.title;
  if ([1, 2, 3, 4].includes(v.priority)) out.priority = v.priority;
  for (const k of ['link', 'note']) if (v[k] === null || typeof v[k] === 'string') out[k] = v[k] === null ? null : v[k];
  if (v.description === null || typeof v.description === 'string') out.description = v.description === null ? null : v.description;
  if (v.doing === null || typeof v.doing === 'boolean') out.doing = v.doing; // (진행중) 토글: true·false·null(자동)
  if (v.today === null || typeof v.today === 'boolean') out.today = v.today; // 예전 오늘 할 일 넣기(true = P1)·빼기(false·null = P2). 패널은 priority 로 보낸다
  if (v.projectId === null || (typeof v.projectId === 'string' && /^proj:[\w-]{1,80}$/.test(v.projectId))) out.projectId = v.projectId; // 직접 만든 프로젝트에 묶기·빼기(null)
  if (allowStatus && (v.status === 'open' || v.status === 'done')) out.status = v.status;
  return Object.keys(out).length ? out : null;
}

// 패널 '최근 완료': 이 창에서 방금 끝낸 것(local) + 서버가 알려준 최근 7일 완료(직접·자동 모두 — 앱을 다시 켜도 남게).
// 같은 id는 하나만(방금 끝낸 것 먼저), 되돌리는 중인 건 뺀다
export function mergeRecentDone(local, server, hidden = [], limit = 100, now = Date.now()) {
  const hide = new Set(hidden);
  const out = [];
  const seen = new Set();
  for (const t of [...(Array.isArray(local) ? local : []), ...(Array.isArray(server) ? server : [])]) {
    if (!t || typeof t.id !== 'string' || seen.has(t.id) || hide.has(t.id)) continue;
    seen.add(t.id);
    const saved = (Array.isArray(server) ? server : []).find(x => x?.id === t.id && x.doneAt);
    out.push(saved ? { ...t, ...saved } : t);
  }
  return out.filter(t => !t.doneAt || Date.parse(t.doneAt) >= now - 7 * 864e5).sort((a,b) => (Date.parse(b.doneAt) || 0) - (Date.parse(a.doneAt) || 0)).slice(0, limit);
}

// 설명 직접 고치기(펼친 상세에서 더블클릭) → POST /todos/:id 패치. 안 바뀌면 { patch: null }
export function descriptionPatch(current, draft) {
  const s = String(draft ?? '').replace(/\r\n?/g, '\n').trim();
  const next = s || null;
  return { patch: next === (current || null) ? null : { description: next } };
}

// (진행중)인가: 사용자가 누른 토글(doing)이 먼저, 없으면 비서가 작업 세션에서 본 진척(progress)이 있을 때
export const isDoing = (t) => (t?.doing === true || t?.doing === false ? t.doing : !!t?.progress);

// 대시보드 today(오늘 할 일)를 응답 전에 맞춰 둔다: change 가 null 이면 뺀다, 객체면 있는 줄에 합치고 없으면(제목이 있을 때) 덧붙인다
export function patchToday(today, id, change) {
  if (!today || typeof today !== 'object' || !Array.isArray(today.items)) return today;
  if (change === null) return { ...today, items: today.items.filter((x) => x?.id !== id) };
  if (!change || typeof change !== 'object') return today;
  if (today.items.some((x) => x?.id === id)) return { ...today, items: today.items.map((x) => (x?.id === id ? { ...x, ...change } : x)) };
  return typeof change.title === 'string' && change.title ? { ...today, items: [...today.items, { id, done: false, priority: 1, ...change }] } : today;
}

// 오늘 할 일 = 우선순위 1(오늘 반드시). 넣기 = 1 로, 빼기 = 2(이번 주)로
export const TODAY_PRIORITY = 1;
export const OUT_OF_TODAY = 2;

// 이 줄이 오늘 할 일인가(우선순위 1 오늘 반드시). date 는 예전 호출 호환으로 받기만 한다
export const isToday = (t, date = localDay()) => t?.schedule?.mode === 'range' ? t.schedule.start <= date && date <= t.schedule.end : t?.scheduledDate === date;
export function localDay(now = new Date()) { return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; }
export function dateTooltip(t, day = localDay()) {
  const format = date => numericDate(date,{year:true,weekday:true,compact:true});
  if(!t?.scheduledDate && !t?.schedule)return tr('personal.일정 미정');
  const date = t.schedule?.mode==='range' ? `${format(t.schedule.start)} ~ ${format(t.schedule.end)}` : format(t.scheduledDate);
  const prefix = t.dateKind==='recommended' ? tr('panel.date_recommended') : t.dateKind==='deadline' ? tr('panel.date_deadline') : '';
  const repeating=t.schedule?.mode==='repeat';
  const lines=repeating?[]:[prefix+date];
  // Count calendar days, independent of daylight-saving transitions.
  const base=t.schedule?.mode==='range'?t.schedule.end:t.scheduledDate;
  const elapsed=base?Math.round((Date.parse(day+'T00:00:00Z')-Date.parse(base+'T00:00:00Z'))/86400000):0;
  if(t.schedule?.mode==='repeat') {
    const s=t.schedule,days=[1,2,3,4,5,6,0].filter(d=>s.days?.includes(d));
    const names=days.map(d=>new Intl.DateTimeFormat(language()==='ja'?'ja-JP':'ko-KR',{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,10,22+d)))).join(', ');
    const key=days.length===7?'repeat_daily':days.join(',')==='1,2,3,4,5'?'repeat_weekdays':days.join(',')==='6,0'?'repeat_weekends':null;
    lines.push(tr('panel.repeat_rule',{rule:s.frequency==='monthly'||s.frequency==='yearly'?monthlyRuleText(s):key?tr('panel.'+key):days.length?tr('panel.repeat_weekly',{days:names}):tr('panel.date_repeat')}));
    // 「없는 달(해)은 말일」 안내는 날짜 기준이고 고른 날이 없는 달이 있을 때만
    if(needsLastDayNote(s))lines.push(tr(s.frequency==='yearly'?'panel.repeat_yearly_short':'panel.repeat_monthly_short'));
    if(s.start)lines.push(tr('panel.repeat_start',{date:format(s.start)}));
    lines.push(s.end && s.end!=='9999-12-31'?tr('panel.repeat_end',{date:format(s.end)}):tr('panel.repeat_no_end'));
    const next=t.nextDate===undefined?(t.scheduledDate>=day?t.scheduledDate:null):t.nextDate;
    lines.push(next?tr('panel.repeat_next',{date:format(next)}):tr('panel.repeat_no_next'));
    // 쉬는 날(공휴일, 설정한 쉬는 날)이라 옮긴 회차: 원래 날짜
    if(t.repeatOn&&t.scheduledDate)lines.push(tr(t.repeatOn>t.scheduledDate?'panel.repeat_moved_earlier':'panel.repeat_moved_later',{date:format(t.repeatOn)}));
  }
  if(elapsed>0 && t.status!=='done' && !t.done)lines.push(repeating?`${tr('panel.repeat_due',{date})} D+${elapsed}`:`D+${elapsed}`);
  if(t.eventDate)lines.push(tr('panel.date_event',{date:format(t.eventDate)}));
  if(t.dateKind==='recommended')lines.push(tr('panel.date_unconfirmed'));
  // 메일에서 판별해 넣은 날짜: 그때까지 끝낼 일이면 알리고, 근거 원문 한 줄
  if(t.dateHint?.deadline)lines.push(tr('panel.date_by_deadline'));
  if(t.dateHint?.evidence)lines.push(tr('panel.mail_date_evidence',{text:t.dateHint.evidence}));
  return lines.join('\n');
}
export function dateTag(t, day = localDay()) {
  const d=t?.scheduledDate, title=dateTooltip(t,day);
  if(t?.schedule?.mode==='range') {
    const s=t.schedule;
    return {text:dateRange(s.start,s.end,{now:new Date(day+'T12:00:00')}),tone:day>s.end?'overdue':day>=s.start?'today':'future',title};
  }
  return {text:!d?tr('personal.일정 미정'):d===day?tr('date.today'):numericDate(d,{now:new Date(day+'T12:00:00')}),
    tone:!d?'none':d===day?'today':d<day?'overdue':'future',title,...(t?.schedule?.mode==='repeat'?{repeat:true}:{})};
}
// 오늘 할 일 넣기·빼기 패치(할 일 탭 줄의 「오늘」·오늘 할 일 탭)
export const todayPatch = (on) => ({ scheduledDate: on ? localDay() : null });

