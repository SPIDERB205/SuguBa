export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`store-brand ${compact ? 'compact' : ''}`}>
      <span className="brand-bag" aria-hidden="true"><i /></span>
      <span><strong>SuguBa</strong><small>MARKETPLACE LOCALE</small><em>Achetez · Vendez · Livrez</em></span>
    </span>
  );
}

export function Pagination({ page, total, pageSize, onChange }: {
  page: number; total: number; pageSize: number; onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>Précédent</button>
      <span>Page {page} / {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>Suivant</button>
    </div>
  );
}
