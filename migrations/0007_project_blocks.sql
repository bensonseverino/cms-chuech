-- ---------------------------------------------------------------------------
-- 0007_project_blocks.sql - block-based project page (chuech-project-editor-spec)
--
-- Additive only. Two new JSON columns on `projects`:
--   blocks_json       ordered array of { id, type, data }; empty = legacy layout
--   page_styles_json  { background: hex, blockSpacing: px }
--
-- Nothing is rewritten: projects without blocks render exactly as before.
-- ---------------------------------------------------------------------------

PRAGMA foreign_keys = ON;

ALTER TABLE projects ADD COLUMN blocks_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE projects ADD COLUMN page_styles_json TEXT NOT NULL DEFAULT '{}';
