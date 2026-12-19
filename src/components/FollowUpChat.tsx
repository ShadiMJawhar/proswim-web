// The WhatsApp chat with the parent, inside the follow-up page (user 2026-12-19:
// "i see all chat with student parent"). Read live from the connected ProSwim
// number through our API; SiteMasters only. Times are Beirut time.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, File, Image, Loader2, MapPin, Mic, Phone, RotateCcw, Send, Sticker, User, Video } from 'lucide-react';
import { unconfirmed, type Chat } from '../lib/followUpChat';
import { BTN, PRIMARY, useBranch } from '../lib/followUps';

const KIND: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  voice: { label: 'Voice message', icon: Mic }, photo: { label: 'Photo', icon: Image }, video: { label: 'Video', icon: Video }, file: { label: 'File', icon: File },
  sticker: { label: 'Sticker', icon: Sticker }, call: { label: 'Call', icon: Phone }, location: { label: 'Location', icon: MapPin }, contact: { label: 'Contact', icon: User },
};
const onPhone = (k: string) => ['voice', 'photo', 'video', 'file', 'contact', 'location', 'other'].includes(k);
const zone = { timeZone: 'Asia/Beirut' } as const;
const dayOf = (at: number) => new Date(at * 1000).toLocaleDateString('en-GB', { ...zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
const timeOf = (at: number) => new Date(at * 1000).toLocaleTimeString('en-GB', { ...zone, hour: '2-digit', minute: '2-digit' });

const BUBBLE = 'max-w-[82%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap break-words';

export function ChatBox({ chat, name }: { chat: Chat; name: string }) {
  const branch = useBranch();
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef({ last: '', height: 0 });
  const [wantOlder, setWantOlder] = useState(false);
  const list = chat.data?.messages ?? [];
  const last = `${list[list.length - 1]?.id ?? ''}|${chat.pending.length}`;
  // New message: go to the end, unless the person is reading further up. Older messages loaded above: stay where the person was reading.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const before = seen.current, atEnd = !before.last || chat.pending.length > 0 || el.scrollTop + el.clientHeight >= before.height - 60;
    if (before.last !== last) { if (atEnd) el.scrollTop = el.scrollHeight; }
    else if (el.scrollHeight !== seen.current.height) { el.scrollTop += el.scrollHeight - seen.current.height; setWantOlder(false); }
    seen.current = { last, height: el.scrollHeight };
  }, [last, list.length, chat.pending.length]);
  useEffect(() => { if (chat.data && !chat.data.more) setWantOlder(false); }, [chat.data]);

  if (chat.state === 'off') return null;
  return (
    <section data-testid="chat">
      <h3 className="text-sm font-bold text-slate-800">WhatsApp chat</h3>
      {chat.state === 'loading' && <p className="flex items-center gap-2 text-sm text-slate-600 mt-2"><Loader2 className="size-4 animate-spin" />Reading the chat</p>}
      {chat.state === 'failed' && <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700 mt-2"><span className="flex items-center gap-2"><AlertCircle className="size-4 shrink-0" />The chat could not be read.</span><button type="button" className={`${BTN} !py-1`} onClick={chat.reload}><RotateCcw className="size-3.5" />Try again</button></p>}
      {chat.state === 'on' && (
        list.length + chat.pending.length === 0 ? <p className="text-sm text-slate-600 mt-1">No messages yet between ProSwim {branch.name} and this number.</p> : (
          <>
            <div ref={box} role="log" aria-label={`WhatsApp chat about ${name}`} tabIndex={0} className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 focus-visible:outline-2 focus-visible:outline-pswm">
              {chat.data?.more && <div className="text-center pb-1"><button type="button" className={`${BTN} !py-1 !text-xs`} disabled={wantOlder} onClick={() => { setWantOlder(true); chat.older(); }}>{wantOlder && <Loader2 className="size-3.5 animate-spin" />}Show older messages</button></div>}
              {list.map((m, i) => {
                const K = KIND[m.kind], newDay = i === 0 || dayOf(list[i - 1].at) !== dayOf(m.at);
                return (
                  <div key={m.id || i}>
                    {newDay && <p className="text-center text-xs font-semibold text-slate-600 py-1.5">{dayOf(m.at)}</p>}
                    <div className={`flex ${m.me ? 'justify-end' : 'justify-start'}`}>
                      <div className={`${BUBBLE} ${m.me ? 'bg-emerald-100 text-emerald-950' : 'bg-white border border-slate-200 text-slate-800'}`}>
                        <span className="sr-only">{m.me ? 'ProSwim: ' : 'Parent: '}</span>
                        {m.quote && <span dir="auto" className="block border-l-2 border-slate-400 pl-2 mb-1 text-xs opacity-80 line-clamp-2">{m.quote}</span>}
                        {m.kind === 'deleted' ? <i>Deleted message</i> : (
                          <>
                            {m.kind !== 'text' && <span className="flex items-center gap-1.5 font-medium">{K && <K.icon className="size-3.5 shrink-0" />}{K?.label ?? 'Other message'}</span>}
                            {m.text && <span dir="auto" className="block">{m.text}</span>}
                          </>
                        )}
                        <span className="block text-right text-[11px] opacity-75 tabular-nums mt-0.5">{timeOf(m.at)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {chat.pending.map((p) => <div key={`${p.at}${p.text}`} className="flex justify-end"><div className={`${BUBBLE} bg-emerald-50 border border-dashed border-emerald-700 text-emerald-950`}><span dir="auto" className="block">{p.text}</span><span className="block text-right text-[11px]">{unconfirmed(p) ? 'Not confirmed yet. Check on the phone before you send it again.' : 'On its way'}</span></div></div>)}
            </div>
            {list.some((m) => onPhone(m.kind)) && <p className="text-xs text-slate-600 mt-1.5">Voice messages, photos and files open only on the {branch.name} phone.</p>}
          </>
        )
      )}
    </section>
  );
}

/** Under the message box: sends from the ProSwim number. */
export function ChatSend({ chat, text, canSave, onSent, children }: { chat: Chat; text: string; canSave: boolean; onSent: () => void; children?: React.ReactNode }) {
  const branch = useBranch();
  const long = text.trim().length > 4000;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        {chat.state === 'on' && canSave && <button type="button" className={`${PRIMARY} !py-1.5`} disabled={chat.busy || !text.trim() || long} onClick={async () => { if (await chat.send(text)) onSent(); }}>{chat.busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Send from ProSwim {branch.name}</button>}
        {children}
      </div>
      {long && <p className="text-sm text-red-700 mt-2">The message is too long. The limit is 4,000 characters.</p>}
      {chat.error && <p role="alert" className="text-sm text-red-700 mt-2">{chat.error}</p>}
    </>
  );
}
