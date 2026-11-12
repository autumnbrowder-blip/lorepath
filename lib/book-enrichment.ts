import {
  getLanguageEditionBucket,
  pickPreferredLanguageCode,
} from "@/lib/book-language";
import {
  cleanAuthors,
  cleanDescription,
  cleanTitle,
  getBookTitleDedupeKey,
  isMerchandiseOrCompanion,
  isWeakDescription,
  parsePublishedYear,
  pickEarliestYear,
  pickPublishedYear,
} from "@/lib/book-utils";
import { preferCoverUrl } from "@/lib/cover-resolve";
import { getGoogleBookByIsbn, isGoogleBooksBusy } from "@/lib/google-books";
import { parseUtf8Json } from "@/lib/utf8-json";
import {
  applyKnownWorkFields,
  findKnownWorkEditions,
  getPopularReprintIsbns,
} from "@/lib/known-editions";
import { toDisplayText } from "@/lib/book-normalize";
import { fetchIsbndbByIsbn, hasIsbndbApiKey } from "@/lib/isbndb";
import { fetchOpenLibrary, isOpenLibraryEnabled } from "@/lib/open-library";
import type { BookDetail } from "@/types/book";

/** `jscmd=data` returns objects where other OL endpoints return plain strings. */
type OpenLibraryTextValue = string | { name?: string } | null | undefined;

type OpenLibraryIsbnEntry = {
  title?: string;
  authors?: OpenLibraryTextValue[];
  publishers?: OpenLibraryTextValue[];
  publish_date?: string;
  number_of_pages?: number;
  subjects?: OpenLibraryTextValue[];
  excerpt?: string;
  cover?: { medium?: string; large?: string };
};

type OpenLibrarySearchDoc = {
  title?: string;
  author_name?: string[];
  subject?: string[];
  first_sentence?: string[];
  first_publish_year?: number;
  publisher?: string[];
  isbn?: string[];
  cover_i?: number;
  number_of_pages_median?: number;
  language?: string[];
};

type OpenLibraryEdition = {
  title?: string;
  publishers?: string[];
  isbn_13?: string[];
  isbn_10?: string[];
  number_of_pages?: number;
  languages?: { key: string }[];
  covers?: number[];
  publish_date?: string;
};

export function isSparseBookDetail(book: BookDetail): boolean {
  const missingDescription = !book.description;
  const missingGenres = book.genres.length === 0;
  const missingPublisher = !book.publisher;
  const missingIsbn = !book.isbn;
  const missingYear = !book.publishedYear;

  return (
    missingDescription ||
    (missingGenres && missingPublisher && missingIsbn) ||
    (missingPublisher && missingIsbn && missingYear)
  );
}

function preferDescription(
  base: string | null | undefined,
  supplement: string | null | undefined
): string | null {
  const a = base?.trim() ?? "";
  const b = supplement?.trim() ?? "";
  if (!a) return b || null;
  if (!b) return a;
  const aWeak = isWeakDescription(a);
  const bWeak = isWeakDescription(b);
  if (aWeak && !bWeak) return b;
  if (!aWeak && bWeak) return a;
  return b.length > a.length ? b : a;
}

export function mergeBookDetails(
  base: BookDetail,
  supplement: Partial<BookDetail>
): BookDetail {
  const supplementIsTranslation =
    getLanguageEditionBucket({
      language: supplement.language,
      title: supplement.title ?? base.title,
    }) === "non-eng";
  const baseIsTranslation = getLanguageEditionBucket(base) === "non-eng";
  const publishedYear = pickPublishedYear(
    base.publishedYear,
    supplementIsTranslation && !baseIsTranslation
      ? null
      : supplement.publishedYear,
    base.latestEditionYear,
    supplementIsTranslation && !baseIsTranslation
      ? null
      : supplement.latestEditionYear
  );
  const firstPublishYear = pickEarliestYear(
    base.firstPublishYear,
    supplement.firstPublishYear,
    // Only a record that has no first-publish year may fall back to its own
    // publishedYear. A reprint supplement must not replace the work year.
    base.firstPublishYear == null ? base.publishedYear : null
  );
  const latestEditionYear = pickPublishedYear(
    base.latestEditionYear,
    supplement.latestEditionYear,
    publishedYear != null &&
      firstPublishYear != null &&
      publishedYear > firstPublishYear
      ? publishedYear
      : null
  );

  return {
    ...base,
    title: base.title || supplement.title || "Untitled",
    authors:
      base.authors[0] !== "Unknown author"
        ? base.authors
        : supplement.authors ?? base.authors,
    description: preferDescription(base.description, supplement.description),
    genres:
      base.genres.length > 0
        ? base.genres
        : supplement.genres ?? base.genres,
    coverUrl: preferCoverUrl(base.coverUrl, supplement.coverUrl),
    publishedYear,
    firstPublishYear,
    latestEditionYear,
    publisher: base.publisher ?? supplement.publisher ?? null,
    pageCount: base.pageCount ?? supplement.pageCount ?? null,
    language:
      base.language ??
      (getLanguageEditionBucket({
        language: supplement.language,
        title: supplement.title ?? base.title,
      }) === "non-eng"
        ? null
        : supplement.language ?? null),
    isbn: base.isbn ?? supplement.isbn ?? null,
  };
}

function coverFromId(coverId?: number): string | null {
  if (!isOpenLibraryEnabled() || !coverId) return null;
  return `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`;
}

function parseIsbnEntry(
  entry: OpenLibraryIsbnEntry,
  isbn: string
): Partial<BookDetail> {
  return {
    title: cleanTitle(entry.title),
    authors: cleanAuthors(
      (entry.authors ?? [])
        .map((author) => toDisplayText(author))
        .filter((name): name is string => Boolean(name))
    ),
    description: entry.excerpt ? cleanDescription(entry.excerpt) : null,
    genres: [],
    publisher: toDisplayText(entry.publishers),
    publishedYear: parsePublishedYear(entry.publish_date),
    pageCount: entry.number_of_pages ?? null,
    isbn,
    coverUrl: entry.cover?.medium ?? entry.cover?.large ?? null,
  };
}

export async function fetchOpenLibraryByIsbn(
  isbn: string
): Promise<Partial<BookDetail> | null> {
  if (!isOpenLibraryEnabled()) return null;
  const digits = isbn.replace(/\D/g, "");
  if (!digits) return null;

  const response = await fetchOpenLibrary(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${digits}&format=json&jscmd=data`,
    { revalidate: 3600 }
  );

  if (!response.ok) return null;

  const data: Record<string, OpenLibraryIsbnEntry> = await parseUtf8Json(response);
  const entry = data[`ISBN:${digits}`];
  if (!entry) return null;

  return parseIsbnEntry(entry, digits);
}

export async function fetchOpenLibraryByTitleAuthor(
  title: string,
  authors: string[]
): Promise<Partial<BookDetail> | null> {
  if (!isOpenLibraryEnabled()) return null;
  if (!title || authors.length === 0) return null;

  const params = new URLSearchParams({
    title,
    author: authors[0],
    limit: "1",
    fields:
      "title,author_name,subject,first_sentence,first_publish_year,publisher,isbn,cover_i,number_of_pages_median,language",
  });

  const response = await fetchOpenLibrary(
    `https://openlibrary.org/search.json?${params.toString()}`,
    { revalidate: 3600 }
  );

  if (!response.ok) return null;

  const data: { docs?: OpenLibrarySearchDoc[] } = await parseUtf8Json(response);
  const doc = data.docs?.[0];
  if (!doc) return null;

  const isbn = doc.isbn?.find((value) => value.length >= 10) ?? null;
  const firstYear = parsePublishedYear(doc.first_publish_year);

  return {
    title: cleanTitle(doc.title),
    authors: cleanAuthors(doc.author_name ?? authors),
    description: doc.first_sentence?.[0]
      ? cleanDescription(doc.first_sentence[0])
      : null,
    genres: [],
    publisher: toDisplayText(doc.publisher),
    publishedYear: firstYear,
    firstPublishYear: firstYear,
    pageCount: doc.number_of_pages_median ?? null,
    language: pickPreferredLanguageCode(doc.language),
    isbn,
    coverUrl: coverFromId(doc.cover_i),
  };
}

/**
 * Scan work editions and prefer the newest publish_date (plus any publisher/ISBN).
 */
export async function fetchOpenLibraryEditionForWork(
  workId: string
): Promise<Partial<BookDetail> | null> {
  if (!isOpenLibraryEnabled()) return null;
  const response = await fetchOpenLibrary(
    `https://openlibrary.org/works/${workId}/editions.json?limit=40`,
    { revalidate: 3600 }
  );

  if (!response.ok) return null;

  const data: { entries?: OpenLibraryEdition[] } = await parseUtf8Json(response);
  const entries = data.entries ?? [];
  if (entries.length === 0) return null;

  let best: OpenLibraryEdition | null = null;
  let bestYear: number | null = null;
  let bestEnglish = false;

  for (const entry of entries) {
    const year = parsePublishedYear(entry.publish_date);
    const hasMeta =
      Boolean(entry.publishers?.[0]) ||
      Boolean(entry.isbn_13?.[0] || entry.isbn_10?.[0]) ||
      Boolean(entry.covers?.[0]);
    if (!hasMeta && year == null) continue;
    const taggedEnglish = (entry.languages ?? []).some((language) =>
      /\/languages\/eng$/i.test(language.key ?? "")
    );
    if (best != null && bestEnglish && !taggedEnglish) continue;
    if (!taggedEnglish && (entry.languages ?? []).length > 0) continue;
    const betterYear =
      year != null && (bestYear == null || year > bestYear);
    if (
      best == null ||
      (taggedEnglish && !bestEnglish) ||
      betterYear
    ) {
      best = entry;
      bestYear = year;
      bestEnglish = taggedEnglish;
    }
  }

  if (!best) return null;

  const isbn = best.isbn_13?.[0] ?? best.isbn_10?.[0] ?? null;

  return {
    publisher: toDisplayText(best.publishers),
    publishedYear: parsePublishedYear(best.publish_date),
    pageCount: best.number_of_pages ?? null,
    language: pickPreferredLanguageCode(
      (best.languages ?? []).map((language) => language.key)
    ),
    isbn,
    coverUrl: coverFromId(best.covers?.[0]),
  };
}

/**
 * Best cover for an Open Library work.
 *
 * A work's `covers[0]` is frozen at whatever was uploaded first, which for
 * recent titles is often the publisher's pre-release "cover to be revealed"
 * card. Later editions carry the finished artwork, so prefer the newest
 * English edition that has one.
 */
export type OpenLibraryWorkEditionSummary = {
  /** Newest same-title English edition cover, when one exists. */
  coverUrl: string | null;
  coverYear: number | null;
  /** Oldest / newest edition years across the whole work. */
  earliestYear: number | null;
  latestYear: number | null;
};

export async function fetchOpenLibraryWorkEditions(
  workId: string,
  options?: { minYear?: number | null; title?: string }
): Promise<OpenLibraryWorkEditionSummary | null> {
  if (!isOpenLibraryEnabled()) return null;
  const id = workId.replace(/^ol-/i, "").trim();
  if (!/^OL\d+W$/i.test(id)) return null;

  try {
    // The editions payload is large; give it a real budget and one retry.
    let response: Response | null = null;
    for (let attempt = 1; attempt <= 2 && !response?.ok; attempt++) {
      response = await fetchOpenLibrary(
        `https://openlibrary.org/works/${id}/editions.json?limit=50`,
        { revalidate: 86400, timeoutMs: attempt === 1 ? 5000 : 8000 }
      );
    }
    if (!response?.ok) return null;

    const data: { entries?: OpenLibraryEdition[] } = await parseUtf8Json(response);
    const entries = data.entries ?? [];
    const workTitleKey = options?.title
      ? getBookTitleDedupeKey({ title: options.title })
      : null;

    let bestCover: number | null = null;
    let bestYear: number | null = null;
    let earliestYear: number | null = null;
    let latestYear: number | null = null;
    let latestEnglishYear: number | null = null;

    for (const entry of entries) {
      // First published may come from any language. Latest edition year
      // prefers English so a 2024 translation cannot outrank the English tome.
      const entryYear = parsePublishedYear(entry.publish_date);
      const taggedEnglish = (entry.languages ?? []).some((language) =>
        /\/languages\/eng$/i.test(language.key)
      );
      if (entryYear != null) {
        if (earliestYear == null || entryYear < earliestYear) {
          earliestYear = entryYear;
        }
        if (latestYear == null || entryYear > latestYear) {
          latestYear = entryYear;
        }
        if (
          taggedEnglish &&
          (latestEnglishYear == null || entryYear > latestEnglishYear)
        ) {
          latestEnglishYear = entryYear;
        }
      }

      const coverId = entry.covers?.find((value) => value > 0);
      if (!coverId) continue;

      const editionTitle = entry.title?.trim() ?? "";

      // Only same-title English editions qualify. Translations and omnibus
      // volumes are tagged loosely on Open Library, and their art would be
      // worse than the work cover we already have.
      if (!taggedEnglish) continue;

      if (
        workTitleKey == null ||
        editionTitle === "" ||
        getBookTitleDedupeKey({ title: editionTitle }) !== workTitleKey
      ) {
        continue;
      }

      if (
        isMerchandiseOrCompanion({
          title: editionTitle,
        } as Parameters<typeof isMerchandiseOrCompanion>[0])
      ) {
        continue;
      }

      if (
        bestCover == null ||
        (entryYear != null && (bestYear == null || entryYear > bestYear))
      ) {
        bestCover = coverId;
        bestYear = entryYear;
      }
    }

    // Never trade current artwork for an older edition's.
    const minYear = options?.minYear ?? null;
    const coverTooOld =
      minYear != null && bestYear != null && bestYear < minYear;
    const coverUrl =
      bestCover != null && !coverTooOld ? coverFromId(bestCover) : null;

    return {
      coverUrl,
      coverYear: coverUrl ? bestYear : null,
      earliestYear,
      latestYear: latestEnglishYear ?? latestYear,
    };
  } catch (error) {
    console.error("[open-library] work editions lookup failed:", {
      workId,
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

async function softGoogleIsbn(isbn: string): Promise<Partial<BookDetail> | null> {
  if (isGoogleBooksBusy()) return null;
  try {
    const detail = await getGoogleBookByIsbn(isbn);
    if (!detail) return null;
    return {
      title: detail.title,
      authors: detail.authors,
      description: detail.description,
      coverUrl: detail.coverUrl,
      publishedYear: detail.publishedYear,
      latestEditionYear: detail.publishedYear,
      publisher: detail.publisher,
      pageCount: detail.pageCount,
      language: detail.language,
      isbn: detail.isbn ?? isbn,
      genres: detail.genres,
    };
  } catch {
    return null;
  }
}

async function softIsbndbIsbn(isbn: string): Promise<Partial<BookDetail> | null> {
  if (!hasIsbndbApiKey()) return null;
  try {
    const detail = await fetchIsbndbByIsbn(isbn);
    if (!detail) return null;
    return {
      title: detail.title,
      authors: detail.authors,
      description: detail.description,
      coverUrl: detail.coverUrl,
      publishedYear: detail.publishedYear,
      latestEditionYear: detail.publishedYear,
      publisher: detail.publisher,
      pageCount: detail.pageCount,
      language: detail.language,
      isbn: detail.isbn ?? isbn,
      genres: detail.genres,
    };
  } catch {
    return null;
  }
}

function applyKnownCatalogYears(
  book: BookDetail,
  _known: NonNullable<ReturnType<typeof findKnownWorkEditions>>
): BookDetail {
  return applyKnownWorkFields(book);
}

/**
 * Sync catalog-only year fixup (no network). Safe to run after other enrichers
 * so older ISBN years cannot wipe First published / Latest edition.
 */
export function applyKnownEditionYears(book: BookDetail): BookDetail {
  return applyKnownWorkFields(book);
}

/**
 * For known works (e.g. Between Two Fires), pull newer edition years/covers
 * from catalog ISBNs while keeping the same work id and original year.
 *
 * Catalog years are always applied so First published + Latest edition still
 * render when Google/OL/ISBNdb ISBN lookups are rate-limited or incomplete.
 */
export async function enrichKnownEditionMetadata(
  book: BookDetail
): Promise<BookDetail> {
  const known = findKnownWorkEditions(book.title, book.authors, {
    id: book.id,
    isbn: book.isbn,
  });
  if (!known) return book;

  // Apply catalog years first so detail never depends on live ISBN APIs.
  let enriched = applyKnownCatalogYears(book, known);

  if (enriched.coverUrl?.trim() && known.latestEditionId) {
    return { ...enriched, id: book.id };
  }

  const reprintIsbns = getPopularReprintIsbns(known);
  const lookups: Array<Partial<BookDetail> | null> = [];
  let triedGoogle = false;
  for (const isbn of reprintIsbns) {
    let hit: Partial<BookDetail> | null = null;
    if (!triedGoogle && !isGoogleBooksBusy()) {
      hit = await softGoogleIsbn(isbn);
      triedGoogle = true;
    }
    if (hit?.publishedYear || hit?.description || hit?.coverUrl) {
      lookups.push(hit);
      continue;
    }
    const fromIsbndb = await softIsbndbIsbn(isbn);
    lookups.push(
      fromIsbndb ??
        (isOpenLibraryEnabled() ? await fetchOpenLibraryByIsbn(isbn) : null)
    );
  }

  for (const hit of lookups) {
    if (!hit) continue;
    enriched = mergeBookDetails(enriched, hit);
    if (hit.coverUrl?.trim()) {
      const hitYear = pickPublishedYear(hit.publishedYear, hit.latestEditionYear);
      const currentLatest = pickPublishedYear(
        enriched.latestEditionYear,
        enriched.publishedYear
      );
      if (
        !enriched.coverUrl?.trim() ||
        (hitYear != null &&
          currentLatest != null &&
          hitYear >= currentLatest)
      ) {
        enriched = { ...enriched, coverUrl: hit.coverUrl.trim() };
      }
    }
  }

  // Prefer a popular reprint ISBN on the work page when we only had an older one.
  const preferredIsbn =
    lookups.find((hit) => hit?.isbn && reprintIsbns.includes(hit.isbn.replace(/\D/g, "")))
      ?.isbn ?? enriched.isbn;

  return applyKnownCatalogYears(
    { ...enriched, isbn: preferredIsbn ?? enriched.isbn, id: book.id },
    known
  );
}

export async function enrichBookDetail(book: BookDetail): Promise<BookDetail> {
  let enriched = { ...book };

  // Known-edition year/cover pass runs even when the record looks "complete",
  // so reprints can surface a newer latest-edition year on detail pages.
  enriched = await enrichKnownEditionMetadata(enriched);

  if (!isSparseBookDetail(enriched)) {
    return { ...enriched, id: book.id };
  }

  // Known catalog already stamped first + latest years. Do not pull a later
  // OL edition year (Dune 1989 reprint) as first published, and do not wait
  // on ISBN APIs that may hang.
  const known = findKnownWorkEditions(enriched.title, enriched.authors, {
    id: enriched.id,
    isbn: enriched.isbn,
  });
  if (
    known &&
    enriched.coverUrl?.trim() &&
    pickEarliestYear(enriched.firstPublishYear, known.firstPublishYear) ===
      known.firstPublishYear
  ) {
    return applyKnownWorkFields({ ...enriched, id: book.id });
  }

  if (isOpenLibraryEnabled() && enriched.isbn) {
    const byIsbn = await fetchOpenLibraryByIsbn(enriched.isbn);
    if (byIsbn) enriched = mergeBookDetails(enriched, byIsbn);
  }

  if (
    isOpenLibraryEnabled() &&
    book.source === "openlibrary" &&
    isSparseBookDetail(enriched)
  ) {
    const workId = book.id.replace(/^ol-/, "");
    const edition = await fetchOpenLibraryEditionForWork(workId);
    if (edition) enriched = mergeBookDetails(enriched, edition);
  }

  if (isOpenLibraryEnabled() && isSparseBookDetail(enriched)) {
    const byTitleAuthor = await fetchOpenLibraryByTitleAuthor(
      book.title,
      book.authors
    );
    if (byTitleAuthor) enriched = mergeBookDetails(enriched, byTitleAuthor);
  }

  if (isOpenLibraryEnabled() && enriched.isbn && isSparseBookDetail(enriched)) {
    const byIsbn = await fetchOpenLibraryByIsbn(enriched.isbn);
    if (byIsbn) enriched = mergeBookDetails(enriched, byIsbn);
  }

  // Re-assert known original + latest years after other merges.
  enriched = await enrichKnownEditionMetadata(enriched);

  // Hardcover is off unless HARDCOVER_ENABLED=true. Open Library stays off
  // unless OPEN_LIBRARY_ENABLED=true. This enricher must not wait on either.
  return { ...enriched, id: book.id };
}
