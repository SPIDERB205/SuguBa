import { useEffect, useState } from 'react';
import type { Customer } from '../../types/customers.types';
import type { Order } from '../../types';
import { apiRequest } from '../../services/api';
import CustomerProfileTab from './CustomerProfileTab';
import CustomerOrdersTab from './CustomerOrdersTab';
import CustomerPaymentsTab from './CustomerPaymentsTab';
import CustomerClaimsTab from './CustomerClaimsTab';
import CustomerActivityTab from './CustomerActivityTab';

type Tab = 'profile' | 'orders' | 'payments' | 'claims' | 'activity';
const tabs: Array<{id:Tab;label:string}> = [{id:'profile',label:'Profil'},{id:'orders',label:'Commandes'},{id:'payments',label:'Paiements'},{id:'claims',label:'Réclamations'},{id:'activity',label:'Activité'}];

export default function CustomerDetails({ customer }: { customer: Customer }) {
  const [tab, setTab] = useState<Tab>('profile');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  useEffect(() => {
    if (tab !== 'orders') return;
    let active = true;
    setLoadingOrders(true);
    apiRequest<{items: Order[]}>('/orders?limit=100').then((result) => {
      if (active) setOrders(result.items.filter((order) => order.customerId === customer.id));
    }).catch(() => { if (active) setOrders([]); }).finally(() => { if (active) setLoadingOrders(false); });
    return () => { active = false; };
  }, [customer.id, tab]);

  return <div className="customer-details">
    <div className="customer-detail-heading">
      <div className="customer-avatar" aria-hidden="true">{customer.name.trim().charAt(0).toUpperCase()}</div>
      <div className="customer-heading-copy"><h3>{customer.name}</h3><p>{customer.phone || customer.email || customer.id}</p></div>
      <span className={`status-pill customer-status ${(customer.status || 'PENDING').toLowerCase()}`}>{customer.status}</span>
    </div>
    <div className="customer-tabs" role="tablist" aria-label="Informations du client">
      {tabs.map((item) => <button type="button" role="tab" id={`customer-tab-${item.id}`} aria-controls="customer-tab-panel" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} className={tab === item.id ? 'active' : ''} key={item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
    </div>
    <div className="customer-tab-content" id="customer-tab-panel" role="tabpanel" aria-labelledby={`customer-tab-${tab}`}>
      {tab === 'profile' && <CustomerProfileTab customer={customer}/>}
      {tab === 'orders' && <CustomerOrdersTab orders={orders} loading={loadingOrders}/>}
      {tab === 'payments' && <CustomerPaymentsTab/>}
      {tab === 'claims' && <CustomerClaimsTab customerId={customer.id}/>}
      {tab === 'activity' && <CustomerActivityTab customerId={customer.id}/>}
    </div>
  </div>;
}
