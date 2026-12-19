import { useState } from 'react';
import type { Role, User, UserStatus } from '../../types/users.types';
import { uploadImages } from '../../services/api';

export default function UserForm({ user, canManageRole, canManageStatus, onSubmit, onCancel }: {
  user?: User; canManageRole: boolean; canManageStatus: boolean;
  onSubmit: (payload: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [form, setForm] = useState({ name: user?.name ?? '', username: user?.username ?? '', phone: user?.phone ?? '', email: user?.email ?? '', role: user?.role ?? 'CLIENT' as Role, status: user?.status ?? 'ACTIVE' as UserStatus, password: '' });
  return <form className="crud-form" onSubmit={async e => { e.preventDefault(); const uploaded = photo ? await uploadImages([photo]) : [];
    onSubmit({ ...form, photoUrl: uploaded[0]?.url ?? user?.photoUrl, username: form.username || undefined, phone: form.phone.trim() || undefined, email: form.email.trim() || (user ? null : undefined), status: user && form.status === user.status ? undefined : form.status, password: form.password || undefined }); }}>
    <label>Nom<input required minLength={2} value={form.name} onChange={e => setForm({...form,name:e.target.value})}/></label>
    <label>Pseudo<input value={form.username} onChange={e => setForm({...form,username:e.target.value})}/></label>
    <label>E-mail<input type="email" value={form.email} onChange={e => setForm({...form,email:e.target.value})}/></label>
    <label>Téléphone<input required={!user || Boolean(user.phone)} minLength={6} value={form.phone} onChange={e => setForm({...form,phone:e.target.value})}/></label>
    <label>Rôle<select disabled={!!user && !canManageRole} value={form.role} onChange={e => setForm({...form,role:e.target.value as Role})}>{(['ADMIN','MERCHANT','CLIENT','DRIVER'] as Role[]).map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Statut<select disabled={!!user && !canManageStatus} value={form.status} onChange={e => setForm({...form,status:e.target.value as UserStatus})}>{(['ACTIVE','PENDING','SUSPENDED','REFUSED','DELETED'] as UserStatus[]).map(v=><option key={v}>{v}</option>)}</select></label>
    <label className="form-wide">{user ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe'}<input type="password" required={!user} minLength={8} value={form.password} onChange={e => setForm({...form,password:e.target.value})}/></label>
    <label>Photo de profil<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setPhoto(e.target.files?.[0] ?? null)}/></label>
    <div className="form-actions"><button type="button" className="ghost-btn" onClick={onCancel}>Annuler</button><button className="primary-btn">Enregistrer</button></div>
  </form>;
}