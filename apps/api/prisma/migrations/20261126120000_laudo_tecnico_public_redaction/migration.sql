-- Categories flagged hides_in_public (Laudo técnico) remove the covered
-- features from the PDF and the public page of new analyses.
ALTER TABLE "app"."attachment_category"
  ADD COLUMN IF NOT EXISTS "hides_in_public" boolean NOT NULL DEFAULT false;

ALTER TABLE "app"."analysis_attachment_effective"
  ADD COLUMN IF NOT EXISTS "captured_hides_in_public" boolean NOT NULL DEFAULT false;

-- Existing analyses must not change: they get false, new rows default to true.
ALTER TABLE "app"."analysis"
  ADD COLUMN IF NOT EXISTS "public_redaction_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "app"."analysis"
  ALTER COLUMN "public_redaction_enabled" SET DEFAULT true;

WITH admin_user AS (
  SELECT u.id
  FROM app.app_user u
  ORDER BY u.created_at ASC
  LIMIT 1
)
INSERT INTO app.attachment_category (
  code,
  name,
  description,
  is_justification,
  hides_in_public,
  requires_approval,
  is_public_default,
  is_active,
  created_by_user_id
)
SELECT
  'LAUDO_TECNICO',
  'Laudo técnico',
  'Laudo técnico que remove a feição do PDF e da página pública da análise',
  true,
  true,
  true,
  true,
  true,
  a.id
FROM admin_user a
ON CONFLICT (code) DO NOTHING;
