import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  analyzeMana,
  landColors,
  pipsOf,
  rampSource,
  recommendedLandCount,
} from "../../src/server/analysis/mana.ts";
import type { Card } from "../../src/shared/types.ts";
import { card, commander, forest, spell, swamp, testDeck } from "../support/cards.ts";

describe("pipsOf", () => {
  test("counts plain, hybrid, phyrexian and twobrid symbols", () => {
    assert.deepEqual(pipsOf("{2}{W}{W}{U/B}{G/P}"), { W: 2, U: 0.5, B: 0.5, R: 0, G: 0.5 });
    assert.deepEqual(pipsOf("{2/R}{X}{C}"), { W: 0, U: 0, B: 0, R: 0.5, G: 0 });
    assert.deepEqual(pipsOf(""), { W: 0, U: 0, B: 0, R: 0, G: 0 });
  });
});

describe("landColors", () => {
  test("uses produced mana filtered to the color identity", () => {
    const tower = card({
      name: "Command Tower",
      isLand: true,
      producedMana: ["W", "U", "B", "R", "G"],
    });
    assert.deepEqual(landColors(tower, ["B", "G"]), ["B", "G"]);
  });

  test("fetch lands produce what they can find", () => {
    const wilds = card({
      name: "Evolving Wilds",
      isLand: true,
      oracleText:
        "{T}, Sacrifice Evolving Wilds: Search your library for a basic land card, put it onto the battlefield tapped.",
    });
    assert.deepEqual(landColors(wilds, ["B", "G"]), ["B", "G"]);
    const catacombs = card({
      name: "Verdant Catacombs",
      isLand: true,
      oracleText:
        "{T}, Pay 1 life, Sacrifice Verdant Catacombs: Search your library for a Swamp or Forest card, put it onto the battlefield.",
    });
    assert.deepEqual(landColors(catacombs, ["W", "B", "G"]).sort(), ["B", "G"]);
  });

  test("colorless utility lands produce nothing in-identity", () => {
    const passage = card({ name: "Rogue's Passage", isLand: true, producedMana: ["C"] });
    assert.deepEqual(landColors(passage, ["B", "G"]), []);
  });
});

describe("recommendedLandCount", () => {
  test("follows the curve and cheap acceleration, clamped to sane bounds", () => {
    assert.ok(recommendedLandCount(2.5, 12, null) < recommendedLandCount(4, 4, null));
    assert.equal(recommendedLandCount(0, 60, null), 30);
    assert.equal(recommendedLandCount(9, 0, null), 42);
  });

  test("blends with EDHREC's average when available", () => {
    const solo = recommendedLandCount(3.5, 8, null);
    assert.equal(
      recommendedLandCount(3.5, 8, 30),
      Math.round((31.42 + 3.13 * 3.5 - 0.28 * 8 + 30) / 2),
    );
    assert.ok(recommendedLandCount(3.5, 8, 30) < solo);
  });
});

describe("analyzeMana", () => {
  test("flags short land counts and low ramp", () => {
    const mana = analyzeMana(testDeck(30), null);
    assert.equal(mana.landCount, 30);
    assert.ok(mana.issues.some((i) => i.startsWith("Only 30 lands")));
    assert.ok(mana.issues.some((i) => i.includes("ramp")));
  });

  test("tracks color sources, tapped and colorless lands", () => {
    const tapped = card({
      name: "Golgari Guildgate",
      isLand: true,
      entersTapped: true,
      producedMana: ["B", "G"],
    });
    const passage = card({ name: "Rogue's Passage", isLand: true, producedMana: ["C"] });
    const deck = testDeck(35, [tapped, passage]);
    const mana = analyzeMana(deck, null);
    assert.equal(mana.landCount, 37);
    assert.deepEqual(mana.tappedLands, ["Golgari Guildgate"]);
    assert.deepEqual(mana.colorlessLands, ["Rogue's Passage"]);
    const g = mana.colors.find((c) => c.color === "G")!;
    assert.equal(g.landSources, 18 + 1);
    assert.ok(g.pipShare > 0.5, "filler spells are all green");
    assert.equal(mana.basics.Forest, 18);
    assert.equal(mana.basics.Swamp, 17);
  });

  test("counts MDFC lands as half a land", () => {
    const mdfc = spell("Turntimber Symbiosis", { isMdfcLand: true, cmc: 7 });
    const mana = analyzeMana(
      {
        commanders: [commander],
        slots: [
          { card: forest, qty: 18 },
          { card: swamp, qty: 17 },
          { card: mdfc, qty: 1 },
        ],
      },
      null,
    );
    assert.equal(mana.mdfcLands, 1);
  });
});

const rock = (name: string, extra: Partial<Card> & { oracleText: string }) =>
  card({ name, typeLine: "Artifact", cmc: 2, ...extra });

const signet = rock("Golgari Signet", {
  oracleText: "{1}, {T}: Add {B}{G}.",
  producedMana: ["B", "G"],
});
const birds = card({
  name: "Birds of Paradise",
  typeLine: "Creature — Bird",
  cmc: 1,
  oracleText: "Flying\n{T}: Add one mana of any color.",
  producedMana: ["W", "U", "B", "R", "G"],
});
const ingot = rock("Darksteel Ingot", {
  cmc: 3,
  oracleText: "Indestructible\n{T}: Add one mana of any color.",
  producedMana: ["W", "U", "B", "R", "G"],
});
const farseek = card({
  name: "Nature's Lore",
  typeLine: "Sorcery",
  cmc: 2,
  oracleText:
    "Search your library for a Forest card, put that card onto the battlefield, then shuffle.",
});

describe("rampSource", () => {
  test("counts cheap rocks and land ramp as three-fourths of a land, dorks as half", () => {
    assert.deepEqual(rampSource(signet, ["B", "G"]), { colors: ["B", "G"], share: 0.75 });
    assert.deepEqual(rampSource(birds, ["B", "G"]), { colors: ["B", "G"], share: 0.5 });
    assert.deepEqual(rampSource(farseek, ["B", "G"]), { colors: ["G"], share: 0.75 });
    assert.deepEqual(rampSource(ingot, ["B", "G"]), { colors: ["B", "G"], share: 0.375 });
  });

  test("ignores pricey ramp, one-shot mana and cost reducers", () => {
    const thran = rock("Gilded Lotus", {
      cmc: 5,
      oracleText: "{T}: Add three mana of any one color.",
      producedMana: ["W", "U", "B", "R", "G"],
    });
    const petal = rock("Lotus Petal", {
      cmc: 0,
      oracleText: "{T}, Sacrifice Lotus Petal: Add one mana of any color.",
      producedMana: ["W", "U", "B", "R", "G"],
    });
    const tithe = card({
      name: "Smothering Tithe",
      typeLine: "Enchantment",
      cmc: 4,
      oracleText:
        "Whenever an opponent draws a card, that player may pay {2}. If they don't, you create a Treasure token.",
      producedMana: ["W", "U", "B", "R", "G"],
    });
    const altar = rock("Phyrexian Altar", {
      cmc: 3,
      oracleText: "Sacrifice a creature: Add one mana of any color.",
      producedMana: ["W", "U", "B", "R", "G"],
      roles: ["ramp"],
    });
    for (const c of [thran, petal, tithe, altar])
      assert.equal(rampSource(c, ["B", "G"]).share, 0, c.name);
  });
});

describe("analyzeMana counts ramp toward color sources", () => {
  const blackHeavy = Array.from({ length: 20 }, (_, i) =>
    spell(`Black ${i}`, { manaCost: "{1}{B}{B}", cmc: 3, colorIdentity: ["B"] }),
  );
  const ramp = [signet, birds, farseek, ingot];
  const deckWith = (extra: Card[]) => ({
    commanders: [commander],
    slots: [
      { card: forest, qty: 24 },
      { card: swamp, qty: 12 },
      ...[...blackHeavy, ...extra].map((card) => ({ card, qty: 1 })),
      ...Array.from({ length: 43 - extra.length }, (_, i) => ({
        card: spell(`Filler ${i}`),
        qty: 1,
      })),
    ],
  });

  test("rocks and dorks add their shares to the color's sources", () => {
    const b = analyzeMana(deckWith(ramp), null).colors.find((c) => c.color === "B")!;
    assert.equal(b.landSources, 12);
    assert.deepEqual(b.rampSources, [
      { name: "Golgari Signet", share: 0.75 },
      { name: "Birds of Paradise", share: 0.5 },
      { name: "Darksteel Ingot", share: 0.375 },
    ]);
    assert.equal(b.sources, Math.round(12 + 0.75 + 0.5 + 0.375));
    const g = analyzeMana(deckWith(ramp), null).colors.find((c) => c.color === "G")!;
    assert.equal(g.sources, Math.round(24 + 0.75 + 0.5 + 0.75 + 0.375));
  });

  test("a color short on lands is less short once rocks make it", () => {
    const plain = analyzeMana(deckWith([]), null).colors.find((c) => c.color === "B")!;
    const rocks = Array.from({ length: 4 }, (_, i) =>
      rock(`Black Rock ${i}`, { oracleText: "{T}: Add {B}.", producedMana: ["B"] }),
    );
    const helped = analyzeMana(deckWith(rocks), null).colors.find((c) => c.color === "B")!;
    assert.equal(helped.sources, plain.sources + 3);
    assert.equal(helped.targetSources, plain.targetSources);
  });
});
