export default function UserActionsMenu({ onView, onEdit, onDisable, onManagePermissions, canEdit = true, canDisable = true, canManagePermissions = false }: {
  onView: () => void; onEdit: () => void; onDisable: () => void; onManagePermissions?: () => void; canEdit?: boolean; canDisable?: boolean; canManagePermissions?: boolean;
}) {
  return <div className="row-actions">
    <button type="button" className="table-action" onClick={onView}>Détails</button>
    {canEdit && <button type="button" className="table-action" onClick={onEdit}>Modifier</button>}
    {canManagePermissions && onManagePermissions && <button type="button" className="table-action" onClick={onManagePermissions}>Gérer les permissions</button>}
    {canDisable && <button type="button" className="table-action danger" onClick={onDisable}>Désactiver</button>}
  </div>;
}