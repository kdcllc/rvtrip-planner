-- 004-admin-console.sql: account status, soft delete, last login, admin audit log.
-- Idempotent: every statement is guarded, so re-running is a no-op.

IF COL_LENGTH(N'dbo.users', N'disabled_at') IS NULL
ALTER TABLE dbo.users ADD disabled_at datetimeoffset NULL;
GO

IF COL_LENGTH(N'dbo.users', N'deleted_at') IS NULL
ALTER TABLE dbo.users ADD deleted_at datetimeoffset NULL;
GO

IF COL_LENGTH(N'dbo.users', N'last_login_at') IS NULL
ALTER TABLE dbo.users ADD last_login_at datetimeoffset NULL;
GO

IF COL_LENGTH(N'dbo.user_trips', N'deleted_at') IS NULL
ALTER TABLE dbo.user_trips ADD deleted_at datetimeoffset NULL;
GO

-- No foreign key to users: audit rows outlive purged users.
IF OBJECT_ID(N'dbo.admin_audit', N'U') IS NULL
CREATE TABLE dbo.admin_audit (
  id             bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
  admin_user_id  uniqueidentifier NOT NULL,
  admin_email    nvarchar(320)    NOT NULL,
  target_user_id uniqueidentifier NULL,
  trip_id        nvarchar(128)    NULL,
  action         nvarchar(40)     NOT NULL,
  detail         nvarchar(400)    NULL,
  created_at     datetimeoffset   NOT NULL DEFAULT SYSDATETIMEOFFSET()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_admin_audit_created_at' AND object_id = OBJECT_ID(N'dbo.admin_audit'))
CREATE INDEX IX_admin_audit_created_at ON dbo.admin_audit(created_at DESC);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_admin_audit_target_user_id_created_at' AND object_id = OBJECT_ID(N'dbo.admin_audit'))
CREATE INDEX IX_admin_audit_target_user_id_created_at ON dbo.admin_audit(target_user_id, created_at DESC);
GO
