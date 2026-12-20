// Forms tab of the Follow-ups page (user 2026-12-18: "a form that student can fill
// easily, with a token", "feedback form after a closed package or end of semester",
// "send it to all people in semester"). Sending is confirmed with the exact number
// of parents; answers with missing information wait here for approval.

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import { apiRequest, getStoredUser, isSuperUser } from '../api/portalApi';
import { FormAnswers } from './FormAnswers';
import { NEW_TAB } from '../lib/history';
import { BACK, BTN, INPUT, PANEL, PRIMARY, TH, and, day, failText, plural, onSide, useBranch, type Answer, type FormsData, type Kind, type Side } from '../lib/followUps';

const FORM: Record<Kind, { label: string; text: string }> = {
  feedback: { label: 'Feedback', text: 'How was it? 3 ratings and a comment, under 1 minute.' },
  info: { label: 'Missing information', text: 'Emergency contact, medical notes, brothers and sisters. About 2 minutes.' },
};
interface Audience { students: number; send: number; parents: number; already: number; noPhone: number; noMessages: number; list: { id: number; name: string; phone: string }[]; left?: { id: number; name: string; why: string }[] }
// Who does not get it. The first ones need something from the office, so they come first.
const WHY: [string, string][] = [['phone', 'No WhatsApp number'], ['birth', 'No date of birth, so the parent cannot open the form'], ['messages', 'Asked for no messages'], ['form', 'Already has the form'], ['given', 'Already gave feedback'], ['complete', 'Nothing is missing']];
const TEST_PHONE = 'portalFormTestPhone';

/** One answered form: what the parent wrote, what is saved now, approve or not. */
export function ReviewCard({ a, canSave, onDone }: { a: Answer; canSave: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const decide = async (approve: boolean) => {
    setBusy(true); setError('');
    try { await apiRequest(`/api/portal/followup-forms/${a.id}/review`, { method: 'POST', body: JSON.stringify({ approve }) }); onDone(); }
    catch (e) { setError(failText(e)); setBusy(false); }
  };
  const old = [a.oldName, a.oldPhone].filter(Boolean).join(', ');
  const rows: [string, string, string?][] = [
    ['Emergency contact', `${a.contactName}, ${a.contactPhone}`, old && `Now saved: ${old}`],
    ['Medical', a.medicalNone ? 'Nothing to tell' : a.medical ?? '', a.oldMedical ? `Now saved: ${a.oldMedical}. ${a.medicalNone ? 'It stays.' : 'The new text is added under it.'}` : ''],
  ];
  if (a.siblings) rows.push(['Brothers or sisters', a.siblings]);
  if (a.back) rows.push(['Coming back', BACK[a.back] + (a.backNote ? `: ${a.backNote}` : '')]);
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4" data-testid="answer">
      <p className="text-sm font-bold text-slate-800"><Link to={`/students/${a.studentId}`} {...NEW_TAB} className="text-pswm hover:underline">{a.name}</Link>: form answered on {day(a.at)}</p>
      <dl className="mt-2 grid sm:grid-cols-[150px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([k, v, was]) => <div key={k} className="contents"><dt className="text-slate-600">{k}</dt><dd className="font-semibold text-slate-800 break-words">{v}{was && <span className="block font-normal text-xs text-slate-600">{was}</span>}</dd></div>)}
      </dl>
      {canSave && <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" className={`${PRIMARY} !py-1.5`} disabled={busy} onClick={() => decide(true)}>Approve and save</button>
        <button type="button" className={`${BTN} !py-1.5`} disabled={busy} onClick={() => decide(false)}>Do not save</button>
        {error && <span role="alert" className="text-sm text-red-700">{error}</span>}
      </div>}
    </div>
  );
}

function SendForm({ side, data, canSave, reload }: { side: Side; data: FormsData; canSave: boolean; reload: () => Promise<void> }) {
  const branch = useBranch();
  const [kind, setKind] = useState<Kind>('feedback');
  const [group, setGroup] = useState('');
  const [msg, setMsg] = useState<Partial<Record<Kind, string>>>({});
  const [who, setWho] = useState<Audience | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());   // parents (phones) taken out by hand
  const [pick, setPick] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [find, setFind] = useState('');
  const [test, setTest] = useState(() => localStorage.getItem(TEST_PHONE) ?? '');
  const [tested, setTested] = useState<{ bad: boolean; text: string } | null>(null);

  const groups = data.groups.filter((g) => g.key.startsWith(side === 'Private' ? 'pack:' : 'sem:') && (kind === 'info' || g.ended));
  const chosen = groups.find((g) => g.key === group) ?? groups[0];
  const key = chosen?.key ?? '';
  const text = msg[kind] ?? data.text[kind];
  // `sent` in the list: after a sending, the same group has fewer parents left.
  const sent = data.sent.length;
  useEffect(() => {
    if (!key || !data.ready) return;
    let alive = true;
    setWho(null); setSure(false); setOff(new Set()); setFind('');
    apiRequest<Audience>(`/api/portal/followup-forms/audience?locationId=${branch.id}&group=${encodeURIComponent(key)}&kind=${kind}`)
      .then((r) => { if (alive) setWho(r); }).catch((e) => { if (alive) setSaid({ bad: true, text: failText(e) }); });
    return () => { alive = false; };
  }, [key, kind, data.ready, sent, branch.id]);

  // One line per parent: brothers and sisters share the message.
  const parents = useMemo(() => {
    const m = new Map<string, { phone: string; names: string[]; ids: number[] }>();
    for (const s of who?.list ?? []) { const p = m.get(s.phone) ?? { phone: s.phone, names: [], ids: [] }; p.names.push(s.name); p.ids.push(s.id); m.set(s.phone, p); }
    return [...m.values()];
  }, [who]);
  const to = parents.filter((p) => !off.has(p.phone)), ids = to.flatMap((p) => p.ids);
  const sendTest = async () => {
    setBusy(true); setTested(null);
    try {
      const r = await apiRequest<{ to: string }>('/api/portal/followup-forms/test', { method: 'POST', body: JSON.stringify({ locationId: branch.id, kind, message: text, phone: test }) });
      localStorage.setItem(TEST_PHONE, test.trim()); setTested({ bad: false, text: `Test sent to ${r.to}.` });
    } catch (e) { setTested({ bad: true, text: failText(e) }); } finally { setBusy(false); }
  };
  const send = async () => {
    if (!who) return;
    setBusy(true); setSaid(null);
    try {
      const r = await apiRequest<{ students: number; parents: number }>('/api/portal/followup-forms/send', { method: 'POST', body: JSON.stringify({ locationId: branch.id, group: key, kind, message: text, parents: to.length, studentIds: off.size ? ids : null }) });
      setSaid({ bad: false, text: `Sending to ${plural(r.parents, 'parent')}. It takes about ${plural(Math.max(1, Math.ceil(r.parents * 4 / 60)), 'minute')}; you can close this page.` });
      await reload();
    } catch (e) { setSaid({ bad: true, text: failText(e) }); } finally { setBusy(false); setSure(false); }
  };
  const left = who && [who.already && `${who.already} ${kind === 'feedback' ? 'already have this form or gave feedback' : 'have nothing missing or already have the form'}`, who.noPhone && `${who.noPhone} without a WhatsApp number`, who.noMessages && `${who.noMessages} asked for no messages`].filter(Boolean).join(', ');
  const okText = text.includes('[link]') && text.trim().length >= 20;

  return (
    <div className={`${PANEL} p-5`} data-testid="send-form">
      <h2 className="text-sm font-bold text-slate-800">{side === 'Private' ? 'Send a form to private students' : 'Send a form to a semester'}</h2>
      <div className="grid sm:grid-cols-2 gap-2 mt-3" role="radiogroup" aria-label="Form">
        {(Object.keys(FORM) as Kind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setSaid(null); }} className={`text-left rounded-lg border px-3.5 py-2.5 text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-pswm ${kind === k ? 'border-pswm bg-pswm-tint' : 'border-slate-300 hover:bg-slate-50'}`}>
            <b className="block text-slate-800">{FORM[k].label}</b><span className="text-xs text-slate-600">{FORM[k].text}</span>
          </button>
        ))}
      </div>
      <label className="text-xs font-semibold text-slate-600 grid gap-1 mt-4">Who
        <select value={key} onChange={(e) => { setGroup(e.target.value); setSaid(null); }} className={`${INPUT} w-full`}>
          {groups.length === 0 && <option value="">{kind === 'feedback' ? 'No semester finished in the last 60 days' : 'No semester now'}</option>}
          {groups.map((g) => <option key={g.key} value={g.key}>{g.label}{g.ends ? `, ${g.ended ? 'finished' : 'until'} ${day(g.ends)}` : ''}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-slate-600 grid gap-1 mt-4">WhatsApp message
        <textarea rows={4} value={text} onChange={(e) => setMsg((m) => ({ ...m, [kind]: e.target.value }))} className={`${INPUT} w-full leading-relaxed font-normal`} />
      </label>
      <p className="text-xs text-slate-600 mt-1">[child] becomes the first name. [link] becomes the private link. Both are filled in for each parent.</p>
      {!okText && <p className="text-sm text-red-700 mt-2">The message must contain [link], so the parent can open the form.</p>}
      <div className="mt-4 rounded-lg bg-slate-50 border border-slate-200 p-3" data-testid="try">
        <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm text-slate-800">Try it on yourself first</b><Link to={`/f/preview-${kind}`} {...NEW_TAB} className="text-sm font-semibold text-pswm hover:underline">See the form</Link></div>
        <form className="flex flex-wrap items-center gap-2 mt-2" onSubmit={(e) => { e.preventDefault(); void sendTest(); }}>
          <input type="tel" aria-label="Your WhatsApp number" placeholder="Your number, like 03 123456" value={test} onChange={(e) => { setTest(e.target.value); setTested(null); }} className={`${INPUT} !py-1.5 w-60 max-w-full`} />
          <button type="submit" className={`${BTN} !py-1.5`} disabled={busy || !canSave || !data.canSend || !okText || !test.trim()}>Send me a test</button>
        </form>
        <p role={tested?.bad ? 'alert' : 'status'} className={`text-xs mt-1.5 ${tested ? (tested.bad ? 'text-red-700' : 'text-emerald-800') : 'text-slate-600'}`}>{tested?.text ?? 'An example with an invented child. Nothing is saved.'}</p>
      </div>
      <p className="text-sm text-slate-700 mt-4" data-testid="audience">
        {!data.ready || !key ? '' : !who ? 'Counting the parents' : who.parents === 0 ? `Nobody to send to${left ? `: ${left}` : ''}.`
          : `${plural(ids.length, 'student')}, ${plural(to.length, 'parent')}${off.size ? ` of ${who.parents}` : ''}. Brothers and sisters come in one message, with one link each.${left ? ` Not included: ${left}.` : ''}`}
      </p>
      {who && who.parents > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={pick} className="text-sm font-semibold text-pswm hover:underline cursor-pointer" onClick={() => setPick((v) => !v)}>{pick ? 'Hide the list' : 'See or choose the parents'}</button>
          {pick && (
            <div className="mt-2 rounded-lg border border-slate-200" data-testid="pick">
              <div className="flex flex-wrap items-center gap-2 p-2 border-b border-slate-200">
                <input type="search" aria-label="Find a student" placeholder="Find a student" value={find} onChange={(e) => setFind(e.target.value)} className={`${INPUT} !py-1.5 flex-1 min-w-40`} />
                <button type="button" className={`${BTN} !py-1.5`} onClick={() => { setOff(new Set()); setSure(false); }}>Select all</button>
                <button type="button" className={`${BTN} !py-1.5`} onClick={() => { setOff(new Set(parents.map((p) => p.phone))); setSure(false); }}>Select none</button>
              </div>
              <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {parents.filter((p) => `${p.names.join(' ')} ${p.phone}`.toLowerCase().includes(find.trim().toLowerCase())).map((p) => (
                  <li key={p.phone}><label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"><input type="checkbox" checked={!off.has(p.phone)} onChange={() => { setOff((o) => { const s = new Set(o); if (!s.delete(p.phone)) s.add(p.phone); return s; }); setSure(false); }} className="size-4 accent-pswm" /><span className="flex-1 text-slate-800">{and(p.names)}</span><span className="text-xs text-slate-600 tabular-nums">{p.phone}</span></label></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {who && (who.left?.length ?? 0) > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={skipped} className="text-sm font-semibold text-pswm hover:underline cursor-pointer" onClick={() => setSkipped((v) => !v)}>{skipped ? 'Hide who does not get it' : `See who does not get it (${plural(who.left!.length, 'student')})`}</button>
          {skipped && (
            <div className="mt-2 rounded-lg border border-slate-200 max-h-72 overflow-y-auto" data-testid="left">
              {WHY.map(([why, label]) => [label, who.left!.filter((s) => s.why === why)] as const).filter(([, some]) => some.length > 0).map(([label, some]) => (
                <div key={label}>
                  <p className="sticky top-0 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{label}: {some.length}</p>
                  <ul className="divide-y divide-slate-100">{some.map((s, i) => <li key={`${s.id}-${i}`} className="px-3 py-2 text-sm"><Link to={`/students/${s.id}`} {...NEW_TAB} className="font-semibold text-pswm hover:underline">{s.name || 'Unknown student'}</Link></li>)}</ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {canSave && who && who.parents > 0 && (
        sure && to.length > 0 ? (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-3">
            <b className="text-sm text-amber-900 flex-1 min-w-52">Send WhatsApp messages to {plural(to.length, 'parent')} of {branch.name} now?</b>
            <button type="button" className={`${PRIMARY} !py-1.5`} disabled={busy} onClick={send}>{busy && <Loader2 className="size-4 animate-spin" />}Yes, send</button>
            <button type="button" className={`${BTN} !py-1.5`} disabled={busy} onClick={() => setSure(false)}>Cancel</button>
          </div>
        ) : <button type="button" className={`${PRIMARY} mt-3`} disabled={!data.canSend || !okText || to.length === 0} onClick={() => { setSure(true); setSaid(null); }}>Send to {plural(to.length, 'parent')}</button>
      )}
      {data.ready && !data.canSend && <p className="text-sm text-orange-800 mt-2">WhatsApp sending is not set up on this server.</p>}
      {said && <p role={said.bad ? 'alert' : 'status'} className={`text-sm mt-3 ${said.bad ? 'text-red-700' : 'text-emerald-800'}`}>{said.text}</p>}
    </div>
  );
}

const AUTO: { key: keyof FormsData['auto']; side?: Side; label: string; text: string }[] = [
  { key: 'package', side: 'Private', label: 'When a private package is finished', text: 'Feedback, the day after the last session was used.' },
  { key: 'semester', side: 'Group', label: 'When a semester ends', text: 'Feedback, the day after the last day, to students who did not stop.' },
  { key: 'reminder', label: 'One reminder after 3 days', text: 'Only to parents who did not answer, for group and private. Never more than one.' },
];

export function FormsTab({ side, data, canSave, reload }: { side: Side; data: FormsData; canSave: boolean; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [shown, setShown] = useState('');
  const branch = useBranch();
  const boss = canSave && isSuperUser(getStoredUser());
  const sent = data.sent.filter(onSide(side)), review = data.review.filter(onSide(side));
  const waiting = data.sent.some((b) => b.waiting > 0);
  // While messages go out, show the progress.
  useEffect(() => {
    if (!data.sending && !waiting) return;
    const t = setTimeout(() => void reload(), 5000);
    return () => clearTimeout(t);
  }, [data, waiting, reload]);

  const act = async (path: string, method: string, body?: unknown) => {
    setError('');
    try { await apiRequest(`/api/portal/followup-forms${path}`, { method, body: body ? JSON.stringify(body) : undefined }); } catch (e) { setError(failText(e)); }
    await reload();
  };
  const num = (n: number | null) => (n === null ? '' : n.toFixed(1));
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {review.length > 0 && (
        <section className={`${PANEL} p-5`}>
          <h2 className="text-sm font-bold text-slate-800">{plural(review.length, 'answer')} to approve</h2>
          <p className="text-sm text-slate-600 mt-0.5 mb-3">Nothing is saved on the student page before you approve it.</p>
          <div className="grid lg:grid-cols-2 gap-3">{review.map((a) => <ReviewCard key={a.id} a={a} canSave={canSave} onDone={() => void reload()} />)}</div>
        </section>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          <SendForm side={side} data={data} canSave={canSave} reload={reload} />
          {sent.length > 0 && (
            <div className={`${PANEL} overflow-x-auto`}>
              <table className="w-full min-w-[640px] text-sm" data-testid="sent">
                <thead><tr className="border-b border-slate-200"><th className={TH}>Sent</th><th className={`${TH} text-right`}>Parents</th><th className={`${TH} text-right`}>Answered</th><th className={`${TH} text-right`}>Coach</th><th className={`${TH} text-right`}>Progress</th><th className={`${TH} text-right`}>Recommend</th></tr></thead>
                <tbody className="tabular-nums">{sent.map((b) => (
                  <Fragment key={b.batch}>
                  <tr className="border-b border-slate-100 last:border-0 align-top">
                    <td className="px-4 py-3"><button type="button" aria-expanded={shown === b.batch} onClick={() => setShown((s) => (s === b.batch ? '' : b.batch))} className="text-left font-semibold text-pswm hover:underline cursor-pointer">{FORM[b.kind].label}, {b.label}<ChevronDown className={`inline size-4 ml-1 transition-transform ${shown === b.batch ? 'rotate-180' : ''}`} /></button><span className="block text-xs text-slate-600">{[day(b.at), b.by].filter(Boolean).join(', ')}</span>
                      {b.waiting > 0 && <span className="block text-xs font-semibold text-pswm">{plural(b.waiting, 'message')} still to send</span>}
                      {b.failed > 0 && <span className="flex flex-wrap items-center gap-2 text-xs text-orange-800 mt-1"><span title={b.error ?? ''}>{plural(b.failed, 'message')} not sent</span>{canSave && <button type="button" className="inline-flex items-center gap-1 font-semibold text-pswm hover:underline cursor-pointer" onClick={() => act(`/retry/${b.batch}`, 'POST')}><RotateCcw className="size-3" />Send again</button>}</span>}
                    </td>
                    <td className="px-4 py-3 text-right">{b.parents}</td><td className="px-4 py-3 text-right">{b.answered} of {b.students}</td>
                    {[b.coach, b.progress, b.recommend].map((n, i) => <td key={i} className="px-4 py-3 text-right">{num(n)}</td>)}
                  </tr>
                  {shown === b.batch && <tr className="border-b border-slate-100 bg-slate-50"><td colSpan={6} className="p-4"><FormAnswers batch={b} canSave={canSave && data.canSend} onChange={reload} /></td></tr>}
                  </Fragment>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div className={`${PANEL} p-5`} data-testid="auto">
            <h2 className="text-sm font-bold text-slate-800">Send automatically</h2>
            <div className="divide-y divide-slate-100">{AUTO.filter((a) => !a.side || a.side === side).map((a) => (
              <div key={a.key} className="grid grid-cols-[40px_1fr] gap-3 py-3">
                <button type="button" role="switch" aria-checked={data.auto[a.key]} aria-label={a.label} disabled={!boss} onClick={() => act('/auto', 'PUT', { locationId: branch.id, ...data.auto, [a.key]: !data.auto[a.key] })}
                  className={`mt-0.5 h-[22px] w-10 rounded-full p-[3px] cursor-pointer disabled:cursor-default disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${data.auto[a.key] ? 'bg-pswm' : 'bg-slate-400'}`}><span className={`block size-4 rounded-full bg-white transition-transform ${data.auto[a.key] ? 'translate-x-[18px]' : ''}`} /></button>
                <p className="text-sm"><b className="text-slate-800">{a.label}</b><span className="block text-xs text-slate-600">{a.text}</span></p>
              </div>
            ))}</div>
            <p className="text-xs text-slate-600">{boss ? 'Between 10:00 and 20:00. Switching it on does not write to older customers.' : 'Only a SiteMaster or super user can change this.'}</p>
          </div>
          <div className={`${PANEL} p-5 text-sm text-slate-700 space-y-2`}>
            <h2 className="font-bold text-slate-800">What happens with the answers</h2>
            <p>A rating of 3 or less puts the student at the top of today’s list as “Low rating”.</p>
            <p>All ratings also go to <Link to="/feedback" className="font-semibold text-pswm hover:underline">Feedback</Link>, with the answers from the mobile app.</p>
            <p>A link works for 7 days and one time. The missing-information form opens only with the child’s year of birth, and 5 wrong years lock it.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
