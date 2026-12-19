import { useEffect, useState } from 'react';
import { financeApi } from '../../services/finance.api';
import type { CommissionRateSettings } from '../../types/finance.types';

export default function CommissionForm({ onSaved }: { onSaved?: () => void }) {
  const [settings,setSettings]=useState<CommissionRateSettings|null>(null);
  const [rate,setRate]=useState('10');
  const [reason,setReason]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const load=async()=>{setLoading(true);setError('');try{const data=await financeApi.commissionRate();setSettings(data);setRate((data.rateBps/100).toString());}catch(e){setError(e instanceof Error?e.message:'Chargement du taux impossible.');}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const save=async(e:React.FormEvent)=>{e.preventDefault();const value=Number(rate.replace(',','.'));if(!Number.isFinite(value)||value<0||value>100||!/^\d+(?:[.,]\d{1,2})?$/.test(rate.trim())){setError('Saisis un taux compris entre 0 et 100 %, avec deux décimales maximum.');return;}setSaving(true);setError('');setSuccess('');try{const data=await financeApi.updateCommissionRate(Math.round(value*100),reason);setSettings(data);setRate((data.rateBps/100).toString());setReason('');setSuccess('Nouveau taux enregistré. Il s’appliquera aux prochains paiements confirmés.');onSaved?.();}catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible.');}finally{setSaving(false);}};
  return <section className="finance-section"><h3>Barème de commission</h3><p className="muted">Le taux global s’applique aux nouvelles ventes payées. Chaque commande conserve le taux enregistré lors de son paiement : les anciennes commissions ne sont jamais recalculées.</p>
    {loading?<p className="muted">Chargement du barème…</p>:<form className="commission-rate-form" onSubmit={save}>
      <label htmlFor="commission-rate">Taux de commission (%)<input id="commission-rate" type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>setRate(e.target.value)} required /></label>
      <label htmlFor="commission-reason">Motif du changement (facultatif)<input id="commission-reason" value={reason} maxLength={300} onChange={e=>setReason(e.target.value)} placeholder="Ex. : ajustement du modèle commercial" /></label>
      <button className="primary-btn" type="submit" disabled={saving}>{saving?'Enregistrement…':'Enregistrer le taux'}</button>
    </form>}
    {error&&<p className="error-box" role="alert">{error}</p>}{success&&<p className="success-box" role="status">{success}</p>}
    {settings&&<><p className="muted">Dernière mise à jour : {new Date(settings.updatedAt).toLocaleString('fr-FR')}</p><h4>Historique des changements</h4>{!settings.history.length?<p className="muted">Aucun changement enregistré.</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Ancien taux</th><th>Nouveau taux</th><th>Motif</th></tr></thead><tbody>{settings.history.map(item=><tr key={item.id}><td>{new Date(item.createdAt).toLocaleString('fr-FR')}</td><td>{(item.previousRateBps/100).toFixed(2)}%</td><td>{(item.newRateBps/100).toFixed(2)}%</td><td>{item.reason||'—'}</td></tr>)}</tbody></table></div>}</>}
  </section>;
}
