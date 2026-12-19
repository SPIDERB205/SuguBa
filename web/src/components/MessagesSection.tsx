import type { FormEvent } from 'react';
import type { ApiPage, Conversation, Message } from '../types/marketplace';
import { Pagination } from './shared';

type MessagesSectionProps = {
  token: string;
  conversations: ApiPage<Conversation> | null;
  conversationPage: number;
  conversationId: string;
  messages: ApiPage<Message> | null;
  messagePage: number;
  messageBody: string;
  error: string;
  onLogin: () => void;
  onRefresh: () => void;
  onConversationSelect: (id: string) => void;
  onConversationPageChange: (page: number) => void;
  onMessagePageChange: (page: number) => void;
  onMessageBodyChange: (value: string) => void;
  onSendMessage: (event: FormEvent<HTMLFormElement>) => void;
};

export default function MessagesSection({
  token,
  conversations,
  conversationPage,
  conversationId,
  messages,
  messagePage,
  messageBody,
  error,
  onLogin,
  onRefresh,
  onConversationSelect,
  onConversationPageChange,
  onMessagePageChange,
  onMessageBodyChange,
  onSendMessage,
}: MessagesSectionProps) {
  return (
    <>{/* Rendered only for the messages view, preserving the existing section markup. */}
      {/**/}
      <main className="section-block">
        <h3>Mes discussions</h3>
        {!token ? <button type="button" onClick={onLogin}>Se connecter</button> : <>
          <button type="button" onClick={onRefresh}>Actualiser</button>
          {error && <p role="alert">{error}</p>}
          {conversations && <>
            {conversations.items.length === 0 && <p>Aucune discussion sur cette page.</p>}
            {conversations.items.map((conversation) => <button type="button" key={conversation.id} onClick={() => onConversationSelect(conversation.id)}>{conversation.shop.name}</button>)}
            <Pagination page={conversations.page} total={conversations.total} pageSize={conversations.limit} onChange={onConversationPageChange} />
          </>}
          {conversationId && <>
            <h4>Messages</h4>
            {messages && <>
              {messages.items.map((message) => <p key={message.id}><strong>{message.sender.name}</strong> : {message.body}</p>)}
              <Pagination page={messages.page} total={messages.total} pageSize={messages.limit} onChange={onMessagePageChange} />
            </>}
            <form onSubmit={onSendMessage}>
              <label className="field">Votre message<textarea value={messageBody} onChange={(event) => onMessageBodyChange(event.target.value)} maxLength={2000} required /></label>
              <button type="submit">Envoyer</button>
            </form>
          </>}
        </>}
      </main>
    </>
  );
}
