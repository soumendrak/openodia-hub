import type { Event } from "../data/events/types";

const TRACKING_QUERY_PARAMS = new Set(["dclid", "fbclid", "gclid", "mc_cid", "mc_eid", "msclkid"]);
const COHOST_SUFFIX = /(?<!^\/events\/details)(?:\/+cohost-[^/]+)+\/*$/i;
const DESTINATION_CACHE_TTL_MS = 60 * 60 * 1000;
const destinationCache = new Map<string, { destination: string; expiresAt: number }>();

export function isGdgEventUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.hostname.toLowerCase() === "gdg.community.dev" &&
      url.pathname.startsWith("/events/details/")
    );
  } catch {
    return false;
  }
}

/**
 * Returns the destination-address key used everywhere events are deduplicated.
 *
 * GDG exposes the same Bevy event through chapter-specific `/cohost-*` URLs.
 * Fragments, tracking parameters, parameter order, and a trailing slash also do
 * not identify a different destination event.
 */
export function eventUrlKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();

  try {
    const url = new URL(trimmed);
    url.hash = "";

    if (url.hostname.toLowerCase() === "gdg.community.dev") {
      url.pathname = url.pathname.replace(COHOST_SUFFIX, "");
    }

    if (url.pathname !== "/") {
      url.pathname = url.pathname.replace(/\/+$/, "");
    }

    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith("utm_") || TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();

    return url.toString();
  } catch {
    const text = trimmed.replace(/#.*$/, "").replace(/\/+$/, "");
    return text === trimmed ? text : eventUrlKey(text);
  }
}

/** Keeps the first occurrence of each destination event URL. */
export function dedupeEventsByUrl<T extends Pick<Event, "url">>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = eventUrlKey(item.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Follow a renamed GDG event slug to the destination address used for dedup. */
export async function resolveEventDestinationUrl(
  rawUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!isGdgEventUrl(rawUrl)) return rawUrl;

  try {
    const signal = AbortSignal.timeout(5000);
    let destination = rawUrl;
    const visited = new Set<string>();
    for (let hop = 0; hop < 5; hop++) {
      if (visited.has(destination)) return rawUrl;
      visited.add(destination);
      const response = await fetcher(destination, {
        method: "HEAD",
        redirect: "manual",
        headers: { "User-Agent": "OpenOdiaBot/1.0 (+https://openodia.org)" },
        signal,
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) return rawUrl;
        const next = new URL(location, destination);
        if (!isGdgEventUrl(next.href)) return rawUrl;
        destination = next.href;
        continue;
      }
      if (!response.ok) return rawUrl;
      return destination;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

async function cachedDestinationUrl(rawUrl: string): Promise<string> {
  const now = Date.now();
  const cached = destinationCache.get(rawUrl);
  if (cached && cached.expiresAt > now) return cached.destination;

  const destination = await resolveEventDestinationUrl(rawUrl);
  destinationCache.set(rawUrl, { destination, expiresAt: now + DESTINATION_CACHE_TTL_MS });
  return destination;
}

export const RESOLVE_CONCURRENCY = 4;

type DatedEventUrl = Pick<Event, "url"> & Partial<Pick<Event, "startDate" | "date">>;

/**
 * Resolves redirects only when multiple records share a date, then keeps the
 * first record for each final destination. This cleans up stale D1 rows after
 * a GDG title/slug edit without putting a network request on every event.
 */
export async function dedupeEventsByResolvedUrl<T extends DatedEventUrl>(
  items: T[],
  resolveDestination: (url: string) => Promise<string> = cachedDestinationUrl,
  // Records merged later (e.g. the curated archive). A dated reference whose URL
  // is absent from `items` may be the redirect target of a lone legacy row.
  references: DatedEventUrl[] = [],
  mergeMetadata?: (previous: T, next: T) => T,
  resolveAll = false,
): Promise<T[]> {
  const dateCounts = new Map<string, number>();
  for (const item of items) {
    const date = item.startDate || item.date || "";
    dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
  }
  const itemKeys = new Set(items.map((item) => eventUrlKey(item.url)));
  for (const reference of references) {
    const date = reference.startDate || reference.date;
    if (date && !itemKeys.has(eventUrlKey(reference.url))) {
      dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
    }
  }

  // Bounded worker pool: at most RESOLVE_CONCURRENCY redirect lookups in flight.
  const destinations = items.map((item) => item.url);
  const pending = items
    .map((item, index) => ({ item, index }))
    // Counted from this same `items` list above, so every date has an entry.
    .filter(({ item }) => resolveAll || dateCounts.get(item.startDate || item.date || "")! > 1);
  const worker = async () => {
    for (let next = pending.shift(); next; next = pending.shift()) {
      destinations[next.index] = await resolveDestination(next.item.url);
    }
  };
  await Promise.all(Array.from({ length: RESOLVE_CONCURRENCY }, worker));

  const winners = new Map<string, { item: T; isDirectDestination: boolean }>();
  items.forEach((item, index) => {
    const destination = destinations[index];
    const key = eventUrlKey(destination);
    const isDirectDestination = eventUrlKey(item.url) === key;
    const existing = winners.get(key);

    if (existing && mergeMetadata) {
      const resolved = { ...item, url: destination };
      const directWins = isDirectDestination && !existing.isDirectDestination;
      winners.set(key, {
        item: directWins
          ? mergeMetadata(existing.item, resolved)
          : mergeMetadata(resolved, existing.item),
        isDirectDestination: existing.isDirectDestination || isDirectDestination,
      });
      return;
    }

    // Prefer the record already stored at the final URL. It carries the latest
    // title/metadata; a redirecting legacy row may still have an obsolete name.
    if (!existing || (isDirectDestination && !existing.isDirectDestination)) {
      winners.set(key, {
        item: { ...item, url: destination },
        isDirectDestination,
      });
    }
  });

  // A redirected row standing in for a reference record carries obsolete
  // metadata; the reference (e.g. curated archive) owns the destination's facts.
  const referenceByKey = new Map(references.map((ref) => [eventUrlKey(ref.url), ref]));
  return [...winners.values()].map(({ item, isDirectDestination }) => {
    const reference = isDirectDestination ? undefined : referenceByKey.get(eventUrlKey(item.url));
    return reference ? ({ ...item, ...reference, url: item.url } as T) : item;
  });
}

/**
 * Merges a live event collection into an archived collection by destination.
 * Archived duplicates retain the existing last-entry behavior; a matching live
 * event is combined with the archive through the caller's metadata policy.
 */
export function mergeEventCollectionsByUrl<T extends Pick<Event, "url">>(
  archived: T[],
  live: T[],
  merge: (archivedEvent: T, liveEvent: T) => T,
): T[] {
  const byDestination = new Map<string, T>();
  for (const event of archived) byDestination.set(eventUrlKey(event.url), event);
  for (const event of live) {
    const key = eventUrlKey(event.url);
    const existing = byDestination.get(key);
    byDestination.set(key, existing ? merge(existing, event) : event);
  }
  return [...byDestination.values()];
}
