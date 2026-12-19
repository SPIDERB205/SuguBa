import { FormEvent, useEffect, useState } from 'react';
import { apiRequest, jsonOptions } from '../../services/api';
import { MfaRecoveryPanel, MfaSetupFields } from './MfaEnrollmentPanel';

type MfaStatus = { enabled: boolean; mandatory: boolean; remainingRecoveryCodes: number };

export default function MfaManagement({ onLogout }: { onLogout: () => void }) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [setupOtpauthUrl, setSetupOtpauthUrl] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = async () => {
    try {
      setStatus(await apiRequest<MfaStatus>('/auth/mfa/status'));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible de charger le statut MFA.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadStatus(); }, []);

  const startEnrollment = async () => {
    setSubmitting(true);
    setError('');
    try {
      const setup = await apiRequest<{ secret: string; otpauthUrl: string }>(
        '/auth/mfa/enroll/setup',
        jsonOptions('POST', {}),
      );
      setSetupSecret(setup.secret);
      setSetupOtpauthUrl(setup.otpauthUrl);
      setSetupCode('');
      setRecoveryCodes([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Initialisation MFA impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmEnrollment = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const result = await apiRequest<{ enabled: boolean; recoveryCodes: string[] }>(
        '/auth/mfa/enroll/enable',
        jsonOptions('POST', { code: setupCode.trim() }),
      );
      setSetupSecret('');
      setSetupOtpauthUrl('');
      setSetupCode('');
      setRecoveryCodes(result.recoveryCodes);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Activation MFA impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const finishEnrollment = async () => {
    setRecoveryCodes([]);
    setLoading(true);
    await loadStatus();
  };

  const disable = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiRequest('/auth/mfa/disable', jsonOptions('POST', { password, code }));
      localStorage.removeItem('suguba-admin-token');
      onLogout();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Désactivation impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="settings-card">
      <h4>Authentification multifacteur (MFA)</h4>
      {loading ? <p className="settings-muted">Vérification du statut…</p> : recoveryCodes.length > 0 ? (
        <div className="settings-form">
          <MfaRecoveryPanel recoveryCodes={recoveryCodes} onContinue={() => void finishEnrollment()} />
        </div>
      ) : status ? (
        <>
          <div className="settings-security-row">
            <span>Application TOTP</span>
            <span className={status.enabled ? 'settings-state good' : 'settings-state'}>{status.enabled ? 'Activée' : 'Non activée'}</span>
          </div>
          {status.enabled ? (
            <>
              <p className="settings-muted">La connexion exige un code de votre application d’authentification. {status.remainingRecoveryCodes} code(s) de récupération restent disponibles.</p>
              <form className="settings-form" onSubmit={disable}>
                <p className="settings-muted">
                  La désactivation exige votre mot de passe et un code TOTP actuel. Toutes vos sessions seront ensuite révoquées.
                  {status.mandatory ? ' La MFA étant obligatoire pour ce compte, une nouvelle configuration sera demandée dès la prochaine connexion.' : ''}
                </p>
                <label>Mot de passe actuel<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
                <label>Code TOTP à 6 chiffres<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required /></label>
                <div className="settings-actions"><button className="settings-danger" disabled={submitting}>{submitting ? 'Désactivation…' : 'Désactiver la MFA'}</button></div>
              </form>
            </>
          ) : setupSecret ? (
            <form className="settings-form" onSubmit={confirmEnrollment}>
              <MfaSetupFields
                secret={setupSecret}
                otpauthUrl={setupOtpauthUrl}
                code={setupCode}
                onCodeChange={setSetupCode}
                autoFocus={false}
              />
              <div className="settings-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={submitting}
                  onClick={() => {
                    setSetupSecret('');
                    setSetupOtpauthUrl('');
                    setSetupCode('');
                    setError('');
                  }}
                >
                  Annuler
                </button>
                <button className="primary-btn" disabled={submitting || setupCode.trim().length !== 6}>
                  {submitting ? 'Activation…' : 'Activer la MFA'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <p className="settings-muted">{status.mandatory
                ? 'La MFA est obligatoire pour les privilèges de votre compte.'
                : 'La MFA n’est pas activée pour ce compte. Vous pouvez l’activer à tout moment pour renforcer la sécurité de votre accès.'}</p>
              <div className="settings-actions">
                <button type="button" className="primary-btn" disabled={submitting} onClick={() => void startEnrollment()}>
                  {submitting ? 'Préparation…' : 'Activer la MFA'}
                </button>
              </div>
            </>
          )}
        </>
      ) : null}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
  );
}
