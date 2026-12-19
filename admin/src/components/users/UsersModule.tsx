import type { User } from '../../types/users.types';
import UsersDashboard from './UsersDashboard';
import UsersFilters from './UsersFilters';
import UsersTable from './UsersTable';

export default function UsersModule({ users, total, page, role, status, search, currentUserId, isSuperAdmin, canCreate, canManage, canManageStatus, canManagePermissions, onManagePermissions, onRoleChange, onStatusChange, onView, onEdit, onDisable, onCreate, onPageChange }: {
  users: User[]; total: number; page: number; role: string; status: string; search: string; currentUserId: string; isSuperAdmin: boolean; canCreate: boolean; canManage: boolean; canManageStatus: boolean; canManagePermissions: boolean;
  onRoleChange: (value: string) => void; onStatusChange: (value: string) => void;
  onView: (user: User) => void; onManagePermissions: (user: User) => void; onEdit: (user?: User) => void; onDisable: (user: User) => void; onCreate: () => void; onPageChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / 20));
  const visible = users.filter(u => !search.trim() || `${u.name} ${u.phone ?? ''} ${u.username ?? ''} ${u.email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel content-panel">
    <div className="panel-header"><div><p className="small-label">Identités</p><h3>{total} utilisateurs</h3></div>{canCreate && <button className="primary-btn" onClick={onCreate}>Ajouter</button>}</div>
    <UsersDashboard users={users} total={total}/><UsersFilters role={role} status={status} onRoleChange={onRoleChange} onStatusChange={onStatusChange} count={visible.length} total={total}/>
    <UsersTable users={visible} currentUserId={currentUserId} isSuperAdmin={isSuperAdmin} canManage={canManage} canManageStatus={canManageStatus} canManagePermissions={canManagePermissions} onView={onView} onEdit={onEdit} onDisable={onDisable} onManagePermissions={onManagePermissions}/>
    <div className="table-pagination"><span>Page {page} / {pages}</span><div><button className="ghost-btn" disabled={page<=1} onClick={()=>onPageChange(page-1)}>Précédent</button><button className="ghost-btn" disabled={page>=pages} onClick={()=>onPageChange(page+1)}>Suivant</button></div></div>
  </section>;
}