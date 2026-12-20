// Follow-up centre (user 2026-12-18: "who i must talk to", one central person,
// Dunes first, one branch at a time, one line per student, "online and dynamic"). The reasons are
// calculated live by GET /api/portal/followups; only the answers are stored.
// Dunes: the chat with the parent is on the page and a message goes out from the
// ProSwim number (FollowUpChat). Elsewhere WhatsApp opens with the text ready.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, CalendarX, Check, ChevronLeft, Clock, CreditCard, Hourglass, Loader2, LogOut, MessageCircle, Moon, Phone, PhoneMissed,
  Link2, RefreshCw, Sprout, Star, Users, UserX, Wallet,
} from 'lucide-react';
import { apiRequest, getStoredUser, isSuperUser } from '../api/portalApi';
import { useAccess } from '../components/AccessProvider';
import { ChatWindow } from '../components/FollowUpChat';
import { FormsTab, ReviewCard } from '../components/FollowUpForms';
import { PageHero } from '../components/PageHero';
import { BTN, BranchContext, FIRST_BRANCH, INPUT, PANEL, PRIMARY, TH, addDays, and, day, failText, onSide, plural, useBranch, type Branch, type FormsData, type Side } from '../lib/followUps';
import { useChat } from '../lib/followUpChat';
import { NEW_TAB } from '../lib/history';
import { waDigits } from '../lib/phone';
import { useUrlParam, useUrlState } from '../lib/urlState';

type Key = 'rating' | 'ending' | 'notback' | 'absent' | 'unpaidP' | 'unpaidG' | 'new' | 'quiet';
interface Log { id: number; at: string; by: string; reasons: Key[]; renewing: boolean; noAnswer: boolean; pay: string | null; call: string | null; leave: string | null; note: string | null; next: string }
interface Item {
  id: number; first: string; last: string; age: number | null; service: string; coach: string; phone: string; amount: number;
  reasons: { key: Key; text: string; amount: number }[]; tries: number; returned: boolean; log: Log[]; next: string | null;
}
interface ListData {
  ready: boolean; locationId: number; branches?: Branch[]; today: string; perDay: number; handledToday: number;
  reasons: { key: Key; on: boolean; students: number; amount: number }[]; todo: Item[]; waiting: Item[];
}
interface ResultData {
  from: string; days: number; students: number; contacts: number;
  byReason: { key: Key; contacted: number; solved: number; waiting: number; leaving: number }[];
  leave: { reason: string; n: number }[]; people: { name: string; contacts: number; noAnswer: number }[];
}
type Icon = React.ComponentType<{ className?: string }>;

const REASON: Record<Key, { label: string; when: string; icon: Icon }> = {
  rating: { label: 'Low rating', when: 'Rated the coach, the progress or ProSwim 3 of 5 or less in the last 30 days', icon: Star },
  ending: { label: 'Package ending', when: '2 private sessions or fewer left, and still coming', icon: Hourglass },
  notback: { label: 'Not back', when: 'Semester ended, with no new registration or private package', icon: CalendarX },
  absent: { label: 'Absent', when: 'Missed the last 3 group sessions', icon: UserX },
  unpaidP: { label: 'Private unpaid', when: 'Package used in the last 60 days and not fully paid', icon: CreditCard },
  unpaidG: { label: 'Group unpaid', when: 'Semester finished in the last 3 months with an open amount', icon: CreditCard },
  new: { label: 'New student', when: 'First session in the last 60 days', icon: Sprout },
  quiet: { label: 'Quiet', when: 'No session for 1 to 3 months', icon: Moon },
};
const KEYS = Object.keys(REASON) as Key[];
const LEAVE = ['Price', 'Time does not fit', 'Travelling', 'Health', 'Not happy with the coach', 'No progress seen', 'School or exams', 'Other activity', 'Reached the goal', 'Other'];

const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const digits = (p: string) => p.replace(/\D/g, '');
const has = (i: Item, k: Key) => i.reasons.some((r) => r.key === k);
const fullName = (i: Item) => `${i.first} ${i.last}`.trim();

/** What was saved, in words. */
function logText(l: Log): string {
  if (l.leave) return `Leaving: ${l.leave}`;
  if (l.noAnswer) return 'No answer';
  return [l.renewing && 'Continuing or renewing', l.pay && `Will pay on ${day(l.pay)}`, l.call && `Call again on ${day(l.call)}`].filter(Boolean).join('. ');
}

function draftMessage(i: Item, branch: string): string {
  const n = i.first, L: string[] = [];
  if (has(i, 'rating')) L.push(`Thank you for your feedback about ${n}. We would like to understand it better and improve. When can we call you?`);
  if (has(i, 'new')) L.push(`We are happy to have ${n} with us. How are the first sessions going? Is there anything you would like us to change?`);
  if (has(i, 'absent')) L.push(`We missed ${n} in the last sessions. Is everything all right?`);
  if (has(i, 'ending')) L.push(`${n} is at the end of the private package. Shall we keep the same time and coach for the next one?`);
  if (has(i, 'notback')) L.push(`Would you like us to find a place for ${n} in the next semester at ${branch}?`);
  if (has(i, 'quiet')) L.push(`We have not seen ${n} for some time and would love a new start together. Which days suit you now?`);
  if (i.amount > 0) L.push(`There is ${L.length ? 'also ' : ''}an open amount of ${usd(i.amount)}. When would it suit you to settle it?`);
  return `Hello, this is ProSwim ${branch}. ${L.join(' ')}`;
}

const CHIP = (on: boolean) => `shrink-0 rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${on ? 'bg-pswm border-pswm text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-pswm-tint'}`;

// ── One student: why, message, answer ────────────────────────────────────────
type Out = 'renew' | 'pay' | 'call' | 'none' | 'leave';
const OUTS: { key: Out; label: string; icon: Icon }[] = [
  { key: 'renew', label: 'Continuing or renewing', icon: Check }, { key: 'pay', label: 'Will pay on a date', icon: Wallet },
  { key: 'call', label: 'Call again', icon: Clock }, { key: 'none', label: 'No answer', icon: PhoneMissed }, { key: 'leave', label: 'Leaving', icon: LogOut },
];

function Detail({ item, today, canSave, siblings, forms, reloadForms, chatOpen, setChatOpen, onSelect, onBack, onSaved }: {
  item: Item; today: string; canSave: boolean; siblings: Item[]; forms: FormsData | null; reloadForms: () => Promise<void>;
  chatOpen: boolean; setChatOpen: (open: boolean) => void; onSelect: (id: number) => void; onBack: () => void; onSaved: (ids: number[], batch: string) => void;
}) {
  const branch = useBranch();
  const [outs, setOuts] = useState<Set<Out>>(new Set());
  const [pay, setPay] = useState(addDays(today, 3));
  const [call, setCall] = useState(addDays(today, 3));
  const [why, setWhy] = useState('');
  const [note, setNote] = useState('');
  const [together, setTogether] = useState(false);
  const [text, setText] = useState(() => draftMessage(item, branch.name));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [linking, setLinking] = useState('');
  const open = forms?.open.filter((f) => f.studentId === item.id) ?? [], answer = forms?.review.find((a) => a.studentId === item.id);
  const addLink = async () => {
    setLinking('busy');
    try {
      const r = await apiRequest<{ url: string }>('/api/portal/followup-forms/link', { method: 'POST', body: JSON.stringify({ locationId: branch.id, studentId: item.id }) });
      setText((t) => (t.includes(r.url) ? t : `${t.trim()}\n\nPlease also complete the missing information about ${item.first}, it takes 2 minutes: ${r.url}`));
      setLinking('');
      void reloadForms();
    } catch (e) { setLinking(failText(e)); }
  };
  const chat = useChat(item.id);
  const closeChat = useCallback(() => setChatOpen(false), [setChatOpen]);
  const wa = waDigits(item.phone);   // null: not a number WhatsApp can dial

  const toggle = (k: Out) => setOuts((old) => {
    const s = new Set(old);
    if (s.delete(k)) return s;
    if (k === 'none' || k === 'leave') s.clear(); else { s.delete('none'); s.delete('leave'); }
    if (k === 'renew') s.delete('call');
    if (k === 'call') s.delete('renew');
    return s.add(k);
  });
  const ok = outs.size > 0 && !(outs.has('leave') && !why) && !(outs.has('pay') && !pay) && !(outs.has('call') && !call);
  const hint = !outs.size ? 'Choose at least one answer to save.'
    : outs.has('leave') ? (why ? 'Closes the follow-up. The reason goes to the results.' : 'Choose the reason for leaving to save.')
    : outs.has('none') ? 'Returns to the list tomorrow.'
    : [outs.has('pay') && pay && `Returns on ${day(pay)} if the payment is not entered.`, outs.has('call') && call && `Returns on ${day(call)}.`,
      outs.has('renew') && outs.size === 1 && 'Closes when the new package or registration is entered, or returns in 7 days.'].filter(Boolean).join(' ');

  const save = async () => {
    setBusy(true); setError('');
    try {
      const r = await apiRequest<{ batch: string; saved: number[] }>('/api/portal/followups', {
        method: 'POST',
        body: JSON.stringify({
          locationId: branch.id, studentIds: [item.id, ...(together ? siblings.map((s) => s.id) : [])], renewing: outs.has('renew'), noAnswer: outs.has('none'),
          pay: outs.has('pay') ? pay : null, call: outs.has('call') ? call : null, leave: outs.has('leave') ? why : null, note: note.trim() || null,
        }),
      });
      onSaved(r.saved, r.batch);
    } catch (e) { setError(failText(e)); setBusy(false); }
  };

  // With a chat, the message is written in the chat window; without one, on this panel.
  const inWindow = chat.state === 'on' || chat.state === 'loading';
  const formButton = canSave && forms?.ready && !text.includes('/f/') && <button type="button" className={`${BTN} !py-1.5`} disabled={linking === 'busy'} onClick={addLink}><Link2 className="size-4" />Add the missing-information form</button>;
  const formNotes = <>
    {open.map((f) => <p key={f.id} className="text-xs text-slate-600 mt-2">A {f.kind === 'info' ? 'missing-information' : 'feedback'} form is open until {day(f.expires)}.{f.tries >= 5 && ' It is locked after 5 wrong years; add a new one.'}</p>)}
    {linking && linking !== 'busy' && <p role="alert" className="text-sm text-red-700 mt-2">{linking}</p>}
  </>;

  return (
    <>
    <div className={`${PANEL} flex flex-col min-h-0 lg:max-h-full lg:overflow-y-auto`} data-testid="detail">
      <div className="p-5 border-b border-slate-100">
        <button type="button" className="lg:hidden inline-flex items-center gap-1 text-sm font-semibold text-pswm mb-3 cursor-pointer" onClick={onBack}><ChevronLeft className="size-4" />Back to the list</button>
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-800">{fullName(item)}</h2>
            <p className="text-sm text-slate-600">
              {[item.age !== null && plural(item.age, 'year'), [item.service === 'P' ? 'private' : item.service === 'G' ? 'group' : item.service === 'X' ? 'extra class' : '', item.coach && `with ${item.coach}`].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
              {' · '}<Link to={`/students/${item.id}`} {...NEW_TAB} className="font-semibold text-pswm hover:underline">Student page</Link>
            </p>
            <p className="text-sm text-slate-600 tabular-nums">{item.phone || 'No phone saved'}</p>
          </div>
          {item.phone && (
            <div className="flex gap-2 items-start">
              <a className={BTN} href={`tel:${wa ? `+${wa}` : item.phone.replace(/\s/g, '')}`}><Phone className="size-4" />Call</a>
              {inWindow ? <button type="button" className={`${BTN} !border-emerald-700 !text-emerald-800 min-[90rem]:hidden`} onClick={() => setChatOpen(true)}><MessageCircle className="size-4" />WhatsApp chat</button> : wa ? <a className={`${BTN} !border-emerald-700 !text-emerald-800`} href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle className="size-4" />WhatsApp</a>
                : <span className="text-xs text-orange-800 max-w-40">WhatsApp cannot use this number. Correct it on the student page.</span>}
            </div>
          )}
        </div>
      </div>

      <div className="p-5 space-y-6 flex-1">
        <section>
          <h3 className="text-sm font-bold text-slate-800">Why we call</h3>
          <ul className="mt-2 space-y-1.5">
            {item.reasons.map((r, i) => { const R = REASON[r.key]; return <li key={i} className={`flex gap-2 text-sm ${r.amount || r.key === 'absent' || r.key === 'rating' ? 'text-orange-800 font-medium' : 'text-slate-700'}`}><R.icon className="size-4 shrink-0 mt-0.5" />{r.text}</li>; })}
          </ul>
          {siblings.length > 0 && (
            <p className="flex gap-2 mt-3 rounded-lg bg-pswm-tint px-3 py-2 text-sm text-slate-700"><Users className="size-4 shrink-0 mt-0.5 text-pswm" />
              <span>Same phone and last name as {siblings.map((s, i) => <span key={s.id}>{i > 0 && ', '}<button type="button" className="font-semibold text-pswm hover:underline cursor-pointer" onClick={() => onSelect(s.id)}>{s.first}</button></span>)}, also on the list.</span>
            </p>
          )}
        </section>

        {answer && <ReviewCard key={answer.id} a={answer} canSave={canSave} onDone={() => void reloadForms()} />}

        <section>
          <h3 className="text-sm font-bold text-slate-800">Earlier contact</h3>
          {item.log.length === 0 ? <p className="text-sm text-slate-600 mt-1">No contact recorded yet.</p> : (
            <ul className="mt-2 space-y-1.5">{item.log.map((l) => (
              <li key={l.id} className="grid grid-cols-[86px_1fr] gap-2 text-sm"><span className="text-slate-600 tabular-nums">{day(l.at)}</span><span className="text-slate-800">{logText(l)}{l.note && <span className="block text-slate-600">{l.note}</span>}<span className="text-slate-600"> {l.by && `(${l.by})`}</span></span></li>
            ))}</ul>
          )}
        </section>

        {item.phone && !inWindow && (
          <section>
            <label htmlFor="fu-msg" className="text-sm font-bold text-slate-800">Message, ready to change and send</label>
            <textarea id="fu-msg" rows={5} value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} w-full mt-2 leading-relaxed`} />
            <div className="mt-2">{formButton}</div>
            {formNotes}
          </section>
        )}

        {canSave && (
          <section>
            <h3 className="text-sm font-bold text-slate-800">What did the parent say?</h3>
            <div className="flex flex-wrap gap-2 mt-2">
              {OUTS.filter((o) => o.key !== 'pay' || item.amount > 0).map((o) => {
                const on = outs.has(o.key);
                return <button key={o.key} type="button" aria-pressed={on} onClick={() => toggle(o.key)} className={`${BTN} ${on ? (o.key === 'leave' ? '!bg-orange-700 !border-orange-700 !text-white' : '!bg-pswm !border-pswm !text-white') : ''}`}><o.icon className="size-4" />{o.label}</button>;
              })}
            </div>
            <div className="flex flex-wrap gap-4 mt-3 empty:hidden">
              {outs.has('pay') && <label className="text-xs font-semibold text-slate-600 grid gap-1">Payment date<input type="date" min={today} value={pay} onChange={(e) => setPay(e.target.value)} className={INPUT} /></label>}
              {outs.has('call') && <label className="text-xs font-semibold text-slate-600 grid gap-1">Call again on<input type="date" min={today} value={call} onChange={(e) => setCall(e.target.value)} className={INPUT} /></label>}
              {outs.has('leave') && <label className="text-xs font-semibold text-slate-600 grid gap-1">Reason for leaving<select value={why} onChange={(e) => setWhy(e.target.value)} className={INPUT}><option value="">Choose a reason</option>{LEAVE.map((w) => <option key={w}>{w}</option>)}</select></label>}
            </div>
            <label className="text-xs font-semibold text-slate-600 grid gap-1 mt-3">Note<input type="text" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to remember for the next call" className={INPUT} /></label>
            {siblings.length > 0 && <label className="flex items-center gap-2 mt-3 text-sm text-slate-700 cursor-pointer"><input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} className="size-4 accent-pswm" />Save the same answer for {and(siblings.map((s) => s.first))}</label>}
          </section>
        )}
      </div>

      {canSave && (
        <div className="lg:sticky lg:bottom-0 bg-white border-t border-slate-200 rounded-b-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className={`text-sm ${error ? 'text-red-700 font-medium' : 'text-slate-600'}`} role={error ? 'alert' : undefined}>{error || hint}</p>
          <button type="button" className={PRIMARY} disabled={!ok || busy} onClick={save}>{busy && <Loader2 className="size-4 animate-spin" />}Save and open next</button>
        </div>
      )}
    </div>
    <ChatWindow chat={chat} name={item.first} text={text} setText={setText} canSave={canSave} open={chatOpen} onClose={closeChat}
      tools={<>{formButton}{wa && <a className="text-sm font-semibold text-pswm hover:underline px-1" href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Open in my own WhatsApp</a>}</>}>
      {formNotes}
    </ChatWindow>
    </>
  );
}

// ── Today ────────────────────────────────────────────────────────────────────
function Today({ data, canSave, forms, reloadForms, onSaved }: { data: ListData; canSave: boolean; forms: FormsData | null; reloadForms: () => Promise<void>; onSaved: (ids: number[], batch: string, names: string) => void }) {
  const [filter, setFilter] = useState<Key | ''>('');
  const [everyone, setEveryone] = useState(false);
  const [picked, setPicked] = useState(0);
  const [open, setOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const room = Math.max(0, data.perDay - data.handledToday);
  const pool = everyone ? data.todo : data.todo.slice(0, room);
  const list = filter ? pool.filter((i) => has(i, filter)) : pool;
  const item = list.find((i) => i.id === picked) ?? list[0];
  const done = data.handledToday, goal = done + Math.min(room, data.todo.length);

  const siblingsOf = useMemo(() => {
    const groups = new Map<string, Item[]>();
    const key = (i: Item) => { const p = digits(i.phone).slice(-7); return p.length === 7 ? `${p}|${i.last.trim().toLowerCase()}` : ''; };
    for (const i of data.todo) { const k = key(i); if (k) groups.set(k, [...(groups.get(k) ?? []), i]); }
    return (i: Item) => (groups.get(key(i)) ?? []).filter((x) => x.id !== i.id);
  }, [data.todo]);

  const select = (id: number) => {
    if (!list.some((i) => i.id === id)) { setFilter(''); if (!pool.some((i) => i.id === id)) setEveryone(true); }
    setPicked(id); setOpen(true);
    box.current?.scrollIntoView({ block: 'nearest' });
  };
  const saved = (ids: number[], batch: string) => {
    const at = list.findIndex((i) => i.id === item.id), rest = list.filter((i) => !ids.includes(i.id));
    const next = list.slice(at + 1).find((i) => !ids.includes(i.id)) ?? rest[rest.length - 1];
    setPicked(next?.id ?? 0);
    if (!next) setOpen(false);
    onSaved(ids, batch, and(data.todo.filter((i) => ids.includes(i.id)).map(fullName)));
  };

  return (
    <div ref={box} className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)] min-[90rem]:has-[[data-testid=chat]]:grid-cols-[300px_minmax(0,1fr)] gap-4 lg:h-[calc(100vh-190px)] lg:min-h-[480px]">
      <div className={`${PANEL} flex-col min-h-0 ${open ? 'hidden lg:flex' : 'flex'}`}>
        <div className="p-4 border-b border-slate-100">
          <p className="font-bold text-slate-800" data-testid="progress">{goal - done > 0 ? `${plural(goal - done, 'student')} to follow up today` : 'Today’s list is finished'}</p>
          <div className="h-2 rounded-full bg-slate-200 mt-2 overflow-hidden" role="progressbar" aria-label="Students handled today" aria-valuemin={0} aria-valuemax={goal || 1} aria-valuenow={done}><div className="h-full bg-pswm" style={{ width: `${goal ? (done / goal) * 100 : 0}%` }} /></div>
          <p className="text-xs text-slate-600 mt-2">{done} handled today. {Math.max(0, data.todo.length - room)} more wait for the next days.{' '}
            <button type="button" className="font-semibold text-pswm hover:underline cursor-pointer" onClick={() => setEveryone((v) => !v)}>{everyone ? 'Show today only' : 'Show everyone'}</button></p>
        </div>
        <div className="flex gap-1.5 p-3 overflow-x-auto border-b border-slate-100 lg:flex-wrap" role="group" aria-label="Filter by reason">
          <button type="button" aria-pressed={!filter} className={CHIP(!filter)} onClick={() => setFilter('')}>All {pool.length}</button>
          {KEYS.map((k) => [k, pool.filter((i) => has(i, k)).length] as const).filter(([k, n]) => n > 0 || filter === k).map(([k, n]) => <button key={k} type="button" aria-pressed={filter === k} className={CHIP(filter === k)} onClick={() => setFilter(k)}>{REASON[k].label} {n}</button>)}
        </div>
        <ul className="overflow-y-auto flex-1 min-h-0" data-testid="list">
          {list.map((i) => (
            <li key={i.id}><button type="button" aria-current={item?.id === i.id ? 'true' : undefined} onClick={() => { setPicked(i.id); setOpen(true); window.scrollTo(0, 0); }}
              className={`w-full text-left px-4 py-3 border-b border-slate-100 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pswm ${item?.id === i.id ? 'lg:bg-pswm-tint' : 'hover:bg-slate-50'}`}>
              <span className="flex justify-between gap-2 text-sm"><b className="text-slate-800">{fullName(i)}</b>{i.amount > 0 && <span className="tabular-nums font-semibold text-orange-800">{usd(i.amount)}</span>}</span>
              <span className="block text-xs text-slate-600 mt-0.5">{and([...new Set(i.reasons.map((r) => REASON[r.key].label))])}{i.returned && '. Returned today'}{i.tries > 0 && `. ${plural(i.tries, 'try', 'tries')}, no answer`}</span>
            </button></li>
          ))}
          {list.length === 0 && <li className="p-8 text-center text-sm text-slate-600">{filter ? 'Nobody left for this reason. Choose another one above.' : data.todo.length ? 'Everyone on today’s list was contacted. The next students come tomorrow.' : 'Nobody needs a follow-up now.'}</li>}
        </ul>
      </div>
      <div className={`min-h-0 grid-cols-[minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] min-[90rem]:has-[[data-testid=chat]]:grid-cols-[minmax(0,1fr)_minmax(340px,45%)] gap-4 ${open ? 'grid' : 'hidden lg:grid'}`}>
        {item ? <Detail key={item.id} item={item} today={data.today} canSave={canSave} siblings={siblingsOf(item)} forms={forms} reloadForms={reloadForms} chatOpen={chatOpen} setChatOpen={setChatOpen} onSelect={select} onBack={() => setOpen(false)} onSaved={saved} />
          : <div className={`${PANEL} p-10 text-center text-sm text-slate-600`}>No student selected.</div>}
      </div>
    </div>
  );
}

// ── Promises and call backs ──────────────────────────────────────────────────
function Waiting({ data, canSave, reload }: { data: ListData; canSave: boolean; reload: () => void }) {
  const [error, setError] = useState('');
  if (!data.waiting.length) return <div className={`${PANEL} p-10 text-center text-sm text-slate-600`}>Nobody is waiting. When a parent promises to pay, renews or asks for a later call, the student waits here and returns to the list on that day.</div>;
  const back = async (id: number) => { setError(''); try { await apiRequest(`/api/portal/followups/${id}/today`, { method: 'POST' }); reload(); } catch (e) { setError(failText(e)); } };
  return (
    <>
      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}
      <div className={`${PANEL} overflow-x-auto`}>
        <table className="w-full min-w-[680px]" data-testid="waiting">
          <thead><tr className="border-b border-slate-200"><th className={TH}>Returns on</th><th className={TH}>Student</th><th className={TH}>What the parent said</th><th className={`${TH} text-right`}>Open amount</th><th className={TH}><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{data.waiting.map((i) => {
            const l = i.log[0];
            return (
              <tr key={i.id} className="border-b border-slate-100 last:border-0 align-top text-sm">
                <td className="px-4 py-3 font-semibold tabular-nums whitespace-nowrap">{i.next && day(i.next)}</td>
                <td className="px-4 py-3"><Link to={`/students/${i.id}`} {...NEW_TAB} className="font-semibold text-pswm hover:underline">{fullName(i)}</Link><span className="block text-xs text-slate-600 tabular-nums">{i.phone}</span></td>
                <td className="px-4 py-3">{logText(l)}<span className="block text-xs text-slate-600">{[l.note, `${day(l.at)}, ${l.by}`].filter(Boolean).join(' · ')}</span></td>
                <td className="px-4 py-3 text-right tabular-nums">{i.amount > 0 ? usd(i.amount) : ''}</td>
                <td className="px-4 py-3 text-right">{canSave && <button type="button" className={`${BTN} !py-1`} onClick={() => back(l.id)}>Move to today</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}

// ── Results ──────────────────────────────────────────────────────────────────
function Results() {
  const branch = useBranch();
  const [days, setDays] = useState(7);
  const [data, setData] = useState<ResultData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setError('');
    apiRequest<ResultData>(`/api/portal/followups/results?locationId=${branch.id}&days=${days}`).then((r) => { if (alive) setData(r); }).catch((e) => { if (alive) setError(failText(e)); });
    return () => { alive = false; };
  }, [days, branch.id]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!data) return <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" />Loading</p>;
  const most = Math.max(1, ...data.leave.map((l) => l.n));
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-4">{[[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 3 months']].map(([n, label]) => <button key={n} type="button" aria-pressed={days === n} className={CHIP(days === n)} onClick={() => setDays(Number(n))}>{label}</button>)}</div>
      {data.students === 0 ? <div className={`${PANEL} p-10 text-center text-sm text-slate-600`}>No follow-up was saved in this period.</div> : (
        <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
          <div className={`${PANEL} overflow-x-auto`}>
            <h2 className="px-4 pt-4 text-sm font-bold text-slate-800">{plural(data.students, 'student')} contacted, by reason</h2>
            <table className="w-full min-w-[560px] text-sm" data-testid="results">
              <thead><tr className="border-b border-slate-200"><th className={TH}>Reason</th>{['Contacted', 'Solved', 'Waiting', 'Leaving', 'Share solved'].map((h) => <th key={h} className={`${TH} text-right`}>{h}</th>)}</tr></thead>
              <tbody className="tabular-nums">{data.byReason.filter((r) => r.contacted > 0).map((r) => (
                <tr key={r.key} className="border-b border-slate-100 last:border-0"><td className="px-4 py-2.5 font-semibold">{REASON[r.key].label}</td>{[r.contacted, r.solved, r.waiting, r.leaving, `${Math.round((r.solved / r.contacted) * 100)}%`].map((v, i) => <td key={i} className="px-4 py-2.5 text-right">{v}</td>)}</tr>
              ))}</tbody>
            </table>
            <p className="px-4 py-3 text-xs text-slate-600 border-t border-slate-100">Solved means the reason is gone: the student renewed, paid or swam again after the contact.</p>
          </div>
          <div className="space-y-4">
            <div className={`${PANEL} p-4`}><h2 className="text-sm font-bold text-slate-800">Why students leave</h2>
              {data.leave.length === 0 ? <p className="text-sm text-slate-600 mt-1">Nobody said they are leaving.</p> : data.leave.map((l) => (
                <div key={l.reason} className="mt-3 text-sm"><div className="flex justify-between"><span>{l.reason}</span><b className="tabular-nums">{l.n}</b></div><div className="h-2 rounded-full bg-slate-200 mt-1 overflow-hidden"><div className="h-full bg-pswm" style={{ width: `${(l.n / most) * 100}%` }} /></div></div>
              ))}
            </div>
            <div className={`${PANEL} p-4`}><h2 className="text-sm font-bold text-slate-800">Who followed up</h2>{data.people.map((p) => <p key={p.name} className="flex justify-between text-sm mt-2"><span>{p.name || 'Unknown'}</span><span className="tabular-nums text-slate-600">{plural(p.contacts, 'contact')}, {p.noAnswer} no answer</span></p>)}</div>
          </div>
        </div>
      )}
    </>
  );
}

// ── Reasons and daily list ───────────────────────────────────────────────────
function Rules({ data, reload }: { data: ListData; reload: () => Promise<void> }) {
  const branch = useBranch();
  const [off, setOff] = useState(() => new Set(data.reasons.filter((r) => !r.on).map((r) => r.key)));
  const [per, setPer] = useState(String(data.perDay));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const boss = isSuperUser(getStoredUser());
  const n = Number(per), valid = Number.isInteger(n) && n >= 5 && n <= 200;
  const save = async () => {
    setBusy(true); setSaid(null);
    try { await apiRequest('/api/portal/followups/settings', { method: 'PUT', body: JSON.stringify({ locationId: branch.id, perDay: n, off: [...off] }) }); await reload(); setSaid({ bad: false, text: 'Saved.' }); }
    catch (e) { setSaid({ bad: true, text: failText(e) }); } finally { setBusy(false); }
  };
  const total = data.todo.length;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
      <div className={`${PANEL} overflow-x-auto`}>
        <table className="w-full min-w-[520px] text-sm" data-testid="rules">
          <thead><tr className="border-b border-slate-200"><th className={TH}>On</th><th className={TH}>Reason to talk</th><th className={`${TH} text-right`}>Students now</th><th className={`${TH} text-right`}>Open amount</th></tr></thead>
          <tbody>{data.reasons.map((r) => (
            <tr key={r.key} className={`border-b border-slate-100 last:border-0 ${off.has(r.key) ? 'text-slate-500' : ''}`}>
              <td className="px-4 py-3"><input type="checkbox" aria-label={REASON[r.key].label} disabled={!boss} checked={!off.has(r.key)} onChange={() => setOff((o) => { const s = new Set(o); if (!s.delete(r.key)) s.add(r.key); return s; })} className="size-4 accent-pswm" /></td>
              <td className="px-4 py-3"><b>{REASON[r.key].label}</b><span className="block text-xs text-slate-600">{REASON[r.key].when}</span></td>
              <td className="px-4 py-3 text-right tabular-nums font-semibold">{r.students}</td><td className="px-4 py-3 text-right tabular-nums">{r.amount > 0 ? usd(r.amount) : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className={`${PANEL} p-4`}>
        <label className="text-sm font-bold text-slate-800 grid gap-2 justify-items-start">Students a day<input type="number" min={5} max={200} disabled={!boss} value={per} onChange={(e) => setPer(e.target.value)} className={`${INPUT} w-24 font-normal`} /></label>
        {valid && <p className="text-sm text-slate-600 mt-3">{plural(total, 'student')} {total === 1 ? 'is' : 'are'} on the list now. At {n} a day, following up everyone once takes {plural(Math.ceil(total / n), 'working day')}.</p>}
        {boss ? <button type="button" className={`${PRIMARY} mt-4`} disabled={!valid || busy} onClick={save}>Save</button> : <p className="text-xs text-slate-600 mt-3">Only a SiteMaster or super user can change this.</p>}
        {said && <p role="status" className={`text-sm mt-2 ${said.bad ? 'text-red-700' : 'text-emerald-800'}`}>{said.text}</p>}
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export function FollowUpsPage() {
  const [loc, setLoc] = useUrlState('branch', FIRST_BRANCH.id);
  const [branches, setBranches] = useState<Branch[]>([]);
  // A new key per branch: nothing of one branch can stay on the screen of another.
  return <Centre key={loc} loc={loc} branches={branches} setBranches={setBranches} onBranch={setLoc} />;
}

const FORMS_TAB: Record<Side, string> = { Group: 'forms', Private: 'private-forms' };
function Centre({ loc, branches, setBranches, onBranch }: { loc: number; branches: Branch[]; setBranches: (b: Branch[]) => void; onBranch: (id: number) => void }) {
  const [tab, setTab] = useUrlParam('tab', 'today');
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState('');
  const [forms, setForms] = useState<FormsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; batch: string } | null>(null);
  const { canEdit } = useAccess();
  const canSave = canEdit('/follow-ups') && getStoredUser()?.canSave !== false && !!data?.ready;

  const load = useCallback(async () => {
    setBusy(true);
    try { const d = await apiRequest<ListData>(`/api/portal/followups?locationId=${loc}`); if (d.branches) setBranches(d.branches); setData(d); setError(''); }
    catch (e) { setError(failText(e)); } finally { setBusy(false); }
  }, [loc, setBranches]);
  const loadForms = useCallback(async () => {
    try { setForms(await apiRequest<FormsData>(`/api/portal/followup-forms?locationId=${loc}`)); } catch (e) { setError(failText(e)); }
  }, [loc]);
  useEffect(() => { void load(); void loadForms(); }, [load, loadForms]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 8000); return () => clearTimeout(t); }, [toast]);

  const undo = async () => {
    if (!toast) return;
    const { batch } = toast;
    setToast(null);
    try { await apiRequest(`/api/portal/followups/undo/${batch}`, { method: 'POST' }); } catch (e) { setError(failText(e)); }
    await load();
  };
  // Take the students off the list at once, then read the live list again.
  const saved = (ids: number[], batch: string, names: string) => {
    setToast({ text: `${names} saved.`, batch });
    setData((d) => d && { ...d, todo: d.todo.filter((i) => !ids.includes(i.id)), handledToday: d.handledToday + ids.length });
    void load();
  };

  const branch = branches.find((b) => b.id === loc) ?? (loc === FIRST_BRANCH.id ? FIRST_BRANCH : { id: loc, name: '' });
  const side = tab === FORMS_TAB.Group ? 'Group' : tab === FORMS_TAB.Private ? 'Private' : null;
  const tabs: [string, string, number | null][] = [['today', 'Today', null], ['waiting', 'Promises and call backs', data?.waiting.length ?? null], ...(['Group', 'Private'] as const).map((s): [string, string, number | null] => [FORMS_TAB[s], `${s} forms`, forms?.review.filter(onSide(s)).length ?? null]), ['results', 'Results', null], ['rules', 'Reasons and daily list', null]];
  return (
    <BranchContext.Provider value={branch}>
    <div className="p-4 md:p-8">
      <PageHero title="Follow-ups" subtitle={[branch.name, data && day(data.today)].filter(Boolean).join(', ')} right={<div className="flex items-center gap-2">
        {branches.length > 1 && <select aria-label="Branch" value={loc} onChange={(e) => onBranch(Number(e.target.value))} className={`${INPUT} !py-1.5 font-semibold cursor-pointer`}>
          {!branches.some((b) => b.id === loc) && <option value={loc}>Choose a branch</option>}
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>}
        <button type="button" className={`${BTN} !py-1.5`} disabled={busy} onClick={() => { void load(); void loadForms(); }}><RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />Refresh</button>
      </div>} />
      <div role="tablist" aria-label="Follow-ups" className="flex gap-5 overflow-x-auto border-b border-slate-200 mb-4 -mt-1">
        {tabs.map(([k, label, n]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 pb-2 text-sm font-semibold border-b-2 cursor-pointer ${tab === k ? 'border-pswm text-pswm' : 'border-transparent text-slate-600 hover:text-slate-800'}`}>{label}{n !== null && n > 0 && <span className="tabular-nums">{` ${n}`}</span>}</button>)}
      </div>
      {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 text-red-800 text-sm px-4 py-3 mb-4"><AlertCircle className="size-4 shrink-0" />{error}</div>}
      {data && !data.ready && <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm px-4 py-3 mb-4">The list is live, but answers cannot be saved yet: the follow-up tables are not in the database.</div>}
      {!data && !error && <p className="flex items-center gap-2 text-sm text-slate-600 py-10"><Loader2 className="size-4 animate-spin" />Reading sessions, packages and payments</p>}
      {data && (tab === 'waiting' ? <Waiting data={data} canSave={canSave} reload={load} /> : side ? (forms && <FormsTab key={side} side={side} data={forms} canSave={canSave && forms.ready} reload={loadForms} />) : tab === 'results' ? <Results /> : tab === 'rules' ? <Rules data={data} reload={load} /> : <Today data={data} canSave={canSave} forms={forms} reloadForms={loadForms} onSaved={saved} />)}
      {toast && <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4 rounded-lg bg-pswm-navy text-white text-sm px-4 py-3 max-w-[92vw]"><span>{toast.text}</span><button type="button" className="font-bold underline cursor-pointer" onClick={undo}>Undo</button></div>}
    </div>
    </BranchContext.Provider>
  );
}
