import { useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';

type AuditItem = {
  id: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { id: string; name: string; username: string | null; email: string | null };
};

const labels: Record<string, string> = {
  MFA_ENABLED: 'MFA activée',
  MFA_LOGIN_VERIFIED: 'Connexion MFA validée',
  MFA_RECOVERY_CODE_USED: 'Code de récupération utilisé',
  MFA_DISABLED: 'MFA désactivée',
};

export default function MfaSecurityAuditLog() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest<{ items: AuditItem[] }>('/auth/mfa/audits')
      .then((result) => { if (active) setItems(result.items); })
      .catch((reason) => {
        if (!active) return;
        const message = reason instanceof Error ? reason.message : 'Chargement impossible.';
        if (/superadministrateur|forbidden|403/i.test(message)) setAvailable(false);
        else setError(message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (!available) return null;
  return (
    <section className="settings-card">
      <div className="settings-section-heading">
        <div><h4>Journal de sécurité MFA</h4><p>Les 50 événements les plus récents, visibles par le superadministrateur.</p></div>
      </div>
      {loading ? <p className="settings-muted">Chargement du journal…</p> : error ? (
        <p className="settings-error" role="alert">{error}</p>
      ) : items.length === 0 ? (
        <p className="settings-muted">Aucun événement MFA enregistré.</p>
      ) : (
        <div className="settings-table-wrap">
          <table className="settings-table">
            <thead><tr><th>Événement</th><th>Compte</th><th>Date</th><th>IP</th><th>Client</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{labels[item.action] ?? item.action}</td>
                  <td><strong>{item.user.name}</strong><small>{item.user.email ?? item.user.username ?? item.user.id}</small></td>
                  <td>{new Date(item.createdAt).toLocaleString('fr-FR')}</td>
                  <td>{item.ipAddress ?? '—'}</td>
                  <td title={item.userAgent ?? ''}>{item.userAgent ? item.userAgent.slice(0, 72) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
