-- ATTENDANCE:UPDATE (adjust punch times, override a day's status) was checked
-- by the API and the portal but never existed, so nobody could do either.
-- Add it and grant it to every built-in admin role, as new tenants get it from
-- permission-catalog.ts. Other roles receive it on the Roles page.
INSERT INTO "permissions" ("id", "module", "action", "description", "updatedAt")
VALUES (
  gen_random_uuid()::text,
  'ATTENDANCE',
  'UPDATE',
  'Adjust punch times and override the status of a day',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("module", "action") DO NOTHING;

INSERT INTO "role_permissions" ("id", "roleId", "permissionId", "dataScope", "updatedAt")
SELECT gen_random_uuid()::text, r."id", p."id", 'ALL', CURRENT_TIMESTAMP
FROM "roles" r
JOIN "permissions" p ON p."module" = 'ATTENDANCE' AND p."action" = 'UPDATE'
WHERE r."code" = 'ADMIN_MANAGER'
  AND r."isSystem" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
