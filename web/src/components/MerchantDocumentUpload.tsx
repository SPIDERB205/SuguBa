type Props = {
  documents: Record<string, File | null>;
  uploaded: string[];
  loading: boolean;
  error: string;
  onDocumentChange: (type: string, file: File | null) => void;
  onUpload: (type: string) => void;
  onFinish: () => void;
};

const documentTypes = [
  ['BUSINESS_REGISTRATION', 'Registre de commerce / justificatif d’activité'],
  ['TAX_CERTIFICATE', 'Document fiscal (si disponible)'],
  ['OWNER_IDENTITY', 'Pièce d’identité du responsable'],
  ['PROOF_OF_ADDRESS', 'Justificatif d’adresse'],
] as const;

export default function MerchantDocumentUpload({
  documents, uploaded, loading, error, onDocumentChange, onUpload, onFinish,
}: Props) {
  return (
    <section className="merchant-registration-form">
      <h4>4. Pièces justificatives</h4>
      <p className="muted">Formats acceptés : PDF, JPG ou PNG. Taille maximale : 10 Mo par fichier. Vous pouvez transmettre les pièces disponibles maintenant ; les autres pourront être ajoutées plus tard depuis ce parcours.</p>
      {documentTypes.map(([type, label]) => <label className="field" key={type}>{label}
        <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => onDocumentChange(type, event.target.files?.[0] ?? null)} />
        {documents[type] && <small>{documents[type]?.name}</small>}
        <button type="button" disabled={!documents[type] || loading || uploaded.includes(type)} onClick={() => onUpload(type)}>
          {uploaded.includes(type) ? 'Document transmis' : 'Transmettre ce document'}
        </button>
      </label>)}
      {error && <p className="feedback error" role="alert">{error}</p>}
      <p className="muted">Les documents transmis seront examinés par l’équipe SuguBa. Le compte reste en attente pendant cette vérification.</p>
      <div className="cta-row"><button type="button" onClick={onFinish}>Terminer</button></div>
    </section>
  );
}
