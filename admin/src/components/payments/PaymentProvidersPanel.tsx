import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';

type ProviderCode = 'ORANGE_MONEY' | 'WAVE' | 'MOOV_MONEY';
type ProviderEvent = {
  id: string;
  provider: ProviderCode;
  status: string;
  receivedAt: string;
  processedAt: string | null;
};
type ProviderHealth = {
  provider: ProviderCode;
  label: string;
  integrationStatus: 'ADAPTER_REGISTERED' | 'NOT_CONFIGURED';
  adapterAvailable: boolean;
  automaticPaymentsEnabled: boolean;
  environment: 'UNKNOWN' | 'SANDBOX' | 'PRODUCTION';
  environmentLabel: string;
  manualFallback: boolean;
  latestEvents: ProviderEvent[];
};
type ProviderHealthResponse = {
  generatedAt: string;
  providers: ProviderHealth[];
  safety: {
    credentialsExposed: boolean;
    environmentCanBeChangedHere: boolean;
    note: string;
  };
};

const statusLabels: Record<string, string> = {
  RECEIVED: 'Reçu', PROCESSING: 'En traitement', PROCESSED: 'Traité',
  FAILED: 'Échec', REJECTED: 'Rejeté',
};
const providerDescriptions: Record<ProviderCode, string> = {
  ORANGE_MONEY: 'Dossier marchand en cours de traitement. Le protocole API officiel sera intégré après réception des accès et de la documentation.',
  WAVE: 'Connecteur direct prévu dans l’architecture hybride. Aucun accès marchand ni adaptateur actif confirmé à ce stade.',
  MOOV_MONEY: 'Adaptateur préparé dans l’architecture. Intégration conditionnée à la réception de la documentation marchande officielle.',
};

export default function PaymentProvidersPanel() {
  const [data, setData] = useState<ProviderHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await apiRequest<ProviderHealthResponse>('/admin/payments/providers'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'État des opérateurs indisponible.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <section className="panel provider-health-panel">
    <div className="panel-header">
      <div><p className="small-label">Supervision des connecteurs</p><h3>Opérateurs de paiement</h3>
        <p className="muted">État réel des adaptateurs backend et dernières notifications reçues.</p>
      </div>
      <button type="button" className="ghost-btn" disabled={loading} onClick={() => void load()}>Actualiser</button>
    </div>
    {error && <div className="error-box" role="alert">{error}</div>}
    {loading && !data ? <p className="muted">Chargement de l’état des opérateurs…</p> : null}
    {data && <>
      <div className="provider-health-grid">
        {data.providers.map((provider) => <article className="provider-health-card" key={provider.provider}>
          <div className="provider-health-heading">
            <div><span className="small-label">Mobile Money</span><h4>{provider.label}</h4></div>
            <span className={`provider-state ${provider.adapterAvailable ? 'is-ready' : 'is-off'}`}>
              {provider.adapterAvailable ? 'Adaptateur enregistré' : 'Non configuré'}
            </span>
          </div>
          <p>{providerDescriptions[provider.provider]}</p>
          <dl className="provider-meta">
            <div><dt>Paiement automatique</dt><dd>{provider.automaticPaymentsEnabled ? 'Disponible' : 'Désactivé'}</dd></div>
            <div><dt>Environnement</dt><dd>{provider.environmentLabel}</dd></div>
            <div><dt>Mode manuel de secours</dt><dd>{provider.manualFallback ? 'Disponible' : 'Non disponible'}</dd></div>
          </dl>
          <div className="provider-events">
            <h5>Dernières notifications</h5>
            {!provider.latestEvents.length ? <p className="muted">Aucun webhook reçu.</p> : provider.latestEvents.map((event) =>
              <div className="provider-event-row" key={event.id}>
                <span className={`webhook-status ${event.status.toLowerCase()}`}>{statusLabels[event.status] ?? event.status}</span>
                <time dateTime={event.receivedAt}>{new Date(event.receivedAt).toLocaleString('fr-FR')}</time>
              </div>
            )}
          </div>
        </article>)}
      </div>
      <div className="provider-safety-note">
        <strong>Configuration sécurisée</strong>
        <p>{data.safety.note}</p>
        <span>Dernière lecture : {new Date(data.generatedAt).toLocaleString('fr-FR')}</span>
      </div>
    </>}
  </section>;
}
