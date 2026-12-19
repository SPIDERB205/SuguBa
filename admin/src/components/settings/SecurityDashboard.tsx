import AuthenticationSettings from './AuthenticationSettings';
import MfaManagement from './MfaManagement';
import SessionManagement from './SessionManagement';
import MfaSecurityAuditLog from './MfaSecurityAuditLog';

export default function SecurityDashboard({user,onLogout}:{user:{name:string;role:string};onLogout:()=>void}){
  return (
    <div className="settings-stack">
      <div className="settings-section-heading">
        <div><h3>Sécurité et authentification</h3><p>État de votre accès et recommandations de sécurité.</p></div>
      </div>
      <AuthenticationSettings user={user}/>
      <MfaManagement onLogout={onLogout}/>
      <SessionManagement onLogout={onLogout}/>
      <MfaSecurityAuditLog/>
    </div>
  );
}
