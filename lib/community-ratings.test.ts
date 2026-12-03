import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  communityFromAggregateRow,
  communityFromRpcResult,
  matchScoreAverages,
  resolutionFromBookLookup,
  type AggregateRpcRow,
} from "./community-ratings";
import { calculateMatchScore } from "./match-score";

const KEYS = [
  "sexual_content",
  "romance",
  "lgbt",
  "horror",
  "ideology",
  "pacing",
] as const;

const preferences = {
  sexual_content: 1,
  romance: 1,
  lgbt: 1,
  horror: 1,
  ideology: 1,
  pacing: 1,
};

function row(
  count: number,
  status: "empty" | "suppressed" | "ready",
  scores: Partial<Record<(typeof KEYS)[number], number | string | null>> = {}
): AggregateRpcRow {
  return {
    contributor_count: count,
    result_status: status,
    sexual_content: null,
    romance: null,
    lgbt: null,
    horror: null,
    ideology: null,
    pacing: null,
    ...scores,
  };
}

function filled(value: number | string | null) {
  return Object.fromEntries(KEYS.map((key) => [key, value]));
}

test("zero, one, and two contributors do not become averages or a Match Score", () => {
  for (const count of [0, 1, 2]) {
    const status = count === 0 ? "empty" : "suppressed";
    const summary = communityFromAggregateRow(
      row(count, status, filled(4))
    );
    assert.equal(summary.status, status);
    assert.equal(summary.averages, null);
    assert.equal(summary.categories, null);
    assert.equal(summary.count, count);
    assert.equal(matchScoreAverages(summary), null);
  }
});

test("three and more contributors keep a genuine zero and round the rest", () => {
  const summary = communityFromAggregateRow(
    row(4, "ready", {
      sexual_content: 0,
      romance: "1.75",
      lgbt: 2,
      horror: 2,
      ideology: 2,
      pacing: 2,
    })
  );
  assert.equal(summary.status, "ready");
  assert.equal(summary.count, 4);
  assert.equal(summary.averages?.sexual_content, 0);
  assert.equal(summary.averages?.romance, 1.8);
  const scored = matchScoreAverages(summary);
  assert.ok(scored);
  assert.equal(scored.sexual_content, 0);
  const match = calculateMatchScore(scored, preferences);
  assert.equal(typeof match.score, "number");
});

test("a missing category average cannot become zero or a Match Score", () => {
  const summary = communityFromAggregateRow(
    row(3, "ready", {
      ...filled(3),
      horror: null,
    })
  );
  assert.equal(summary.status, "partial");
  assert.equal(summary.averages, null);
  assert.equal(summary.categories?.horror, null);
  assert.equal(summary.categories?.romance, 3);
  assert.equal(matchScoreAverages(summary), null);

  const coerced = {
    ...summary,
    status: "ready" as const,
    averages: {
      ...filled(3),
      horror: null,
    },
  };
  assert.equal(
    matchScoreAverages(coerced as unknown as typeof summary),
    null
  );
});

test("an out-of-range or blank average is withheld", () => {
  const summary = communityFromAggregateRow(
    row(3, "ready", {
      ...filled(2),
      pacing: 9,
    })
  );
  assert.equal(summary.status, "partial");
  assert.equal(summary.categories?.pacing, null);
  assert.equal(matchScoreAverages(summary), null);
});

test("a missing aggregate function is unavailable, not an empty shelf", () => {
  const missing = communityFromRpcResult({
    error: { message: "function rating_public_aggregates does not exist" },
    data: null,
  });
  assert.equal(missing.status, "unavailable");
  assert.equal(matchScoreAverages(missing), null);

  const malformed = communityFromRpcResult({
    error: null,
    data: [{ result_status: "ready", contributor_count: 3 }],
  });
  assert.equal(malformed.status, "suppressed");
});

test("a failed or invalid book lookup is not a confirmed empty result", () => {
  const timedOut = resolutionFromBookLookup({
    externalId: "known-slug",
    bookId: null,
    error: "statement timeout",
  });
  const blank = resolutionFromBookLookup({
    externalId: "   ",
    bookId: null,
    error: null,
  });
  const denied = resolutionFromBookLookup({
    externalId: "known-slug",
    bookId: "book-1",
    error: "permission denied",
  });
  assert.equal("status" in timedOut && timedOut.status, "unavailable");
  assert.equal("status" in blank && blank.status, "unavailable");
  assert.equal("status" in denied && denied.status, "unavailable");
  const found = resolutionFromBookLookup({
    externalId: "known-slug",
    bookId: null,
    error: null,
  });
  assert.equal("status" in found && found.status, "empty");
});

test("the save path does not substitute the current reader for the community", () => {
  const source = readFileSync(new URL("./ratings.ts", import.meta.url), "utf8");
  const community = source.slice(
    source.indexOf("export const getCommunityRatings"),
    source.indexOf("export async function getUserRatingForBook")
  );
  assert.equal(source.includes("allRatings.error ? [userRating]"), false);
  assert.equal(source.includes("readPublicAggregate"), true);
  assert.equal(source.includes("resolutionFromBookLookup"), true);
  assert.equal(community.includes("isBooksRestDisabled"), false);
  assert.equal(source.includes('revalidatePath(`/books/${bookExternalId}`'), true);
});
