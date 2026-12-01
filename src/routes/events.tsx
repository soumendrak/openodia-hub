import { useState, useEffect, useRef } from "react";
import { createServerFn } from "@tanstack/react-start";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ExternalLink, Calendar, MapPin, Search, X, Rss, ChevronDown, Loader2 } from "lucide-react";
import { Reveal } from "../components/Reveal";
import { useSearchShortcut } from "../hooks/useSearchShortcut";
import { mergeReviewedCollections } from "../lib/event-lifecycle";
import { EVENT_OVERRIDES } from "../data/event-overrides";
import { EventUpdates } from "../components/EventUpdates";

import { eventUrlKey } from "../lib/event-url";
import { events } from "../data/events";
import type { Event } from "../data/events";
import { pageHead } from "../lib/seo";
import { JsonLd, breadcrumbSchema, eventListSchema } from "../lib/jsonld";
import { normalizeSearch } from "../lib/search";
import { parseEventArchiveSearch } from "../lib/event-archive";
import { issueFormUrl } from "../lib/issue-forms";
import {
  getOrganizerById,
  organizerHomepage,
  resolveOrganizer,
  resolveOrganizerId,
  ORGANIZERS,
} from "../data/organizers";

const getInitialEvents = createServerFn({ method: "GET" }).handler(async () => {
  const { loadReviewedEventCollection } = await import("../lib/sources/events");
  const { events, source } = await loadReviewedEventCollection(false);
  return { events, complete: source === "d1" };
});

export const Route = createFileRoute("/events")({
  loader: () => getInitialEvents(),
  validateSearch: parseEventArchiveSearch,
  head: () =>
    pageHead({
      path: "events",
      title: "Events · Odia AI Community",
      description:
        "Past and upcoming events from the Odia AI ecosystem — conferences, workshops, and summits.",
      ogDescription: "Odia AI community events — conferences, workshops, and summits.",
      links: [
        {
          rel: "alternate",
          type: "application/rss+xml",
          title: "OpenOdia events",
          href: "https://openodia.com/events-feed",
        },
      ],
    }),
  component: EventsPage,
});

const TYPE_COLORS: Record<Event["type"], string> = {
  Conference: "border-blue-500/40 text-blue-400 light:text-blue-900",
  Summit: "border-neon/40 text-neon",
  Workshop: "border-purple-500/40 text-purple-400 light:text-purple-900",
  Research: "border-amber-500/40 text-amber-400 light:text-amber-900",
  Hackathon: "border-rose-500/40 text-rose-400 light:text-rose-900",
  Talk: "border-sky-500/40 text-sky-400 light:text-sky-900",
};

const ATTENDANCE_LABELS: Record<NonNullable<Event["attendance"]>["policy"], string> = {
  public: "Open to all",
  eligibility: "Eligibility criteria",
  approval: "Approval required",
  restricted: "Restricted",
  unknown: "Attendance unknown",
};

function EventCard({ event }: { event: Event }) {
  const isUpcoming = event.status === "upcoming";
  const isLive = event.status === "live";
  const organizer = event.organizerId
    ? getOrganizerById(event.organizerId)
    : resolveOrganizer(event.community);
  return (
    <article
      // min-w-0: grid items default to min-width:auto, so a long unbroken venue
      // or title sets the card's minimum width and pushes the row past 375px.
      className={`anim-in hover-lift group flex min-w-0 [overflow-wrap:anywhere] flex-col gap-3 rounded-2xl border bg-surface p-5 transition ${
        isLive
          ? "border-green-500/60 hover:border-green-400"
          : isUpcoming
            ? "border-neon/50 hover:border-neon"
            : "border-border hover:border-neon/40"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {isLive && (
            <span className="flex items-center gap-1.5 rounded-full border border-green-500/50 bg-green-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-green-400 light:text-green-900">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green-500" />
              </span>
              Live
            </span>
          )}
          {isUpcoming && (
            <span className="rounded-full border border-neon/50 bg-neon/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-neon">
              Upcoming
            </span>
          )}
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${TYPE_COLORS[event.type]}`}
          >
            {event.type}
          </span>
          {event.attendance && (
            <span
              title={event.attendance.note}
              className="rounded-full border border-border px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
            >
              {ATTENDANCE_LABELS[event.attendance.policy]}
            </span>
          )}
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Calendar size={11} />
            {event.lifecycle?.state === "postponed"
              ? `Original date: ${event.lifecycle.previousDate ?? (event.lifecycle.replacementDate ? "unknown" : event.date)}`
              : event.date}
          </span>
          {event.location && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin size={11} />
              {event.location}
            </span>
          )}
        </div>
        <ExternalLink
          size={13}
          className="mt-0.5 shrink-0 text-muted-foreground transition group-hover:text-neon"
        />
      </div>

      <h3 className="font-display text-base font-semibold leading-snug">
        <a
          href={event.url}
          target="_blank"
          rel="noreferrer"
          className="hover:text-neon hover:underline"
        >
          {event.title}
        </a>
      </h3>
      <EventUpdates event={event} />

      {event.theme && <p className="text-xs italic text-neon">&ldquo;{event.theme}&rdquo;</p>}

      <p className="text-sm leading-relaxed text-muted-foreground">{event.description}</p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 text-sm">
        <a
          href={event.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-neon hover:underline"
        >
          Event details <ExternalLink size={13} />
        </a>
        {organizer ? (
          <Link
            to="/communities"
            hash={organizer.id}
            className="text-muted-foreground hover:text-neon hover:underline"
          >
            {organizer.canonicalName}
          </Link>
        ) : (
          <span className="text-muted-foreground">{event.community}</span>
        )}
      </div>
    </article>
  );
}

const ALL_TYPES = ["Conference", "Summit", "Workshop", "Hackathon", "Talk", "Research"] as const;

const getISTDateString = (): string => {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
};

const getEventMonthName = (e: Event): string => {
  if (e.startDate) {
    const parts = e.startDate.split("-");
    if (parts.length >= 2) {
      const monthNum = parseInt(parts[1], 10);
      const months = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ];
      if (monthNum >= 1 && monthNum <= 12) {
        return months[monthNum - 1];
      }
    }
  }

  const lowerDate = e.date.toLowerCase();
  const months = [
    { name: "January", key: "jan" },
    { name: "February", key: "feb" },
    { name: "March", key: "mar" },
    { name: "April", key: "apr" },
    { name: "May", key: "may" },
    { name: "June", key: "jun" },
    { name: "July", key: "jul" },
    { name: "August", key: "aug" },
    { name: "September", key: "sep" },
    { name: "October", key: "oct" },
    { name: "November", key: "nov" },
    { name: "December", key: "dec" },
  ];
  const found = months.find((m) => lowerDate.includes(m.key));
  if (found) return found.name;

  return "Other";
};

function EventsPage() {
  const loaderData = Route.useLoaderData();
  const initialEvents = loaderData?.events ?? events;
  const routeSearch = parseEventArchiveSearch(Route.useSearch());
  const [draftQuery, setDraftQuery] = useState(routeSearch.q ?? "");
  useEffect(() => setDraftQuery(routeSearch.q ?? ""), [routeSearch.q]);
  const query = draftQuery;
  const navigate = Route.useNavigate();
  const setFilters = (next: ReturnType<typeof parseEventArchiveSearch>) => {
    void navigate({ search: next, replace: true });
  };
  const setQuery = (next: string) => {
    const bounded = next.slice(0, 80);
    setDraftQuery(bounded);
    void navigate({ search: { ...routeSearch, q: bounded || undefined }, replace: true });
  };
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useSearchShortcut(searchInputRef);
  const activeType = routeSearch.type ?? null;
  const requestedCommunity = routeSearch.community;
  const activeCommunity =
    requestedCommunity && getOrganizerById(requestedCommunity) ? requestedCommunity! : null;
  const unknownCommunity = requestedCommunity && !activeCommunity ? requestedCommunity : null;
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const needle = normalizeSearch(query);
  const isFiltering = !!needle || !!activeType || !!requestedCommunity || !!routeSearch.year;
  const needsCompleteCorpus = (isFiltering || !!routeSearch.sort) && !unknownCommunity;

  const isProgrammaticScroll = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const PAST_PAGE_SIZE = 20;

  // useInfiniteQuery accumulates pages so filters can search across every
  // event the user has loaded, and Load More just appends — no more "click
  // page 2 and page 1 events vanish from the filter."
  const {
    data: liveData,
    isError: liveSourceError,
    fetchNextPage,
    hasNextPage: apiHasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: ["liveEvents"],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const r = await fetch(`/api/events?page=${pageParam}&limit=${PAST_PAGE_SIZE}`);
      if (!r.ok) throw new Error("Failed to fetch live events");
      return r.json() as Promise<{
        events: Event[];
        nextCursor?: string;
        total: number;
        partial?: boolean;
        years?: string[];
      }>;
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.nextCursor ? allPages.length + 1 : undefined,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  // Pagination keeps the idle timeline light, but a search must not silently
  // exclude a live event merely because its page has not been visited yet.
  const {
    data: completeSearchEvents,
    isPending: isCompletePending,
    isError: isCompleteError,
  } = useQuery({
    queryKey: ["allLiveEventsForFilter"],
    queryFn: async () => {
      const response = await fetch("/api/events");
      if (!response.ok) throw new Error("Failed to fetch complete event search corpus");
      return response.json() as Promise<{ events: Event[]; partial?: boolean }>;
    },
    enabled: needsCompleteCorpus,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const hasNextPage = apiHasNextPage && !loaderData?.complete;
  const loadedEvents = liveData?.pages.flatMap((p) => p.events) ?? [];
  // API pages include the bundled curated archive. A Load More page holding only
  // bundled events adds nothing visible, so continue to the next page for the user.
  const lastPage = liveData?.pages.at(-1);
  const duplicateOnlyPage =
    !!lastPage &&
    liveData!.pages.length > 1 &&
    lastPage.events.every((event) =>
      events.some((bundled) => eventUrlKey(bundled.url) === eventUrlKey(event.url)),
    );
  useEffect(() => {
    // A failed automatic request leaves the same duplicate page last; retrying
    // here would loop, so the user resumes with Load More instead.
    if (duplicateOnlyPage && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      void fetchNextPage();
    }
  }, [
    duplicateOnlyPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    lastPage,
  ]);
  // Disabled queries keep cached data: clearing filters must restore pagination.
  const completeCorpusEvents = needsCompleteCorpus ? completeSearchEvents?.events : undefined;
  const fetchedEvents = completeCorpusEvents ?? loadedEvents;
  const countsLoadedEventsOnly = needsCompleteCorpus && completeCorpusEvents === undefined;
  const partialEvents =
    liveSourceError ||
    (needsCompleteCorpus && isCompleteError) ||
    (needsCompleteCorpus && completeSearchEvents?.partial) ||
    liveData?.pages.some((page) => page.partial);
  const totalLiveEvents = liveData?.pages[0]?.total ?? 0;

  const today = getISTDateString();
  const mergedEventsList = mergeReviewedCollections(
    initialEvents,
    fetchedEvents,
    EVENT_OVERRIDES,
    today,
  )
    .map((e) => ({ ...e, organizerId: e.organizerId ?? resolveOrganizerId(e.community) }))
    .sort((a, b) => {
      const yearDiff = Number(b.year) - Number(a.year);
      if (yearDiff !== 0) return routeSearch.sort === "oldest" ? -yearDiff : yearDiff;
      if (a.startDate && b.startDate) {
        return routeSearch.sort === "oldest"
          ? a.startDate.localeCompare(b.startDate)
          : b.startDate.localeCompare(a.startDate);
      }
      if (a.startDate) return -1;
      if (b.startDate) return 1;
      return 0;
    });

  const upcomingEvents = mergedEventsList.filter(
    (e) => e.status === "upcoming" || e.status === "live",
  );
  const pastEvents = mergedEventsList.filter((e) => !e.status || e.status === ("past" as string));

  const applyFilter = (list: Event[]) =>
    list.filter((e) => {
      const matchesType = activeType ? e.type === activeType : true;
      const matchesCommunity = activeCommunity ? e.organizerId === activeCommunity : true;
      const matchesQuery = needle
        ? normalizeSearch(e.title).includes(needle) ||
          normalizeSearch(e.description).includes(needle) ||
          normalizeSearch(e.location ?? "").includes(needle) ||
          normalizeSearch(
            [
              e.community,
              resolveOrganizer(e.organizerId ?? e.community)?.canonicalName ?? "",
              ...(resolveOrganizer(e.organizerId ?? e.community)?.aliases ?? []),
            ].join(" "),
          ).includes(needle)
        : true;
      return (
        matchesType &&
        matchesCommunity &&
        matchesQuery &&
        (!routeSearch.year || e.year === routeSearch.year)
      );
    });

  const filtered = unknownCommunity ? [] : applyFilter(mergedEventsList);
  const isSearching = !!needle;

  // Past events are the ones the status pass left undefined; "past" is not a
  // value Event["status"] can hold.
  const changedEvent = (event: Event) =>
    event.lifecycle?.state === "cancelled" ||
    (event.lifecycle?.state === "postponed" && !event.lifecycle.replacementDate);
  const filteredChangedEvents = filtered.filter(changedEvent);
  const filteredPastEvents = filtered.filter((event) => !event.status && !changedEvent(event));
  const filteredUpcomingEvents = filtered.filter(
    (e) => e.status === "upcoming" || e.status === "live",
  );

  const dynamicYears = [...new Set(filteredPastEvents.map((e) => e.year))].sort((a, b) =>
    routeSearch.sort === "oldest" ? Number(a) - Number(b) : Number(b) - Number(a),
  );

  // Registry identities stay selectable even when their first live page has no events.
  const dynamicCommunities = [...ORGANIZERS].sort((a, b) =>
    a.canonicalName.localeCompare(b.canonicalName),
  );

  // For each year, gather the active months in the filtered past events
  const activeMonthsByYear = new Map<string, string[]>();
  dynamicYears.forEach((year) => {
    const yearEvents = filteredPastEvents.filter((e) => e.year === year);
    const months = [...new Set(yearEvents.map(getEventMonthName))];
    activeMonthsByYear.set(year, months);
  });

  const yearsStr = JSON.stringify(dynamicYears);
  const monthsStr = JSON.stringify(Array.from(activeMonthsByYear.entries()));

  useEffect(() => {
    if (isSearching) return;

    const parsedYears: string[] = JSON.parse(yearsStr);
    const parsedMonthsMap = new Map<string, string[]>(JSON.parse(monthsStr));

    const getTargets = () => {
      const list: HTMLElement[] = [];
      const upcomingEl = document.getElementById("upcoming-events");
      if (upcomingEl) list.push(upcomingEl);

      parsedYears.forEach((year) => {
        const yearEl = document.getElementById(`year-${year}`);
        if (yearEl) list.push(yearEl);

        // parsedMonthsMap was built from the same parsedYears, so every
        // year here has an entry.
        const months = parsedMonthsMap.get(year)!;
        months.forEach((month) => {
          const monthEl = document.getElementById(`month-${year}-${month.toLowerCase()}`);
          if (monthEl) list.push(monthEl);
        });
      });
      return list;
    };

    const handleScroll = () => {
      if (isProgrammaticScroll.current) return;

      const targets = getTargets();
      if (targets.length === 0) return;

      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const scrollHeight = document.documentElement.scrollHeight;
      const clientHeight = window.innerHeight;

      // Top of page edge case
      if (scrollTop < 80) {
        setActiveSection("upcoming-events");
        return;
      }

      // Bottom of page edge case
      if (scrollTop + clientHeight >= scrollHeight - 50) {
        setActiveSection(targets[targets.length - 1].id);
        return;
      }

      // Standard scroll spy: find the last element whose top is <= 160px
      let activeId = targets[0].id;
      for (let i = 0; i < targets.length; i++) {
        const rect = targets[i].getBoundingClientRect();
        if (rect.top <= 160) {
          activeId = targets[i].id;
        } else {
          break; // since targets are ordered down the page, we can stop
        }
      }
      setActiveSection(activeId);
    };

    // Run once initially to set correct state on load
    handleScroll();

    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, [isSearching, yearsStr, monthsStr]);

  let activeYear: string | null = null;
  let activeMonth: string | null = null;
  let isUpcomingActive = false;

  if (activeSection === "upcoming-events") {
    isUpcomingActive = true;
  } else if (activeSection?.startsWith("year-")) {
    activeYear = activeSection.replace("year-", "");
  } else if (activeSection?.startsWith("month-")) {
    const parts = activeSection.split("-");
    // Guard kept for safety even though this code is the only producer of
    // "month-<year>-<month>" ids, so `parts` always has 3+ entries here.
    /* v8 ignore start */
    if (parts.length >= 3) {
      /* v8 ignore stop */
      activeYear = parts[1];
      const mLower = parts[2];
      activeMonth = mLower.charAt(0).toUpperCase() + mLower.slice(1);
    }
  }

  const scrollToId = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      isProgrammaticScroll.current = true;
      setActiveSection(id);

      // Safe release of programmatic scroll lock with a longer safety timeout (1500ms)
      timeoutRef.current = setTimeout(() => {
        isProgrammaticScroll.current = false;
      }, 1500);

      const lenis = (
        window as unknown as {
          lenis?: {
            scrollTo: (
              target: HTMLElement,
              options?: { offset?: number; onComplete?: () => void },
            ) => void;
          };
        }
      ).lenis;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (lenis && !reducedMotion) {
        lenis.scrollTo(el, {
          offset: -112,
          onComplete: () => {
            // Delay the release of programmatic scroll lock to allow late scroll events to settle
            setTimeout(() => {
              isProgrammaticScroll.current = false;
            }, 150);
          },
        });
      } else {
        const rect = el.getBoundingClientRect();
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const targetY = rect.top + scrollTop - 112;
        window.scrollTo({
          top: targetY,
          behavior: reducedMotion ? "instant" : "smooth",
        });
      }
    }
  };

  // Structured data follows the same reviewed collection as the visible cards.
  const schemaEvents = mergedEventsList
    .filter((e) => !!e.startDate)
    .map((e) => {
      const organizer = e.organizerId ? getOrganizerById(e.organizerId) : undefined;
      return {
        name: e.title,
        url: e.url,
        description: e.description,
        startDate: e.lifecycle?.replacementDate ?? (e.startDate as string),
        lifecycle: e.lifecycle,
        registration: e.registration,
        previousStartDate:
          e.lifecycle?.state === "postponed"
            ? (e.lifecycle.previousDate ?? (e.lifecycle.replacementDate ? undefined : e.startDate))
            : undefined,
        endDate: e.endDate,
        location: e.location,
        joinUrl: e.joinUrl,
        organizer: organizer?.canonicalName ?? e.community,
        organizerUrl: organizer ? organizerHomepage(organizer.officialLinks) : undefined,
        free: e.free,
      };
    });

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24">
      <JsonLd
        data={breadcrumbSchema([
          { name: "OpenOdia", url: "https://openodia.com" },
          { name: "Events", url: "https://openodia.com/events" },
        ])}
      />
      {schemaEvents.length > 0 && <JsonLd data={eventListSchema(schemaEvents)} />}
      {partialEvents && (
        <p className="mb-6 rounded-xl border border-amber-500/40 bg-surface p-4 text-sm text-muted-foreground">
          Some event sources are incomplete or unavailable. Known events remain listed. A successful
          source check does not confirm registration or complete organizer coverage.
        </p>
      )}
      <div className="mb-6 flex flex-wrap gap-4">
        <label className="text-sm">
          Archive year
          <select
            aria-label="Archive year"
            className="ml-2 rounded border border-border bg-surface p-2"
            value={routeSearch.year ?? ""}
            onChange={(event) =>
              void navigate({ search: { ...routeSearch, year: event.target.value || undefined } })
            }
          >
            <option value="">All years</option>
            {[
              ...new Set([
                ...mergedEventsList.map((event) => event.year),
                ...(liveData?.pages[0]?.years ?? []),
                ...(routeSearch.year ? [routeSearch.year] : []),
              ]),
            ]
              .sort()
              .reverse()
              .map((year) => (
                <option key={year}>{year}</option>
              ))}
          </select>
        </label>
        <label className="text-sm">
          Sort
          <select
            aria-label="Event sort"
            className="ml-2 rounded border border-border bg-surface p-2"
            value={routeSearch.sort ?? "newest"}
            onChange={(event) =>
              void navigate({
                search: {
                  ...routeSearch,
                  sort: event.target.value === "oldest" ? "oldest" : undefined,
                },
              })
            }
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>
      <Reveal>
        <p className="text-sm uppercase tracking-widest text-neon">Community</p>
        <h1 className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 font-display text-5xl font-bold md:text-7xl">
          <span>
            Odia AI <span className="text-gradient">Events</span>
          </span>
          <a
            href="/events-feed"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center text-orange-500 hover:text-orange-400 transition-all duration-300 hover:scale-110 active:scale-95"
            title="Subscribe to RSS Feed of Events"
          >
            <Rss className="h-7 w-7 md:h-10 md:w-10" />
          </a>
        </h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Conferences, workshops, hackathons, and talks from the Odia AI ecosystem — past and
          upcoming. Sourced from{" "}
          <a
            href="https://www.odishaai.org/conferences/"
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            odishaai.org
          </a>
          {", "}
          <a
            href="https://www.odiagenai.org/"
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            odiagenai.org
          </a>
          {", "}
          <a
            href="https://www.tfugbbsr.in/event"
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            tfugbbsr.in
          </a>
          {", and "}
          <a
            href="https://gdg.community.dev/gdg-bhubaneswar/"
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            GDG Bhubaneswar
          </a>
          . Browse every source in the{" "}
          <Link to="/communities" className="text-neon hover:underline">
            communities directory
          </Link>
          .
        </p>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          Missing an event?{" "}
          <a
            href={issueFormUrl("event")}
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            Submit an event <span className="sr-only">(opens in a new tab)</span>
          </a>
          . Wrong, postponed, or cancelled?{" "}
          <a
            href={issueFormUrl("correction")}
            target="_blank"
            rel="noreferrer"
            className="text-neon hover:underline"
          >
            Suggest a correction <span className="sr-only">(opens in a new tab)</span>
          </a>
          . Submissions are reviewed before they appear.
        </p>
      </Reveal>

      <div className="mt-10">
        <Reveal>
          <div className="flex flex-wrap gap-4 items-center">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[280px] max-w-xl">
              <Search
                size={15}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search events"
                placeholder="Search events… [/]"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-2xl border border-border bg-surface py-3 pl-10 pr-10 text-sm placeholder:text-muted-foreground focus:border-neon focus:outline-none"
              />
              {query && (
                <button
                  aria-label="Clear event search"
                  onClick={() => setQuery("")}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Communities Dropdown */}
            <div className="relative w-full sm:w-[200px]">
              <select
                aria-label="Filter by organizer"
                value={activeCommunity ?? ""}
                onChange={(e) =>
                  setFilters({
                    ...routeSearch,
                    ...(routeSearch.q ? { q: routeSearch.q } : {}),
                    ...(routeSearch.type ? { type: routeSearch.type } : {}),
                    community: e.target.value || undefined,
                  })
                }
                className="block w-full appearance-none rounded-2xl border border-border bg-surface py-3 pl-4 pr-10 text-sm text-foreground focus:border-neon focus:outline-none cursor-pointer hover:border-border/80"
              >
                <option value="">All communities</option>
                {dynamicCommunities.map((organizer) => (
                  <option key={organizer.id} value={organizer.id}>
                    {organizer.canonicalName}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
            </div>

            {/* Event Types Dropdown */}
            <div className="relative w-full sm:w-[200px]">
              <select
                aria-label="Filter by event type"
                value={activeType ?? ""}
                onChange={(e) =>
                  setFilters({
                    ...routeSearch,
                    ...(routeSearch.q ? { q: routeSearch.q } : {}),
                    ...(routeSearch.community ? { community: routeSearch.community } : {}),
                    type: (e.target.value as Event["type"]) || undefined,
                  })
                }
                className="block w-full appearance-none rounded-2xl border border-border bg-surface py-3 pl-4 pr-10 text-sm text-foreground focus:border-neon focus:outline-none cursor-pointer hover:border-border/80"
              >
                <option value="">All event types</option>
                {ALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
            </div>

            {/* Clear Button */}
            {isFiltering && (
              <button
                onClick={() => {
                  setDraftQuery("");
                  setFilters({ sort: routeSearch.sort });
                }}
                className="flex items-center gap-1.5 rounded-2xl border border-border px-4 py-3 text-sm text-muted-foreground hover:border-neon/40 hover:text-foreground transition"
              >
                <X size={13} /> Clear Filters
              </button>
            )}
          </div>
        </Reveal>
      </div>

      {unknownCommunity && (
        <p className="mt-4 break-words rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-200">
          “{unknownCommunity}” is not a known organizer. Choose a listed community or clear the
          filters.
        </p>
      )}

      {countsLoadedEventsOnly && isCompletePending && (
        <p className="mt-4 text-sm text-muted-foreground">
          Loading the complete event collection… Counts below cover loaded events until this
          finishes.
        </p>
      )}
      {countsLoadedEventsOnly && isCompleteError && (
        <p className="mt-4 text-sm text-muted-foreground">
          The complete live event collection is unavailable. Results and counts cover curated and
          previously loaded events only.
          {hasNextPage && (
            <button
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="ml-2 font-medium text-neon underline underline-offset-2 disabled:opacity-50"
            >
              {isFetchingNextPage ? "Loading…" : "Load more events"}
            </button>
          )}
        </p>
      )}
      {/* The one announcement per filter change. Source, scope and organizer
          warnings are persistent visible context, not live regions, so a
          keystroke is never announced twice. */}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={isFiltering ? "mt-10 text-sm text-muted-foreground" : "sr-only"}
      >
        {`${filtered.length} event${filtered.length !== 1 ? "s" : ""} ${isFiltering ? "matched" : "shown"}${
          countsLoadedEventsOnly ? " (loaded events only)" : ""
        }`}
      </p>
      {isFiltering ? (
        <div className="mt-4">
          {filtered.length === 0 ? (
            <p className="mt-6 text-muted-foreground">No events matched.</p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {filtered.map((e, i) => (
                <EventCard key={e.url + i} event={e} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-14 flex items-start gap-12">
          {/* Sticky Vertical Timeline Ruler Sidebar */}
          {(filteredUpcomingEvents.length > 0 || dynamicYears.length > 0) && (
            <div className="hidden lg:block w-48 shrink-0 sticky top-28 self-start border border-border bg-surface/40 backdrop-blur-md rounded-2xl p-5 shadow-lg">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-foreground mb-4">
                Timeline
              </h3>
              <div className="relative flex flex-col gap-3">
                {/* Vertical axis line */}
                <div className="absolute left-[15px] top-3 bottom-3 w-[2px] bg-border/40" />

                {/* Upcoming Node */}
                {filteredUpcomingEvents.length > 0 && (
                  <div
                    onClick={() => scrollToId("upcoming-events")}
                    className="flex items-center cursor-pointer group relative py-1 pl-8"
                  >
                    <div
                      className={`absolute left-[11px] w-2.5 h-2.5 rounded-full border bg-background z-10 transition-all duration-300 ${
                        isUpcomingActive
                          ? "border-neon bg-neon scale-125 glow"
                          : "border-border group-hover:border-neon/60"
                      }`}
                    />
                    <span
                      className={`text-xs font-semibold uppercase tracking-wider transition-colors duration-300 ${
                        isUpcomingActive
                          ? "text-neon font-bold"
                          : "text-muted-foreground group-hover:text-foreground"
                      }`}
                    >
                      Upcoming
                    </span>
                  </div>
                )}

                {/* Year Nodes */}
                {dynamicYears.map((year) => {
                  const isActiveYear = activeYear === year;
                  // activeMonthsByYear was built from this same dynamicYears
                  // list, so every year here has an entry.
                  const months = activeMonthsByYear.get(year)!;

                  return (
                    <div key={year} className="flex flex-col">
                      <div
                        onClick={() => scrollToId(`year-${year}`)}
                        className="flex items-center cursor-pointer group relative py-1 pl-8"
                      >
                        <div
                          className={`absolute left-[11px] w-2.5 h-2.5 rounded-full border bg-background z-10 transition-all duration-300 ${
                            isActiveYear
                              ? "border-neon bg-neon scale-125 glow"
                              : "border-border group-hover:border-neon/60"
                          }`}
                        />
                        <span
                          className={`text-sm font-semibold tracking-tight transition-colors duration-300 ${
                            isActiveYear
                              ? "text-foreground font-bold"
                              : "text-muted-foreground group-hover:text-foreground"
                          }`}
                        >
                          {year}
                        </span>
                      </div>

                      {/* Sub-months accordion */}
                      {isActiveYear && months.length > 0 && (
                        <div className="anim-fade overflow-hidden flex flex-col gap-2 py-1.5">
                          {months.map((month) => {
                            const isMonthActive = activeMonth === month;
                            return (
                              <div
                                key={month}
                                onClick={() => scrollToId(`month-${year}-${month.toLowerCase()}`)}
                                className="flex items-center cursor-pointer group/month relative py-0.5 pl-8"
                              >
                                <div
                                  className={`absolute left-[13px] w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                                    isMonthActive
                                      ? "bg-neon glow scale-125"
                                      : "bg-muted-foreground/30 group-hover/month:bg-neon/60"
                                  }`}
                                />
                                <span
                                  className={`text-xs transition-colors duration-300 ${
                                    isMonthActive
                                      ? "text-neon font-medium"
                                      : "text-muted-foreground group-hover/month:text-foreground"
                                  }`}
                                >
                                  {month}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Events Grid Content Area */}
          <div className="flex-1 min-w-0 pb-[85vh]">
            {filteredUpcomingEvents.length > 0 && (
              <div id="upcoming-events" className="scroll-mt-28 mb-16">
                <Reveal>
                  <div className="flex items-center gap-3">
                    <h2 className="font-display text-2xl font-bold text-neon">Upcoming</h2>
                    <span className="rounded-full bg-neon/10 px-2.5 py-0.5 text-xs font-semibold text-neon">
                      {filteredUpcomingEvents.length}
                    </span>
                  </div>
                  <div className="mt-6 grid gap-4 sm:grid-cols-2">
                    {filteredUpcomingEvents.map((e, i) => (
                      <EventCard key={e.url + i} event={e} />
                    ))}
                  </div>
                </Reveal>
              </div>
            )}

            {filteredChangedEvents.length > 0 && (
              <section aria-labelledby="changed-events-heading" className="mb-16">
                <h2 id="changed-events-heading" className="font-display text-2xl font-bold">
                  Cancelled or postponed
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  These records remain visible for reference and are excluded from active attendance
                  recommendations.
                </p>
                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  {filteredChangedEvents.map((event) => (
                    <EventCard key={event.url} event={event} />
                  ))}
                </div>
              </section>
            )}

            {filteredPastEvents.length > 0 && (
              <Reveal>
                <div className="mb-8 flex items-center gap-3">
                  <h2 className="font-display text-2xl font-bold text-muted-foreground">
                    Past Events
                  </h2>
                  <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                    {filteredPastEvents.length}
                  </span>
                </div>
              </Reveal>
            )}

            <div className="space-y-16">
              {dynamicYears.map((year) => {
                // dynamicYears is derived from filteredPastEvents itself, so
                // every year here has at least one matching event.
                const yearEvents = filteredPastEvents.filter((e) => e.year === year);

                // Group events of this year by month
                const monthsMap = new Map<string, Event[]>();
                yearEvents.forEach((e) => {
                  const mName = getEventMonthName(e);
                  const current = monthsMap.get(mName) || [];
                  current.push(e);
                  monthsMap.set(mName, current);
                });

                return (
                  <div key={year} id={`year-${year}`} className="scroll-mt-28 space-y-8">
                    <Reveal>
                      <div className="border-b border-border/40 pb-2">
                        <h2 className="font-display text-3xl font-bold text-neon">{year}</h2>
                      </div>
                    </Reveal>
                    <div className="space-y-10">
                      {Array.from(monthsMap.entries()).map(([monthName, evs]) => {
                        const monthId = `month-${year}-${monthName.toLowerCase()}`;
                        return (
                          <div key={monthName} id={monthId} className="scroll-mt-28 space-y-4">
                            <Reveal>
                              <h3 className="text-xs font-bold tracking-widest uppercase text-muted-foreground flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-neon/60" />
                                {monthName}
                              </h3>
                            </Reveal>
                            <div className="grid gap-4 sm:grid-cols-2">
                              {evs.map((e, i) => (
                                <EventCard key={e.url + i} event={e} />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {!isFiltering && totalLiveEvents > 0 && (
              <div className="mt-10 flex flex-col items-center gap-3">
                <p className="text-xs text-muted-foreground">
                  Current collection: {mergedEventsList.length} unique curated and loaded live
                  events.
                </p>
                {hasNextPage && !needsCompleteCorpus && (
                  <button
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="inline-flex items-center gap-2 rounded-full border border-neon/40 bg-neon/5 px-5 py-2.5 text-sm font-medium text-neon transition hover:border-neon hover:bg-neon/15 disabled:opacity-50"
                  >
                    {isFetchingNextPage ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                    Load more
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
