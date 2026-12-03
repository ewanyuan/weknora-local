-- Migration: 000091_wiki_page_search_chunks (rollback)
-- Refuse rollback when the legacy whole-page expression would exceed
-- PostgreSQL's tsvector limit. Do not discard the working chunk index first.

DO $$
DECLARE
    largest_vector_bytes BIGINT;
BEGIN
    BEGIN
        SELECT COALESCE(
            MAX(pg_column_size(to_tsvector(
                'simple', COALESCE(title, '') || ' ' || COALESCE(content, '')
            ))),
            0
        )
        INTO largest_vector_bytes
        FROM wiki_pages;
    EXCEPTION
        WHEN program_limit_exceeded THEN
            RAISE EXCEPTION USING
                ERRCODE = '54000',
                MESSAGE = 'cannot restore idx_wiki_pages_fulltext: at least one Wiki page exceeds PostgreSQL tsvector capacity; keep the chunk-search schema and compatible application code';
    END;

    IF largest_vector_bytes > 1048575 THEN
        RAISE EXCEPTION USING
            ERRCODE = '54000',
            MESSAGE = 'cannot restore idx_wiki_pages_fulltext: at least one Wiki page exceeds PostgreSQL tsvector capacity; keep the chunk-search schema and compatible application code';
    END IF;
END
$$;

-- Build the legacy index before dropping any replacement objects. If a
-- concurrent write makes the build fail, the chunk index and trigger remain.
CREATE INDEX IF NOT EXISTS idx_wiki_pages_fulltext
    ON wiki_pages USING GIN (
        to_tsvector('simple', COALESCE(title, '') || ' ' || COALESCE(content, ''))
    );

DROP TRIGGER IF EXISTS wiki_page_search_chunks_sync_trigger ON wiki_pages;
DROP FUNCTION IF EXISTS wiki_page_search_chunks_sync();

DROP INDEX IF EXISTS idx_wiki_pages_content_trgm;
DROP INDEX IF EXISTS idx_wiki_pages_aliases_trgm;
DROP INDEX IF EXISTS idx_wiki_pages_summary_trgm;
DROP INDEX IF EXISTS idx_wiki_pages_slug_trgm;
DROP INDEX IF EXISTS idx_wiki_pages_title_regex_trgm;

DROP TABLE IF EXISTS wiki_page_search_chunks;
