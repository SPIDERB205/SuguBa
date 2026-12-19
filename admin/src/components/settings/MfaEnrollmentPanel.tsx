import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function MfaQrCode({ otpauthUrl }: { otpauthUrl: string }) {
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (!otpauthUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(otpauthUrl, { width: 200, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [otpauthUrl]);

  if (!qrDataUrl) return null;
  return (
    <div className="mfa-qr-box">
      <img src={qrDataUrl} alt="QR code d’activation MFA SuguBa" width={200} height={200} />
    </div>
  );
}

export function MfaSetupFields({
  secret,
  otpauthUrl,
  code,
  onCodeChange,
  autoFocus = true,
}: {
  secret: string;
  otpauthUrl: string;
  code: string;
  onCodeChange: (nextCode: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <>
      <p className="helper-text">
        Scannez ce QR code avec Google Authenticator ou Microsoft Authenticator, ou saisissez la clé manuellement.
        L’application génère ensuite les 6 chiffres à saisir ci-dessous (aucun e-mail n’est envoyé).
      </p>
      <MfaQrCode otpauthUrl={otpauthUrl} />
      <div className="mfa-secret-panel">
        <span>Clé secrète à saisir manuellement si besoin</span>
        <strong>{secret}</strong>
      </div>
      <details>
        <summary>Afficher le lien de configuration</summary>
        <code className="mfa-otpauth">{otpauthUrl}</code>
      </details>
      <label>
        Code à 6 chiffres affiché par l’application
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          value={code}
          onChange={(event) => onCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
          required
          autoFocus={autoFocus}
        />
      </label>
    </>
  );
}

export function MfaRecoveryPanel({
  recoveryCodes,
  onContinue,
}: {
  recoveryCodes: string[];
  onContinue: () => void;
}) {
  return (
    <>
      <p className="helper-text">
        MFA activée. Conservez ces codes dans un endroit sûr. Chaque code ne peut être utilisé qu’une seule fois.
        Ils ne seront plus affichés après cette étape.
      </p>
      <div className="mfa-recovery-grid">
        {recoveryCodes.map((recoveryCode) => (
          <code key={recoveryCode}>{recoveryCode}</code>
        ))}
      </div>
      <button type="button" className="primary-btn" onClick={onContinue}>
        J’ai enregistré mes codes — continuer
      </button>
    </>
  );
}
