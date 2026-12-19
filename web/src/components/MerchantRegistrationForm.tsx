import type { FormEvent } from 'react';

export type MerchantRegistrationValues = {
  name: string;
  username: string;
  phone: string;
  password: string;
  shopName: string;
  description: string;
  sellerType: string;
  region: string;
  commune: string;
  neighborhood: string;
  addressLandmark: string;
  shopPhone: string;
  whatsappPhone: string;
  email: string;
  merchantCode: string;
  merchantCodeProvider: string;
};

type Props = {
  values: MerchantRegistrationValues;
  externalNotificationsConsent: boolean;
  loading: boolean;
  error: string;
  onUpdate: (key: keyof MerchantRegistrationValues, value: string) => void;
  onConsentChange: (enabled: boolean) => void;
  onSubmit: (event: FormEvent) => void;
  onBack: () => void;
};

export default function MerchantRegistrationForm({
  values,
  externalNotificationsConsent,
  loading,
  error,
  onUpdate,
  onConsentChange,
  onSubmit,
  onBack,
}: Props) {
  return (
    <form className="merchant-registration-form" onSubmit={(event) => void onSubmit(event)}>
      <h4>1. Informations du responsable</h4>
      <div className="registration-grid">
        <label className="field">Nom complet<input value={values.name} onChange={e => onUpdate('name', e.target.value)} minLength={2} maxLength={100} required /></label>
        <label className="field">Nom d’utilisateur<input value={values.username} onChange={e => onUpdate('username', e.target.value)} minLength={3} maxLength={50} pattern="[A-Za-z][A-Za-z0-9._-]*" required /></label>
        <label className="field">Téléphone personnel<input type="tel" value={values.phone} onChange={e => onUpdate('phone', e.target.value)} minLength={6} maxLength={20} required /></label>
        <label className="field">Mot de passe<input type="password" value={values.password} onChange={e => onUpdate('password', e.target.value)} minLength={8} maxLength={128} autoComplete="new-password" required /></label>
      </div>
      <h4>2. Informations de la boutique</h4>
      <div className="registration-grid">
        <label className="field">Nom de la boutique<input value={values.shopName} onChange={e => onUpdate('shopName', e.target.value)} minLength={2} maxLength={100} required /></label>
        <label className="field">Type de vendeur<select value={values.sellerType} onChange={e => onUpdate('sellerType', e.target.value)}>
          <option value="INDIVIDUAL">Vendeur individuel</option><option value="RETAIL_SHOP">Boutique / commerce</option><option value="WHOLESALER">Grossiste</option><option value="MANUFACTURER">Fabricant</option>
        </select></label>
        <label className="field">Région<input value={values.region} onChange={e => onUpdate('region', e.target.value)} required /></label>
        <label className="field">Commune<input value={values.commune} onChange={e => onUpdate('commune', e.target.value)} /></label>
        <label className="field">Quartier<input value={values.neighborhood} onChange={e => onUpdate('neighborhood', e.target.value)} required /></label>
        <label className="field">Repère / adresse<input value={values.addressLandmark} onChange={e => onUpdate('addressLandmark', e.target.value)} /></label>
        <label className="field">Téléphone de la boutique<input type="tel" value={values.shopPhone} onChange={e => onUpdate('shopPhone', e.target.value)} minLength={8} required /></label>
        <label className="field">WhatsApp (facultatif)<input type="tel" value={values.whatsappPhone} onChange={e => onUpdate('whatsappPhone', e.target.value)} /></label>
        <label className="field">E-mail (facultatif)<input type="email" value={values.email} onChange={e => onUpdate('email', e.target.value)} /></label>
        <label className="field">Description (facultatif)<textarea value={values.description} onChange={e => onUpdate('description', e.target.value)} maxLength={500} /></label>
      </div>
      <label className="field consent-field"><input type="checkbox" checked={externalNotificationsConsent} onChange={event => onConsentChange(event.target.checked)} />\n          J’accepte de recevoir les notifications importantes concernant mon dossier par WhatsApp et/ou e-mail. Ce choix est facultatif et peut être retiré ultérieurement.\n        </label>\n        <h4>3. Code marchand (facultatif)</h4>
      <div className="registration-grid">
        <label className="field">Code marchand<input value={values.merchantCode} onChange={e => onUpdate('merchantCode', e.target.value)} maxLength={100} /></label>
        <label className="field">Fournisseur / opérateur<input value={values.merchantCodeProvider} onChange={e => onUpdate('merchantCodeProvider', e.target.value)} maxLength={50} placeholder="Orange Money, Wave, Moov…" /></label>
      </div>
      {error && <p className="feedback error" role="alert">{error}</p>}
      <div className="cta-row">
        <button type="submit" disabled={loading}>{loading ? 'Envoi en cours…' : 'Envoyer ma demande'}</button>
        <button type="button" className="secondary" onClick={onBack}>Retour à la connexion</button>
      </div>
      <p className="muted">Votre compte sera activé après validation administrative.</p>
    </form>
  );
}
