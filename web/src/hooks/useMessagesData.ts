import { useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { ApiPage, Conversation, Message, View } from '../types/marketplace';

export function useMessagesData(
  token: string,
  view: View,
  refresh: number,
  setSectionError: (message: string) => void,
) {
  const [conversations, setConversations] = useState<ApiPage<Conversation> | null>(null);
  const [conversationPage, setConversationPage] = useState(1);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState<ApiPage<Message> | null>(null);
  const [messagePage, setMessagePage] = useState(1);

  useEffect(() => {
    if (!token || view !== 'messages') return;
    const controller = new AbortController();
    setSectionError('');
    request<ApiPage<Conversation>>(`/conversations?page=${conversationPage}&limit=20`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
    }).then(setConversations).catch((err: unknown) => {
      if (!controller.signal.aborted) setSectionError(err instanceof Error ? err.message : 'Discussions indisponibles.');
    });
    if (conversationId) {
      request<ApiPage<Message>>(`/conversations/${conversationId}/messages?page=${messagePage}&limit=20`, {
        headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
      }).then(setMessages).catch((err: unknown) => {
        if (!controller.signal.aborted) setSectionError(err instanceof Error ? err.message : 'Messages indisponibles.');
      });
    }
    return () => controller.abort();
  }, [token, view, conversationPage, conversationId, messagePage, refresh, setSectionError]);

  return {
    conversations, setConversations, conversationPage, setConversationPage,
    conversationId, setConversationId, messages, setMessages, messagePage, setMessagePage,
  };
}
