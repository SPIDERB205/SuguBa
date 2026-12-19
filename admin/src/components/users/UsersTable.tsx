import type { User } from '../../types/users.types';
import UserStatusBadge from './UserStatusBadge';
import UserActionsMenu from './UserActionsMenu';

export default function UsersTable({ users, currentUserId, isSuperAdmin, canManage, canManageStatus, canManagePermissions, onView, onEdit, onDisable, onManagePermissions }: {
  users: User[]; currentUserId: string; isSuperAdmin: boolean; canManage: boolean; canManageStatus: boolean; canManagePermissions: boolean; onView: (user: User) => void; onEdit: (user: User) => void; onDisable: (user: User) => void; onManagePermissions: (user: User) => void;
}) {
  return <div className="table-wrap"><table><thead><tr>{['Utilisateur','Contact','Rôle','Permissions','État','Actions'].map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{users.length === 0 ? <tr><td colSpan={6}><div className="empty-state">Aucun utilisateur trouvé.</div></td></tr> : users.map(user=>{
      const allowPermissions = canManagePermissions && !user.isSuperAdmin && user.id !== currentUserId && (isSuperAdmin || user.role === 'ADMIN');
      const allowDisable = canManageStatus && !user.isSuperAdmin && user.id !== currentUserId && user.status !== 'DELETED' && (isSuperAdmin || user.role !== 'ADMIN');
      return <tr key={user.id}>
      <td><strong>{user.name}</strong><small className="cell-subtitle">{user.username ?? user.id}</small></td>
      <td>{user.phone ?? '—'}{user.email && <small className="cell-subtitle">{user.email}</small>}</td><td>{user.role}</td><td>{user.permissions?.length ?? 0}</td><td><UserStatusBadge status={user.status}/></td>
      <td><UserActionsMenu onView={()=>onView(user)} onEdit={()=>onEdit(user)} onDisable={()=>onDisable(user)} onManagePermissions={()=>onManagePermissions(user)} canEdit={canManage} canDisable={allowDisable} canManagePermissions={allowPermissions}/></td>
    </tr>;})}</tbody></table></div>;
}