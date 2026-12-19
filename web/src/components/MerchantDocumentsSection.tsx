import type { MerchantDocument } from '../hooks/useMerchantPortalData';

const documentTypes = [
  { value: 'BUSINESS_REGISTRATION', label: 'Registre de commerce / justificatif d’activité', required: true },
  { value: 'OWNER_IDENTITY', label: 'Pièce d’identité du responsable', required: true },
  { value: 'PROOF_OF_ADDRESS', label: 'Justificatif d’adresse', required: true },
  { value: 'TAX_CERTIFICATE', label: 'Document fiscal', required: false },
  { value: 'OTHER', label: 'Autre justificatif', required: false },
];

type Props = {
  latestByType: Map<string, MerchantDocument>;
  files: Record<string, File | null>;
  loading: boolean;
  onFileChange: (type: string, file: File | null) => void;
  onUpload: (type: string) => void;
};

const statusLabels: Record<string, string> = {
  PENDING: 'En attente de vérification',
  APPROVED: 'Validé',
  REJECTED: 'À remplacer',
};

export default function MerchantDocumentsSection({
  latestByType,
  files,
  loading,
  onFileChange,
  onUpload,
}: Props) {
  return (
    <>
      <h4>Mes justificatifs</h4>
      <p className="muted">Formats acceptés : PDF, JPG et PNG. Taille maximale : 10 Mo. Une nouvelle transmission crée une nouvelle version qui sera examinée à son tour.</p>
      <div className="dossier-documents">
        {documentTypes.map(type => {
          const document = latestByType.get(type.value);
          const canReplace = !document || document.status === 'REJECTED';
          return (
            <article className="dossier-document" key={type.value}>
              <div>
                <strong>{type.label} {type.required && <span className="required-label">Obligatoire</span>}</strong>
                {document ? <>
                  <p className="muted">{document.originalName} · {new Date(document.createdAt).toLocaleDateString('fr-FR')}</p>
                  <span className={`document-status ${document.status.toLowerCase()}`}>{statusLabels[document.status] ?? document.status}</span>
                  {document.reviewNote && <p className="review-note">Motif / commentaire : {document.reviewNote}</p>}
                </> : <p className="muted">Aucun document transmis.</p>}
              </div>
              {canReplace && <div className="document-upload">
                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => onFileChange(type.value, event.target.files?.[0] ?? null)} />
                <button type="button" disabled={loading || !files[type.value]} onClick={() => onUpload(type.value)}>
                  {document?.status === 'REJECTED' ? 'Remplacer le document' : 'Transmettre'}
                </button>
              </div>}
            </article>
          );
        })}
      </div>
    </>
  );
}
