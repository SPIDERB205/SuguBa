import { useCallback, useEffect, useState } from 'react';
import type { Customer } from '../../types/customers.types';
import { customersApi } from '../../services/customers.api';
import CustomersDashboard from './CustomersDashboard';
import CustomersFilters from './CustomersFilters';
import CustomersTable from './CustomersTable';
import CustomerDetails from './CustomerDetails';
import CustomerSuspendDialog from './CustomerSuspendDialog';
import ClaimsCenter from './ClaimsCenter';
import '../../styles/customers.css';

export default function CustomersModule({ search, canManageClaims = false, canAssignClaims = false }: { search: string; canManageClaims?: boolean; canAssignClaims?: boolean }) {
  const [customers,setCustomers] = useState<Customer[]>([]);
  const [total,setTotal] = useState(0);
  const [page,setPage] = useState(1);
  const [status,setStatus] = useState('');
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [selected,setSelected] = useState<Customer | null>(null);
  const [editing,setEditing] = useState<Customer | null>(null);
  const [suspendTarget,setSuspendTarget] = useState<Customer | null>(null);
  const [busy,setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await customersApi.list({page,limit:20,q:search,status}); setCustomers(result.items); setTotal(result.total); }
    catch (reason) { setCustomers([]); setTotal(0); setError(reason instanceof Error ? reason.message : 'Chargement des clients impossible.'); }
    finally { setLoading(false); }
  },[page,search,status]);
  useEffect(()=>{setPage(1);},[search]);
  useEffect(()=>{void load();},[load]);
  const saveName = async () => {
    if (!editing) return;
    const name = window.prompt('Nom du client',editing.name);
    if (name === null || !name.trim()) return;
    setBusy(true);
    try { await customersApi.update(editing.id,{name:name.trim()}); setEditing(null); await load(); }
    catch(reason) { setError(reason instanceof Error ? reason.message : 'Modification impossible.'); }
    finally { setBusy(false); }
  };
  const changeStatus = async () => {
    if (!suspendTarget) return;
    setBusy(true);
    try {
      await customersApi.update(suspendTarget.id,{status:suspendTarget.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED'});
      setSuspendTarget(null); await load();
    } catch(reason) { setError(reason instanceof Error ? reason.message : 'Modification du statut impossible.'); }
    finally { setBusy(false); }
  };
  const pages = Math.max(1,Math.ceil(total/20));
  return <div className="customers-module">
    <section className="panel content-panel">
      <div className="panel-header"><div><p className="small-label">Relation client</p><h3>Gestion des clients</h3></div><button className="ghost-btn" type="button" onClick={()=>void load()} disabled={loading}>Actualiser</button></div>
      <CustomersDashboard customers={customers} total={total}/>
      <CustomersFilters status={status} onStatusChange={(value)=>{setStatus(value);setPage(1);}} count={customers.length} total={total}/>
      {error && <div className="error-box">{error}</div>}
      {loading ? <div className="empty-state">Chargement des clients…</div> : <CustomersTable customers={customers} onView={setSelected} onEdit={setEditing} onSuspend={setSuspendTarget}/>}
      <div className="table-pagination"><span>Page {page} / {pages}</span><div><button className="ghost-btn" disabled={page<=1 || loading} onClick={()=>setPage(page-1)}>Précédent</button><button className="ghost-btn" disabled={page>=pages || loading} onClick={()=>setPage(page+1)}>Suivant</button></div></div>
    </section>
    <ClaimsCenter canManage={canManageClaims} canAssign={canAssignClaims}/>
    {selected && <div className="customer-modal-backdrop" role="presentation" onMouseDown={(event)=>event.target===event.currentTarget && setSelected(null)}><section className="customer-modal" role="dialog" aria-modal="true"><div className="modal-header"><h3>Fiche client</h3><button type="button" onClick={()=>setSelected(null)}>×</button></div><div className="modal-body"><CustomerDetails customer={selected}/></div></section></div>}
    {editing && <div className="customer-modal-backdrop" role="presentation"><section className="customer-modal customer-confirm"><div className="modal-header"><h3>Modifier le client</h3><button type="button" onClick={()=>setEditing(null)}>×</button></div><div className="modal-body"><p>Modifier le nom de <strong>{editing.name}</strong>.</p><div className="form-actions"><button className="ghost-btn" onClick={()=>setEditing(null)}>Annuler</button><button className="primary-btn" disabled={busy} onClick={()=>void saveName()}>Modifier</button></div></div></section></div>}
    {suspendTarget && <div className="customer-modal-backdrop" role="presentation"><section className="customer-modal customer-confirm"><div className="modal-header"><h3>Statut du compte</h3><button type="button" onClick={()=>setSuspendTarget(null)}>×</button></div><div className="modal-body"><CustomerSuspendDialog customerName={suspendTarget.name} busy={busy} onCancel={()=>setSuspendTarget(null)} onConfirm={()=>void changeStatus()}/></div></section></div>}
  </div>;
}