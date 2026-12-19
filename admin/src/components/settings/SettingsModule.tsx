import {useEffect,useState} from 'react';
import type {SettingsTab} from '../../types/settings.types';
import GeneralSettings from './GeneralSettings';
import AdminManagement from './AdminManagement';
import RolesManagement from './RolesManagement';
import PaymentSettings from './PaymentSettings';
import NotificationSettings from './NotificationSettings';
import SecurityDashboard from './SecurityDashboard';
import AuditLogs from './AuditLogs';
import IntegrationsSettings from './IntegrationsSettings';
import SystemHealth from './SystemHealth';
import '../../styles/settings.css';
const tabs:{id:SettingsTab;label:string;icon:string}[]=[{id:'general',label:'Général',icon:'⚙'},{id:'admins',label:'Administrateurs',icon:'♙'},{id:'roles',label:'Rôles & permissions',icon:'▦'},{id:'payments',label:'Paiements',icon:'▣'},{id:'notifications',label:'Notifications',icon:'♢'},{id:'security',label:'Sécurité',icon:'⌑'},{id:'audit',label:'Journal d’activité',icon:'◷'},{id:'integrations',label:'Intégrations',icon:'⌘'},{id:'system',label:'État du système',icon:'◉'}];
export default function SettingsModule({user,onLogout}:{user:{id:string;name:string;role:string;isSuperAdmin:boolean;permissions:string[]};onLogout:()=>void}){
 const visibleTabs=tabs.filter(item=>{
  if(item.id==='admins')return user.isSuperAdmin||user.permissions.includes('users.view_user');
  if(item.id==='roles'||item.id==='audit')return user.isSuperAdmin;
  if(item.id==='payments')return user.isSuperAdmin||user.permissions.includes('payments.manage_instructions');
  return true;
 });
 const [tab,setTab]=useState<SettingsTab>('general');
 useEffect(()=>{if(!visibleTabs.some(item=>item.id===tab))setTab('general');},[tab,user.isSuperAdmin,user.permissions.join('|')]);
 return <section className="settings-module"><div className="settings-intro"><div><p className="small-label">Configuration de la plateforme</p><h2>Paramètres SuguBa</h2><p>Gérez les accès, les paiements et les paramètres de sécurité de votre plateforme.</p></div><span className="settings-role">{user.isSuperAdmin?'Super administrateur':user.role}</span></div><div className="settings-layout"><nav className="settings-nav" aria-label="Sections des paramètres">{visibleTabs.map(item=><button key={item.id} className={tab===item.id?'active':''} onClick={()=>setTab(item.id)}><span>{item.icon}</span>{item.label}</button>)}</nav><div className="settings-content">{tab==='general'&&<GeneralSettings user={user}/ >}{tab==='admins'&&<AdminManagement user={user}/ >}{tab==='roles'&&<RolesManagement user={user}/ >}{tab==='payments'&&<PaymentSettings user={user}/ >}{tab==='notifications'&&<NotificationSettings/>}{tab==='security'&&<SecurityDashboard user={user} onLogout={onLogout}/ >}{tab==='audit'&&<AuditLogs/>}{tab==='integrations'&&<IntegrationsSettings/>}{tab==='system'&&<SystemHealth/>}</div></div></section>;
}
