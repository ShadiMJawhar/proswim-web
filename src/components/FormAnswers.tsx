// One sending, student by student: who answered, what they said, who did not,
// and one reminder for those (user 2026-12-20: "to be able to send and to check").

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Loader2 } from 'lucide-react';
import { apiRequest } from '../api/portalApi';
import { BTN, PRIMARY, day, failText, plural, type Batch } from '../lib/followUps';
import { NEW_TAB } from '../lib/history';

interface Row {
  id: number; studentId: number; name: string; phone: string; status: string; sent: string | null; error: string | null; reminded: string | null; answered: string | null; expired: boolean;
  coach: number | null; progress: number | null; recommend: number | null; comment: string | null; review: string | null; coachName: string | null; canRemind: boolean; inApp: boolean;
}
type Show = 'all' | 'yes' | 'no' | 'failed';
const done = (r: Row) => !!r.answered || r.inApp;
const low = (r: Row) => [r.coach, r.progress, r.recommend].some((n) => n !== null && n <= 3);
const is: Record<Show, (r: Row) => boolean> = { all: () => true, yes: done, no: (r) => !done(r) && r.status !== 'Failed', failed: (r) => !done(r) && r.status === 'Failed' };
const CHIP = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${on ? 'bg-pswm border-pswm text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-pswm-tint'}`;

function state(r: Row): string {
  if (r.inApp) return 'Answered in the mobile app';
  if (r.answered) return `Answered on ${day(r.answered)}${r.review === 'Saved' ? ', saved on the student page' : r.review === 'Rejected' ? ', not used' : ''}`;
  if (r.status === 'Failed') return 'Not sent';
  if (r.status !== 'Sent') return 'Waiting to be sent';
  return [`Sent on ${day(r.sent ?? '')}`, r.reminded && `reminder on ${day(r.reminded)}`, r.expired ? 'no answer, link expired' : 'no answer yet'].filter(Boolean).join(', ');
}

export function FormAnswers({ batch, canSave, onChange }: { batch: Batch; canSave: boolean; onChange: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    try { setRows((await apiRequest<{ list: Row[] }>(`/api/portal/followup-forms/batch/${batch.batch}`)).list); } catch (e) { setSaid({ bad: true, text: failText(e) }); }
  }, [batch.batch]);
  // Read again when the numbers of this sending change.
  useEffect(() => { void load(); }, [load, batch.answered, batch.waiting, batch.failed]);

  if (!rows) return said ? <p role="alert" className="text-sm text-red-700">{said.text}</p> : <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" />Reading the answers</p>;
  const ask = new Set(rows.filter((r) => r.canRemind).map((r) => r.phone)).size;
  const remind = async () => {
    setBusy(true); setSaid(null);
    try {
      const r = await apiRequest<{ parents: number }>(`/api/portal/followup-forms/remind/${batch.batch}`, { method: 'POST', body: JSON.stringify({ parents: ask }) });
      setSaid({ bad: false, text: `Sending the reminder to ${plural(r.parents, 'parent')}.` });
      await Promise.all([load(), onChange()]);
    } catch (e) { setSaid({ bad: true, text: failText(e) }); } finally { setBusy(false); setSure(false); }
  };
  const tabs: [Show, string][] = [['all', 'All'], ['yes', 'Answered'], ['no', 'No answer'], ['failed', 'Not sent']];
  return (
    <div className="space-y-3" data-testid="answers">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map(([k, label]) => [k, label, rows.filter(is[k]).length] as const).filter(([k, , n]) => k === 'all' || n > 0 || show === k).map(([k, label, n]) => <button key={k} type="button" aria-pressed={show === k} className={CHIP(show === k)} onClick={() => setShow(k)}>{label} {n}</button>)}
      </div>
      {canSave && ask > 0 && (sure ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-3">
          <b className="text-sm text-amber-900 flex-1 min-w-52">Send one reminder on WhatsApp to {plural(ask, 'parent')} who did not answer?</b>
          <button type="button" className={`${PRIMARY} !py-1.5`} disabled={busy} onClick={remind}>{busy && <Loader2 className="size-4 animate-spin" />}Yes, send the reminder</button>
          <button type="button" className={`${BTN} !py-1.5`} disabled={busy} onClick={() => setSure(false)}>Cancel</button>
        </div>
      ) : <button type="button" className={`${BTN} !py-1.5`} onClick={() => { setSure(true); setSaid(null); }}><Bell className="size-4" />Remind {plural(ask, 'parent')} who did not answer</button>)}
      {said && <p role={said.bad ? 'alert' : 'status'} className={`text-sm ${said.bad ? 'text-red-700' : 'text-emerald-800'}`}>{said.text}</p>}
      <ul className="max-h-96 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {rows.filter(is[show]).map((r) => (
          <li key={r.id} className="px-4 py-2.5 text-sm">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link to={`/students/${r.studentId}`} {...NEW_TAB} className="font-semibold text-pswm hover:underline">{r.name || 'Unknown student'}</Link>
              <span className={`text-xs ${r.status === 'Failed' && !done(r) ? 'text-orange-800 font-semibold' : 'text-slate-600'}`} title={r.error ?? undefined}>{state(r)}</span>
            </div>
            {r.coach !== null && <p className={`mt-0.5 ${low(r) ? 'text-orange-800 font-medium' : 'text-slate-700'}`}>Coach{r.coachName ? ` ${r.coachName}` : ''} {r.coach}, progress {r.progress}, recommend {r.recommend} of 5</p>}
            {r.comment && <p dir="auto" className="mt-0.5 text-slate-800 whitespace-pre-wrap break-words">“{r.comment}”</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
