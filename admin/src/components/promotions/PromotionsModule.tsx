import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';

type ShopOption={id:string;name:string};
type ProductOption={id:string;name:string};
type Promotion = {
  id:string; name:string; description:string|null; code:string|null; discountType:'PERCENTAGE'|'FIXED';
  discountValue:number|string; scope:'PLATFORM'|'SHOP'; status:'DRAFT'|'ACTIVE'|'PAUSED'|'ARCHIVED';
  shopId:string|null; startsAt:string; endsAt:string; minOrderAmount:number|string;
  maxDiscountAmount:number|string|null; usageLimit:number|null; usagePerCustomer:number|null; usageCount:number;
  shop?:{id:string;name:string}|null; _count?:{usages:number};
};
const money=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0});
export default function PromotionsModule(){
 const [items,setItems]=useState<Promotion[]>([]),[shops,setShops]=useState<ShopOption[]>([]),[products,setProducts]=useState<ProductOption[]>([]),[selectedProductIds,setSelectedProductIds]=useState<string[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [form,setForm]=useState({name:'',code:'',discountType:'PERCENTAGE' as 'PERCENTAGE'|'FIXED',discountValue:10,scope:'PLATFORM' as 'PLATFORM'|'SHOP',shopId:'',startsAt:'',endsAt:'',minOrderAmount:0,maxDiscountAmount:'',usageLimit:'',usagePerCustomer:''});
 const load=useCallback(async()=>{setLoading(true);setError('');try{setItems(await apiRequest<Promotion[]>('/promotions'));}catch(e){setError(e instanceof Error?e.message:'Chargement des promotions impossible.');}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();void apiRequest<{items:ShopOption[]}>('/shops?onlyPublished=false&limit=100').then(r=>setShops(r.items??[])).catch(()=>setShops([]));},[load]);
 useEffect(()=>{setSelectedProductIds([]);setProducts([]);if(form.scope!=='SHOP'||!form.shopId)return;void apiRequest<{items:ProductOption[]}>('/products/merchant?shopId='+encodeURIComponent(form.shopId)+'&limit=100&onlyPublished=false').then(r=>setProducts(r.items??[])).catch(e=>setError(e instanceof Error?e.message:'Chargement des produits impossible.'));},[form.scope,form.shopId]);
 async function create(event:React.FormEvent){event.preventDefault();setError('');setNotice('');try{await apiRequest('/promotions',{method:'POST',body:JSON.stringify({...form,code:form.code.trim(),productIds:selectedProductIds,shopId:form.scope==='SHOP'?form.shopId:undefined,discountValue:Number(form.discountValue),minOrderAmount:Number(form.minOrderAmount),maxDiscountAmount:form.maxDiscountAmount?Number(form.maxDiscountAmount):null,usageLimit:form.usageLimit?Number(form.usageLimit):null,usagePerCustomer:form.usagePerCustomer?Number(form.usagePerCustomer):null,startsAt:new Date(form.startsAt).toISOString(),endsAt:new Date(form.endsAt).toISOString(),status:'DRAFT'})});setNotice('Promotion créée en brouillon. Activez-la après vérification.');setForm({...form,name:'',code:''});setSelectedProductIds([]);await load();}catch(e){setError(e instanceof Error?e.message:'Création impossible.');}}
 async function setStatus(item:Promotion,status:Promotion['status']){try{await apiRequest(`/promotions/${item.id}/status`,{method:'PATCH',body:JSON.stringify({status})});await load();}catch(e){setError(e instanceof Error?e.message:'Modification impossible.');}}
 return <section className="panel content-panel">
  <div className="panel-heading"><div><span className="eyebrow">Marketing · Réductions</span><h2>Promotions</h2><p className="muted">Campagnes globales SuguBa et offres propres aux boutiques.</p></div><button className="secondary-btn" onClick={()=>void load()} disabled={loading}>Actualiser</button></div>
  {error&&<div className="error-box" role="alert">{error}</div>}{notice&&<div className="notice-box">{notice}</div>}
  <form className="crud-form" onSubmit={create}>
   <h3 className="form-wide">Créer une promotion</h3>
   <label>Nom de la campagne<input required minLength={2} maxLength={120} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
   <label>Code promo (obligatoire)<input required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]+" placeholder="SUGUBA2027" value={form.code} onChange={e=>setForm({...form,code:e.target.value.toUpperCase()})}/></label>
   <label>Portée<select value={form.scope} onChange={e=>setForm({...form,scope:e.target.value as 'PLATFORM'|'SHOP'})}><option value="PLATFORM">Campagne globale</option><option value="SHOP">Boutique</option></select></label>
   {form.scope==='SHOP'&&<label>Boutique<select required value={form.shopId} onChange={e=>setForm({...form,shopId:e.target.value})}><option value="">Choisir une boutique</option>{shops.map(shop=><option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>}
   {form.scope==='SHOP'&&form.shopId&&<fieldset className="form-wide"><legend>Produits concernés (facultatif)</legend><p className="muted">Si aucun produit n'est sélectionné, la promotion s'applique à tout le panier.</p>{products.map(product=><label key={product.id}><input type="checkbox" checked={selectedProductIds.includes(product.id)} onChange={e=>setSelectedProductIds(ids=>e.target.checked?[...ids,product.id]:ids.filter(id=>id!==product.id))}/>{product.name}</label>)}{!products.length&&<small>Aucun produit disponible ou accès au catalogue indisponible.</small>}</fieldset>}
   <label>Type de réduction<select value={form.discountType} onChange={e=>setForm({...form,discountType:e.target.value as 'PERCENTAGE'|'FIXED'})}><option value="PERCENTAGE">Pourcentage (%)</option><option value="FIXED">Montant fixe (FCFA)</option></select></label>
   <label>Valeur<input type="number" required min="0.01" max={form.discountType==='PERCENTAGE'?100:undefined} step="0.01" value={form.discountValue} onChange={e=>setForm({...form,discountValue:Number(e.target.value)})}/></label>
   <label>Panier minimum (FCFA)<input type="number" min="0" value={form.minOrderAmount} onChange={e=>setForm({...form,minOrderAmount:Number(e.target.value)})}/></label>
   <label>Plafond de réduction (FCFA)<input type="number" min="1" value={form.maxDiscountAmount} onChange={e=>setForm({...form,maxDiscountAmount:e.target.value})}/></label>
   <label>Nombre max. d'utilisations<input type="number" min="1" value={form.usageLimit} onChange={e=>setForm({...form,usageLimit:e.target.value})}/></label>
   <label>Limite par client<input type="number" min="1" value={form.usagePerCustomer} onChange={e=>setForm({...form,usagePerCustomer:e.target.value})}/></label>
   <label>Date de début<input type="datetime-local" required value={form.startsAt} onChange={e=>setForm({...form,startsAt:e.target.value})}/></label>
   <label>Date de fin<input type="datetime-local" required value={form.endsAt} onChange={e=>setForm({...form,endsAt:e.target.value})}/></label>
   <div className="form-wide"><button className="primary-btn" disabled={loading}>Créer en brouillon</button></div>
  </form>
  <h3>Campagnes existantes</h3>
  {loading?<p className="muted">Chargement…</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Campagne</th><th>Portée</th><th>Réduction</th><th>Code</th><th>Période</th><th>Utilisations</th><th>Statut</th><th>Actions</th></tr></thead><tbody>
   {items.map(item=><tr key={item.id}><td><strong>{item.name}</strong><small>{item.shop?.name??item.shopId??'SuguBa'}</small></td><td>{item.scope==='PLATFORM'?'Globale':'Boutique'}</td><td>{item.discountType==='PERCENTAGE'?item.discountValue+' %':money.format(Number(item.discountValue))+' FCFA'}</td><td>{item.code??'—'}</td><td>{new Date(item.startsAt).toLocaleDateString('fr-FR')} – {new Date(item.endsAt).toLocaleDateString('fr-FR')}</td><td>{item.usageCount}{item.usageLimit?'/'+item.usageLimit:''}</td><td>{item.status}</td><td>{item.status==='DRAFT'||item.status==='PAUSED'?<button className="table-action" onClick={()=>void setStatus(item,'ACTIVE')}>Activer</button>:item.status==='ACTIVE'?<button className="table-action" onClick={()=>void setStatus(item,'PAUSED')}>Suspendre</button>:null}</td></tr>)}
   {!items.length&&<tr><td colSpan={8}>Aucune promotion enregistrée.</td></tr>}
  </tbody></table></div>}
 </section>;
}
