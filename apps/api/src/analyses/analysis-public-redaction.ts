import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { normalizeDocList } from '../common/validators/cpf-cnpj';

// Who is looking at an analysis. Internal (logged-in) views show everything;
// public views (public page, public API and every PDF) drop the features
// covered by an approved attachment whose category hides them (Laudo técnico).
export type AnalysisAudience = 'internal' | 'public';

export type AnalysisPublicRedaction = {
  // analysis_result ids hidden from public outputs.
  resultIds: Set<string>;
  // `${datasetCode}:${featureId}` of features matched only by CPF/CNPJ.
  docFeatureKeys: Set<string>;
};

export function docFeatureKey(datasetCode: string, featureId: string) {
  return `${datasetCode}:${featureId}`;
}

export function isRedactionEmpty(
  redaction: AnalysisPublicRedaction | null | undefined,
): boolean {
  return (
    !redaction ||
    (redaction.resultIds.size === 0 && redaction.docFeatureKeys.size === 0)
  );
}

// SQL fragment excluding hidden analysis_result rows; `alias` is the
// analysis_result table alias of the caller's query.
export function hiddenResultsFilterSql(
  redaction: AnalysisPublicRedaction | null | undefined,
  alias = 'r',
): Prisma.Sql {
  if (!redaction?.resultIds.size) return Prisma.empty;
  return Prisma.sql`AND NOT (${Prisma.raw(`${alias}.id`)} = ANY(${Array.from(
    redaction.resultIds,
  )}::uuid[]))`;
}

const NATURAL_ID_SQL = (feature: string, pack: string) =>
  Prisma.raw(`COALESCE(
    NULLIF(${feature}.feature_key, ''),
    NULLIF(${pack}.pack_json->>'cnuc_code', ''),
    NULLIF(${pack}.pack_json->>'cd_cnuc', ''),
    NULLIF(${pack}.pack_json->>'Cnuc', ''),
    NULLIF(${pack}.pack_json->>'id', ''),
    NULLIF(${pack}.pack_json->>'objectid', '')
  )`);

// Cheap check: the analysis opted into redaction and captured at least one
// approved hiding attachment. False means public views equal internal ones.
export async function hasPublicRedaction(
  prisma: PrismaService,
  analysisId: string,
): Promise<boolean> {
  const analysis = await prisma.analysis.findUnique({
    where: { id: analysisId },
    select: { publicRedactionEnabled: true },
  });
  if (!analysis?.publicRedactionEnabled) return false;
  const hiding = await prisma.analysisAttachmentEffective.count({
    where: {
      analysisId,
      capturedHidesInPublic: true,
      capturedTargetStatus: 'APPROVED',
    },
  });
  return hiding > 0;
}

// Returns null when nothing is hidden: the analysis predates the redaction
// rollout or has no approved hiding attachment. Matching mirrors the
// justification coverage (feature id, feature key or natural id).
export async function fetchPublicRedaction(
  prisma: PrismaService,
  schema: string,
  analysisId: string,
): Promise<AnalysisPublicRedaction | null> {
  if (!(await hasPublicRedaction(prisma, analysisId))) return null;
  const analysis = await prisma.analysis.findUnique({
    where: { id: analysisId },
    select: { analysisDate: true, analysisDocs: true },
  });
  if (!analysis) return null;

  const analysisDate = analysis.analysisDate.toISOString().slice(0, 10);
  const docs = normalizeDocList(analysis.analysisDocs);
  const ds = Prisma.raw(`"${schema}"."lw_dataset"`);
  const feat = Prisma.raw(`"${schema}"."lw_feature"`);
  const hist = Prisma.raw(`"${schema}"."lw_feature_attr_pack_hist"`);
  const pack = Prisma.raw(`"${schema}"."lw_attr_pack"`);
  const docIndex = Prisma.raw(`"${schema}"."lw_doc_index"`);

  const rows = await prisma.$queryRaw<
    Array<{
      kind: 'result' | 'doc';
      result_id: string | null;
      dataset_code: string;
      feature_id: string | null;
    }>
  >(Prisma.sql`
    WITH hiding AS (
      SELECT e.dataset_code, e.feature_id, e.feature_key, e.natural_id
      FROM "app"."analysis_attachment_effective" e
      WHERE e.analysis_id = ${analysisId}::uuid
        AND e.captured_hides_in_public = TRUE
        AND e.captured_target_status = 'APPROVED'
    ),
    candidates AS (
      SELECT
        'result'::text AS kind,
        r.id::text AS result_id,
        r.dataset_code,
        r.feature_id
      FROM "app"."analysis_result" r
      WHERE r.analysis_id = ${analysisId}::uuid
        AND r.is_sicar = FALSE
      UNION ALL
      SELECT 'doc'::text, NULL, d.code, di.feature_id
      FROM ${docIndex} di
      JOIN ${ds} d ON d.dataset_id = di.dataset_id
      WHERE di.doc_normalized = ANY(${docs}::text[])
        AND di.valid_from <= ${analysisDate}::date
        AND (di.valid_to IS NULL OR di.valid_to > ${analysisDate}::date)
        AND (di.date_closed IS NULL OR di.date_closed > ${analysisDate}::date)
    )
    SELECT
      c.kind,
      c.result_id,
      c.dataset_code,
      c.feature_id::text AS feature_id
    FROM candidates c
    JOIN ${ds} d ON d.code = c.dataset_code
    LEFT JOIN ${feat} f
      ON f.dataset_id = d.dataset_id
     AND f.feature_id = c.feature_id
    LEFT JOIN ${hist} h
      ON h.dataset_id = d.dataset_id
     AND h.feature_id = c.feature_id
     AND h.valid_from <= ${analysisDate}::date
     AND (h.valid_to IS NULL OR h.valid_to > ${analysisDate}::date)
    LEFT JOIN ${pack} p ON p.pack_id = h.pack_id
    WHERE EXISTS (
      SELECT 1
      FROM hiding e
      WHERE e.dataset_code = c.dataset_code
        AND (
          (e.feature_id IS NOT NULL AND e.feature_id = c.feature_id)
          OR (e.feature_key IS NOT NULL AND e.feature_key = f.feature_key)
          OR (e.natural_id IS NOT NULL AND e.natural_id = ${NATURAL_ID_SQL('f', 'p')})
        )
    )
  `);

  const redaction: AnalysisPublicRedaction = {
    resultIds: new Set(),
    docFeatureKeys: new Set(),
  };
  for (const row of rows ?? []) {
    if (row.kind === 'result' && row.result_id) {
      redaction.resultIds.add(row.result_id);
    } else if (row.kind === 'doc' && row.feature_id) {
      redaction.docFeatureKeys.add(
        docFeatureKey(row.dataset_code, row.feature_id),
      );
    }
  }
  return isRedactionEmpty(redaction) ? null : redaction;
}
