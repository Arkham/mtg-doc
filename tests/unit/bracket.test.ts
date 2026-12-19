import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BRACKETS,
  assessBracket,
  comboViolates,
  flagsFor,
} from "../../src/server/analysis/bracket.ts";
import { simulate } from "../../src/server/analysis/simulate.ts";
import type { BracketEstimate, ClassifiedCombo } from "../../src/server/sources/spellbook.ts";
import { card, spell, testDeck } from "../support/cards.ts";

const combo = (extra: Partial<ClassifiedCombo> = {}): ClassifiedCombo => ({
  id: "x",
  cards: ["Piece A", "Piece B"],
  produces: ["Infinite mana"],
  definitelyTwoCard: true,
  arguablyTwoCard: false,
  relevant: true,
  lock: false,
  extraTurn: false,
  massLandDenial: false,
  tag: "S",
  url: "https://commanderspellbook.com/combo/x/",
  ...extra,
});

const estimate = (
  flags: Record<string, Partial<ReturnType<typeof flagsFor>>>,
  combos: ClassifiedCombo[] = [],
  tag = "C",
): BracketEstimate => ({
  tag,
  cards: new Map(
    Object.entries(flags).map(([name, f]) => [
      name,
      {
        gameChanger: false,
        permanentFastMana: false,
        massLandDenial: false,
        extraTurn: false,
        banned: false,
        ...f,
      },
    ]),
  ),
  combos,
});

describe("bracket rules table", () => {
  test("matches the official Commander Brackets (December 2026 update)", () => {
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].name),
      ["Exhibition", "Battlecruiser", "Clash", "High-Power", "Unlimited"],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].gameChangers),
      [0, 0, 3, 6, Infinity],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].fastManaGameChangers),
      [0, 0, 0, 3, Infinity],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].minTurns),
      [9, 8, 7, 5, 1],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].extraTurnCards),
      [1, 1, 1, Infinity, Infinity],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].twoCardCombos),
      ["none", "none", "none", "any", "any"],
    );
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((b) => BRACKETS[b].massLandDenial),
      [false, false, false, false, true],
    );
  });
});

describe("comboViolates", () => {
  test("brackets 1-3 allow no two-card combos", () => {
    for (const b of [1, 2, 3] as const) assert.equal(comboViolates(combo(), b), true);
    assert.equal(
      comboViolates(combo({ definitelyTwoCard: false, arguablyTwoCard: true }), 2),
      true,
    );
    assert.equal(comboViolates(combo({ lock: true }), 3), true, "locks");
  });
  test("bracket 4+ allows two-card combos", () => {
    assert.equal(comboViolates(combo(), 4), false);
    assert.equal(comboViolates(combo({ tag: "R" }), 4), false);
    assert.equal(comboViolates(combo(), 5), false);
  });
  test("irrelevant or 3+ card combos only matter when they lock", () => {
    assert.equal(comboViolates(combo({ relevant: false }), 2), false);
    assert.equal(comboViolates(combo({ definitelyTwoCard: false }), 2), false);
    assert.equal(comboViolates(combo({ definitelyTwoCard: false, lock: true }), 2), true);
  });
});

describe("flagsFor", () => {
  test("merges Scryfall's game_changer flag with Spellbook flags by front-face name", () => {
    const gc = card({ name: "Demonic Tutor", gameChanger: true });
    assert.equal(flagsFor(gc, null).gameChanger, true);
    const fast = card({ name: "Mox Diamond", gameChanger: true, gameChangerCategory: "fastmana" });
    assert.equal(flagsFor(fast, null).permanentFastMana, true);
    const mdfc = card({ name: "Front // Back" });
    assert.equal(flagsFor(mdfc, estimate({ Front: { extraTurn: true } })).extraTurn, true);
  });
});

describe("assessBracket", () => {
  test("a plain deck is bracket 2 (bracket 1 is about intent, never inferred)", () => {
    const deck = testDeck(37);
    const a = assessBracket(deck, estimate({}), simulate(deck, 500), null);
    assert.equal(a.bracket, 2);
    assert.ok(a.checks.every((c) => c.ok));
  });

  test("Game Changers set the bracket: 1-3 is bracket 3, 4-6 is bracket 4, 7+ is bracket 5", () => {
    const gcs = (n: number) =>
      Array.from({ length: n }, (_, i) => spell(`GC ${i}`, { gameChanger: true }));
    assert.equal(assessBracket(testDeck(37, gcs(2)), estimate({}), null, null).bracket, 3);
    const four = assessBracket(testDeck(37, gcs(4)), estimate({}), null, 3);
    assert.equal(four.bracket, 4);
    assert.equal(four.checks.find((c) => c.label === "Game Changers")!.ok, false);
    assert.equal(four.gameChangers.length, 4);
    assert.equal(assessBracket(testDeck(37, gcs(6)), estimate({}), null, null).bracket, 4);
    assert.equal(assessBracket(testDeck(37, gcs(7)), estimate({}), null, null).bracket, 5);
  });

  test("fast-mana Game Changers are banned in bracket 3 and capped at 3 in bracket 4", () => {
    const fast = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        spell(`Fast ${i}`, { gameChanger: true, gameChangerCategory: "fastmana" }),
      );
    const one = assessBracket(testDeck(37, fast(1)), estimate({}), null, 3);
    assert.equal(one.bracket, 4);
    assert.equal(one.checks.find((c) => c.label === "Fast-mana Game Changers")!.ok, false);
    assert.equal(assessBracket(testDeck(37, fast(3)), estimate({}), null, null).bracket, 4);
    const four = assessBracket(testDeck(37, fast(4)), estimate({}), null, 4);
    assert.equal(four.bracket, 5);
    assert.equal(four.checks.find((c) => c.label === "Fast-mana Game Changers")!.ok, false);
    assert.equal(four.checks.find((c) => c.label === "Game Changers")!.ok, true);
  });

  test("mass land denial pushes to bracket 5, extra turns to bracket 4", () => {
    const mld = assessBracket(
      testDeck(37, [spell("Armageddon")]),
      estimate({ Armageddon: { massLandDenial: true } }),
      null,
      4,
    );
    assert.equal(mld.bracket, 5);
    assert.deepEqual(mld.massLandDenial, ["Armageddon"]);
    assert.equal(mld.checks.find((c) => c.label === "Mass land denial")!.ok, false);
    const turns = assessBracket(
      testDeck(37, [spell("Time Warp"), spell("Temporal Manipulation")]),
      estimate({
        "Time Warp": { extraTurn: true },
        "Temporal Manipulation": { extraTurn: true },
      }),
      null,
      3,
    );
    assert.equal(turns.bracket, 4);
    assert.equal(turns.extraTurns.length, 2);
    assert.equal(turns.checks.find((c) => c.label === "Extra turns")!.ok, false);
  });

  test("two-card combos are not allowed below bracket 4", () => {
    const deck = testDeck(37, [spell("Piece A"), spell("Piece B")]);
    const sim = simulate(deck, 2000, 1, [["Piece A", "Piece B"]]);
    const a = assessBracket(deck, estimate({}, [combo()]), sim, 3);
    assert.equal(a.combos.length, 1);
    assert.equal(a.combos[0].twoCard, true);
    assert.equal(typeof a.combos[0].earlyPct, "number");
    assert.equal(a.bracket, 4, "a two-card combo can't be bracket 3");
    assert.equal(a.checks.find((c) => c.label === "Two-card combos")!.ok, false);
  });

  test("Spellbook's overall tag is a floor", () => {
    const a = assessBracket(testDeck(37), estimate({}, [], "R"), null, null);
    assert.equal(a.bracket, 4);
    assert.equal(a.spellbookTag, "R");
  });

  test("reports power and position within the target bracket", () => {
    const a = assessBracket(testDeck(37), estimate({}), null, 4);
    assert.ok(a.power >= 0 && a.power <= 100);
    assert.equal(a.position, "low", "a pile of 2-drops is low for bracket 4");
  });
});
