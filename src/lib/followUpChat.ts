// Reads and sends the WhatsApp chat of one student (see components/FollowUpChat).

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, getStoredUser } from '../api/portalApi';
import { FIRST_BRANCH, failText, useBranch } from './followUps';

interface Msg { id: string; me: boolean; kind: string; text: string; quote: string | null; at: number }
interface ChatData { canChat: boolean; why?: string; first?: string; last?: string; to?: string; more?: boolean; messages?: Msg[] }
export interface Pending { text: string; at: number }
export interface Chat {
  id: number; state: 'off' | 'loading' | 'on' | 'failed'; data: ChatData | null; pending: Pending[]; busy: boolean; error: string;
  reload: () => void; older: () => void; send: (text: string) => Promise<boolean>;
}

const DRAFT = 'portalChatDraft:';
/** The message on the Follow-ups page goes along when the chat is opened on its own page. */
export const keepDraft = (id: number, text: string) => localStorage.setItem(DRAFT + id, text);
export const takeDraft = (id: number) => localStorage.getItem(DRAFT + id) ?? '';
export const dropDraft = (id: number) => localStorage.removeItem(DRAFT + id);

// The same chat can be open on two pages: a message sent on one is cleared from the box of the other, so it is not sent twice.
const SENT = 'portal-chat-sent';
function tellSent(id: number, text: string) { const c = new BroadcastChannel(SENT); c.postMessage({ id, text }); c.close(); }
export function onSentElsewhere(id: number, done: (text: string) => void) {
  const c = new BroadcastChannel(SENT);
  c.onmessage = (e: MessageEvent<{ id: number; text: string }>) => { if (e.data.id === id) done(e.data.text); };
  return () => c.close();
}

const EVERY = 20_000;
const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
/** Not seen in the chat 2 minutes after sending. */
export const unconfirmed = (p: Pending) => Date.now() / 1000 - p.at > 120;

/** One student's chat. 'off' = not for this user, branch or number: the page then works as before. */
export function useChat(studentId: number): Chat {
  const branch = useBranch();
  const allowed = (getStoredUser()?.userType ?? '').toLowerCase() === 'sitemaster';
  const [data, setData] = useState<ChatData | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(40);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const d = await apiRequest<ChatData>(`/api/portal/followup-chat/${studentId}?locationId=${branch.id}&limit=${limit}`);
      if (mine !== turn.current) return;
      setData(d); setFailed(false);
      setPending((list) => list.filter((p) => !d.messages?.some((m) => m.me && flat(m.text) === flat(p.text) && m.at >= p.at - 120)));
    } catch { if (mine === turn.current) setFailed(true); }
  }, [studentId, branch.id, limit]);

  // A short wait first, so clicking quickly through the list does not read every chat on the way.
  useEffect(() => {
    if (!allowed) return;
    const t = setTimeout(() => void load(), 250), counter = turn;
    return () => { clearTimeout(t); counter.current++; };
  }, [allowed, load]);
  const live = !!data?.canChat, hurry = pending.some((p) => !unconfirmed(p));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, hurry ? 4000 : EVERY);
    return () => clearInterval(t);
  }, [live, load, hurry]);

  const send = async (text: string) => {
    const t = text.trim();
    setBusy(true); setError('');
    try {
      await apiRequest(`/api/portal/followup-chat/${studentId}`, { method: 'POST', body: JSON.stringify({ locationId: branch.id, to: data?.to, text: t }) });
      tellSent(studentId, t);
      setPending((l) => [...l, { text: t, at: Math.floor(Date.now() / 1000) }]);
      return true;
    } catch (e) { setError(failText(e)); void load(); return false; } finally { setBusy(false); }
  };
  return {
    id: studentId, state: !allowed || (data && !data.canChat) ? 'off' : data ? 'on' : failed ? 'failed' : branch.id === FIRST_BRANCH.id ? 'loading' : 'off', data, pending, busy, error: error || (data && failed ? 'The chat could not be updated. It tries again by itself.' : ''),
    reload: () => { setFailed(false); void load(); }, older: () => setLimit((n) => (n < 200 ? 200 : 1000)), send,
  };
}
