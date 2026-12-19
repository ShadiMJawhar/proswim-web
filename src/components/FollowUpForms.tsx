// Forms tab of the Follow-ups page (user 2026-12-18: "a form that student can fill
// easily, with a token", "feedback form after a closed package or end of semester",
// "send it to all people in semester"). Sending is confirmed with the exact number
// of parents; answers with missing information wait here for approval.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RotateCcw } from 'lucide-react';
import { apiRequest, getStoredUser, isSuperUser } from '../api/portalApi';
import { NEW_TAB } from '../lib/history';
import { BACK, BTN, INPUT, PANEL, PRIMARY, TH, day, failText, plural, useBranch, type Answer, type FormsData, type Kind } from '../lib/followUps';

const FORM: Record<Kind, { label: string; text: string }> = {
  feedback: { label: 'Feedback', text: 'How was it? 3 ratings and a comment, under 1 minute.' },
  info: { label: 'Missing information', text: 'Emergency contact, medical notes, brothers and sisters. About 2 minutes.' },
};
interface Audience { students: number; send: number; parents: number; already: number; noPhone: number; noMessages: number }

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

function SendForm({ data, canSave, reload }: { data: FormsData; canSave: boolean; reload: () => Promise<void> }) {
  const branch = useBranch();
  const [kind, setKind] = useState<Kind>('feedback');
  const [group, setGroup] = useState('');
  const [msg, setMsg] = useState<Partial<Record<Kind, string>>>({});
  const [who, setWho] = useState<Audience | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);

  const groups = data.groups.filter((g) => kind === 'info' || g.ended);
  const chosen = groups.find((g) => g.key === group) ?? groups[0];
  const key = chosen?.key ?? '';
  const text = msg[kind] ?? data.text[kind];
  // `sent` in the list: after a sending, the same group has fewer parents left.
  const sent = data.sent.length;
  useEffect(() => {
    if (!key || !data.ready) return;
    let alive = true;
    setWho(null); setSure(false);
    apiRequest<Audience>(`/api/portal/followup-forms/audience?locationId=${branch.id}&group=${encodeURIComponent(key)}&kind=${kind}`)
      .then((r) => { if (alive) setWho(r); }).catch((e) => { if (alive) setSaid({ bad: true, text: failText(e) }); });
    return () => { alive = false; };
  }, [key, kind, data.ready, sent, branch.id]);

  const send = async () => {
    if (!who) return;
    setBusy(true); setSaid(null);
    try {
      const r = await apiRequest<{ students: number; parents: number }>('/api/portal/followup-forms/send', { method: 'POST', body: JSON.stringify({ locationId: branch.id, group: key, kind, message: text, parents: who.parents }) });
      setSaid({ bad: false, text: `Sending to ${plural(r.parents, 'parent')}. It takes about ${plural(Math.max(1, Math.ceil(r.parents * 4 / 60)), 'minute')}; you can close this page.` });
      await reload();
    } catch (e) { setSaid({ bad: true, text: failText(e) }); } finally { setBusy(false); setSure(false); }
  };
  const left = who && [who.already && `${who.already} ${kind === 'feedback' ? 'already have this form or gave feedback' : 'have nothing missing or already have the form'}`, who.noPhone && `${who.noPhone} without a WhatsApp number`, who.noMessages && `${who.noMessages} asked for no messages`].filter(Boolean).join(', ');
  const okText = text.includes('[link]') && text.trim().length >= 20;

  return (
    <div className={`${PANEL} p-5`} data-testid="send-form">
      <h2 className="text-sm font-bold text-slate-800">Send a form to a group</h2>
      <div className="grid sm:grid-cols-2 gap-2 mt-3" role="radiogroup" aria-label="Form">
        {(Object.keys(FORM) as Kind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setSaid(null); }} className={`text-left rounded-lg border px-3.5 py-2.5 text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-pswm ${kind === k ? 'border-pswm bg-pswm-tint' : 'border-slate-300 hover:bg-slate-50'}`}>
            <b className="block text-slate-800">{FORM[k].label}</b><span className="text-xs text-slate-600">{FORM[k].text}</span>
          </button>
        ))}
      </div>
      <label className="text-xs font-semibold text-slate-600 grid gap-1 mt-4">Who
        <select value={key} onChange={(e) => { setGroup(e.target.value); setSaid(null); }} className={`${INPUT} w-full`}>
          {groups.map((g) => <option key={g.key} value={g.key}>{g.label}{g.ends ? `, ${g.ended ? 'finished' : 'until'} ${day(g.ends)}` : ''}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-slate-600 grid gap-1 mt-4">WhatsApp message
        <textarea rows={4} value={text} onChange={(e) => setMsg((m) => ({ ...m, [kind]: e.target.value }))} className={`${INPUT} w-full leading-relaxed font-normal`} />
      </label>
      <p className="text-xs text-slate-600 mt-1">[child] becomes the first name. [link] becomes the private link. Both are filled in for each parent.</p>
      {!okText && <p className="text-sm text-red-700 mt-2">The message must contain [link], so the parent can open the form.</p>}
      <p className="text-sm text-slate-700 mt-4" data-testid="audience">
        {!data.ready ? '' : !who ? 'Counting the parents' : who.parents === 0 ? `Nobody to send to${left ? `: ${left}` : ''}.`
          : `${plural(who.send, 'student')}, ${plural(who.parents, 'parent')}. Brothers and sisters come in one message, with one link each.${left ? ` Not included: ${left}.` : ''}`}
      </p>
      {canSave && who && who.parents > 0 && (
        sure ? (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-3">
            <b className="text-sm text-amber-900 flex-1 min-w-52">Send WhatsApp messages to {plural(who.parents, 'parent')} of {branch.name} now?</b>
            <button type="button" className={`${PRIMARY} !py-1.5`} disabled={busy} onClick={send}>{busy && <Loader2 className="size-4 animate-spin" />}Yes, send</button>
            <button type="button" className={`${BTN} !py-1.5`} disabled={busy} onClick={() => setSure(false)}>Cancel</button>
          </div>
        ) : <button type="button" className={`${PRIMARY} mt-3`} disabled={!data.canSend || !okText} onClick={() => { setSure(true); setSaid(null); }}>Send to {plural(who.parents, 'parent')}</button>
      )}
      {data.ready && !data.canSend && <p className="text-sm text-orange-800 mt-2">WhatsApp sending is not set up on this server.</p>}
      {said && <p role={said.bad ? 'alert' : 'status'} className={`text-sm mt-3 ${said.bad ? 'text-red-700' : 'text-emerald-800'}`}>{said.text}</p>}
    </div>
  );
}

const AUTO: { key: keyof FormsData['auto']; label: string; text: string }[] = [
  { key: 'package', label: 'When a private package is finished', text: 'Feedback, the day after the last session was used.' },
  { key: 'semester', label: 'When a semester ends', text: 'Feedback, the day after the last day, to students who did not stop.' },
  { key: 'reminder', label: 'One reminder after 3 days', text: 'Only to parents who did not answer. Never more than one.' },
];

export function FormsTab({ data, canSave, reload }: { data: FormsData; canSave: boolean; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const branch = useBranch();
  const boss = canSave && isSuperUser(getStoredUser());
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
      {data.review.length > 0 && (
        <section className={`${PANEL} p-5`}>
          <h2 className="text-sm font-bold text-slate-800">{plural(data.review.length, 'answer')} to approve</h2>
          <p className="text-sm text-slate-600 mt-0.5 mb-3">Nothing is saved on the student page before you approve it.</p>
          <div className="grid lg:grid-cols-2 gap-3">{data.review.map((a) => <ReviewCard key={a.id} a={a} canSave={canSave} onDone={() => void reload()} />)}</div>
        </section>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          <SendForm data={data} canSave={canSave} reload={reload} />
          {data.sent.length > 0 && (
            <div className={`${PANEL} overflow-x-auto`}>
              <table className="w-full min-w-[640px] text-sm" data-testid="sent">
                <thead><tr className="border-b border-slate-200"><th className={TH}>Sent</th><th className={`${TH} text-right`}>Parents</th><th className={`${TH} text-right`}>Answered</th><th className={`${TH} text-right`}>Coach</th><th className={`${TH} text-right`}>Progress</th><th className={`${TH} text-right`}>Recommend</th></tr></thead>
                <tbody className="tabular-nums">{data.sent.map((b) => (
                  <tr key={b.batch} className="border-b border-slate-100 last:border-0 align-top">
                    <td className="px-4 py-3"><b className="text-slate-800">{FORM[b.kind].label}</b>, {b.label}<span className="block text-xs text-slate-600">{[day(b.at), b.by].filter(Boolean).join(', ')}</span>
                      {b.waiting > 0 && <span className="block text-xs font-semibold text-pswm">{plural(b.waiting, 'message')} still to send</span>}
                      {b.failed > 0 && <span className="flex flex-wrap items-center gap-2 text-xs text-orange-800 mt-1"><span title={b.error ?? ''}>{plural(b.failed, 'message')} not sent</span>{canSave && <button type="button" className="inline-flex items-center gap-1 font-semibold text-pswm hover:underline cursor-pointer" onClick={() => act(`/retry/${b.batch}`, 'POST')}><RotateCcw className="size-3" />Send again</button>}</span>}
                    </td>
                    <td className="px-4 py-3 text-right">{b.parents}</td><td className="px-4 py-3 text-right">{b.answered} of {b.students}</td>
                    {[b.coach, b.progress, b.recommend].map((n, i) => <td key={i} className="px-4 py-3 text-right">{num(n)}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div className={`${PANEL} p-5`} data-testid="auto">
            <h2 className="text-sm font-bold text-slate-800">Send automatically</h2>
            <div className="divide-y divide-slate-100">{AUTO.map((a) => (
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
