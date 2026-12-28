-- ---------------------------------------------------------------------------
-- 0008_project_blocks_published.sql - publish snapshot for block pages
--
-- Editing a published project must not change the live page until Publish
-- (chuech-project-editor-spec). The publish endpoint copies the draft columns
-- into these snapshot columns; the public API serves the snapshot for a
-- published project and falls back to the draft columns when it is null
-- (projects published before this migration).
-- ---------------------------------------------------------------------------

ALTER TABLE projects ADD COLUMN published_blocks_json TEXT;
ALTER TABLE projects ADD COLUMN published_page_styles_json TEXT;
