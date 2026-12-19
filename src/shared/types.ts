/** A whole number: the same as `number` here; an Int, not a Float, in the Elm the client is in. */
export type Int = number;

/** A deck's name in URLs and its folder under decks/. */
export type Slug = string;

/** A Commander bracket: 1 Exhibition, 2 Battlecruiser, 3 Clash, 4 High-Power, 5 Unlimited. */
export type Bracket = 1 | 2 | 3 | 4 | 5;

/** What a change does to a deck list. */
export type ChangeAction = "add" | "remove";

/** A Commander deck, or any other kind. */
export type DeckFormat = "commander" | "other";

/** How a name read off a card matched a real one: exactly, by a close spelling, or not at all. */
export type NameMatch = "exact" | "fuzzy" | "unresolved";

export type Color = "W" | "U" | "B" | "R" | "G";

/** Scryfall's categories for Game Changers. */
export type GameChangerCategory = "disruption" | "tutor" | "advantage" | "fastmana" | "combo";
export const COLORS: Color[] = ["W", "U", "B", "R", "G"];

export type Role =
  | "land"
  | "ramp"
  | "draw"
  | "removal"
  | "wipe"
  | "counter"
  | "tutor"
  | "protection"
  | "recursion"
  | "wincon"
  | "other";

export interface Card {
  name: string;
  oracleId: string;
  manaCost: string;
  cmc: number;
  typeLine: string;
  oracleText: string;
  colors: Color[];
  colorIdentity: Color[];
  producedMana: string[];
  isLand: boolean;
  /** Front face is a spell but the back face is a land (MDFC). */
  isMdfcLand: boolean;
  entersTapped: boolean;
  legalCommander: boolean;
  canBeCommander: boolean;
  gameChanger: boolean;
  /** Scryfall's category for a Game Changer; absent on older saved card data. */
  gameChangerCategory?: GameChangerCategory;
  priceUsd: number | null;
  power?: string;
  toughness?: string;
  loyalty?: string;
  image: string | null;
  imageArt: string | null;
  scryfallUri: string;
  roles: Role[];
}

export interface DeckEntry {
  qty: Int;
  name: string;
}

export interface RecognizedEntry extends DeckEntry {
  /** Raw text read from the image, before name resolution. */
  raw: string;
  status: NameMatch;
  card?: Card;
  /** Language the card is printed in (Scryfall code), from photo recognition. */
  lang?: string;
  /** Independent reading passes that saw this card. */
  votes?: Int;
  /** 0-1: 1 when several passes agree, otherwise the verification probability. */
  confidence?: number;
}

export interface RecognitionResult {
  format: DeckFormat;
  formatConfidence: number;
  commanders: string[];
  commanderCards: Card[];
  commanderCandidates: string[];
  deckName: string | null;
  entries: RecognizedEntry[];
  notes: string[];
}

export type Tone = "max" | "balanced" | "casual";

export interface OptimizeOptions {
  maxSwaps: Int;
  budgetPerCard: number | null;
  /** Max total price of the final deck (USD), including the commander. */
  budgetTotal: number | null;
  /** Target bracket; null keeps the deck in the bracket it already fits. */
  bracket: Bracket | null;
  /** How hard to push within the bracket. */
  tone: Tone;
  locked: string[];
  /** Cards never to add: ones the user removed in chat, kept out by a re-run that keeps edits. */
  excluded?: string[];
  webResearch: boolean;
}

export interface SaveDeckRequest {
  format: DeckFormat;
  commanders: string[];
  deckName: string | null;
  entries: DeckEntry[];
  options: OptimizeOptions;
}

export interface DeckSummary {
  slug: Slug;
  commanders: string[];
  format: DeckFormat;
  createdAt: string;
  hasReport: boolean;
  image: string | null;
  /** The commanders' colors; null until the deck has a report. */
  colorIdentity: Color[] | null;
  /** Stats of the deck as submitted; the swaps are only suggestions. */
  bracket?: Bracket;
  /** 0-100 heuristic power estimate. */
  power?: number;
  gameChangerCount?: Int;
  landCount?: Int;
  rampCount?: Int;
  avgManaValue?: number;
  /** Spells by mana value, `7+` for seven and up. */
  curve?: Record<string, Int>;
  swapCount?: Int;
  /** Bracket the suggested swaps aim for. */
  targetBracket?: Bracket;
  /** Every card in the deck as submitted, commanders included, for the card search. */
  cards: string[];
  /** The commanders' cards, so the deck list can show what they do. */
  commanderPreviews?: Record<string, CardPreview>;
  /** The cards the suggested swaps bring in, with their prices: what the owner would have to get. */
  wishlist?: Record<string, CardPreview>;
}

export interface Swap {
  out: string;
  in: string;
  category:
    "bracket" | "synergy" | "combo" | "mana" | "ramp" | "draw" | "interaction" | "curve" | "other";
  reason: string;
  /** Other strong options for the same slot. */
  alternatives?: { name: string; image: string | null; scryfallUri: string }[];
  outCard?: Card;
  inCard?: Card;
  /** Paired up after chat edits changed the list, rather than proposed by the optimizer. */
  fromChat?: boolean;
}

/** A nonland card that makes or fetches a color, counted as part of a land source. */
export interface RampSource {
  name: string;
  /** Of one land, for all its copies (rocks 3/4, dorks 1/2, less for pricier ones). */
  share: number;
}

export interface ColorStat {
  color: Color;
  /** Weighted: hybrid symbols count half, the commander's count extra. */
  pips: number;
  pipShare: number;
  landSources: Int;
  rampSources: RampSource[];
  /** Lands plus ramp's shares, rounded: what the target is measured against. */
  sources: Int;
  targetSources: Int;
  /** What sets the target: one card's heavy cost in this color, or the color's overall share. */
  targetReason?: "heaviest-card" | "share";
  /** The spell needing the most symbols of this color, with its cost. */
  heaviestCard?: { name: string; manaCost: string };
}

export interface ManaReport {
  landCount: Int;
  mdfcLands: Int;
  recommendedLands: Int;
  avgCmc: number;
  curve: Record<string, Int>;
  colors: ColorStat[];
  tappedLands: string[];
  colorlessLands: string[];
  basics: Record<string, Int>;
  rampCount: Int;
  issues: string[];
}

export interface SimResult {
  games: Int;
  mulliganRate: number;
  landDropByTurn: Record<number, number>;
  commanderOnCurve: number;
  commanderByTurn: Record<number, number>;
  allColorsByTurn3: number;
  avgManaTurn4: number;
  screwRate: number;
  floodRate: number;
  /** Cumulative % of games where each combo is assembled and castable by a given turn. */
  combos?: { cards: string[]; byTurn: Record<number, number> }[];
}

export interface RoleCount {
  role: Role;
  count: Int;
  target: Int | null;
}

export interface Combo {
  id: string;
  cards: string[];
  missing: string[];
  produces: string[];
  description: string;
  bracketTag: string | null;
  url: string;
}

export interface Research {
  summary: string;
  cardsMentioned: string[];
  sources: { title: string; url: string }[];
}

export interface DeckSnapshot {
  mana: ManaReport;
  sim: SimResult;
  roles: RoleCount[];
  totalCards: Int;
  totalPriceUsd: number;
}

export interface BracketCombo {
  cards: string[];
  produces: string[];
  twoCard: boolean;
  tag: string | null;
  /** % of goldfish games assembled before the bracket's minimum game length. */
  earlyPct: number | null;
  url: string;
}

export interface BracketCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export interface BracketAssessment {
  /** Lowest bracket whose rules the deck satisfies. */
  bracket: Bracket;
  spellbookTag: string | null;
  gameChangers: string[];
  massLandDenial: string[];
  extraTurns: string[];
  combos: BracketCombo[];
  /** 0-100 heuristic power estimate. */
  power: number;
  /** Where the deck sits inside the target bracket. */
  position: "low" | "mid" | "high";
  checks: BracketCheck[];
}

export interface BracketReport {
  target: Bracket;
  name: string;
  minTurns: Int;
  tone: Tone;
  before: BracketAssessment;
  after: BracketAssessment;
  gameChangerLimit: Int | null;
  /** Best Game Changers not in the deck, for brackets with free slots. */
  gameChangerOptions: { name: string; score: number; inDeck: boolean }[];
  /** Strong cards the optimizer skipped to stay in the bracket. */
  excluded: { name: string; reason: string }[];
}

/** One add/remove proposed through chat, after validation. */
export interface DeckChange {
  action: ChangeAction;
  name: string;
  qty: Int;
  reason: string;
  /** Why the change can't be applied; a change without one can be. */
  problem?: string;
  card?: Card;
}

export type RerunOptions = Partial<
  Pick<
    OptimizeOptions,
    "bracket" | "budgetTotal" | "budgetPerCard" | "maxSwaps" | "tone" | "webResearch"
  >
>;

/** A re-run of the optimizer with changed settings, proposed in chat; starts only once confirmed. */
export interface RerunProposal {
  options: RerunOptions;
  summary: string;
  /** Start from the current suggestions with the user's chat edits kept, rather than afresh. */
  keepEdits?: boolean;
  /** Set once the user confirmed and the job started. */
  jobId?: string;
}

/** A change to a deck running in the background (see src/server/edit-queue.ts). */
/** Where an edit in a deck's queue stands: only one that failed has an error. */
export type EditState =
  { kind: "queued" } | { kind: "running" } | { kind: "done" } | { kind: "failed"; error: string };

export interface EditStatus {
  id: string;
  slug: Slug;
  label: string;
  state: EditState;
}

/** What the user asked the doc. */
export interface ChatQuestion {
  role: "user";
  id: string;
  content: string;
  at: string;
}

/** The doc's answer, and what it proposes or did. */
export interface ChatAnswer {
  role: "assistant";
  id: string;
  content: string;
  at: string;
  changes?: DeckChange[];
  /** Applying `changes`: being made in the background, made, or failed (and why). */
  apply?: { kind: "applying" } | { kind: "applied" } | { kind: "failed"; error: string };
  rerun?: RerunProposal;
  /** The list `changes` edit: the one on screen, unless the user asked to change the other. */
  target?: EditTarget;
  /** The doc changed the report directly (e.g. found synergies again); the client reloads it. */
  reportUpdated?: boolean;
}

export type DeckChatMessage = ChatQuestion | ChatAnswer;

export interface CardPreview {
  image: string | null;
  scryfallUri: string;
  priceUsd?: number | null;
}

/** A notable interaction between cards in the deck that isn't an infinite combo. */
export interface Synergy {
  title: string;
  cards: string[];
  explanation: string;
}

/** An easy-to-read guide to piloting one deck, written for players. */
export interface PlayGuide {
  /** What the deck does, in a sentence or two. */
  summary: string;
  /** Short bullets for each stage of a game. */
  early: string[];
  mid: string[];
  late: string[];
  winConditions: string[];
  /** Cards in this deck that matter most, and why. */
  keyCards: { name: string; why: string }[];
  /** What a keepable opening hand looks like. */
  mulligan: string;
  watchOut: string[];
}

/** A land swap proposed to improve the mana base, which the user can apply to their deck. */
export interface ManaSuggestion {
  id: string;
  reason: string;
  changes: DeckChange[];
}

/** Which list a chat edit changes: the deck as submitted, or the doc's suggested version. */
export type EditTarget = "original" | "optimized";

export interface DeckEdit {
  at: string;
  request: string;
  /** Set when the edit changed the deck as submitted; the suggestions were rebuilt from it. */
  target?: "original";
  changes: { action: ChangeAction; name: string; qty: Int; reason: string }[];
}

export interface Report {
  slug: Slug;
  commanders: string[];
  commanderCards: Card[];
  generatedAt: string;
  model: string | null;
  strategy: string;
  themes: string[];
  swaps: Swap[];
  before: DeckSnapshot;
  after: DeckSnapshot;
  combosPresent: Combo[];
  combosOneAway: Combo[];
  research: Research | null;
  edhrec: { url: string; numDecks: Int | null; avgLands: number | null } | null;
  warnings: string[];
  options: OptimizeOptions;
  bracket?: BracketReport;
  /** Changes applied through chat after optimization, oldest first. */
  edits?: DeckEdit[];
  /** The deck as submitted, for the default view; `before` and `bracket.before` hold its stats. */
  original: { decklist: DecklistCard[]; combosPresent: Combo[]; combosOneAway: Combo[] };
  /** How to play the deck as submitted and the suggested one (needs an LLM). */
  howToPlay?: { original?: PlayGuide; optimized?: PlayGuide };
  /** Strong non-combo interactions in the deck (needs an LLM). */
  synergies?: Synergy[];
  /** Land swaps that would still improve the mana base; recomputed after every edit. */
  manaSuggestions?: ManaSuggestion[];
  /** Lands from suggested land swaps the user declined, never suggested again. */
  declinedLands?: string[];
  /** Preview data for every card the report mentions, so any card name can show its image. */
  cardIndex: Record<string, CardPreview>;
  /** The suggested list, with what the page shows for each card. */
  decklist: DecklistCard[];
  /** Published without the doc's suggestions: only the deck as submitted (see `withoutSuggestions`). */
  suggestionsHidden?: boolean;
}

export interface DecklistCard {
  name: string;
  manaCost?: string;
  qty: Int;
  group: string;
  cmc: number;
  image: string | null;
  scryfallUri: string;
  priceUsd: number | null;
  isNew: boolean;
  /** Quantity change vs the initial list (basics can go up or down). */
  delta: Int;
}

export interface JobStep {
  label: string;
  status: "pending" | "running" | "done" | "error" | "skipped";
  detail?: string;
}

export interface Job {
  id: string;
  slug: Slug;
  status: { kind: "running" } | { kind: "done" } | { kind: "error"; error: string };
  steps: JobStep[];
  /** What the run is doing, task by task and request by request. */
  trace?: Trace;
}

/** An outside service a run calls. */
export type Service = "scryfall" | "spellbook" | "edhrec" | "model" | "decisions";

/**
 * One task in a run's graph, by id ("landPool"): what it's called is the frontend's
 * (src/shared/run-copy.ts). Times are in ms since the run started.
 */
export interface TraceTask {
  name: string;
  /** The tasks it waits for. */
  needs: string[];
  state: "waiting" | "running" | "done" | "failed";
  start?: number;
  end?: number;
}

/** A request to an outside service, and the task that made it. Times as in `TraceTask`. */
export interface TraceRequest {
  service: Service;
  /** What it asked, briefly: "look up 75 cards". */
  what: string;
  task?: string;
  start: number;
  end?: number;
  /** Whether it succeeded, set with `end`. */
  ok?: boolean;
}

/** A finished run, saved with its deck (`run.json`) so it can be replayed. */
export interface RunRecord {
  startedAt: string;
  status: "done" | "error";
  trace: Trace;
}

/** A run so far: its tasks and requests, taken `elapsed` ms after it started. */
export interface Trace {
  elapsed: number;
  tasks: TraceTask[];
  requests: TraceRequest[];
}

/** What the client needs to know about the server (`GET /api/config`). */
export interface AppConfig {
  llm: boolean;
  model: string;
  webResearch: boolean;
}

/** A recognized deck, with the token that saves its photos alongside it. */
export interface Recognition extends RecognitionResult {
  uploadToken?: string;
}

/** Photo recognition running in the background (`GET /api/recognize/:id`). */
export interface RecognitionJob {
  id: string;
  status:
    { kind: "running" } | { kind: "done"; result: Recognition } | { kind: "error"; error: string };
  phase: string;
  done: Int;
  total: Int;
}

/** One name looked up for the review screen (`POST /api/cards/resolve`). */
export interface ResolvedName {
  requested: string;
  card: Card | null;
  status: NameMatch;
}

/** A deck's settings as the client sees them. */
export interface DeckDetailMeta {
  slug: Slug;
  format: DeckFormat;
  commanders: string[];
  options: OptimizeOptions;
  createdAt: string;
  hideSuggestions?: boolean;
}

/** Changes to a deck still being worked out (`GET /api/decks/:slug/status`). */
/**
 * Where a deck's changes stand: edits still being made in the background (the report updates
 * when they're in); in, with their slower parts (combos, synergies...) worked out once edits have
 * stopped for `refreshInMs`; those parts being worked out; or nothing under way.
 */
export type DeckChanges =
  | { kind: "settled" }
  | { kind: "updating" }
  | { kind: "waiting"; refreshInMs: number }
  | { kind: "refreshing" };

export interface DeckStatus {
  changes: DeckChanges;
  /** When the report was last saved (ms since the epoch): it changed if this did. */
  savedAt?: number;
}

/** A deck with its report (`GET /api/decks/:slug`, or `detail.json` on the static site). */
export interface DeckDetail extends DeckStatus {
  meta: DeckDetailMeta;
  report: Report | null;
  initial: string;
  /** The deck's last optimizer run is saved, and can be replayed. */
  hasRun?: boolean;
}
