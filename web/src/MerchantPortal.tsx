import { FormEvent, useState } from 'react';
import MerchantDocumentsSection from './components/MerchantDocumentsSection';
import MerchantNotificationsSection from './components/MerchantNotificationsSection';
import { API_BASE, api, useMerchantPortalData, type DossierSession, type MerchantDocument } from './hooks/useMerchantPortalData';

const statusLabels: Record<string, string> = {
  PENDING: 'En attente de vérification',
  APPROVED: 'Validé',
  REJECTED: 'À remplacer',
};

export default function MerchantPortal({ onBack }: { onBack: () => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState<DossierSession | null>(null);
  const [error, setError] = useState('');
  const { documents, setDocuments, notifications, setNotifications, unreadCount, setUnreadCount, loadDocuments, loadNotifications } =
    useMerchantPortalData(session, setError);
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true); setError(''); setNotice('');
    try {
      const value = identifier.trim();
      const response = await fetch(`${API_BASE}/auth/merchant/dossier-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(/^[+0-9()\s-]+$/.test(value) ? { phone: value } : { username: value }),
          password,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Connexion impossible.');
      setSession(data as DossierSession);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
    } finally { setLoading(false); }
  };

  const upload = async (type: string) => {
    if (!session || !files[type]) return;
    setLoading(true); setError(''); setNotice('');
    try {
      const body = new FormData();
      body.append('file', files[type] as File);
      body.append('type', type);
      await api(`/shops/${session.shopId}/documents`, session.access_token, { method: 'POST', body });
      setFiles(current => ({ ...current, [type]: null }));
      await loadDocuments(session);
      setNotice('Document transmis. La nouvelle version sera examinée par SuguBa.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du dépôt.');
    } finally { setLoading(false); }
  };

  const updateNotificationConsent = async (enabled: boolean) => {
    if (!session) return;
    setLoading(true); setError(''); setNotice('');
    try {
      const result = await api<{ externalNotificationsConsent: boolean; externalNotificationsConsentAt: string | null }>(
        `/shops/${session.shopId}/notification-preferences`, session.access_token, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ externalNotificationsConsent: enabled }),
        },
      );
      setSession(current => current ? { ...current, ...result } : current);
      setNotice(enabled ? 'Notifications WhatsApp / e-mail autorisées.' : 'Notifications externes désactivées. Les notifications dans le portail restent actives.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier vos préférences.');
    } finally { setLoading(false); }
  };

  const markNotificationRead = async (id: string) => {
    if (!session) return;
    try {
      await api('/notifications/' + id + '/read', session.access_token, { method: 'PATCH' });
      setNotifications(current => current.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item));
      setUnreadCount(count => Math.max(0, count - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour la notification.');
    }
  };

  const latestByType = new Map<string, MerchantDocument>();
  [...documents].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .forEach(document => { if (!latestByType.has(document.type)) latestByType.set(document.type, document); });

  return (
    <main className="section-block merchant-portal">
      <div className="section-head">
        <div><p className="eyebrow">Espace marchand</p><h3>Suivi de mon dossier</h3></div>
        <button type="button" className="secondary" onClick={onBack}>Retour</button>
      </div>
      {!session ? (
        <form className="login-form" onSubmit={login}>
          <p className="muted">Connectez-vous avec le téléphone ou le nom d’utilisateur utilisé lors de votre inscription marchand.</p>
          <label className="field">Téléphone ou nom d’utilisateur
            <input value={identifier} onChange={event => setIdentifier(event.target.value)} autoComplete="username" required />
          </label>
          <label className="field">Mot de passe
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required />
          </label>
          <button type="submit" disabled={loading}>{loading ? 'Connexion…' : 'Consulter mon dossier'}</button>
        </form>
      ) : (
        <>
          <div className="dossier-summary">
            <h4>{session.shopName}</h4>
            <p>Compte : <strong>{session.accountStatus === 'ACTIVE' ? 'Actif' : 'En attente de validation'}</strong></p>
            <p>Vérification : <strong>{session.isVerified ? 'Boutique vérifiée' : 'Dossier en cours d’examen'}</strong></p>
            <p>Publication : <strong>{session.isPublished ? 'Boutique publiée' : 'Boutique non publiée'}</strong></p>
            {session.isVerified && <p className="muted">Votre dossier est vérifié. La publication de votre boutique est une étape distincte.</p>}
            <button type="button" className="text-button" onClick={() => { setSession(null); setDocuments([]); }}>Se déconnecter du dossier</button>
          </div>
          <MerchantNotificationsSection
            externalNotificationsConsent={session.externalNotificationsConsent}
            externalNotificationsConsentAt={session.externalNotificationsConsentAt}
            loading={loading}
            unreadCount={unreadCount}
            notifications={notifications}
            onConsentChange={(enabled) => void updateNotificationConsent(enabled)}
            onRefresh={() => void loadNotifications(session)}
            onMarkRead={(id) => void markNotificationRead(id)}
          />
          <MerchantDocumentsSection
            latestByType={latestByType}
            files={files}
            loading={loading}
            onFileChange={(type, file) => setFiles(current => ({ ...current, [type]: file }))}
            onUpload={(type) => void upload(type)}
          />
          <button type="button" className="secondary" disabled={loading} onClick={() => void loadDocuments(session)}>Actualiser le dossier</button>
        </>
      )}
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback success" role="status">{notice}</p>}
    </main>
  );
}
