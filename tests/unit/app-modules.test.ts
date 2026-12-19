import "../support/env.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { Plan } from "../../src/server/analysis/optimizer.ts";
import {
  applyPlan,
  fixLandCount,
  mergeSwaps,
  rebalanceBasics,
} from "../../src/server/analysis/optimizer.ts";
import { analyzeMana } from "../../src/server/analysis/mana.ts";
import { moveCard } from "../../src/server/analysis/deck.ts";
import { config } from "../../src/server/config.ts";
import { recognizeText } from "../../src/server/ocr.ts";
import {
  createDeckFolder,
  byBracket,
  listDecks,
  readDeckFile,
  readMeta,
  readReport,
  writeDeck,
} from "../../src/server/storage.ts";
import type { DeckSummary, OptimizeOptions } from "../../src/shared/types.ts";
import { collectWishlist } from "../../src/server/analysis/wishlist.ts";
import { withoutSuggestionCounts } from "../../src/server/publish.ts";
import { card, forest, solverCard, spell, swamp, testDeck } from "../support/cards.ts";

const OPTIONS: OptimizeOptions = {
  maxSwaps: 10,
  budgetPerCard: null,
  budgetTotal: null,
  bracket: null,
  tone: "max",
  locked: [],
  webResearch: false,
};

const plan = (swaps: Plan["swaps"]): Plan => ({ strategy: "", themes: [], swaps });

describe("applyPlan", () => {
  test("applies valid swaps and skips invalid ones with warnings", async () => {
    const deck = testDeck(37, [spell("Pet"), spell("Weak")]);
    const good = spell("Good");
    const blue = spell("Blue", { colorIdentity: ["U"] });
    const pricey = spell("Pricey", { priceUsd: 99 });
    const r = await applyPlan(
      deck,
      plan([
        { out: "Weak", in: "Good", category: "synergy", reason: "better" },
        { out: "Not In Deck", in: "Good", category: "other", reason: "" },
        { out: "Pet", in: "Good", category: "other", reason: "" },
        { out: "Filler 0", in: "Blue", category: "other", reason: "" },
        { out: "Filler 1", in: "Pricey", category: "other", reason: "" },
        { out: "Filler 2", in: "Good", category: "other", reason: "" },
        { out: "Filler 3", in: "Blocked", category: "other", reason: "" },
      ]),
      ["B", "G"],
      [good, blue, pricey, spell("Blocked")].map((c) => solverCard(c, 0.5)),
      { ...OPTIONS, locked: ["Pet"], budgetPerCard: 10 },
      (c) => (c.name === "Blocked" ? "bracket rule" : null),
      new Map([["Weak", [good, spell("Alt 1"), spell("Alt 2")]]]),
    );
    assert.deepEqual(
      r.swaps.map((s) => `${s.out}->${s.in}`),
      ["Weak->Good"],
    );
    assert.deepEqual(
      r.swaps[0].alternatives?.map((a) => a.name),
      ["Alt 1", "Alt 2"],
    );
    const warnings = r.warnings.join("\n");
    for (const w of [
      "not in the deck",
      "is locked",
      "not legal",
      "over budget",
      "already in the deck",
      "bracket rule",
    ]) {
      assert.match(warnings, new RegExp(w));
    }
    assert.equal(
      r.deck.slots.reduce((n, s) => n + s.qty, 0),
      99,
    );
    assert.equal(
      deck.slots.some((s) => s.card.name === "Good"),
      false,
      "input deck is not mutated",
    );
  });
});

describe("moveCard", () => {
  test("a card coming back joins its own slot, and a card going out leaves none behind", () => {
    // Undoing a swap that cut a basic once gave the deck a second Forest slot, a report that
    // lists Forest twice and refuses to save.
    const piece = spell("Combo Piece");
    const deck = testDeck(2, [piece]);
    moveCard(deck, piece, forest);
    const slots = deck.slots.filter((s) => s.card.name === "Forest" || s.card === piece);
    assert.deepEqual(
      slots.map((s) => [s.card.name, s.qty]),
      [["Forest", 2]],
    );
  });
});

describe("mana base fixes", () => {
  const basics = new Map([
    ["Forest", forest],
    ["Swamp", swamp],
  ]);

  test("fixLandCount adds lands to a land-light deck without cutting short roles", () => {
    const removal = spell("Removal", { oracleText: "Destroy target creature." });
    const deck = testDeck(31, [removal]);
    const scored = deck.slots
      .filter((s) => !s.card.isLand)
      .map((s) => solverCard(s.card, s.card.name === "Removal" ? 0 : 0.2));
    const r = fixLandCount(
      deck,
      ["B", "G"],
      scored,
      [],
      null,
      new Set(["Cmdr"]),
      new Set(),
      4,
      basics,
    );
    assert.ok(r.swaps.length >= 3);
    assert.ok(r.swaps.every((s) => s.inCard?.isLand && s.category === "mana"));
    assert.ok(!r.swaps.some((s) => s.out === "Removal"), "removal is short, so keep it");
    assert.ok(analyzeMana(r.deck, null).landCount > 31);
  });

  test("rebalanceBasics shifts basics toward the color that's short", () => {
    const blackHeavy = Array.from({ length: 30 }, (_, i) =>
      spell(`Black ${i}`, { manaCost: "{B}{B}", colorIdentity: ["B"] }),
    );
    const deck = {
      ...testDeck(36, blackHeavy),
      slots: [
        { card: forest, qty: 30 },
        { card: swamp, qty: 6 },
        ...blackHeavy.map((card) => ({ card, qty: 1 })),
        ...Array.from({ length: 33 }, (_, i) => ({ card: spell(`G ${i}`), qty: 1 })),
      ],
    };
    const before = analyzeMana(deck, null).colors.find((c) => c.color === "B")!.landSources;
    const r = rebalanceBasics(deck, ["B", "G"], null, new Set(), basics);
    const after = analyzeMana(r.deck, null).colors.find((c) => c.color === "B")!.landSources;
    assert.ok(after > before);
    assert.ok(r.swaps.every((s) => s.out === "Forest" && s.in === "Swamp"));
  });

  test("rebalanceBasics counts mana rocks as sources, so it moves fewer basics", () => {
    const blackHeavy = Array.from({ length: 30 }, (_, i) =>
      spell(`Black ${i}`, { manaCost: "{B}{B}", colorIdentity: ["B"] }),
    );
    const rocks = Array.from({ length: 20 }, (_, i) =>
      card({
        name: `Black Rock ${i}`,
        typeLine: "Artifact",
        cmc: 2,
        oracleText: "{T}: Add {B}.",
        producedMana: ["B"],
      }),
    );
    const deckWith = (extra: typeof rocks) => ({
      ...testDeck(36),
      slots: [
        { card: forest, qty: 30 },
        { card: swamp, qty: 6 },
        ...[...blackHeavy, ...extra].map((card) => ({ card, qty: 1 })),
        ...Array.from({ length: 33 - extra.length }, (_, i) => ({ card: spell(`G ${i}`), qty: 1 })),
      ],
    });
    const plain = rebalanceBasics(deckWith([]), ["B", "G"], null, new Set(), basics);
    const withRocks = rebalanceBasics(deckWith(rocks), ["B", "G"], null, new Set(), basics);
    assert.ok(withRocks.swaps.length < plain.swaps.length);
  });

  test("mergeSwaps collapses basic-land chains and drops no-ops", () => {
    const merged = mergeSwaps([
      { out: "Rogue's Passage", in: "Swamp", category: "mana", reason: "a." },
      { out: "Swamp", in: "Forest", category: "mana", reason: "b." },
      { out: "Forest", in: "Rogue's Passage", category: "mana", reason: "c." },
    ]);
    assert.equal(merged.length, 0);
  });
});

describe("storage", () => {
  test("creates suffixed folders, writes and lists decks", async () => {
    const meta = (slug: string) => ({
      slug,
      format: "commander" as const,
      commanders: ["Cmdr"],
      deckName: null,
      createdAt: new Date().toISOString(),
      options: OPTIONS,
      image: null,
    });
    const a = await createDeckFolder("Atraxa, Praetors' Voice");
    const b = await createDeckFolder("Atraxa, Praetors' Voice");
    assert.equal(a, "atraxa-praetors-voice");
    assert.equal(b, "atraxa-praetors-voice-2");
    await writeDeck(
      meta(a),
      [{ name: "Sol Ring", qty: 1 }],
      [{ name: "photo.jpg", data: Buffer.from("x") }],
    );
    assert.equal((await readMeta(a)).commanders[0], "Cmdr");
    assert.match(await readDeckFile(a, "initial.txt"), /Commander\n1 Cmdr\n\nDeck\n1 Sol Ring/);
    assert.ok(fs.existsSync(path.join(config.decksDir, a, "uploads", "photo.jpg")));
    assert.equal(await readReport(a), null);
    const listed = await listDecks();
    assert.ok(listed.some((d) => d.slug === a && !d.hasReport));
    assert.deepEqual(
      listed.find((d) => d.slug === a)!.cards,
      ["Cmdr", "Sol Ring"],
      "the card search sees the deck as submitted, commander included",
    );
    assert.ok(!listed.some((d) => d.slug === b), "folders without deck.json are ignored");
  });

  test("lists decks by descending bracket, with decks not analyzed yet ahead of them", () => {
    const deck = (slug: string, createdAt: string, bracket?: number, power?: number) =>
      ({ slug, createdAt, bracket, power }) as DeckSummary;
    const sorted = [
      deck("b5", "2024-01", 5, 80),
      deck("new", "2024-01"),
      deck("b2", "2024-01", 2, 20),
      deck("b4-low", "2024-01", 4, 40),
      deck("b4-high-old", "2024-01", 4, 60),
      deck("b4-high-new", "2024-02", 4, 60),
      deck("b3", "2024-02", 3, 50),
      deck("newer", "2024-02"),
    ].sort(byBracket);
    assert.deepEqual(
      sorted.map((d) => d.slug),
      ["newer", "new", "b5", "b4-high-new", "b4-high-old", "b4-low", "b3", "b2"],
    );
  });

  test("the wishlist counts each card once per deck whose swaps bring it in", () => {
    const preview = (priceUsd: number | null) => ({ image: null, scryfallUri: "", priceUsd });
    const deck = (slug: string, wishlist?: DeckSummary["wishlist"]) =>
      ({ slug, commanders: [slug], wishlist }) as DeckSummary;
    const decks = [
      deck("a", { "Sol Ring": preview(null), "Birds of Paradise": preview(9) }),
      deck("b", { "Sol Ring": preview(2), Arcane: preview(1) }),
      deck("c"),
      deck("d", { "Sol Ring": preview(3), "Birds of Paradise": preview(8) }),
    ];
    assert.deepEqual(
      collectWishlist(decks).map((w) => [w.name, w.priceUsd, w.decks.map((d) => d.slug)]),
      [
        ["Sol Ring", 2, ["a", "b", "d"]],
        ["Birds of Paradise", 9, ["a", "d"]],
        ["Arcane", 1, ["b"]],
      ],
    );
    assert.equal(
      withoutSuggestionCounts(decks[0]).wishlist,
      undefined,
      "a deck published without suggestions wishes for nothing",
    );
  });

  test("rejects path traversal in slugs", async () => {
    await assert.rejects(readMeta("../etc"), /Invalid deck slug/);
  });
});

describe("ocr", () => {
  test("recognizeText finds the commander, flags off-color cards and the count", async () => {
    const text = fs.readFileSync(
      path.resolve(import.meta.dirname, "../fixtures/decks/lathril-overpowered.txt"),
      "utf8",
    );
    const r = await recognizeText(text);
    assert.equal(r.format, "commander");
    assert.deepEqual(r.commanders, ["Lathril, Blade of the Elves"]);
    assert.equal(r.commanderCards[0].name, "Lathril, Blade of the Elves");
    assert.equal(r.entries.reduce((n, e) => n + e.qty, 0) + 1, 100);
    assert.ok(r.notes.some((n) => n.includes("Divination") && n.includes("color identity")));
    assert.ok(r.entries.every((e) => e.status === "exact"));
  });

  test("recognizeText warns when the list isn't 100 cards", async () => {
    const r = await recognizeText("Commander\n1 Lathril, Blade of the Elves\n\nDeck\n1 Sol Ring");
    assert.ok(r.notes.some((n) => n.includes("needs exactly 100")));
  });
});

describe("agent pages", () => {
  test("deck pages render the report as plain HTML, never raw HTML from the model", async () => {
    const { deckPage, llmsTxt } = await import("../../src/server/agent-pages.ts");
    const summary: DeckSummary = {
      slug: "x",
      commanders: ["Some <Commander>"],
      colorIdentity: null,
      format: "commander",
      createdAt: "",
      hasReport: true,
      image: null,
      bracket: 3,
      gameChangerCount: 1,
      landCount: 36,
      rampCount: 10,
      avgManaValue: 3.21,
      swapCount: 2,
      targetBracket: 2,
      cards: [],
      wishlist: { "Sol Ring": { image: null, scryfallUri: "", priceUsd: 1.5 } },
    };
    const shell =
      '<html><head><title>mtg doc</title><script type="module" src="./assets/app.js"></script></head><body><div id="root"></div></body></html>';
    const page = deckPage(
      shell,
      "../../",
      summary,
      { themes: ["Tokens"] } as never,
      "# Title\n\nA plan <script>alert(1)</script> with **bold**.\n\n<img src=x onerror=alert(1)>\n",
    );
    const root = page.split('<div id="root">')[1];
    assert.doesNotMatch(root, /<script|<img/);
    assert.match(root, /&lt;script&gt;/);
    assert.match(root, /<strong>bold<\/strong>/);
    assert.match(page, /<title>Some &lt;Commander&gt; · mtg doc<\/title>/);
    // The app shell boots from the page, with relative URLs pinned to the site root.
    assert.match(page, /<head>\s*<base href="..\/..\/" \/>/);
    assert.equal(page.match(/<script/g)!.length, 1);
    assert.match(
      llmsTxt([summary]),
      /bracket 3, 1 Game Changer, 36 lands, 10 ramp, average mana value 3.21, 2 suggested swaps for bracket 2/,
    );
    assert.match(
      llmsTxt([summary]),
      /## Wishlist\n\n.*\n\n- Sol Ring \(\$1\.50, 1 deck\): \[Some <Commander>\]\(decks\/x\/optimized\/\)/,
    );
  });
});
