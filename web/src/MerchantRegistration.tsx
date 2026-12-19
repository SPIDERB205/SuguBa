import { FormEvent, useState } from 'react';
import MerchantDocumentUpload from './components/MerchantDocumentUpload';
import MerchantRegistrationForm, { type MerchantRegistrationValues } from './components/MerchantRegistrationForm';

const API_BASE =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';

type Props = { onBack: () => void; onSuccess: (message: string) => void };

export default function MerchantRegistration({ onBack, onSuccess }: Props) {
  const [values, setValues] = useState<MerchantRegistrationValues>({
    name: '', username: '', phone: '', password: '',
    shopName: '', description: '', sellerType: 'RETAIL_SHOP',
    region: 'Bamako', commune: '', neighborhood: '', addressLandmark: '',
    shopPhone: '', whatsappPhone: '', email: '',
    merchantCode: '', merchantCodeProvider: '',
  });
  const [externalNotificationsConsent, setExternalNotificationsConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [onboarding, setOnboarding] = useState<{ token: string; shopId: string } | null>(null);
  const [documents, setDocuments] = useState<Record<string, File | null>>({ BUSINESS_REGISTRATION: null, TAX_CERTIFICATE: null, OWNER_IDENTITY: null, PROOF_OF_ADDRESS: null });
  const [uploaded, setUploaded] = useState<string[]>([]);
  const update = (key: keyof MerchantRegistrationValues, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const uploadDocument = async (type: string) => {
    const file = documents[type];
    if (!file || !onboarding) return;
    setLoading(true); setError('');
    try {
      const form = new FormData(); form.append('file', file); form.append('type', type);
      const response = await fetch(`${API_BASE}/shops/${onboarding.shopId}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${onboarding.token}` }, body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Échec du dépôt du document.');
      setUploaded(current => [...current, type]);
    } catch (err) { setError(err instanceof Error ? err.message : 'Une erreur est survenue.'); }
    finally { setLoading(false); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/auth/register/merchant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, externalNotificationsConsent }),
      });
      const data = await response.json();
      if (!response.ok) {
        const message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
        throw new Error(message || 'Impossible d’envoyer votre demande.');
      }
      if (!data.onboardingToken || !data.shop?.id) throw new Error('Demande créée, mais la session de dépôt des justificatifs est indisponible. Contactez le support.');
      setOnboarding({ token: data.onboardingToken, shopId: data.shop.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="section-block">
      <div className="section-head">
        <div><p className="eyebrow">Espace professionnel</p><h3>Devenir marchand sur SuguBa</h3></div>
      </div>
      <p className="muted">Créez votre compte et soumettez les informations de votre boutique. Votre compte et votre boutique resteront en attente jusqu’à leur vérification par SuguBa.</p>
      {!onboarding && <MerchantRegistrationForm
        values={values}
        externalNotificationsConsent={externalNotificationsConsent}
        loading={loading}
        error={error}
        onUpdate={update}
        onConsentChange={setExternalNotificationsConsent}
        onSubmit={submit}
        onBack={onBack}
      />}
      {onboarding && <MerchantDocumentUpload
        documents={documents}
        uploaded={uploaded}
        loading={loading}
        error={error}
        onDocumentChange={(type, file) => setDocuments(current => ({ ...current, [type]: file }))}
        onUpload={(type) => void uploadDocument(type)}
        onFinish={() => onSuccess('Votre demande est enregistrée. Les justificatifs transmis seront examinés par SuguBa.')}
      />}
    </main>
  );
}
