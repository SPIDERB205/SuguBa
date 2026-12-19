import { useEffect, useState } from 'react';

type ApprovalPayload = { isVerified: boolean; isPublished: boolean };

export default function MerchantApprovalDialog({
  open, shopName, verified, published, onCancel, onConfirm,
}: {
  open: boolean;
  shopName: string;
  verified: boolean;
  published: boolean;
  onCancel: () => void;
  onConfirm: (payload: ApprovalPayload) => void;
}) {
  const [nextVerified, setNextVerified] = useState(verified);
  const [nextPublished, setNextPublished] = useState(published);

  useEffect(() => {
    if (open) {
      setNextVerified(verified);
      setNextPublished(published);
    }
  }, [open, verified, published]);

  if (!open) return null;

  const updateVerification = (checked: boolean) => {
    setNextVerified(checked);
    if (!checked) setNextPublished(false);
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card merchant-approval-dialog" role="dialog" aria-modal="true" aria-labelledby="merchant-approval-title">
        <div className="modal-header">
          <div>
            <p className="small-label">Modération de la boutique</p>
            <h3 id="merchant-approval-title">{shopName}</h3>
          </div>
          <button type="button" onClick={onCancel} aria-label="Fermer">×</button>
        </div>
        <div className="modal-body">
          <div className="merchant-approval-choice">
            <label className="checkbox-field">
              <input type="checkbox" checked={nextVerified} onChange={(event) => updateVerification(event.target.checked)} />
              <span><strong>Vérification</strong><small>Confirme la conformité du dossier marchand.</small></span>
            </label>
            <span className={`merchant-state ${nextVerified ? 'is-valid' : 'is-pending'}`}><i aria-hidden="true" />{nextVerified ? 'Vérifiée' : 'À vérifier'}</span>
          </div>
          <div className="merchant-approval-choice">
            <label className="checkbox-field">
              <input type="checkbox" checked={nextPublished} disabled={!nextVerified} onChange={(event) => setNextPublished(event.target.checked)} />
              <span><strong>Publication</strong><small>Contrôle la visibilité dans le catalogue public.</small></span>
            </label>
            <span className={`merchant-state ${nextPublished ? 'is-published' : 'is-unpublished'}`}><i aria-hidden="true" />{nextPublished ? 'Publiée' : 'Non publiée'}</span>
          </div>
          {!nextVerified && <p className="warning-box">La publication est désactivée tant que la boutique n’est pas vérifiée. Retirer la vérification retire également sa publication.</p>}
          <p className="helper-text">Ces deux états sont enregistrés séparément. Une boutique vérifiée peut rester non publiée.</p>
          <div className="form-actions">
            <button type="button" className="ghost-btn" onClick={onCancel}>Annuler</button>
            <button type="button" className="primary-btn" onClick={() => onConfirm({ isVerified: nextVerified, isPublished: nextPublished })}>Enregistrer</button>
          </div>
        </div>
      </section>
    </div>
  );
}
