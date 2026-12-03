import type { ContentRating } from "@/types";

const RATING_KEYS: (keyof ContentRating)[] = [
  "sexual_content",
  "romance",
  "lgbt",
  "horror",
  "ideology",
  "pacing",
];

export type CommunityAggregateStatus =
  | "empty"
  | "suppressed"
  | "partial"
  | "ready"
  | "unavailable";

export type CategoryAverages = Record<keyof ContentRating, number | null>;

export type CommunityRatingsSummary = {
  status: CommunityAggregateStatus;
  /**
   * All six rounded averages. Null unless every category is a real number.
   * A missing category is never stored here as 0.
   */
  averages: ContentRating | null;
  /** Per-category display values. Null entries are withheld, not zero. */
  categories: CategoryAverages | null;
  count: number;
};

export function emptyCommunityRatings(): CommunityRatingsSummary {
  return { status: "empty", averages: null, categories: null, count: 0 };
}

export function unavailableCommunityRatings(): CommunityRatingsSummary {
  return {
    status: "unavailable",
    averages: null,
    categories: null,
    count: 0,
  };
}

/**
 * Public averages that are safe to pass to calculateMatchScore.
 * Suppressed, partial, empty, and unavailable results return null.
 * A null category is not replaced with 0.
 */
export function matchScoreAverages(
  summary: CommunityRatingsSummary
): ContentRating | null {
  if (summary.status !== "ready" || summary.averages === null) return null;
  for (const key of RATING_KEYS) {
    const value = summary.averages[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
  }
  return summary.averages;
}

export type AggregateRpcRow = {
  contributor_count?: number | string | null;
  result_status?: string | null;
  sexual_content?: number | string | null;
  romance?: number | string | null;
  lgbt?: number | string | null;
  horror?: number | string | null;
  ideology?: number | string | null;
  pacing?: number | string | null;
};

/**
 * A rounded public average. Null, blank, and out-of-range values stay null.
 * Zero is a real average and is preserved.
 */
export function parseRoundedAverage(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 5) return null;
  return Math.round(numeric * 10) / 10;
}

export function communityFromAggregateRow(
  row: AggregateRpcRow
): CommunityRatingsSummary {
  const rawCount =
    typeof row.contributor_count === "number"
      ? row.contributor_count
      : Number(row.contributor_count);
  const count = Number.isFinite(rawCount) ? Math.max(0, Math.trunc(rawCount)) : 0;

  if (row.result_status === "empty" || count === 0) {
    return emptyCommunityRatings();
  }

  // The database withholds averages below three distinct contributors.
  // Ignore any category payload in that case so it cannot become a score.
  if (row.result_status === "suppressed" || count < 3) {
    return {
      status: "suppressed",
      averages: null,
      categories: null,
      count,
    };
  }

  const categories = {} as CategoryAverages;
  let present = 0;
  for (const key of RATING_KEYS) {
    const parsed = parseRoundedAverage(row[key]);
    categories[key] = parsed;
    if (parsed !== null) present += 1;
  }

  if (present === 0) {
    return {
      status: "suppressed",
      averages: null,
      categories: null,
      count,
    };
  }

  if (present < RATING_KEYS.length) {
    return {
      status: "partial",
      averages: null,
      categories,
      count,
    };
  }

  const averages = {} as ContentRating;
  for (const key of RATING_KEYS) {
    averages[key] = categories[key] as number;
  }
  return { status: "ready", averages, categories, count };
}

/** Missing function, bad payload, or transport error. Never an empty shelf. */
export function communityFromRpcResult(args: {
  error: { message?: string } | null;
  data: unknown;
}): CommunityRatingsSummary {
  if (args.error || args.data == null) return unavailableCommunityRatings();
  const row = (
    Array.isArray(args.data) ? args.data[0] : args.data
  ) as AggregateRpcRow | null;
  if (!row || typeof row !== "object") return unavailableCommunityRatings();
  if (
    row.result_status !== "empty" &&
    row.result_status !== "suppressed" &&
    row.result_status !== "ready"
  ) {
    return unavailableCommunityRatings();
  }
  return communityFromAggregateRow(row);
}

/**
 * A lookup that did not succeed is unavailable.
 * Empty is only a completed lookup that found no catalog row.
 */
export function resolutionFromBookLookup(args: {
  externalId: string;
  bookId: string | null;
  error: string | null;
}): CommunityRatingsSummary | { bookId: string } {
  if (!args.externalId.trim() || args.error) return unavailableCommunityRatings();
  if (!args.bookId) return emptyCommunityRatings();
  return { bookId: args.bookId };
}
