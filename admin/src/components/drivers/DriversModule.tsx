import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { apiRequest, downloadDriverDocument } from '../../services/api';
import DriverFleetMap from './DriverFleetMap';
type Driver = {
  id: string; name: string; phone: string | null; email?: string | null; username?: string | null;
  status: string; driverAvailable: boolean; driverLastLatitude: number | null;
  driverLastLongitude: number | null; driverLocationUpdatedAt: string | null;
  createdAt: string; updatedAt: string;
  _count?: { assignedDeliveries: number };
  assignedDeliveries?: Array<{ id: string; status: string; createdAt: string; deliveredAt: string | null; shop: { name: string } }>;
  driverAudits?: Array<{ id: string; action: string; details: unknown; createdAt: string; actor: { id: string; name: string } }>;
};
type PaginatedDrivers = { items: Driver[]; total: number; page: number; limit: number };
type DriverDocument = { id: string; driverId: string; type: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; originalName: string; mimeType: string; size: number; createdAt: string; reviewedAt: string | null; reviewNote: string | null };
const documentTypeLabels: Record<string, string> = { IDENTITY_CARD: 'Pièce d’identité', DRIVING_LICENSE: 'Permis de conduire', PROFILE_PHOTO: 'Photo du livreur', PROOF_OF_ADDRESS: 'Justificatif de domicile', VEHICLE_DOCUMENT: 'Document du véhicule', OTHER: 'Autre document' };
const documentStatusLabels: Record<string, string> = { PENDING: 'À examiner', APPROVED: 'Validé', REJECTED: 'Refusé' };
const driverAuditLabels: Record<string, string> = {
  DRIVER_SUSPENDED: 'Compte suspendu',
  DRIVER_REACTIVATED: 'Compte activé ou réactivé',
  AVAILABILITY_CHANGED: 'Disponibilité modifiée',
  ADMIN_AVAILABILITY_OVERRIDE: 'Disponibilité modifiée par un administrateur',
  DOCUMENT_APPROVED: 'Document validé',
  DOCUMENT_REJECTED: 'Document refusé',
};

type Props = { search: string; canManageAvailability: boolean; canViewDriverLocations: boolean };

const statusLabels: Record<string, string> = {
  ACTIVE: 'Actif',
  PENDING: 'En attente',
  SUSPENDED: 'Suspendu',
  REFUSED: 'Refusé',
  DELETED: 'Supprimé',
};

function formatDate(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export default function DriversModule({ search, canManageAvailability, canViewDriverLocations }: Props) {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<Driver | null>(null);
  const [documents, setDocuments] = useState<DriverDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeView, setActiveView] = useState<'management' | 'fleet'>('management');

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    if (search.trim()) params.set('q', search.trim());
    try {
      const result = await apiRequest<PaginatedDrivers>(`/drivers?${params.toString()}`);
      setDrivers(result.items);
      setTotal(result.total);
      setSelected((current) => {
        if (!current) return current;
        const refreshed = result.items.find((item) => item.id === current.id);
        return refreshed ? { ...current, ...refreshed } : current;
      });
    } catch (reason) {
      setDrivers([]);
      setTotal(0);
      setError(reason instanceof Error ? reason.message : 'Chargement des livreurs impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => { void loadDrivers(); }, [loadDrivers]);

  useEffect(() => { setPage(1); }, [search, status]);

  const loadDocuments = async (driverId: string) => {
    setDocumentsLoading(true);
    try {
      setDocuments(await apiRequest<DriverDocument[]>(`/drivers/${driverId}/documents`));
    } catch (reason) {
      setDocuments([]);
      setError(reason instanceof Error ? reason.message : 'Chargement des documents impossible.');
    } finally {
      setDocumentsLoading(false);
    }
  };

  const openDetails = async (driver: Driver) => {
    setSelected(driver);
    setDocuments([]);
    try {
      const [detail] = await Promise.all([
        apiRequest<Driver>(`/drivers/${driver.id}`),
        loadDocuments(driver.id),
      ]);
      setSelected(detail);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Détails indisponibles.');
    }
  };

  const reviewDriverDocument = async (document: DriverDocument, status: 'APPROVED' | 'REJECTED') => {
    if (!selected) return;
    const note = status === 'REJECTED'
      ? window.prompt('Motif obligatoire du refus :')?.trim()
      : window.prompt('Note facultative pour le dossier :')?.trim();
    if (status === 'REJECTED' && (!note || note.length < 5)) {
      setError('Le motif de refus doit contenir au moins 5 caractères.');
      return;
    }
    try {
      await apiRequest(`/drivers/${selected.id}/documents/${document.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, ...(note ? { note } : {}) }),
      });
      await loadDocuments(selected.id);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Examen du document impossible.');
    }
  };

  const changeDriverStatus = async () => {
    if (!selected) return;
    const status = selected.status === 'PENDING' || selected.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    const reason = window.prompt(
      status === 'SUSPENDED' ? 'Motif obligatoire de suspension :' : selected.status === 'PENDING' ? 'Motif obligatoire de validation et d’activation :' : 'Motif obligatoire de réactivation :',
    )?.trim();
    if (!reason) return;
    if (reason.length < 5) {
      setError('Le motif doit contenir au moins 5 caractères.');
      return;
    }
    try {
      await apiRequest(`/drivers/${selected.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason }),
      });
      await openDetails(selected);
      await loadDrivers();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Modification du statut impossible.');
    }
  };

  const overrideAvailability = async () => {
    if (!selected) return;
    const available = !selected.driverAvailable;
    const reason = window.prompt(
      available ? 'Motif de la remise en disponibilité :' : 'Motif de la mise en indisponibilité :',
    )?.trim();
    if (!reason) return;
    if (reason.length < 5) {
      setError('Le motif doit contenir au moins 5 caractères.');
      return;
    }
    try {
      await apiRequest(`/drivers/${selected.id}/availability`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ available, reason }),
      });
      await openDetails(selected);
      await loadDrivers();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Modification de disponibilité impossible.');
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / 20));
  const activeCount = drivers.filter((driver) => driver.status === 'ACTIVE').length;
  const availableCount = drivers.filter((driver) => driver.status === 'ACTIVE' && driver.driverAvailable).length;
  const withoutLocationCount = drivers.filter((driver) => driver.driverLastLatitude == null || driver.driverLastLongitude == null).length;
  const staleLocationCount = drivers.filter((driver) => driver.driverLocationUpdatedAt && Date.now() - new Date(driver.driverLocationUpdatedAt).getTime() > 5 * 60 * 1000).length;

  return (
    <div className="drivers-page">
      <header className="drivers-page-heading">
        <div><p className="small-label">Espace opérationnel</p><h2>Gestion des livreurs</h2><p>Administrez les comptes, les disponibilités et les dossiers des livreurs.</p></div>
        <nav className="drivers-view-switch" aria-label="Espaces livreurs">
          <button type="button" className={`drivers-view-tab ${activeView === 'management' ? 'active' : ''}`} aria-current={activeView === 'management' ? 'page' : undefined} onClick={() => setActiveView('management')}>
            <span className="drivers-view-tab-icon" aria-hidden="true">▤</span>
            <span className="drivers-view-tab-copy"><strong>Gestion</strong><small>Comptes et dossiers</small></span>
            <span className="drivers-view-tab-arrow" aria-hidden="true">↗</span>
          </button>
          {canViewDriverLocations && <button type="button" className={`drivers-view-tab ${activeView === 'fleet' ? 'active' : ''}`} aria-current={activeView === 'fleet' ? 'page' : undefined} onClick={() => setActiveView('fleet')}>
            <span className="drivers-view-tab-icon" aria-hidden="true">⌖</span>
            <span className="drivers-view-tab-copy"><strong>Suivi GPS</strong><small>Position de la flotte</small></span>
            <span className="drivers-view-tab-arrow" aria-hidden="true">↗</span>
          </button>}
        </nav>
      </header>
      {activeView === 'fleet' && canViewDriverLocations ? <DriverFleetMap /> : <>
      <section className="drivers-overview" aria-label="Indicateurs des livreurs affichés">
        <div className="drivers-overview-heading">
          <div><p className="small-label">Vue opérationnelle</p><h3>État de la flotte</h3></div>
          <span>Indicateurs de la page actuelle · {drivers.length} sur {total}</span>
        </div>
        <div className="drivers-kpis">
          <article><span>Comptes actifs</span><strong>{activeCount}</strong><small>Sur les livreurs affichés</small></article>
          <article><span>Disponibles</span><strong>{availableCount}</strong><small>Comptes actifs uniquement</small></article>
          <article><span>GPS sans position</span><strong>{withoutLocationCount}</strong><small>Aucune coordonnée reçue</small></article>
          <article><span>Positions anciennes</span><strong>{staleLocationCount}</strong><small>Dernière mise à jour supérieure à 5 min</small></article>
        </div>
      </section>
      <div className="module-grid">
      <section className="panel content-panel">
        <div className="panel-header">
          <div><p className="small-label">Gestion des livreurs</p><h3>{total} livreur(s)</h3></div>
          <button className="ghost-btn" onClick={() => void loadDrivers()} disabled={loading}>
            {loading ? 'Actualisation…' : 'Actualiser'}
          </button>
        </div>
        <div className="user-filters">
          <label>Statut
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">Tous les statuts</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <span className="filter-result">Page {page} / {pageCount}</span>
        </div>
        {error && <div className="error-box">{error}</div>}
        <DataTable
          columns={['Livreur', 'Téléphone', 'Compte', 'Disponibilité', 'Inscription', 'Actions']}
          empty={loading ? 'Chargement…' : 'Aucun livreur trouvé.'}
          rows={drivers.map((driver) => [
            <EntityTitle key="driver" title={driver.name} subtitle={driver.username || driver.id.slice(0, 8)} />,
            driver.phone || '—',
            <Status key="status" active={driver.status === 'ACTIVE'} label={statusLabels[driver.status] || driver.status} />,
            <Status key="availability" active={driver.driverAvailable} label={driver.driverAvailable ? 'Disponible' : 'Indisponible'} />,
            formatDate(driver.createdAt),
            <button key="view" className="ghost-btn" onClick={() => void openDetails(driver)}>Consulter</button>,
          ])}
        />
        <div className="pagination-row">
          <button className="ghost-btn" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Précédent</button>
          <span>{total} résultat(s)</span>
          <button className="ghost-btn" disabled={page >= pageCount || loading} onClick={() => setPage((value) => value + 1)}>Suivant</button>
        </div>
      </section>

      <section className="panel content-panel driver-profile-panel">
        {!selected ? (
          <div className="empty-state"><h3>Profil du livreur</h3><p>Sélectionnez un livreur pour consulter les informations de son compte.</p></div>
        ) : (
          <>
            <div className="panel-header">
              <div><p className="small-label">Fiche livreur</p><h3>{selected.name}</h3></div>
              <Status active={selected.status === 'ACTIVE'} label={statusLabels[selected.status] || selected.status} />
              {canManageAvailability && (
                <button
                  className="ghost-btn"
                  onClick={() => void overrideAvailability()}
                  disabled={selected.status !== 'ACTIVE' && !selected.driverAvailable}
                >
                  {selected.driverAvailable ? 'Forcer indisponible' : 'Forcer disponible'}
                </button>
              )}
              {canManageAvailability && (
                <button
                  className="ghost-btn"
                  onClick={() => void changeDriverStatus()}
                  disabled={selected.status !== 'PENDING' && selected.status !== 'ACTIVE' && selected.status !== 'SUSPENDED'}
                >
                  {selected.status === 'PENDING' ? 'Valider et activer' : selected.status === 'SUSPENDED' ? 'Réactiver le compte' : 'Suspendre le compte'}
                </button>
              )}
            </div>
            <dl className="detail-grid">
              <div><dt>Identifiant</dt><dd>{selected.id}</dd></div>
              <div><dt>Téléphone</dt><dd>{selected.phone || '—'}</dd></div>
              <div><dt>E-mail</dt><dd>{selected.email || '—'}</dd></div>
              <div><dt>Nom utilisateur</dt><dd>{selected.username || '—'}</dd></div>
              <div><dt>Inscription</dt><dd>{formatDate(selected.createdAt)}</dd></div>
              <div><dt>Dernière modification</dt><dd>{formatDate(selected.updatedAt)}</dd></div>
              <div><dt>Disponibilité</dt><dd>{selected.driverAvailable ? 'Disponible' : 'Indisponible'}</dd></div>
              <div><dt>Position GPS</dt><dd>{selected.driverLastLatitude == null || selected.driverLastLongitude == null ? 'Aucune position reçue' : <a href={`https://www.google.com/maps?q=${selected.driverLastLatitude},${selected.driverLastLongitude}`} target="_blank" rel="noreferrer" className="driver-map-link">{selected.driverLastLatitude.toFixed(5)}, {selected.driverLastLongitude.toFixed(5)} · Voir la carte</a>}</dd></div>
              <div><dt>Dernière position</dt><dd>{formatDate(selected.driverLocationUpdatedAt ?? undefined)}{selected.driverLocationUpdatedAt && Date.now() - new Date(selected.driverLocationUpdatedAt).getTime() > 5 * 60 * 1000 ? ' · Position ancienne' : selected.driverLocationUpdatedAt ? ' · Récente' : ''}</dd></div>
              <div><dt>Livraisons affectées</dt><dd>{selected._count?.assignedDeliveries ?? '—'}</dd></div>
            </dl>
            <div className="driver-capabilities">
              <h4>Historique des livraisons récentes</h4>
              {selected.assignedDeliveries?.length ? selected.assignedDeliveries.map((delivery) => (
                <p key={delivery.id}>Commande {delivery.id.slice(0, 8)} · {delivery.shop.name} · {delivery.status} · {formatDate(delivery.createdAt)}</p>
              )) : <p>Aucune livraison affectée enregistrée.</p>}
              <h4>Historique des actions</h4>
              {selected.driverAudits?.length ? selected.driverAudits.map((audit) => (
                <article className="driver-audit-row" key={audit.id}>
                  <span className="driver-audit-marker" aria-hidden="true" />
                  <div>
                    <strong>{driverAuditLabels[audit.action] || audit.action.replace(/_/g, ' ').toLowerCase()}</strong>
                    <small>{audit.actor.name} · {formatDate(audit.createdAt)}</small>
                  </div>
                </article>
              )) : <p>Aucune action spécifique enregistrée.</p>}
              <div className="driver-documents-heading">
                <div><h4>Documents justificatifs</h4><p>Suivi des pièces transmises et de leur examen administratif.</p></div>
                <span>{documents.length} document(s)</span>
              </div>
              {!documentsLoading && documents.length > 0 && (
                <div className="driver-document-summary" aria-label="Synthèse des documents">
                  <article><strong>{documents.filter((document) => document.status === 'APPROVED').length}</strong><span>Validés</span></article>
                  <article><strong>{documents.filter((document) => document.status === 'PENDING').length}</strong><span>À examiner</span></article>
                  <article><strong>{documents.filter((document) => document.status === 'REJECTED').length}</strong><span>Refusés</span></article>
                </div>
              )}
              {documentsLoading ? <p>Chargement des documents…</p> : documents.length ? (
                <div className="driver-documents-list">
                  {documents.map((document) => (
                    <article className="driver-document-row" key={document.id}>
                      <div className="driver-document-meta">
                        <strong>{documentTypeLabels[document.type] || document.type}</strong>
                        <span>{document.originalName} · {(document.size / 1024 / 1024).toFixed(2)} Mo</span>
                        <small>Déposé le {formatDate(document.createdAt)}{document.reviewedAt ? ` · Examiné le ${formatDate(document.reviewedAt)}` : ''}</small>
                        {document.reviewNote && <small>Note : {document.reviewNote}</small>}
                      </div>
                      <span className={`driver-document-status ${document.status.toLowerCase()}`}>{documentStatusLabels[document.status]}</span>
                      <div className="driver-document-actions">
                        <button className="ghost-btn" onClick={() => void downloadDriverDocument(selected.id, document.id, document.originalName)}>Télécharger</button>
                        {canManageAvailability && document.status === 'PENDING' && <>
                          <button className="ghost-btn" onClick={() => void reviewDriverDocument(document, 'APPROVED')}>Valider</button>
                          <button className="ghost-btn" onClick={() => void reviewDriverDocument(document, 'REJECTED')}>Refuser</button>
                        </>}
                      </div>
                    </article>
                  ))}
                </div>
              ) : <div className="driver-documents-notice"><strong>Aucun document déposé</strong><p>Le livreur n'a pas encore transmis de pièce justificative.</p></div>}
            </div>
          </>
        )}
      </section>
      </div>
      </>}
    </div>
  );
}

function DataTable({ columns, rows, empty }: { columns: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>) : <tr><td colSpan={columns.length} className="empty-cell">{empty}</td></tr>}</tbody>
    </table></div>
  );
}

function EntityTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="entity-title"><strong>{title}</strong><span>{subtitle}</span></div>;
}

function Status({ active, label }: { active: boolean; label: string }) {
  const tone = label === 'En attente' ? 'pending' : active ? 'active' : 'suspended';
  return <span className={`status-pill ${tone}`}>{label}</span>;
}
