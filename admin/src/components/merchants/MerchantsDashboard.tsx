import type { MerchantShop } from '../../types/merchants.types';

export default function MerchantsDashboard({ shops, totalMerchants }: { shops: MerchantShop[]; totalMerchants: number }) {
  const verified = shops.filter((shop) => shop.isVerified).length;
  const published = shops.filter((shop) => shop.isPublished).length;
  const unpublished = shops.filter((shop) => !shop.isPublished).length;

  return (
    <div className="stats-grid merchants-summary" aria-label="Indicateurs des boutiques">
      <article className="stat-card"><span>Total boutiques</span><strong>{totalMerchants}</strong><small>Enregistrées sur la plateforme</small></article>
      <article className="stat-card"><span>Vérifiées</span><strong>{verified}</strong><small>Conformité du dossier</small></article>
      <article className="stat-card"><span>Publiées</span><strong>{published}</strong><small>Visibles dans le catalogue public</small></article>
      <article className="stat-card"><span>Non publiées</span><strong>{unpublished}</strong><small>Publication indépendante de la vérification</small></article>
    </div>
  );
}
