import type { MerchantNotification } from '../hooks/useMerchantPortalData';

type Props = {
  externalNotificationsConsent: boolean;
  externalNotificationsConsentAt: string | null;
  loading: boolean;
  unreadCount: number;
  notifications: MerchantNotification[];
  onConsentChange: (enabled: boolean) => void;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
};

export default function MerchantNotificationsSection({
  externalNotificationsConsent,
  externalNotificationsConsentAt,
  loading,
  unreadCount,
  notifications,
  onConsentChange,
  onRefresh,
  onMarkRead,
}: Props) {
  return (
    <>
      <section className="merchant-notifications merchant-notification-preferences">
        <div>
          <h4>Notifications WhatsApp et e-mail</h4>
          <p className="muted">Les notifications dans votre espace marchand restent toujours disponibles.</p>
        </div>
        <label className="field consent-field">
          <input type="checkbox" checked={externalNotificationsConsent} disabled={loading} onChange={event => onConsentChange(event.target.checked)} />
          Autoriser l’envoi des alertes importantes par WhatsApp et/ou e-mail.
        </label>
        <p className="muted">Dernier consentement accordé : {externalNotificationsConsentAt ? new Date(externalNotificationsConsentAt).toLocaleString('fr-FR') : 'Aucun consentement enregistré'}.</p>
      </section>
      <section className="merchant-notifications">
        <div className="section-head">
          <h4>Notifications {unreadCount > 0 && <span className="notification-count">{unreadCount} non lue(s)</span>}</h4>
          <button type="button" className="text-button" onClick={onRefresh}>Actualiser</button>
        </div>
        {notifications.length === 0 ? <p className="muted">Aucune notification pour le moment.</p> : notifications.map(item => (
          <article className={'merchant-notification ' + (item.readAt ? 'read' : 'unread')} key={item.id}>
            <div><strong>{item.title}</strong><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString('fr-FR')}</small></div>
            {!item.readAt && <button type="button" className="text-button" onClick={() => onMarkRead(item.id)}>Marquer comme lue</button>}
          </article>
        ))}
      </section>
    </>
  );
}
