import { useCallback, useEffect, useState } from 'react';

export const API_BASE =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';

export type MerchantDocument = {
  id: string;
  type: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  originalName: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
};

export type MerchantNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type DossierSession = {
  access_token: string;
  shopId: string;
  shopName: string;
  accountStatus: string;
  isVerified: boolean;
  isPublished: boolean;
  externalNotificationsConsent: boolean;
  externalNotificationsConsentAt: string | null;
};

export async function api<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) {
    const message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
    throw new Error(message || 'Une erreur est survenue.');
  }
  return data as T;
}

export function useMerchantPortalData(
  session: DossierSession | null,
  setError: (message: string) => void,
) {
  const [documents, setDocuments] = useState<MerchantDocument[]>([]);
  const [notifications, setNotifications] = useState<MerchantNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadDocuments = useCallback(async (current: DossierSession) => {
    const result = await api<MerchantDocument[]>(`/shops/${current.shopId}/documents`, current.access_token);
    setDocuments(result);
  }, []);

  const loadNotifications = useCallback(async (current: DossierSession) => {
    const result = await api<{ items: MerchantNotification[]; unreadCount: number }>('/notifications', current.access_token);
    setNotifications(result.items);
    setUnreadCount(result.unreadCount);
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void Promise.all([loadDocuments(session), loadNotifications(session)]).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Impossible de charger le dossier.');
    });
    return () => { active = false; };
  }, [session, loadDocuments, loadNotifications, setError]);

  return {
    documents, setDocuments, notifications, setNotifications, unreadCount, setUnreadCount,
    loadDocuments, loadNotifications,
  };
}
