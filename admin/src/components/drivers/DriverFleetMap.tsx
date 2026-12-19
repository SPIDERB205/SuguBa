import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../services/api';

type FleetDriver = {
  id: string;
  name: string;
  phone: string | null;
  driverAvailable: boolean;
  driverLastLatitude: number | null;
  driverLastLongitude: number | null;
  driverLocationUpdatedAt: string | null;
};
type DriversResponse = { items: FleetDriver[]; total: number };
type MapView = { x: number; y: number; zoom: number };
type DragState = { pointerId: number; clientX: number; clientY: number; centerX: number; centerY: number };

const FRESH_MS = 5 * 60 * 1000;
const TILE_SIZE = 256;
const VIEW_WIDTH = 900;
const VIEW_HEIGHT = 500;
const MIN_ZOOM = 7;
const MAX_ZOOM = 18;
// Enveloppe géographique indicative du Mali : évite qu'un GPS de simulateur
// positionné par défaut à l'étranger déplace toute la carte de la flotte.
const MALI_BOUNDS = { minLatitude: 10.1, maxLatitude: 25.1, minLongitude: -12.5, maxLongitude: 4.3 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
function worldPoint(latitude: number, longitude: number, zoom: number) {
  const safeLatitude = clamp(latitude, -85.05112878, 85.05112878);
  const sin = Math.sin((safeLatitude * Math.PI) / 180);
  const scale = TILE_SIZE * 2 ** zoom;
  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}
function isWithinMali(driver: FleetDriver) {
  const latitude = driver.driverLastLatitude;
  const longitude = driver.driverLastLongitude;
  return latitude != null && longitude != null
    && latitude >= MALI_BOUNDS.minLatitude && latitude <= MALI_BOUNDS.maxLatitude
    && longitude >= MALI_BOUNDS.minLongitude && longitude <= MALI_BOUNDS.maxLongitude;
}
function isFresh(driver: FleetDriver, now: number) {
  if (driver.driverLastLatitude == null || driver.driverLastLongitude == null || !driver.driverLocationUpdatedAt) return false;
  const timestamp = new Date(driver.driverLocationUpdatedAt).getTime();
  const age = now - timestamp;
  return Number.isFinite(timestamp) && age >= -60_000 && age <= FRESH_MS;
}
function formatAge(value: string | null) {
  if (!value) return 'Aucune position';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return 'Date inconnue';
  const age = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  return age < 1 ? 'À l’instant' : `Il y a ${age} min`;
}

export default function DriverFleetMap() {
  const [drivers, setDrivers] = useState<FleetDriver[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  const [now, setNow] = useState(Date.now());
  const [mapView, setMapView] = useState<MapView>(() => {
    const initial = worldPoint(12.6392, -8.0029, 13);
    return { x: initial.x, y: initial.y, zoom: 13 };
  });
  const [hasInteracted, setHasInteracted] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const mapFrameRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const firstPage = await apiRequest<DriversResponse>('/drivers?status=ACTIVE&page=1&limit=100');
      const pageCount = Math.ceil(firstPage.total / 100);
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
          apiRequest<DriversResponse>(`/drivers?status=ACTIVE&page=${index + 2}&limit=100`),
        ),
      );
      const allDrivers = [...firstPage.items, ...remainingPages.flatMap((page) => page.items)];
      setDrivers(allDrivers);
      setTotal(firstPage.total);
      setRefreshedAt(new Date());
      setNow(Date.now());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chargement de la flotte impossible.');
      setDrivers([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const interval = window.setInterval(() => { void load(); }, 60_000);
    return () => window.clearInterval(interval);
  }, [load]);

  const freshDrivers = useMemo(() => drivers.filter((driver) => isFresh(driver, now)), [drivers, now]);
  const maliDrivers = freshDrivers.filter(isWithinMali);
  const outsideMaliCount = freshDrivers.length - maliDrivers.length;
  const availableFresh = maliDrivers.filter((driver) => driver.driverAvailable);
  const staleCount = drivers.filter((driver) => driver.driverLastLatitude != null && !isFresh(driver, now)).length;

  const defaultView = useMemo(() => {
    if (!maliDrivers.length) {
      const fallback = worldPoint(12.6392, -8.0029, 13);
      return { x: fallback.x, y: fallback.y, zoom: 13 };
    }
    let chosenZoom = MIN_ZOOM;
    for (let candidate = 15; candidate >= MIN_ZOOM; candidate -= 1) {
      const projected = maliDrivers.map((driver) => worldPoint(
        driver.driverLastLatitude as number,
        driver.driverLastLongitude as number,
        candidate,
      ));
      const xs = projected.map((point) => point.x);
      const ys = projected.map((point) => point.y);
      if (Math.max(...xs) - Math.min(...xs) <= VIEW_WIDTH - 120
        && Math.max(...ys) - Math.min(...ys) <= VIEW_HEIGHT - 100) {
        chosenZoom = candidate;
        break;
      }
    }
    const projected = maliDrivers.map((driver) => worldPoint(
      driver.driverLastLatitude as number,
      driver.driverLastLongitude as number,
      chosenZoom,
    ));
    const xs = projected.map((point) => point.x);
    const ys = projected.map((point) => point.y);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
      zoom: chosenZoom,
    };
  }, [maliDrivers]);

  useEffect(() => {
    if (!hasInteracted) setMapView(defaultView);
  }, [defaultView, hasInteracted]);

  useEffect(() => {
    if (selectedDriverId && !maliDrivers.some((driver) => driver.id === selectedDriverId)) {
      setSelectedDriverId(null);
    }
  }, [maliDrivers, selectedDriverId]);

  const centerOnDriver = useCallback((driver: FleetDriver) => {
    if (driver.driverLastLatitude == null || driver.driverLastLongitude == null) return;
    const point = worldPoint(driver.driverLastLatitude, driver.driverLastLongitude, mapView.zoom);
    setHasInteracted(true);
    setMapView((current) => ({ ...current, x: point.x, y: point.y }));
    setSelectedDriverId(driver.id);
  }, [mapView.zoom]);

  const changeZoom = useCallback((delta: number) => {
    setHasInteracted(true);
    setMapView((current) => {
      const nextZoom = clamp(current.zoom + delta, MIN_ZOOM, MAX_ZOOM);
      if (nextZoom === current.zoom) return current;
      // Les coordonnées du centre sont des pixels monde : elles doivent être
      // remises à l'échelle avec le zoom pour conserver le même point géographique.
      const scale = 2 ** (nextZoom - current.zoom);
      return {
        x: current.x * scale,
        y: current.y * scale,
        zoom: nextZoom,
      };
    });
  }, []);

  useEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    // React peut enregistrer les événements wheel avec une stratégie passive
    // au niveau racine. Un écouteur natif non passif garantit preventDefault.
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      changeZoom(event.deltaY < 0 ? 1 : -1);
    };
    frame.addEventListener('wheel', handleWheel, { passive: false });
    return () => frame.removeEventListener('wheel', handleWheel);
  }, [changeZoom]);

  const centerWorld = { x: mapView.x, y: mapView.y };
  const minTileX = Math.floor((centerWorld.x - VIEW_WIDTH / 2) / TILE_SIZE);
  const maxTileX = Math.floor((centerWorld.x + VIEW_WIDTH / 2) / TILE_SIZE);
  const minTileY = Math.floor((centerWorld.y - VIEW_HEIGHT / 2) / TILE_SIZE);
  const maxTileY = Math.floor((centerWorld.y + VIEW_HEIGHT / 2) / TILE_SIZE);
  const tiles: { key: string; x: number; y: number; url: string }[] = [];
  const maxTile = 2 ** mapView.zoom;
  for (let tileY = Math.max(0, minTileY); tileY <= Math.min(maxTile - 1, maxTileY); tileY += 1) {
    for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
      const x = tileX * TILE_SIZE - centerWorld.x + VIEW_WIDTH / 2;
      const y = tileY * TILE_SIZE - centerWorld.y + VIEW_HEIGHT / 2;
      tiles.push({
        key: `${tileX}-${tileY}`,
        x,
        y,
        url: `https://tile.openstreetmap.org/${mapView.zoom}/${((tileX % maxTile) + maxTile) % maxTile}/${tileY}.png`,
      });
    }
  }

  const selectedDriver = maliDrivers.find((driver) => driver.id === selectedDriverId) ?? null;

  return (
    <section className="driver-fleet-map panel content-panel" aria-label="Carte des livreurs actifs">
      <div className="driver-fleet-map-heading">
        <div><p className="small-label">Géolocalisation opérationnelle</p><h3>Carte des livreurs actifs</h3><p className="helper-text">Seules les positions reçues au cours des 5 dernières minutes apparaissent sur la carte.</p></div>
        <button type="button" className="ghost-btn" onClick={() => void load()} disabled={loading}>{loading ? 'Chargement…' : 'Actualiser'}</button>
      </div>
      <div className="driver-fleet-kpis">
        <div><strong>{total}</strong><span>Comptes actifs</span></div>
        <div><strong>{maliDrivers.length}</strong><span>Positions récentes au Mali</span></div>
        <div><strong>{availableFresh.length}</strong><span>Disponibles avec GPS récent</span></div>
        <div><strong>{staleCount}</strong><span>Positions anciennes</span></div>
      </div>
      {error && <div className="error-box">{error}</div>}
      {outsideMaliCount > 0 && <div className="warning-box" role="status">{outsideMaliCount} position(s) GPS récente(s) hors de la zone géographique du Mali ne sont pas affichées. Vérifiez le réglage de localisation du téléphone ou du simulateur concerné.</div>}
      {loading && drivers.length === 0 ? <div className="empty-state"><p>Chargement des positions…</p></div> : (
        <div className="driver-fleet-map-layout">
          <div ref={mapFrameRef} className="driver-fleet-map-frame">
            <svg
              className="driver-fleet-map-canvas"
              viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
              role="application"
              aria-label={`Carte OpenStreetMap interactive, zoom ${mapView.zoom}. Utilisez la souris ou le doigt pour déplacer, la molette ou les boutons pour zoomer.`}
              tabIndex={0}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                dragRef.current = {
                  pointerId: event.pointerId,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  centerX: mapView.x,
                  centerY: mapView.y,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                const bounds = event.currentTarget.getBoundingClientRect();
                const scaleX = VIEW_WIDTH / Math.max(bounds.width, 1);
                const scaleY = VIEW_HEIGHT / Math.max(bounds.height, 1);
                setHasInteracted(true);
                setMapView((current) => ({
                  ...current,
                  x: drag.centerX - (event.clientX - drag.clientX) * scaleX,
                  y: drag.centerY - (event.clientY - drag.clientY) * scaleY,
                }));
              }}
              onPointerUp={(event) => {
                if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
              }}
              onPointerCancel={() => { dragRef.current = null; }}
            >
              <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="#edf0e9" />
              {tiles.map((tile) => <image key={tile.key} href={tile.url} x={tile.x} y={tile.y} width={TILE_SIZE} height={TILE_SIZE} />)}
              {maliDrivers.map((driver, index) => {
                const point = worldPoint(driver.driverLastLatitude as number, driver.driverLastLongitude as number, mapView.zoom);
                const x = point.x - centerWorld.x + VIEW_WIDTH / 2;
                const y = point.y - centerWorld.y + VIEW_HEIGHT / 2;
                if (x < -20 || x > VIEW_WIDTH + 20 || y < -20 || y > VIEW_HEIGHT + 20) return null;
                const selected = driver.id === selectedDriverId;
                return (
                  <g
                    key={driver.id}
                    className="driver-fleet-pin"
                    role="button"
                    tabIndex={0}
                    aria-label={`${driver.name}, ${driver.driverAvailable ? 'disponible' : 'indisponible'}, ${formatAge(driver.driverLocationUpdatedAt)}`}
                    aria-pressed={selected}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => { event.stopPropagation(); setSelectedDriverId(driver.id); }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedDriverId(driver.id);
                      }
                    }}
                  >
                    {selected && <circle cx={x} cy={y} r="22" fill="none" stroke="#d6a900" strokeWidth="4" />}
                    <circle cx={x} cy={y} r="15" fill={driver.driverAvailable ? '#176b48' : '#a97832'} stroke="#fff" strokeWidth="3" />
                    <text x={x} y={y + 4} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="700" pointerEvents="none">{index + 1}</text>
                    <title>{driver.name} · {driver.driverAvailable ? 'Disponible' : 'Indisponible'} · {formatAge(driver.driverLocationUpdatedAt)}</title>
                  </g>
                );
              })}
            </svg>
            <div className="driver-fleet-map-controls" aria-label="Commandes de la carte">
              <button type="button" aria-label="Zoom avant" title="Zoom avant" onClick={() => changeZoom(1)}>+</button>
              <button type="button" aria-label="Zoom arrière" title="Zoom arrière" onClick={() => changeZoom(-1)}>−</button>
              <button type="button" onClick={() => { setHasInteracted(false); setSelectedDriverId(null); setMapView(defaultView); }}>Ajuster la flotte</button>
            </div>
            {selectedDriver && (
              <div className="driver-fleet-map-popup" role="status">
                <button type="button" className="driver-fleet-popup-close" aria-label="Fermer la fiche" onClick={() => setSelectedDriverId(null)}>×</button>
                <strong>{selectedDriver.name}</strong>
                <span>{selectedDriver.phone || 'Téléphone non renseigné'}</span>
                <span className={selectedDriver.driverAvailable ? 'available' : 'unavailable'}>{selectedDriver.driverAvailable ? 'Disponible' : 'Indisponible'}</span>
                <small>Dernière position : {formatAge(selectedDriver.driverLocationUpdatedAt)}</small>
              </div>
            )}
            <div className="driver-fleet-map-attribution">© OpenStreetMap contributors</div>
            {maliDrivers.length === 0 && <div className="driver-fleet-map-empty">Aucune position GPS récente au Mali. La carte reste centrée sur Bamako.</div>}
          </div>
          <aside className="driver-fleet-list">
            <div className="driver-fleet-list-heading"><strong>Positions reçues</strong><span>{maliDrivers.length}</span></div>
            {maliDrivers.length ? maliDrivers.map((driver, index) => (
              <button
                type="button"
                key={driver.id}
                className={`driver-fleet-list-item${driver.id === selectedDriverId ? ' selected' : ''}`}
                aria-pressed={driver.id === selectedDriverId}
                onClick={() => centerOnDriver(driver)}
              >
                <span className={driver.driverAvailable ? 'driver-fleet-number available' : 'driver-fleet-number unavailable'}>{index + 1}</span>
                <span className="driver-fleet-list-item-details"><strong>{driver.name}</strong><small>{driver.phone || 'Téléphone non renseigné'} · {formatAge(driver.driverLocationUpdatedAt)}</small><span className={driver.driverAvailable ? 'driver-fleet-state available' : 'driver-fleet-state unavailable'}>{driver.driverAvailable ? 'Disponible' : 'Indisponible'}</span></span>
              </button>
            )) : <p className="helper-text">Les livreurs actifs apparaîtront ici dès qu’une position GPS récente au Mali sera reçue.</p>}
          </aside>
        </div>
      )}
      <p className="driver-fleet-map-footnote">Déplacez la carte par glisser-déposer, zoomez avec la molette ou les boutons +/−, puis sélectionnez un marqueur ou un livreur dans la liste. Actualisation automatique chaque minute. Le partage GPS dépend de l’activation volontaire dans l’application livreur et s’interrompt lorsque celle-ci passe en arrière-plan. {refreshedAt ? `Dernière actualisation : ${refreshedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.` : ''}</p>
    </section>
  );
}
