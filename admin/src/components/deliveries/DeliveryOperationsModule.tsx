import { useCallback, useEffect, useState } from 'react';
import { apiRequest, jsonOptions } from '../../services/api';

type DeliveryStatus = 'CONFIRMED' | 'DELIVERING' | 'DELIVERED';
type DeliveryOrder = {
  id: string;
  status: DeliveryStatus;
  paymentMethod: string;
  totalAmount: number | string;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string | null;
  shop?: { id: string; name: string } | null;
  customer?: { id: string; name: string } | null;
  driver?: { id: string; name: string; phone: string | null; driverLastLatitude?: number | null; driverLastLongitude?: number | null; driverLocationUpdatedAt?: string | null } | null;
};
type OrdersResult = { items: DeliveryOrder[]; total: number; page: number; limit: number };
type DeliveryDriver = {
  id: string; name: string; phone: string | null; status: string; driverAvailable: boolean;
  driverLastLatitude: number | null; driverLastLongitude: number | null; driverLocationUpdatedAt: string | null;
};

const tabs: Array<{ id: DeliveryStatus; label: string; description: string }> = [
  { id: 'CONFIRMED', label: 'À organiser', description: 'Commandes confirmées en attente de prise en charge.' },
  { id: 'DELIVERING', label: 'En cours', description: 'Commandes actuellement confiées à un livreur.' },
  { id: 'DELIVERED', label: 'Terminées', description: 'Livraisons confirmées et clôturées.' },
];

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 });
const date = (value?: string | null) => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
};
const shortId = (value: string) => value.slice(0, 8).toUpperCase();
const PENDING_ATTENTION_MS = 30 * 60_000;
const DELIVERY_INACTIVITY_MS = 60 * 60_000;
type DeliveryAttention = { label: string; detail: string; tone: 'warning' | 'critical' };
const getDeliveryAttention = (order: DeliveryOrder, now: number): DeliveryAttention | null => {
  if (order.status === 'CONFIRMED' && !order.driver) {
    const age = now - new Date(order.createdAt).getTime();
    if (Number.isFinite(age) && age >= PENDING_ATTENTION_MS) {
      return { label: 'Sans livreur', detail: 'Commande confirmée depuis plus de 30 min', tone: 'warning' };
    }
  }
  if (order.status === 'DELIVERING') {
    if (!order.driver) return { label: 'Livreur manquant', detail: 'Livraison en cours sans livreur associé', tone: 'critical' };
    const age = now - new Date(order.updatedAt).getTime();
    if (Number.isFinite(age) && age >= DELIVERY_INACTIVITY_MS) {
      return { label: 'À vérifier', detail: 'Aucune mise à jour depuis plus de 60 min', tone: 'warning' };
    }
  }
  return null;
};
const locationState = (driver?: DeliveryOrder['driver']) => {
  if (!driver || driver.driverLastLatitude == null || driver.driverLastLongitude == null || !driver.driverLocationUpdatedAt) return { label: 'Aucune position', tone: 'none' as const };
  const updatedAt = new Date(driver.driverLocationUpdatedAt);
  if (Number.isNaN(updatedAt.getTime())) return { label: 'Date inconnue', tone: 'unknown' as const };
  const age = Date.now() - updatedAt.getTime();
  if (age < -60_000) return { label: 'Date incohérente', tone: 'unknown' as const };
  return age <= 5 * 60_000 ? { label: 'Récente', tone: 'fresh' as const } : { label: 'Ancienne', tone: 'stale' as const };
};
const mapUrl = (latitude: number, longitude: number) => `https://www.google.com/maps?q=${latitude},${longitude}`;
const isRecentMaliPosition = (driver: DeliveryDriver, now: number) => {
  const { driverLastLatitude: latitude, driverLastLongitude: longitude, driverLocationUpdatedAt } = driver;
  if (latitude == null || longitude == null || !driverLocationUpdatedAt) return false;
  if (latitude < 10.1 || latitude > 25.1 || longitude < -12.5 || longitude > 4.3) return false;
  const timestamp = new Date(driverLocationUpdatedAt).getTime();
  const age = now - timestamp;
  return Number.isFinite(timestamp) && age >= -60_000 && age <= 5 * 60_000;
};

export default function DeliveryOperationsModule({ search, canViewDriverLocations, canAssignDrivers, onOpenDrivers }: { search: string; canViewDriverLocations: boolean; canAssignDrivers: boolean; onOpenDrivers: () => void }) {
  const [activeTab, setActiveTab] = useState<DeliveryStatus>('CONFIRMED');
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [counts, setCounts] = useState<Record<DeliveryStatus, number>>({ CONFIRMED: 0, DELIVERING: 0, DELIVERED: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [driverId, setDriverId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [assignableDrivers, setAssignableDrivers] = useState<Array<Pick<DeliveryDriver, 'id' | 'name' | 'phone' | 'status' | 'driverAvailable'>>>([]);
  const [driversLoading, setDriversLoading] = useState(false);
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, string>>({});
  const [assignmentBusyId, setAssignmentBusyId] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const query = search.trim();
    try {
      const results = await Promise.all(tabs.map(async (tab) => {
        const params = new URLSearchParams({ status: tab.id, page: '1', limit: '50' });
        if (query) params.set('q', query);
        if (driverId) params.set('driverId', driverId);
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        const result = await apiRequest<OrdersResult>(`/orders?${params.toString()}`);
        return { status: tab.id, result };
      }));
      const nextCounts: Record<DeliveryStatus, number> = { CONFIRMED: 0, DELIVERING: 0, DELIVERED: 0 };
      let activeOrders: DeliveryOrder[] = [];
      for (const entry of results) {
        nextCounts[entry.status] = entry.result.total;
        if (entry.status === activeTab) activeOrders = entry.result.items;
      }
      setCounts(nextCounts);
      setOrders(activeOrders);
      setLastRefreshedAt(new Date());
    } catch (reason) {
      setOrders([]);
      setCounts({ CONFIRMED: 0, DELIVERING: 0, DELIVERED: 0 });
      setError(reason instanceof Error ? reason.message : 'Chargement des livraisons impossible.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, driverId, from, to]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const interval = window.setInterval(() => { void load(); }, 60_000);
    return () => window.clearInterval(interval);
  }, [load]);
  useEffect(() => {
    if (!canViewDriverLocations) {
      setDrivers([]);
      return;
    }
    let cancelled = false;
    setDriversLoading(true);
    const loadAllDrivers = async () => {
      const firstPage = await apiRequest<{ items: DeliveryDriver[]; total: number }>('/drivers?status=ACTIVE&page=1&limit=100');
      const pageCount = Math.ceil(firstPage.total / 100);
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
          apiRequest<{ items: DeliveryDriver[] }>(`/drivers?status=ACTIVE&page=${index + 2}&limit=100`),
        ),
      );
      return [...firstPage.items, ...remainingPages.flatMap((page) => page.items)];
    };
    loadAllDrivers()
      .then((items) => { if (!cancelled) setDrivers(items); })
      .catch(() => { if (!cancelled) setDrivers([]); })
      .finally(() => { if (!cancelled) setDriversLoading(false); });
    return () => { cancelled = true; };
  }, [canViewDriverLocations]);

  useEffect(() => {
    if (!canAssignDrivers) {
      setAssignableDrivers([]);
      return;
    }
    let cancelled = false;
    apiRequest<{ items: Array<Pick<DeliveryDriver, 'id' | 'name' | 'phone' | 'status' | 'driverAvailable'>> }>('/drivers/available-for-assignment')
      .then((result) => { if (!cancelled) setAssignableDrivers(result.items); })
      .catch(() => { if (!cancelled) setAssignableDrivers([]); });
    return () => { cancelled = true; };
  }, [canAssignDrivers]);

  const selectedTab = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const unassignedCount = orders.filter((order) => !order.driver).length;
  const availableDrivers = canAssignDrivers
    ? assignableDrivers
    : drivers.filter((driver) => driver.status === 'ACTIVE' && driver.driverAvailable);
  const recentMaliPositions = drivers.filter((driver) => isRecentMaliPosition(driver, Date.now())).length;
  const attentionOrders = orders
    .map((order) => ({ order, attention: getDeliveryAttention(order, Date.now()) }))
    .filter((entry): entry is { order: DeliveryOrder; attention: DeliveryAttention } => entry.attention !== null);

  const saveDriverAssignment = async (order: DeliveryOrder) => {
    const nextDriverId = assignmentDrafts[order.id] ?? order.driver?.id ?? '';
    if (nextDriverId === (order.driver?.id ?? '')) return;
    setAssignmentBusyId(order.id);
    setAssignmentError('');
    try {
      await apiRequest('/orders/' + order.id + '/driver', jsonOptions('PATCH', { driverId: nextDriverId || null }));
      setAssignmentDrafts((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      await load();
    } catch (reason) {
      setAssignmentError(reason instanceof Error ? reason.message : 'Modification de l’affectation impossible.');
    } finally {
      setAssignmentBusyId(null);
    }
  };

  return (
    <div className="delivery-operations-page">
      <section className="delivery-operations-intro">
        <div>
          <p className="small-label">Centre de pilotage</p>
          <h2>Livraisons</h2>
          <p>Suivez les commandes à organiser, les livraisons en cours et les opérations terminées.</p>
        </div>
        <button type="button" className="ghost-btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Actualisation…' : 'Actualiser'}
        </button>
      </section>

      {canViewDriverLocations && (
        <section className="delivery-fleet-summary" aria-label="Synthèse de la flotte">
          <div className="delivery-fleet-summary-heading">
            <div><p className="small-label">Ressources terrain</p><h3>Flotte de livreurs</h3><p>État des livreurs actifs et des positions GPS récentes au Mali.</p></div>
            <button type="button" className="ghost-btn" onClick={onOpenDrivers}>Ouvrir la gestion des livreurs <span aria-hidden="true">↗</span></button>
          </div>
          <div className="delivery-fleet-summary-metrics">
            <article><span>Livreurs actifs</span><strong>{driversLoading ? '…' : drivers.length.toLocaleString('fr-FR')}</strong></article>
            <article><span>Disponibles</span><strong>{driversLoading ? '…' : availableDrivers.length.toLocaleString('fr-FR')}</strong></article>
            <article><span>GPS récent au Mali</span><strong>{driversLoading ? '…' : recentMaliPositions.toLocaleString('fr-FR')}</strong></article>
          </div>
          <p className="delivery-fleet-summary-note">Position considérée récente si elle date de moins de 5 minutes et se trouve dans l’enveloppe géographique indicative du Mali. La carte détaillée reste dans Livreurs → Suivi GPS.</p>
        </section>
      )}
      <section className="delivery-operations-kpis" aria-label="Synthèse des livraisons">
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab.id}
            className={activeTab === tab.id ? 'delivery-kpi active' : 'delivery-kpi'}
            onClick={() => setActiveTab(tab.id)}
            aria-pressed={activeTab === tab.id}
          >
            <span>{tab.label}</span>
            <strong>{counts[tab.id].toLocaleString('fr-FR')}</strong>
            <small>{tab.id === 'CONFIRMED' ? 'Commandes à organiser' : tab.id === 'DELIVERING' ? 'En cours de transport' : 'Confirmées livrées'}</small>
          </button>
        ))}
      </section>

      <section className="panel content-panel delivery-operations-list">
        <div className="delivery-advanced-filters" aria-label="Filtres des livraisons">
          <label className="delivery-filter-search">Recherche
            <input type="search" value={search} readOnly placeholder="Recherche globale depuis la barre principale" aria-label="Recherche globale des commandes" />
          </label>
          {canViewDriverLocations && <label>Livreur
            <select value={driverId} onChange={(event) => setDriverId(event.target.value)} disabled={driversLoading}>
              <option value="">Tous les livreurs</option>
              {availableDrivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}{driver.phone ? ` · ${driver.phone}` : ''}</option>)}
            </select>
          </label>}
          <label>Du
            <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>Au
            <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
          </label>
          <button type="button" className="ghost-btn delivery-filter-reset" onClick={() => { setDriverId(''); setFrom(''); setTo(''); }} disabled={!driverId && !from && !to}>Réinitialiser</button>
        </div>
        <div className="panel-header">
          <div>
            <p className="small-label">Suivi opérationnel</p>
            <h3>{selectedTab.label}</h3>
            <p className="helper-text">{selectedTab.description}</p>
          </div>
          <div className="delivery-list-meta">
            <span className="delivery-results-count">{counts[activeTab].toLocaleString('fr-FR')} résultat(s)</span>
            <span className="delivery-refresh-note">{lastRefreshedAt ? `Actualisé à ${date(lastRefreshedAt.toISOString())}` : 'Actualisation automatique chaque minute'}</span>
          </div>
        </div>
        {error && <div className="error-box">{error}</div>}
        {assignmentError && <div className="error-box">{assignmentError}</div>}
        {activeTab !== 'DELIVERED' && attentionOrders.length > 0 && (
          <section className="delivery-attention-panel" aria-live="polite" aria-label="Alertes opérationnelles">
            <div className="delivery-attention-heading">
              <strong>{attentionOrders.length} situation(s) à vérifier</strong>
              <span>Sur les {orders.length} commande(s) affichée(s)</span>
            </div>
            <ul>
              {attentionOrders.slice(0, 4).map(({ order, attention }) => (
                <li key={order.id} className={attention.tone}>
                  <span><strong>#{shortId(order.id)} · {attention.label}</strong><small>{attention.detail}</small></span>
                </li>
              ))}
            </ul>
            {attentionOrders.length > 4 && <p>{attentionOrders.length - 4} autre(s) situation(s) à vérifier dans cette liste.</p>}
          </section>
        )}
        {activeTab === 'CONFIRMED' && unassignedCount > 0 && (
          <p className="delivery-attention-note">{unassignedCount} commande(s) affichée(s) sans livreur, tous délais confondus.</p>
        )}
        {loading ? <div className="empty-state"><p>Chargement des livraisons…</p></div> :
          orders.length === 0 ? <div className="empty-state"><h3>Aucune livraison</h3><p>Aucune commande ne correspond à cette étape pour le moment.</p></div> :
          <div className="delivery-table-wrap">
            <table className="delivery-operations-table">
              <thead><tr><th>Commande</th><th>Boutique</th><th>Client</th><th>Livreur</th>{canAssignDrivers && activeTab !== 'DELIVERED' && <th>Affectation</th>}{activeTab !== 'DELIVERED' && <th>Vigilance</th>}<th>Position GPS</th><th>Paiement</th><th>Montant</th><th>{activeTab === 'DELIVERED' ? 'Livrée le' : 'Créée le'}</th></tr></thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td><strong>#{shortId(order.id)}</strong><small>{order.id}</small></td>
                    <td>{order.shop?.name ?? '—'}</td>
                    <td>{order.customer?.name ?? '—'}</td>
                    <td>{order.driver ? <><strong>{order.driver.name}</strong><small>{order.driver.phone ?? 'Téléphone non renseigné'}</small></> : <span className="delivery-unassigned">Non affecté</span>}</td>
                    {canAssignDrivers && activeTab !== 'DELIVERED' && <td>
                      <div className="delivery-assignment-control">
                        <select aria-label={'Livreur pour la commande ' + shortId(order.id)} value={assignmentDrafts[order.id] ?? order.driver?.id ?? ''} disabled={assignmentBusyId === order.id || loading || driversLoading} onChange={(event) => setAssignmentDrafts((current) => ({ ...current, [order.id]: event.target.value }))}>
                          <option value="">Non affecté</option>
                          {order.driver && !drivers.some((driver) => driver.id === order.driver?.id) && <option value={order.driver.id} disabled>{order.driver.name} · indisponible</option>}
                          {availableDrivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}{driver.phone ? ' · ' + driver.phone : ''}</option>)}
                        </select>
                        <button type="button" className="delivery-assignment-save" disabled={assignmentBusyId === order.id || loading || (assignmentDrafts[order.id] ?? order.driver?.id ?? '') === (order.driver?.id ?? '')} onClick={() => void saveDriverAssignment(order)}>{assignmentBusyId === order.id ? 'Enregistrement…' : 'Appliquer'}</button>
                      </div>
                    </td>}
                    {activeTab !== 'DELIVERED' && <td>
                      {(() => {
                        const attention = getDeliveryAttention(order, Date.now());
                        return attention
                          ? <span className={'delivery-attention-tag ' + attention.tone}>{attention.label}</span>
                          : <span className="delivery-gps-muted">Normal</span>;
                      })()}
                    </td>}
                    <td>
                      {activeTab === 'DELIVERED' ? <span className="delivery-gps-muted">Suivi clôturé</span> :
                        !canViewDriverLocations ? <span className="delivery-gps-muted">Accès restreint</span> :
                        !order.driver ? <span className="delivery-gps-muted">—</span> : (() => {
                          const gps = locationState(order.driver);
                          const latitude = order.driver.driverLastLatitude;
                          const longitude = order.driver.driverLastLongitude;
                          return <div className="delivery-gps-cell">
                            <span className={`delivery-gps-status ${gps.tone}`}>{gps.label}</span>
                            {latitude != null && longitude != null && <a href={mapUrl(latitude, longitude)} target="_blank" rel="noreferrer" className="delivery-map-link">Voir la carte</a>}
                            {order.driver.driverLocationUpdatedAt && <small>{date(order.driver.driverLocationUpdatedAt)}</small>}
                          </div>;
                        })()}
                    </td>
                    <td>{order.paymentMethod === 'CASH_ON_DELIVERY' ? 'Paiement à la livraison' : 'Paiement en ligne'}</td>
                    <td className="delivery-amount">{money.format(Number(order.totalAmount))}</td>
                    <td>{date(activeTab === 'DELIVERED' ? order.deliveredAt : order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {counts[activeTab] > orders.length && <p className="helper-text delivery-limit-note">50 premières commandes affichées. Affinez la recherche pour retrouver une commande précise.</p>}
          </div>
        }
      </section>
      <p className="delivery-operations-footnote">Les filtres de période portent sur la date de création de la commande. Les seuils de vigilance sont indicatifs : 30 min pour une commande confirmée sans livreur, 60 min sans mise à jour pour une livraison en cours. Ils ne remplacent pas les délais contractuels. Les affectations et changements de statut restent soumis aux règles du serveur. Les positions GPS sont actualisées automatiquement chaque minute lorsque votre compte dispose du droit de consultation des livreurs.</p>
    </div>
  );
}
