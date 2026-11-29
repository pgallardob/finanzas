// The tenant is a current occupant, never a replacement for the legal owner.
export const currentTenantSql = `(SELECT jsonb_build_object('rut',t.rut,'full_name',t.full_name,'history_id',h.id,'start_date',h.start_date)
  FROM tenant_history h JOIN tenants t ON t.rut=h.tenant_rut
  WHERE h.property_id=p.id AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL LIMIT 1)`;
