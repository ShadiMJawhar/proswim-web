// The WhatsApp chat of one parent on its own page, in a new tab, full height
// (user 2026-12-19: "can i open whatsapp on new page"). Same chat and the same
// connected ProSwim number as the box on the Follow-ups page; SiteMasters only.

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChatWindow } from '../components/FollowUpChat';
import { getStoredUser } from '../api/portalApi';
import { useAccess } from '../components/AccessProvider';
import { BranchContext, FIRST_BRANCH, PANEL } from '../lib/followUps';
import { dropDraft, takeDraft, useChat } from '../lib/followUpChat';
import { NEW_TAB, closeOrGo } from '../lib/history';

const WHY: Record<string, string> = {
  phone: 'This student has no number that WhatsApp can use. Correct it on the student page.',
  setup: 'WhatsApp is not set up on this server.',
  branch: 'This branch has no connected WhatsApp number.',
};

function ChatPage({ id }: { id: number }) {
  const navigate = useNavigate();
  const chat = useChat(id);
  const { canEdit } = useAccess();
  const [text, setText] = useState(() => takeDraft(id));
  useEffect(() => dropDraft(id), [id]);
  const first = chat.data?.first || 'the student', name = [chat.data?.first, chat.data?.last].filter(Boolean).join(' ');
  useEffect(() => { document.title = name ? `${name}, WhatsApp` : 'WhatsApp'; }, [name]);
  return (
    <main className="h-dvh sm:p-4 bg-slate-100">
      {chat.state === 'off' ? (
        <div className={`${PANEL} max-w-lg mx-auto p-6 text-sm text-slate-700 space-y-3`}>
          <h1 className="text-base font-bold text-slate-800">No chat for this student</h1>
          <p>{WHY[chat.data?.why ?? ''] ?? 'The chats are for the SiteMaster only.'}</p>
          <p className="flex gap-4"><Link to={`/students/${id}`} className="font-semibold text-pswm hover:underline">Student page</Link><Link to="/follow-ups" className="font-semibold text-pswm hover:underline">Follow-ups</Link></p>
        </div>
      ) : (
        <ChatWindow page chat={chat} name={first} text={text} setText={setText} canSave={canEdit('/follow-ups') && getStoredUser()?.canSave !== false} open onClose={() => closeOrGo(navigate, '/follow-ups')}
          tools={<Link to={`/students/${id}`} {...NEW_TAB} className="text-sm font-semibold text-pswm hover:underline px-1">Student page</Link>} />
      )}
    </main>
  );
}

export function FollowUpChatPage() {
  const id = Number(useParams().id) || 0;
  return <BranchContext.Provider value={FIRST_BRANCH}><ChatPage key={id} id={id} /></BranchContext.Provider>;
}
