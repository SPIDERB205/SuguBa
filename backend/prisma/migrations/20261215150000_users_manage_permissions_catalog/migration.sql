INSERT INTO "permissions" ("code")
VALUES ('users.manage_permissions')
ON CONFLICT ("code") DO NOTHING;
