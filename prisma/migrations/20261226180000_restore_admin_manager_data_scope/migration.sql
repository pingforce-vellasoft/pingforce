-- Restore ADMIN_MANAGER data scope to ALL, again.
--
-- 20260803120000 did this once, but saving the role on the portal's Roles page
-- sent no data scopes and the API then wrote OWN for every permission. An admin
-- login has no Employee record, so its lists (employees, attendance, ...) came
-- back empty. The API now keeps the scopes; this repairs roles already saved.
--
-- Built-in role only: a custom role scoped to OWN stays as its owner set it.
UPDATE "role_permissions" rp
SET "dataScope" = 'ALL', "updatedAt" = CURRENT_TIMESTAMP
FROM "roles" r
WHERE rp."roleId" = r."id"
  AND r."code" = 'ADMIN_MANAGER'
  AND r."isSystem" = true
  AND rp."dataScope" = 'OWN';
