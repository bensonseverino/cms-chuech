-- ---------------------------------------------------------------------------
-- 0007_project_v2.sql — bagel-bar format case studies
-- (project-page-bagel-bar-format.md §2.2). ADDITIVE ONLY: no column, table or
-- row from 0004 is touched, so every project that exists today keeps
-- rendering (hard rule 1). A project becomes "v2" only when `layout_version`
-- says so; until then the read side adapts the old fields (§2.3).
--
-- Reuse over duplication: the spec's assumed `hero_json`, `thumbnail_json`,
-- `related_ids_json` columns and `project_services` table are deliberately NOT
-- created — `hero_*`, `card_image` and `related_ids` already exist, and
-- `project_category_map` already IS the project↔service join that the service
-- pages filter by. It only gains the two columns the new picker needs.
-- ---------------------------------------------------------------------------

PRAGMA foreign_keys = ON;

-- --- projects: new optional columns -----------------------------------------

-- Industry ("Food & Beverage"). Empty/NULL means "hide the label" (§1.3).
ALTER TABLE projects ADD COLUMN industry TEXT;
-- Publication year; the read side falls back to year(created_at) when NULL.
ALTER TABLE projects ADD COLUMN year INTEGER;
-- Free-text tag pills the catalog does not cover: JSON ["Packaging Design"].
ALTER TABLE projects ADD COLUMN custom_tags_json TEXT NOT NULL DEFAULT '[]';
-- Story panels: JSON StorySection[] (§2.1). '[]' on a legacy row means
-- "derive from intro_html/feature_*" (§2.3), never "no panels".
ALTER TABLE projects ADD COLUMN sections_json TEXT NOT NULL DEFAULT '[]';
-- Gallery blocks: JSON GalleryBlock[] (§2.1). '[]' on a legacy row means
-- "derive from feature_image/gallery".
ALTER TABLE projects ADD COLUMN gallery_blocks_json TEXT NOT NULL DEFAULT '[]';
-- 1 = legacy format (every row today), 2 = bagel-bar format. Flipped to 2
-- only when the owner saves the project in the new editor (§2.3).
ALTER TABLE projects ADD COLUMN layout_version INTEGER NOT NULL DEFAULT 1;

-- --- project_category_map: primary service + sub-services -------------------

-- Exactly one selected service carries 1 (the rest 0). Every existing row is
-- 0 until the backfill endpoint (or the next editor save) sets it; readers
-- then fall back to category position, which is how service pages have
-- ordered work until now.
ALTER TABLE project_category_map ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0;
-- Sub-services chosen under this service: JSON ["Landing Pages", ...].
ALTER TABLE project_category_map ADD COLUMN sub_services_json TEXT NOT NULL DEFAULT '[]';

-- Services-page query: "projects tagged X, primary first" (§1.8, §3).
CREATE INDEX idx_project_category_map_service
  ON project_category_map (category_id, is_primary);
