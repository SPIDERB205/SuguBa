import ClaimsCenter from '../customers/ClaimsCenter';

export default function ClaimsModule({ search, canManage, canAssign }: { search: string; canManage: boolean; canAssign: boolean }) {
  return (
    <div className="claims-module">
      <section className="panel content-panel claims-overview">
        <div className="panel-header">
          <div>
            <p className="small-label">Service client · Opérations</p>
            <h3>Réclamations</h3>
            <p className="claims-overview-copy">Centralisez le suivi des demandes, consultez leur historique et traitez les dossiers selon vos permissions.</p>
          </div>
        </div>
      </section>
      <ClaimsCenter search={search} canManage={canManage} canAssign={canAssign} />
    </div>
  );
}
