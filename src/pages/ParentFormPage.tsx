// What a parent sees behind a private link (/f/:token). No login, no menu.
// The server decides everything: link, expiry, year of birth, one answer only.

import { useEffect, useId, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { BACK } from '../lib/followUps';

const API = import.meta.env.VITE_API_BASE_URL || '';
const KEY = import.meta.env.VITE_API_KEY || 'dev-api-key-12345';
interface Form { state: string; kind?: 'feedback' | 'info'; first?: string; branch?: string; expires?: string; askBack?: boolean; coach?: string | null; about?: 'Group' | 'Private' | null }
interface Reply { ok?: boolean; low?: boolean; state?: string; message?: string; branch?: string }

// /f/preview-feedback and /f/preview-info: the same page with an invented child, for staff. It never asks the server.
const isPreview = (token: string) => token === 'preview-feedback' || token === 'preview-info';
async function call(token: string, path = '', body?: unknown): Promise<{ status: number; data: Form & Reply }> {
  if (isPreview(token)) {
    if (!body) return { status: 200, data: { state: 'open', kind: token === 'preview-info' ? 'info' : 'feedback', first: 'Karim', branch: 'Dunes', askBack: true, coach: 'Coach Sami', about: 'Group' } };
    const b = body as { coach?: number; progress?: number; recommend?: number };
    return { status: 200, data: { state: 'answered', ok: true, low: Math.min(b.coach ?? 5, b.progress ?? 5, b.recommend ?? 5) <= 3 } };
  }
  const r = await fetch(`${API}/api/public/form/${encodeURIComponent(token)}${path}`, {
    method: body ? 'POST' : 'GET', headers: { 'X-API-KEY': KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

const FIELD = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-base font-normal text-slate-800 placeholder:text-slate-500 focus:outline-2 focus:outline-pswm';
const LABEL = 'block text-sm font-semibold text-slate-600';
const SEND = 'w-full rounded-lg bg-pswm py-3.5 text-base font-semibold text-white hover:bg-pswm-dark disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm';
const NO_NET = 'There is no connection. Your answers are still here; please try again.';
const CLOSED: Record<string, [string, string]> = {
  answered: ['Thank you', 'We already received your answer. This link works one time only.'],
  locked: ['This link is locked', 'The year was wrong 5 times. Please ask ProSwim for a new link.'],
  expired: ['This link has expired', 'It worked for 7 days. Please ask ProSwim for a new link.'],
  unknown: ['This link does not work', 'Please open it again from the WhatsApp message, or ask ProSwim for a new one.'],
  offline: ['We cannot open the form', 'Please check your connection and open the link again.'],
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="border-t border-slate-200 pt-4 space-y-3 min-w-0"><legend className="float-left w-full font-bold text-slate-800 mb-3">{title}</legend><div className="clear-both space-y-3">{children}</div></fieldset>;
}
function Problem({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) ref.current?.scrollIntoView({ block: 'center' }); }, [text]);
  return text ? <p ref={ref} role="alert" className="rounded-lg bg-red-50 px-3.5 py-2.5 text-[15px] font-semibold text-red-800">{text}</p> : null;
}
function Rate({ title, value, onChange }: { title: string; value: number; onChange: (n: number) => void }) {
  const id = useId();
  return (
    <div className="border-t border-slate-200 pt-4">
      <p id={id} className="font-bold text-slate-800">{title}</p>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-5 gap-2 mt-3">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} onClick={() => onChange(n)} className={`rounded-lg border py-3 text-base font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${value === n ? 'bg-pswm border-pswm text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-pswm-tint'}`}>{n}</button>)}
      </div>
      <div className="flex justify-between text-[13px] text-slate-600 mt-1.5"><span>Not at all</span><span>Very much</span></div>
    </div>
  );
}

function FeedbackForm({ f, token, onEnd }: { f: Form; token: string; onEnd: (title: string, text: string) => void }) {
  const [r, setR] = useState([0, 0, 0]);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (i: number) => (n: number) => { setR((o) => o.map((x, j) => (j === i ? n : x))); setError(''); };
  const send = async () => {
    const miss = r.filter((n) => !n).length;
    if (miss) { setError(`Please choose a number for ${miss === 1 ? 'the last question' : `the ${miss} questions left`}.`); return; }
    setBusy(true); setError('');
    try {
      const { status, data } = await call(token, '/feedback', { coach: r[0], progress: r[1], recommend: r[2], comment });
      if (status === 200) onEnd('Thank you', data.low ? `We are sorry that not everything was as you expected. Someone from ProSwim ${f.branch} will call you.` : `We are happy that ${f.first} enjoyed it. See you at the pool.`);
      else if (status === 409) onEnd(...CLOSED[data.state ?? 'unknown']);
      else setError(data.message ?? 'Something went wrong. Please try again.');
    } catch { setError(NO_NET); }
    setBusy(false);
  };
  return (
    <>
      <h1 className="text-2xl font-bold text-slate-800">How was it for {f.first}?</h1>
      <p className="text-slate-700">{f.about === 'Private' ? 'The private package' : 'The swimming semester'}{f.coach ? ` with ${f.coach}` : ''} has finished. Three questions, less than 1 minute.</p>
      <Rate title="How satisfied are you with the coach?" value={r[0]} onChange={set(0)} />
      <Rate title={`How noticeable is ${f.first}’s progress?`} value={r[1]} onChange={set(1)} />
      <Rate title="How likely are you to recommend ProSwim to other families?" value={r[2]} onChange={set(2)} />
      <label className="block border-t border-slate-200 pt-4 font-bold text-slate-800">What could we do better?<textarea rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="You can leave this empty" className={FIELD} /></label>
      <Problem text={error} />
      <button type="button" className={SEND} disabled={busy} onClick={send}>Send</button>
      <p className="text-sm text-slate-600">Only the ProSwim office reads your answer.</p>
    </>
  );
}

function InfoForm({ f, token, onEnd }: { f: Form; token: string; onEnd: (title: string, text: string) => void }) {
  const [year, setYear] = useState('');
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ name: '', phone: '', medical: '', none: false, siblings: '', back: '' as '' | keyof typeof BACK, more: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<typeof a>) => { setA((o) => ({ ...o, ...x })); setError(''); };

  const post = async (path: string, body: unknown, done: () => void) => {
    setBusy(true); setError('');
    try {
      const { status, data } = await call(token, path, body);
      if (status === 200) done();
      else if (status === 409 || data.state === 'locked') onEnd(...CLOSED[data.state ?? 'unknown']);
      else setError(data.message ?? 'Something went wrong. Please try again.');
    } catch { setError(NO_NET); }
    setBusy(false);
  };
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(year)) { setError('Please write the year with 4 digits, for example 2015.'); return; }
    void post('/check', { year: Number(year) }, () => setOpen(true));
  };
  const send = () => {
    if (a.name.trim().length < 2 || a.phone.replace(/\D/g, '').length < 7) setError('Please write the name and phone number for an emergency.');
    else if (!a.none && !a.medical.trim()) setError('Please write the medical information, or tick “Nothing to tell”.');
    else if (f.askBack && !a.back) setError(`Please tell us if ${f.first} would like to continue.`);
    else void post('/info', { ...a, back: a.back || null, year: Number(year) }, () => onEnd('Thank you', `We received your answers about ${f.first}. This link is now closed, so nobody can open it again.`));
  };

  if (!open) return (
    <form onSubmit={check} className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-800">Hello</h1>
      <p className="text-slate-700">We have a few questions about {f.first}. It takes about 2 minutes.</p>
      <label className={LABEL}>To open the form, write {f.first}’s year of birth<input type="text" inputMode="numeric" maxLength={4} autoComplete="off" value={year} onChange={(e) => { setYear(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="For example 2015" className={FIELD} /></label>
      <Problem text={error} />
      <button type="submit" className={SEND} disabled={busy}>Open the form</button>
      <p className="text-sm text-slate-600">This private link was sent to your phone only. It works one time, for 7 days.</p>
    </form>
  );
  return (
    <>
      <h1 className="text-2xl font-bold text-slate-800">About {f.first}</h1>
      <Section title="Who can we call in an emergency?">
        <label className={LABEL}>Name<input type="text" autoComplete="name" maxLength={100} value={a.name} onChange={(e) => set({ name: e.target.value })} className={FIELD} /></label>
        <label className={LABEL}>Phone<input type="tel" autoComplete="tel" maxLength={30} value={a.phone} onChange={(e) => set({ phone: e.target.value })} className={FIELD} /></label>
        <p className="text-[13px] text-slate-600">For a number outside Lebanon, start with + and the country code.</p>
      </Section>
      <Section title="Anything medical the coach must know?">
        {!a.none && <label className={LABEL}>Allergy, asthma, medicine or other<textarea rows={2} maxLength={1000} value={a.medical} onChange={(e) => set({ medical: e.target.value })} className={FIELD} /></label>}
        <button type="button" role="checkbox" aria-checked={a.none} onClick={() => set({ none: !a.none })} className="flex items-center gap-2.5 py-1 text-slate-800 cursor-pointer focus-visible:outline-2 focus-visible:outline-pswm">
          <span className={`grid place-items-center size-5 rounded border-2 ${a.none ? 'bg-pswm border-pswm text-white' : 'border-slate-400'}`}>{a.none && <Check className="size-3.5" strokeWidth={3.5} />}</span>Nothing to tell
        </button>
      </Section>
      <Section title="Brothers or sisters at ProSwim?">
        <label className={LABEL}>Names, or leave it empty<input type="text" maxLength={300} value={a.siblings} onChange={(e) => set({ siblings: e.target.value })} className={FIELD} /></label>
      </Section>
      {f.askBack && (
        <Section title={`Would ${f.first} like to continue?`}>
          <div className="grid gap-2">{(Object.keys(BACK) as (keyof typeof BACK)[]).map((k) => <button key={k} type="button" aria-pressed={a.back === k} onClick={() => set({ back: a.back === k ? '' : k, more: '' })} className={`rounded-lg border px-3.5 py-3 text-left font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${a.back === k ? 'bg-pswm border-pswm text-white' : 'border-slate-300 text-slate-700 hover:bg-pswm-tint'}`}>{BACK[k]}</button>)}</div>
          {(a.back === 'other' || a.back === 'no') && <label className={LABEL}>{a.back === 'other' ? 'Which days and times suit you?' : 'Can you tell us why?'}<input type="text" maxLength={500} value={a.more} onChange={(e) => set({ more: e.target.value })} className={FIELD} /></label>}
        </Section>
      )}
      <Problem text={error} />
      <button type="button" className={SEND} disabled={busy} onClick={send}>Send</button>
      <p className="text-sm text-slate-600">Only the ProSwim team reads your answers.</p>
    </>
  );
}

export function ParentFormPage() {
  const { token = '' } = useParams();
  const [f, setF] = useState<Form | null>(null);
  const [end, setEnd] = useState<[string, string] | null>(null);
  useEffect(() => {
    let alive = true;
    document.title = 'ProSwim';
    call(token).then(({ status, data }) => { if (!alive) return; if (status === 200) setF(data); else setEnd(CLOSED[data.state ?? 'unknown'] ?? CLOSED.unknown); }).catch(() => { if (alive) setEnd(CLOSED.offline); });
    return () => { alive = false; };
  }, [token]);
  const finish = (title: string, text: string) => { setEnd([title, text]); window.scrollTo(0, 0); };
  return (
    <div className="min-h-dvh bg-white">
      <main className="mx-auto max-w-[440px] px-5 pt-7 pb-14 space-y-5 text-base">
        <img src={`${import.meta.env.BASE_URL}ProSwimLogo.png`} alt="ProSwim" className="h-9 w-auto" />
        {isPreview(token) && <p className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-sm font-semibold text-amber-900">This is only an example. Nothing you enter here is saved.</p>}
        {end ? <div role="status" className="space-y-2"><h1 className="text-2xl font-bold text-slate-800">{end[0]}</h1><p className="text-slate-700">{end[1]}</p></div>
          : !f ? <p className="text-slate-600">Opening the form</p>
          : f.kind === 'feedback' ? <FeedbackForm f={f} token={token} onEnd={finish} /> : <InfoForm f={f} token={token} onEnd={finish} />}
      </main>
    </div>
  );
}
