// The WhatsApp chat with the parent, inside the follow-up page (user 2026-12-19:
// "i see all chat with student parent"). Read live from the connected ProSwim
// number through our API; SiteMasters only. Times are Beirut time. Its own box
// beside the student (user: "a separate window not inside the other"); on smaller
// screens it opens over the page.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ExternalLink, File, Image, Loader2, MapPin, MessageCircle, Mic, Phone, RotateCcw, Send, Sticker, User, Video, X } from 'lucide-react';
import { NEW_TAB } from '../lib/history';
import { keepDraft, onSentElsewhere, unconfirmed, type Chat } from '../lib/followUpChat';
import { BTN, INPUT, PANEL, PRIMARY, useBranch } from '../lib/followUps';

const KIND: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  voice: { label: 'Voice message', icon: Mic }, photo: { label: 'Photo', icon: Image }, video: { label: 'Video', icon: Video }, file: { label: 'File', icon: File },
  sticker: { label: 'Sticker', icon: Sticker }, call: { label: 'Call', icon: Phone }, location: { label: 'Location', icon: MapPin }, contact: { label: 'Contact', icon: User },
};
const onPhone = (k: string) => ['voice', 'photo', 'video', 'file', 'contact', 'location', 'other'].includes(k);
const zone = { timeZone: 'Asia/Beirut' } as const;
const dayOf = (at: number) => new Date(at * 1000).toLocaleDateString('en-GB', { ...zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
const timeOf = (at: number) => new Date(at * 1000).toLocaleTimeString('en-GB', { ...zone, hour: '2-digit', minute: '2-digit' });

const BUBBLE = 'max-w-[82%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap break-words';

/** `open` matters only below 1440 px, where the chat does not fit beside the student. `page`: the chat is the whole page. */
export function ChatWindow({ page = false, chat, name, text, setText, canSave, open, onClose, tools, children }: {
  page?: boolean; chat: Chat; name: string; text: string; setText: (t: string) => void; canSave: boolean; open: boolean; onClose: () => void; tools?: React.ReactNode; children?: React.ReactNode;
}) {
  const branch = useBranch();
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef({ last: '', height: 0, open });
  const [wantOlder, setWantOlder] = useState(false);
  const list = chat.data?.messages ?? [];
  const last = `${list[list.length - 1]?.id ?? ''}|${chat.pending.length}`;
  // New message: go to the end, unless the person is reading further up. Older messages loaded above: stay where the person was reading.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const before = seen.current, atEnd = !before.last || before.open !== open || chat.pending.length > 0 || el.scrollTop + el.clientHeight >= before.height - 60;
    if (before.last !== last || before.open !== open) { if (atEnd) el.scrollTop = el.scrollHeight; }
    else if (el.scrollHeight !== before.height) { el.scrollTop += el.scrollHeight - before.height; setWantOlder(false); }
    seen.current = { last, height: el.scrollHeight, open };
  }, [last, list.length, chat.pending.length, open]);
  useEffect(() => { if (chat.data && !chat.data.more) setWantOlder(false); }, [chat.data]);
  useEffect(() => {
    if (!open || page) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, page, onClose]);
  useEffect(() => onSentElsewhere(chat.id, (sent) => { if (text.trim() === sent) setText(''); }), [chat.id, text, setText]);

  if (chat.state === 'off') return null;
  const long = text.trim().length > 4000, ready = chat.state === 'on';
  return (
    <section data-testid="chat" aria-label={`WhatsApp chat about ${name}`}
      className={page ? `${PANEL} flex flex-col h-full max-w-4xl mx-auto overflow-hidden max-sm:rounded-none` : `${PANEL} ${open ? 'flex' : 'hidden'} min-[90rem]:flex flex-col min-h-0 overflow-hidden fixed inset-0 z-50 max-sm:rounded-none sm:inset-auto sm:right-4 sm:bottom-4 sm:w-[420px] sm:h-[min(680px,calc(100vh-2rem))] sm:shadow-2xl min-[90rem]:static min-[90rem]:z-auto min-[90rem]:w-auto min-[90rem]:h-auto min-[90rem]:shadow-none`}>
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200">
        <MessageCircle className="size-5 shrink-0 text-emerald-700" />
        <div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-slate-800 truncate">WhatsApp, {name}’s parent</h2><p className="text-xs text-slate-600 tabular-nums">{chat.data?.to ?? 'ProSwim number'}</p></div>
        {!page && <Link to={`/follow-ups/chat/${chat.id}`} {...NEW_TAB} onClick={() => keepDraft(chat.id, text)} className="shrink-0 inline-flex items-center gap-1.5 text-sm font-semibold text-pswm hover:underline"><ExternalLink className="size-4" />New page</Link>}
        <button type="button" aria-label="Close the chat" onClick={onClose} className={`${page ? '' : 'min-[90rem]:hidden'} rounded-lg p-2 text-slate-600 hover:bg-slate-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-pswm`}><X className="size-5" /></button>
      </div>
      <div ref={box} role="log" aria-label="Messages" tabIndex={0} className="flex-1 min-h-0 overflow-y-auto bg-slate-50 p-3 space-y-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pswm">
        {chat.state === 'loading' && <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" />Reading the chat</p>}
        {chat.state === 'failed' && <div role="alert" className="space-y-3 text-sm text-red-700"><p className="flex items-center gap-2"><AlertCircle className="size-4 shrink-0" />The chat could not be read.</p><button type="button" className={`${BTN} !py-1`} onClick={chat.reload}><RotateCcw className="size-3.5" />Try again</button></div>}
        {ready && list.length + chat.pending.length === 0 && <p className="text-sm text-slate-600">No messages yet between ProSwim {branch.name} and this number.</p>}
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
      {chat.state !== 'failed' && (
        <div className="border-t border-slate-200 p-3">
          {list.some((m) => onPhone(m.kind)) && <p className="text-xs text-slate-600 mb-2">Voice messages, photos and files open only on the {branch.name} phone.</p>}
          <textarea id="fu-msg" dir="auto" rows={5} aria-label="Message, ready to change and send" placeholder="Write a message" value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} w-full leading-relaxed`} />
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {canSave && <button type="button" className={`${PRIMARY} !py-1.5`} disabled={!ready || chat.busy || !text.trim() || long} onClick={async () => { if (await chat.send(text)) setText(''); }}>{chat.busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Send from ProSwim {branch.name}</button>}
            {tools}
          </div>
          {long && <p className="text-sm text-red-700 mt-2">The message is too long. The limit is 4,000 characters.</p>}
          {chat.error && <p role="alert" className="text-sm text-red-700 mt-2">{chat.error}</p>}
          {children}
        </div>
      )}
    </section>
  );
}
