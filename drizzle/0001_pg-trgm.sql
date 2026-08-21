-- Pelengkap full-text search: substring match toleran salah eja (docs/03 bagian full-text search).
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meetings_title_trgm_idx" ON "meetings" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transcripts_text_trgm_idx" ON "transcripts" USING gin ("text" gin_trgm_ops);
