/** The deck as submitted, or the doc's suggested version of it. */
type DeckView = "current" | "optimized";

export type Route =
  | { page: "home" }
  /** Checking the cards read from a photo or list, before the deck is saved (local app only). */
  | { page: "review" }
  | { page: "deck"; slug: string; view: DeckView }
  | { page: "job"; slug: string; jobId: string }
  /** A replay of the deck's last optimizer run. */
  | { page: "run"; slug: string };

/**
 * Where a route lives. The published site uses real paths (decks/<slug>/), each one a page with
 * the report in plain HTML, so a copied link works for readers that don't run JavaScript. The
 * local app keeps hash routes.
 */
export function routeHref(route: Route, isStatic: boolean): string {
  if (route.page === "job") return `#/job/${route.slug}/${route.jobId}`;
  if (route.page === "home") return isStatic ? "./" : "#/";
  if (route.page === "review") return "#/review";
  if (route.page === "run")
    return isStatic ? `decks/${route.slug}/run/` : `#/deck/${route.slug}/run`;
  const parts = [route.slug, ...(route.view === "optimized" ? ["optimized"] : [])].join("/");
  return isStatic ? `decks/${parts}/` : `#/deck/${parts}`;
}

function fromParts([page, a, b]: string[], isStatic: boolean): Route {
  if (page === (isStatic ? "decks" : "deck") && a && b === "run") return { page: "run", slug: a };
  // Any other view, like the pre-game summary page links once had (…/rule0), lands on the deck.
  if (page === (isStatic ? "decks" : "deck") && a)
    return { page: "deck", slug: a, view: b === "optimized" ? "optimized" : "current" };
  if (page === "job" && a && b && !isStatic) return { page: "job", slug: a, jobId: b };
  if (page === "review" && !isStatic) return { page: "review" };
  return { page: "home" };
}

/** Routes from a hash (#/deck/<slug>, also old links to the published site). */
export const hashRoute = (hash: string): Route | null =>
  hash.startsWith("#/") ? fromParts(hash.slice(2).split("/"), false) : null;

/** Routes from a path below the published site's root (decks/<slug>/optimized/). */
export const pathRoute = (path: string): Route => fromParts(path.split("/"), true);

/** All the paths the static build writes a page for, for one deck. */
export const deckPaths = (slug: string) =>
  (["current", "optimized"] as const).map((view) => routeHref({ page: "deck", slug, view }, true));

/** Where the static build writes the page replaying a deck's last run, when it has one. */
export const runPath = (slug: string) => routeHref({ page: "run", slug }, true);

/** Whether a path below the published site's root is one of the app's own pages. */
export const isAppPath = (path: string) =>
  path === "" || /^decks\/[^/]+\/((optimized|run)\/)?$/.test(path);
