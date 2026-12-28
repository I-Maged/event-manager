/**
 * Search relevance cutoffs.
 *
 * Both constants are calibrated from `scripts/search-calibration.ts` against
 * the seeded public, upcoming corpus (13 events, `@cf/baai/bge-m3`, 1024 dims)
 * on 2026-12-28, using 10 on-topic and 6 off-topic queries. The recorded run
 * is in `scripts/search-calibration-2026-12-28.md`. Do not adjust them without
 * rerunning the script and updating the calibration artifact.
 */

/**
 * Calibration result: off-topic top similarity peaked at 0.4477
 * ("quantum chromodynamics lecture"); the weakest on-topic top match was
 * 0.5600 ("vegetarian supper club" -> Neukölln Winter Supper Club). 0.50 keeps
 * every off-topic query at zero rows with ~0.05 margin on both sides.
 */
export const DEFAULT_MIN_SIMILARITY = 0.5;

/**
 * Calibration result: off-topic keyword ranks were all at PostgreSQL's 1e-20
 * no-match floor; the weakest intended on-topic lexical match was 0.0984,
 * while an incidental shared-word match scored 0.0217. 0.06 sits between
 * those, so one common shared term no longer passes the keyword branch.
 */
export const MIN_KEYWORD_RANK = 0.06;

function parseValidNumber(raw: string): number | null {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return null;
  return value;
}

/**
 * Parse `SEARCH_MIN_SIMILARITY`. Missing, empty, non-numeric or out-of-range
 * values fall back to the documented default instead of throwing.
 */
export function parseMinSimilarity(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_MIN_SIMILARITY;
  return parseValidNumber(trimmed) ?? DEFAULT_MIN_SIMILARITY;
}

let warnedInvalidValue: string | null = null;

/**
 * Current similarity cutoff from the environment. Invalid configured values
 * warn once per distinct value and use the default.
 */
export function searchMinSimilarity(): number {
  const trimmed = process.env.SEARCH_MIN_SIMILARITY?.trim();
  const value = parseMinSimilarity(trimmed);
  if (trimmed && parseValidNumber(trimmed) === null) {
    if (warnedInvalidValue !== trimmed) {
      warnedInvalidValue = trimmed;
      console.warn(
        `Invalid SEARCH_MIN_SIMILARITY "${trimmed}" (expected 0..1); using default ${DEFAULT_MIN_SIMILARITY}.`,
      );
    }
  }
  return value;
}
