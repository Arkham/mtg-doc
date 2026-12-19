import type {
  Bracket,
  BracketAssessment,
  BracketCheck,
  BracketCombo,
  Card,
  SimResult,
} from "../../shared/types.ts";
import { z } from "zod";
import type { BracketEstimate, CardFlags, ClassifiedCombo } from "../sources/spellbook.ts";
import { type Deck, cardsIn } from "./deck.ts";

/**
 * Official Commander Brackets (beta, Dec 2026 update).
 * minTurns: turns players should expect before anyone wins or loses.
 */
export interface BracketRules {
  name: string;
  gameChangers: number;
  /** Max Game Changers from Scryfall's "fastmana" category. */
  fastManaGameChangers: number;
  massLandDenial: boolean;
  /** Max extra-turn cards; the heuristic for "intent to take multiple extra turns". */
  extraTurnCards: number;
  twoCardCombos: "none" | "any";
  minTurns: number;
}

export const BRACKETS: Record<Bracket, BracketRules> = {
  1: {
    name: "Exhibition",
    gameChangers: 0,
    fastManaGameChangers: 0,
    massLandDenial: false,
    extraTurnCards: 1,
    twoCardCombos: "none",
    minTurns: 9,
  },
  2: {
    name: "Battlecruiser",
    gameChangers: 0,
    fastManaGameChangers: 0,
    massLandDenial: false,
    extraTurnCards: 1,
    twoCardCombos: "none",
    minTurns: 8,
  },
  3: {
    name: "Clash",
    gameChangers: 3,
    fastManaGameChangers: 0,
    massLandDenial: false,
    extraTurnCards: 1,
    twoCardCombos: "none",
    minTurns: 7,
  },
  4: {
    name: "High-Power",
    gameChangers: 6,
    fastManaGameChangers: 3,
    massLandDenial: false,
    extraTurnCards: Infinity,
    twoCardCombos: "any",
    minTurns: 5,
  },
  5: {
    name: "Unlimited",
    gameChangers: Infinity,
    fastManaGameChangers: Infinity,
    massLandDenial: true,
    extraTurnCards: Infinity,
    twoCardCombos: "any",
    minTurns: 1,
  },
};

const SPELLBOOK_TAG_BRACKET: Record<string, Bracket> = { E: 1, C: 2, O: 2, P: 3, S: 3, R: 4, B: 4 };

/** A bracket, as the client and the model send one: exactly 1 to 5, no other number. */
export const BracketSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

const higher = (a: Bracket, b: Bracket): Bracket => (a > b ? a : b);

export const isTwoCard = (c: ClassifiedCombo) =>
  c.relevant && (c.definitelyTwoCard || c.arguablyTwoCard);

export const isPermanentFastMana = (card: Card) => card.gameChangerCategory === "fastmana";

export function flagsFor(card: Card, est: BracketEstimate | null): CardFlags {
  const f = est?.cards.get(card.name) ?? est?.cards.get(card.name.split(" // ")[0]);
  return {
    gameChanger: card.gameChanger || Boolean(f?.gameChanger),
    permanentFastMana: isPermanentFastMana(card) || Boolean(f?.permanentFastMana),
    massLandDenial: Boolean(f?.massLandDenial),
    extraTurn: Boolean(f?.extraTurn),
    banned: Boolean(f?.banned),
  };
}

function earlyPct(combo: ClassifiedCombo, sim: SimResult | null, minTurns: number): number | null {
  const s = sim?.combos?.find((c) => c.cards.join("|") === combo.cards.join("|"));
  if (!s) return null;
  const turn = Math.min(8, Math.max(1, minTurns - 1));
  return s.byTurn[turn] ?? null;
}

/** Whether a combo breaks a bracket's combo rule. */
export function comboViolates(combo: ClassifiedCombo, bracket: Bracket): boolean {
  const rule = BRACKETS[bracket].twoCardCombos;
  if (!isTwoCard(combo)) return combo.lock && bracket <= 3;
  if (rule === "none") return true;
  return combo.lock && bracket <= 3;
}

/** Whether a combo breaks a bracket's rules. */
export const breaksBracket = (combo: ClassifiedCombo, bracket: Bracket) =>
  comboViolates(combo, bracket);

/** Heuristic 0-100 power score from the signals bracket checkers commonly use. */
function powerScore(deck: Deck, gcCount: number, twoCardCombos: number, sim: SimResult | null) {
  const cards = deck.slots.flatMap((s) => Array(s.qty).fill(s.card) as Card[]);
  const nonland = cards.filter((c) => !c.isLand);
  const avgCmc = nonland.reduce((n, c) => n + c.cmc, 0) / Math.max(1, nonland.length);
  const fastMana = nonland.filter((c) => c.roles.includes("ramp") && c.cmc <= 1).length;
  const tutors = nonland.filter((c) => c.roles.includes("tutor")).length;
  const interaction = nonland.filter((c) =>
    c.roles.some((r) => r === "removal" || r === "counter" || r === "wipe"),
  ).length;
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  const score =
    22 * clamp(gcCount / 6) +
    16 * clamp(twoCardCombos / 2) +
    12 * clamp(fastMana / 6) +
    12 * clamp(tutors / 6) +
    12 * clamp(interaction / 14) +
    14 * clamp((4.2 - avgCmc) / 1.8) +
    12 * clamp(((sim?.commanderOnCurve ?? 50) - 40) / 55);
  return Math.round(score);
}

/** Typical power ranges per bracket, used to place a deck low/mid/high within its bracket. */
const POWER_RANGE: Record<Bracket, [number, number]> = {
  1: [0, 25],
  2: [10, 40],
  3: [30, 65],
  4: [55, 90],
  5: [75, 100],
};

export function assessBracket(
  deck: Deck,
  est: BracketEstimate | null,
  sim: SimResult | null,
  target: Bracket | null,
): BracketAssessment {
  const flags = cardsIn(deck).map((c) => ({ card: c, f: flagsFor(c, est) }));
  const gameChangers = flags.filter((x) => x.f.gameChanger).map((x) => x.card.name);
  const fastMana = flags
    .filter((x) => x.f.gameChanger && x.f.permanentFastMana)
    .map((x) => x.card.name);
  const massLandDenial = flags.filter((x) => x.f.massLandDenial).map((x) => x.card.name);
  const extraTurns = flags.filter((x) => x.f.extraTurn).map((x) => x.card.name);
  const relevantCombos = (est?.combos ?? []).filter((c) => c.relevant);

  const fits = (b: Bracket) => {
    const r = BRACKETS[b];
    return (
      gameChangers.length <= r.gameChangers &&
      fastMana.length <= r.fastManaGameChangers &&
      (r.massLandDenial || massLandDenial.length === 0) &&
      extraTurns.length <= r.extraTurnCards &&
      relevantCombos.every((c) => !breaksBracket(c, b))
    );
  };
  // Brackets 1 and 2 share rules; 1 is about theme/intent, so never infer it automatically.
  let inferred: Bracket = ([2, 3, 4, 5] as const as readonly Bracket[]).find(fits) ?? 5;
  // Spellbook's tag sets a floor (its tags go up to bracket 4).
  if (est?.tag) inferred = higher(inferred, SPELLBOOK_TAG_BRACKET[est.tag] ?? 1);

  const ref = target ?? inferred;
  const rules = BRACKETS[ref];
  const combos: BracketCombo[] = relevantCombos.map((c) => ({
    cards: c.cards,
    produces: c.produces,
    twoCard: isTwoCard(c),
    tag: c.tag,
    earlyPct: earlyPct(c, sim, rules.minTurns),
    url: c.url,
  }));
  const violating = relevantCombos.filter((c) => breaksBracket(c, ref));

  const fastManaDetail =
    rules.fastManaGameChangers === Infinity
      ? `${fastMana.length} (no limit)`
      : rules.fastManaGameChangers === 0
        ? fastMana.length
          ? `${fastMana.join(", ")} (none allowed)`
          : "none allowed"
        : fastMana.length
          ? `${fastMana.length} of ${rules.fastManaGameChangers} allowed (${fastMana.join(", ")})`
          : `0 of ${rules.fastManaGameChangers} allowed`;

  const checks: BracketCheck[] = [
    {
      label: "Game Changers",
      ok: gameChangers.length <= rules.gameChangers,
      detail:
        rules.gameChangers === Infinity
          ? `${gameChangers.length} (no limit)`
          : `${gameChangers.length} of ${rules.gameChangers} allowed`,
    },
    {
      label: "Fast-mana Game Changers",
      ok: fastMana.length <= rules.fastManaGameChangers,
      detail: fastManaDetail,
    },
    {
      label: "Mass land denial",
      ok: rules.massLandDenial || massLandDenial.length === 0,
      detail: massLandDenial.length
        ? massLandDenial.join(", ")
        : rules.massLandDenial
          ? "allowed"
          : "none",
    },
    {
      label: "Extra turns",
      ok: extraTurns.length <= rules.extraTurnCards,
      detail: extraTurns.length
        ? extraTurns.join(", ")
        : rules.extraTurnCards === Infinity
          ? "allowed"
          : "none",
    },
    {
      label: "Two-card combos",
      ok: violating.length === 0,
      detail: violating.length
        ? violating.map((c) => c.cards.join(" + ")).join("; ")
        : rules.twoCardCombos === "none"
          ? "none"
          : "allowed",
    },
  ];

  const power = powerScore(deck, gameChangers.length, combos.filter((c) => c.twoCard).length, sim);
  const [lo, hi] = POWER_RANGE[ref];
  const rel = (power - lo) / (hi - lo);
  return {
    bracket: inferred,
    spellbookTag: est?.tag ?? null,
    gameChangers,
    massLandDenial,
    extraTurns,
    combos,
    power,
    position: rel < 0.34 ? "low" : rel < 0.67 ? "mid" : "high",
    checks,
  };
}
