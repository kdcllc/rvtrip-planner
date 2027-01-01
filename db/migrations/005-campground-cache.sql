-- 005-campground-cache.sql: cached campground search results (public campground data, no user data).
-- Idempotent: every statement is guarded, so re-running is a no-op.

IF OBJECT_ID(N'dbo.campground_cache', N'U') IS NULL
CREATE TABLE dbo.campground_cache (
  cache_key   nvarchar(64)  NOT NULL PRIMARY KEY,
  payload     nvarchar(max) NOT NULL,
  is_complete bit           NOT NULL,
  fetched_at  datetime2     NOT NULL
);
GO
