import { useState } from 'react';
import type { AuthUser, Shop } from '../../types';
import { apiRequest, jsonOptions } from '../../services/api';
import '../../styles/settings.css';

export default function MerchantSettingsModule({
  user,
  shop,
  onLogout,
}: {
  user: AuthUser;
  shop?: Shop;
  onLogout: () => void;
}) {
  const [consent, setConsent] = useState(Boolean(shop?.externalNotificationsConsent));
  const [consentAt, setConsentAt] = useState(shop?.externalNotificationsConsentAt ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const updateConsent = async (enabled: boolean) => {
    if (!shop) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{
        externalNotificationsConsent: boolean;
        externalNotificationsConsentAt: string | null;
      }>(`/shops/${shop.id}/notification-preferences`, jsonOptions('PATCH', {
        externalNotificationsConsent: enabled,
      }));
      setConsent(result.externalNotificationsConsent);
      setConsentAt(result.externalNotificationsConsentAt);
      setNotice('Préférences de notification enregistrées.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible d’enregistrer ce choix.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="settings-module">
      <div className="settings-intro">
        <div>
          <p className="small-label">Espace commerçant</p>
          <h2>Mes paramètres</h2>
          <p>Consultez les informations de votre compte et gérez vos préférences.</p>
        </div>
        <span className="settings-role">Marchand</span>
      </div>

      {error && <div className="error-box">{error}</div>}
      {notice && <div className="success-box">{notice}</div>}

      <div className="settings-content">
        <section className="settings-card">
          <h4>Mon compte</h4>
          <dl className="settings-definition">
            <dt>Nom</dt><dd>{user.name}</dd>
            <dt>Téléphone</dt><dd>{user.phone || 'Non renseigné'}</dd>
            <dt>E-mail</dt><dd>{user.email || 'Non renseigné'}</dd>
            <dt>Identifiant</dt><dd>{user.username || user.id}</dd>
            <dt>Statut du compte</dt><dd><span className={`settings-state ${user.status === 'ACTIVE' ? 'good' : ''}`}>{user.status}</span></dd>
          </dl>
          <p className="settings-muted">Pour modifier vos coordonnées ou votre mot de passe, contactez l’administration. Ces modifications seront ouvertes depuis un parcours sécurisé.</p>
        </section>

        <section className="settings-card">
          <h4>Ma boutique</h4>
          {shop ? (
            <dl className="settings-definition">
              <dt>Nom</dt><dd>{shop.name}</dd>
              <dt>Localisation</dt><dd>{[shop.region, shop.neighborhood].filter(Boolean).join(' · ') || 'Non renseignée'}</dd>
              <dt>Téléphone boutique</dt><dd>{shop.shopPhone || 'Non renseigné'}</dd>
              <dt>E-mail boutique</dt><dd>{shop.email || 'Non renseigné'}</dd>
              <dt>Vérification</dt><dd>{shop.isVerified ? 'Vérifiée' : 'En attente'}</dd>
              <dt>Publication</dt><dd>{shop.isPublished ? 'Publiée' : 'Non publiée'}</dd>
            </dl>
          ) : <p className="settings-muted">Aucune boutique n’est encore associée à votre compte.</p>}
        </section>

        <section className="settings-card">
          <h4>Notifications externes</h4>
          {shop ? <>
            <label className="settings-notification-row">
              <span>
                <strong>Recevoir les notifications par e-mail / WhatsApp</strong>
                <small>Autorise SuguBa à vous envoyer des informations concernant votre boutique par les canaux externes disponibles. Vous pouvez retirer votre accord à tout moment.</small>
              </span>
              <input
                type="checkbox"
                checked={consent}
                disabled={saving}
                onChange={(event) => void updateConsent(event.target.checked)}
              />
            </label>
            <p className="settings-muted">
              Consentement : <strong>{consent ? 'Activé' : 'Désactivé'}</strong>
              {consentAt ? ` · Dernière activation le ${new Date(consentAt).toLocaleString('fr-FR')}` : ''}
            </p>
          </> : <p className="settings-muted">Les préférences seront disponibles après l’association d’une boutique.</p>}
        </section>

        <section className="settings-card">
          <div className="settings-section-heading">
            <div><h4>Sécurité et session</h4><p>Fermez votre session sur cet appareil.</p></div>
            <button type="button" className="settings-danger" onClick={onLogout}>Se déconnecter</button>
          </div>
        </section>
      </div>
    </section>
  );
}
