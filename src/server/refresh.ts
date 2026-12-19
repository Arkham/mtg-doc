/**
 * The slower half of an edit. An edit updates the list and everything that follows from it at
 * once (see `applyDeckChanges`); what needs Commander Spellbook, Scryfall searches or the model
 * (bracket estimate, combos, land suggestions, synergies, guides, the contradiction check) waits
 * until the edits stop for a while, so a run of changes is worked out once, not once per change.
 */
import { randomUUID } from "node:crypto";
import type {
  BracketReport,
  ChatAnswer,
  DeckChange,
  DeckChanges,
  Report,
} from "../shared/types.ts";
import { BRACKETS, assessBracket, flagsFor } from "./analysis/bracket.ts";
import { type Deck, identityOf, mainInIdentity, toDecklist, toEntries } from "./analysis/deck.ts";
import {
  applicableManaSuggestions,
  fallbackCombos,
  refreshBracketLists,
} from "./analysis/reconcile.ts";
import { optimizationGaps, worsenedSince } from "./analysis/reoptimize.ts";
import { makeViolation } from "./analysis/search.ts";
import { buildCardIndex } from "./card-index.ts";
import { updateChat } from "./chat-history.ts";
import { config, llmEnabled } from "./config.ts";
import { checkContradictions } from "./contradictions.ts";
import { debounce, debouncedAt, debouncedRunning, enqueueEdit } from "./edit-queue.ts";
import { decide } from "./llm.ts";
import { suggestManaFixes } from "./mana-advice.ts";
import { loadDeck, snapshot, twoCardCombos } from "./pipeline.ts";
import { keepGuidesTo, writeGuides } from "./play-guide.ts";
import { type BracketEstimate, estimateBracket, findCombos } from "./sources/spellbook.ts";
import { findSynergies, keepPresentSynergies } from "./synergies.ts";
import {
  type PendingRefresh,
  clearPendingRefresh,
  decksWithPendingRefresh,
  readMeta,
  readPendingRefresh,
  readReport,
  reportSavedAt,
  writePendingRefresh,
  writeResults,
} from "./storage.ts";

/** What one edit leaves for the refresh. */
interface EditBatch {
  droppedSwaps: number;
  added: string[];
  original: boolean;
  changes: DeckChange[];
}

/**
 * Notes an edit for the next refresh and (re)starts the wait: each edit pushes the refresh back,
 * so it runs once the edits stop. `before` is the report as it was before this edit.
 */
export async function scheduleRefresh(slug: string, before: Report, batch: EditBatch) {
  const previous = await readPendingRefresh(slug);
  const delay = config.refreshDelayMs;
  const pending: PendingRefresh = {
    version: (previous?.version ?? 0) + 1,
    due: Date.now() + delay,
    // What the edits made worse counts from before the first of them.
    gaps: previous?.gaps ?? optimizationGaps(before),
    droppedSwaps: (previous?.droppedSwaps ?? 0) + batch.droppedSwaps,
    added: [...new Set([...(previous?.added ?? []), ...batch.added])],
    original: Boolean(previous?.original) || batch.original,
    changes: [
      ...(previous?.changes ?? []),
      ...batch.changes.map((c) => ({ action: c.action, name: c.name, qty: c.qty })),
    ],
  };
  await writePendingRefresh(slug, pending);
  debounce(slug, delay, () => refresh(slug));
}

/** Refreshes left waiting by a restart, at the time they were due (or now). */
export async function resumeRefreshes() {
  for (const slug of await decksWithPendingRefresh()) {
    const pending = await readPendingRefresh(slug);
    if (pending) debounce(slug, Math.max(0, pending.due - Date.now()), () => refresh(slug));
  }
}

/** Where a deck's refresh stands, for the UI: how long until it starts, or that it's running. */
export function refreshStatus(slug: string): DeckChanges {
  const at = debouncedAt(slug);
  if (at !== null) return { kind: "waiting", refreshInMs: Math.max(0, at - Date.now()) };
  return debouncedRunning(slug) ? { kind: "refreshing" } : { kind: "settled" };
}

/**
 * Works out what the pending edits changed and saves it. The work runs outside the deck's queue,
 * so edits made meanwhile don't wait; its results are saved only if none came in (the newer
 * edit's own refresh covers them) and nothing else rewrote the report.
 */
async function refresh(slug: string) {
  const pending = await readPendingRefresh(slug);
  if (!pending) return;
  // Read in the queue, so no edit is half-written.
  const state = await enqueueEdit(slug, "Read the deck", async () => ({
    meta: await readMeta(slug),
    report: await readReport(slug),
    deck: (await loadDeck(slug, "optimized.txt")).deck,
    submitted: (await loadDeck(slug, "initial.txt")).deck,
    savedAt: await reportSavedAt(slug),
  })).done;
  if (!state.report) return clearPendingRefresh(slug);
  const updated = await refreshed(state.report, state.deck, state.submitted, state.meta, pending);
  const reason = await reoptimizeReason(
    pending.gaps,
    updated,
    pending.droppedSwaps,
    pending.changes,
  );
  await enqueueEdit(slug, "Update the report", async () => {
    const now = await readPendingRefresh(slug);
    if (now?.version !== pending.version) return;
    if ((await reportSavedAt(slug)) !== state.savedAt) {
      // Something other than an edit (a synergy search) saved the report: start over from it.
      debounce(slug, 0, () => refresh(slug));
      return;
    }
    // The UI reloads the chat when it sees the report change, so the offer goes in first.
    if (reason) await offerRerun(slug, reason);
    await writeResults(slug, updated, {
      commanders: state.deck.commanders.map((c) => c.name),
      entries: toEntries(state.deck),
    });
    await clearPendingRefresh(slug);
  }).done;
}

/** The report with everything the edits changed worked out from the lists as they now are. */
async function refreshed(
  report: Report,
  next: Deck,
  initial: Deck,
  meta: Awaited<ReturnType<typeof readMeta>>,
  pending: PendingRefresh,
): Promise<Report> {
  const commanders = next.commanders.map((c) => c.name);
  const identity = identityOf(next.commanders);
  const legalMain = (d: Deck) => mainInIdentity(d, identity);
  const isCommander = meta.format === "commander";
  const avgLands = report.edhrec?.avgLands ?? null;
  const editedOriginal = pending.original;
  const [est, found, originalEst, originalFound] = await Promise.all([
    estimateBracket(commanders, legalMain(next)).catch(() => null),
    findCombos(commanders, legalMain(next), identity).catch(() => null),
    editedOriginal ? estimateBracket(commanders, legalMain(initial)).catch(() => null) : null,
    editedOriginal ? findCombos(commanders, legalMain(initial), identity).catch(() => null) : null,
  ]);
  const stats = restated(
    report,
    isCommander,
    { deck: next, est, found },
    editedOriginal ? { deck: initial, est: originalEst, found: originalFound } : undefined,
  );
  const bracketTarget = report.bracket?.target ?? 4;
  const manaSuggestions = isCommander
    ? await suggestManaFixes({
        deck: next,
        identity,
        avgLands,
        budgetPerCard: meta.options.budgetPerCard ?? null,
        violation: makeViolation({
          rules: BRACKETS[bracketTarget],
          target: bracketTarget,
          flagOf: (c) => flagsFor(c, est),
          budgetTotal: meta.options.budgetTotal ?? null,
        }),
        locked: new Set([...meta.options.locked, ...commanders]),
        declined: report.declinedLands,
      }).catch(() => applicableManaSuggestions(report.manaSuggestions, next) ?? [])
    : [];
  const present = keepPresentSynergies(report.synergies, next);
  const inDeck = new Set(next.slots.map((s) => s.card.name));
  const added = pending.added.filter((n) => inDeck.has(n));
  const newSynergies =
    llmEnabled() && added.length && present
      ? await findSynergies(next, stats.combosPresent, present, added).catch(() => [])
      : [];
  const draft: Report = {
    ...report,
    ...stats,
    manaSuggestions,
    synergies: present && [...present, ...newSynergies],
  };
  // The guides follow the lists they describe: an edit to the submitted list rebuilds both.
  draft.howToPlay = llmEnabled()
    ? await writeGuides(
        draft,
        { original: initial, optimized: next },
        pending.original ? ["original", "optimized"] : ["optimized"],
      )
    : keepGuidesTo(report.howToPlay, { original: initial, optimized: next });
  const checked = llmEnabled() ? await checkContradictions(draft).catch(() => null) : null;
  const final = checked?.report ?? draft;
  final.cardIndex = await buildCardIndex(final);
  return final;
}

/** The current rules' name, game length and Game Changer limit for a report's target bracket. */
function bracketMeta(
  target: BracketReport["target"],
): Pick<BracketReport, "name" | "minTurns" | "gameChangerLimit"> {
  const rules = BRACKETS[target];
  return {
    name: rules.name,
    minTurns: rules.minTurns,
    gameChangerLimit: rules.gameChangers === Infinity ? null : rules.gameChangers,
  };
}

/** What Commander Spellbook says about a list: its bracket estimate and its combos, if known. */
interface Checks {
  est: BracketEstimate | null;
  found: ReturnType<typeof fallbackCombos> | null;
}

/**
 * The report's stats, bracket and combos worked out again for the suggested deck, and for the
 * deck as submitted when `original` has it (after an edit to it). Without a combo search (right
 * after an edit, or when it fails), the last combos stand in where the list still has them.
 */
export function restated(
  report: Report,
  isCommander: boolean,
  next: { deck: Deck } & Checks,
  original?: { deck: Deck } & Checks,
): Pick<Report, "after" | "combosPresent" | "combosOneAway" | "bracket"> &
  Partial<Pick<Report, "before" | "original">> {
  const work = (
    { deck, est, found }: { deck: Deck } & Checks,
    previous: { present: Report["combosPresent"]; oneAway: Report["combosOneAway"] },
  ) => {
    const snap = snapshot(deck, report.edhrec?.avgLands ?? null, isCommander, twoCardCombos(est));
    const assessed = report.bracket && assessBracket(deck, est, snap.sim, report.bracket.target);
    const combos = found ?? fallbackCombos(previous, deck, assessed?.combos);
    return { snap, assessed, present: combos.present, oneAway: combos.oneAway.slice(0, 20) };
  };
  const after = work(next, { present: report.combosPresent, oneAway: report.combosOneAway });
  const o = report.original;
  const before = original && work(original, { present: o.combosPresent, oneAway: o.combosOneAway });
  return {
    after: after.snap,
    combosPresent: after.present,
    combosOneAway: after.oneAway,
    bracket:
      report.bracket &&
      refreshBracketLists(
        {
          ...report.bracket,
          ...bracketMeta(report.bracket.target),
          after: after.assessed!,
          ...(before ? { before: before.assessed! } : {}),
        },
        next.deck,
      ),
    ...(before && original
      ? {
          before: before.snap,
          original: {
            decklist: toDecklist(original.deck, original.deck),
            combosPresent: before.present,
            combosOneAway: before.oneAway,
          },
        }
      : {}),
  };
}

const offerRerun = (slug: string, reason: string) =>
  updateChat(slug, (ms) => [...ms, rerunProposal(reason)]);

/** A probability the change warrants a fresh run must clear before the doc offers one. */
const REOPTIMIZE_THRESHOLD = 0.6;

/**
 * Why the doc should offer to re-optimize after changes, or null when it shouldn't. Only gaps the
 * changes opened count (against `before`, the gaps the deck had before them); the decision model
 * then judges whether they matter enough to be worth a fresh run. Without an LLM, any is enough.
 */
async function reoptimizeReason(
  before: PendingRefresh["gaps"],
  after: Report,
  droppedSwaps: number,
  changes: Pick<DeckChange, "action" | "name" | "qty">[],
): Promise<string | null> {
  const reasons = worsenedSince(before, after).map((g) => g.text);
  if (droppedSwaps > 0)
    reasons.push(
      `${droppedSwaps} of the doc's suggested ${droppedSwaps === 1 ? "swap no longer applies" : "swaps no longer apply"}`,
    );
  if (!reasons.length) return null;
  if (llmEnabled()) {
    const m = after.after.mana;
    const context = [
      `A Commander deck (${after.commanders.join(" + ")}) was just changed: ${changes.map((c) => `${c.action} ${c.qty > 1 ? `${c.qty} ` : ""}${c.name}`).join(", ")}.`,
      `What the change made worse: ${reasons.join("; ")}.`,
      `The deck now: ${m.landCount} lands (recommended ${m.recommendedLands}), average mana value ${m.avgCmc}, roles ${after.after.roles.map((r) => `${r.role} ${r.count}${r.target !== null ? `/${r.target}` : ""}`).join(", ")}${after.bracket ? `, target bracket ${after.bracket.target} (${after.bracket.after.checks.every((c) => c.ok) ? "all checks pass" : "some checks fail"})` : ""}.`,
    ].join("\n");
    const answers = await decide(
      context,
      [],
      [
        {
          name: "reoptimize",
          instructions:
            "Re-running the deck optimizer now, keeping the user's changes, would clearly improve how this deck plays: what the change made worse matters in games, rather than being a small or deliberate trade-off.",
        },
      ],
    ).catch(() => null);
    const p = answers?.get("reoptimize");
    if (p !== undefined && p < REOPTIMIZE_THRESHOLD) return null;
  }
  return reasons.join("; ");
}

/** The doc's offer to re-optimize, keeping the user's edits; it starts only once they confirm. */
function rerunProposal(reason: string): ChatAnswer {
  return {
    id: randomUUID(),
    role: "assistant",
    content: `That change left the deck with ${reason}. I can re-run the optimizer to rebalance the rest of the deck around your changes, keeping your edits. Want me to?`,
    at: new Date().toISOString(),
    rerun: { options: {}, summary: "the current settings, keeping your edits", keepEdits: true },
  };
}
