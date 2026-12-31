-- ---------------------------------------------------------------------------
-- 0009_upload_fixes.sql - seamless project uploads + automatic alt text
-- (chuech-cms-upload-fix-spec.md §2, §4). Additive only.
-- ---------------------------------------------------------------------------

PRAGMA foreign_keys = ON;

ALTER TABLE media ADD COLUMN alt_is_auto INTEGER NOT NULL DEFAULT 0;
