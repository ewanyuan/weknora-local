-- Migration: 000091_wiki_page_search_chunks
-- Description: Replace the page-sized tsvector index with bounded vectors
--              while keeping full-page regex search indexable by pg_trgm.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
        RAISE EXCEPTION 'pg_trgm is required for Wiki regex search indexes';
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS wiki_page_search_chunks (
    page_id       VARCHAR(36) NOT NULL REFERENCES wiki_pages(id) ON DELETE CASCADE,
    page_version  INTEGER NOT NULL,
    chunk_no      INTEGER NOT NULL,
    search_vector TSVECTOR NOT NULL,
    PRIMARY KEY (page_id, page_version, chunk_no)
);

CREATE INDEX IF NOT EXISTS idx_wiki_page_search_chunks_vector
    ON wiki_page_search_chunks USING GIN (search_vector);

CREATE OR REPLACE FUNCTION wiki_page_search_chunks_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    search_text TEXT;
    text_length INTEGER;
    chunk_start INTEGER := 1;
    chunk_number INTEGER := 0;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM wiki_page_search_chunks WHERE page_id = OLD.id;
        RETURN OLD;
    END IF;

    -- Keep one current version during normal writes. The version key also
    -- makes concurrent legacy-page backfill harmless: rows from an older
    -- snapshot cannot match the current wiki_pages row.
    DELETE FROM wiki_page_search_chunks WHERE page_id = NEW.id;
    IF NEW.deleted_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    search_text := COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.content, '');
    text_length := GREATEST(char_length(search_text), 1);

    -- Each vector is built from at most 16,384 characters. The 8,192-character
    -- overlap keeps terms and phrases near a boundary in a complete window.
    WHILE chunk_start <= text_length LOOP
        INSERT INTO wiki_page_search_chunks (
            page_id, page_version, chunk_no, search_vector
        ) VALUES (
            NEW.id,
            NEW.version,
            chunk_number,
            to_tsvector('simple', substring(search_text FROM chunk_start FOR 16384))
        )
        ON CONFLICT (page_id, page_version, chunk_no)
        DO UPDATE SET search_vector = EXCLUDED.search_vector;

        EXIT WHEN chunk_start + 16384 > text_length;
        chunk_start := chunk_start + 8192;
        chunk_number := chunk_number + 1;
    END LOOP;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS wiki_page_search_chunks_sync_trigger ON wiki_pages;
CREATE TRIGGER wiki_page_search_chunks_sync_trigger
AFTER INSERT OR DELETE OR UPDATE OF title, content, deleted_at
ON wiki_pages
FOR EACH ROW
EXECUTE FUNCTION wiki_page_search_chunks_sync();

-- Backfill the existing active pages into bounded search vectors. The write
-- trigger is already live, so inserts, content edits, soft deletes and restores
-- that race this snapshot are reflected by the current page_version. Old
-- snapshot rows cannot match because the search query joins on page_version.
WITH page_text AS MATERIALIZED (
    SELECT
        id,
        version,
        COALESCE(title, '') || ' ' || COALESCE(content, '') AS search_text
    FROM wiki_pages
    WHERE deleted_at IS NULL
), chunk_text AS (
    SELECT
        page_text.id,
        page_text.version,
        ((chunk_start.position - 1) / 8192)::INTEGER AS chunk_no,
        substring(page_text.search_text FROM chunk_start.position FOR 16384) AS content
    FROM page_text
    CROSS JOIN LATERAL generate_series(
        1,
        GREATEST(char_length(page_text.search_text), 1),
        8192
    ) AS chunk_start(position)
)
INSERT INTO wiki_page_search_chunks (page_id, page_version, chunk_no, search_vector)
SELECT id, version, chunk_no, to_tsvector('simple', content)
FROM chunk_text
ON CONFLICT (page_id, page_version, chunk_no)
DO UPDATE SET search_vector = EXCLUDED.search_vector;

-- The regex search endpoint keeps its original ~* behavior and ranking. These
-- indexes let pg_trgm produce candidates directly from the full text columns,
-- including matches whose span crosses any derived-vector chunk boundary.
CREATE INDEX IF NOT EXISTS idx_wiki_pages_title_regex_trgm
    ON wiki_pages USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_slug_trgm
    ON wiki_pages USING GIN (slug gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_summary_trgm
    ON wiki_pages USING GIN (summary gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_content_trgm
    ON wiki_pages USING GIN (content gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wiki_pages_aliases_trgm
    ON wiki_pages USING GIN ((aliases::text) gin_trgm_ops);

-- Remove the expression that fails both on writes and on full-page queries
-- when a tsvector exceeds PostgreSQL's 1 MiB limit. Keep this last so the old
-- index remains available if table/index creation or backfill fails.
DROP INDEX IF EXISTS idx_wiki_pages_fulltext;
