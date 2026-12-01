import type { Card, Color, DeckEntry, DecklistCard, Role, RoleCount } from "../../shared/types.ts";
import { COLORS } from "../../shared/types.ts";
import { ROLE_TARGETS } from "./roles.ts";

interface DeckSlot {
  card: Card;
  qty: number;
}

export interface Deck {
  commanders: Card[];
  slots: DeckSlot[];
}

/** The deck's cards, commanders first, one per slot. */
export const cardsIn = (deck: Deck): Card[] => [
  ...deck.commanders,
  ...deck.slots.map((s) => s.card),
];

/** The names of the deck's cards, commanders included. */
export const namesIn = (deck: Deck) => new Set(cardsIn(deck).map((c) => c.name));

/** Every distinct card in some decks, commanders included. */
export function cardsOf(...decks: Deck[]): Card[] {
  return [...new Map(decks.flatMap(cardsIn).map((c) => [c.name, c])).values()];
}

/** Takes one copy of `out` out of the deck and puts one of `inCard` in, in place. */
export function moveCard(deck: Deck, out: Card, inCard: Card) {
  const slot = deck.slots.find((s) => s.card.name === out.name);
  if (slot && --slot.qty === 0) deck.slots.splice(deck.slots.indexOf(slot), 1);
  const existing = deck.slots.find((s) => s.card.name === inCard.name);
  if (existing) existing.qty++;
  else deck.slots.push({ card: inCard, qty: 1 });
}

/** The main deck's cards inside the color identity: what Commander Spellbook is asked about. */
export const mainInIdentity = (deck: Deck, identity: Color[]) =>
  deck.slots
    .filter((s) => s.card.colorIdentity.every((c) => identity.includes(c)))
    .map((s) => s.card.name);

/** The commanders with their rules text, for prompts. */
export const commanderText = (deck: Deck) =>
  deck.commanders
    .map((c) => `${c.name} (${c.manaCost}) — ${c.typeLine}\n${c.oracleText}`)
    .join("\n\n");

/** Cards by name, and a double-faced card by each face's name too (lists often name only the front). */
export function byName(cards: Iterable<Card>, key = (name: string) => name): Map<string, Card> {
  const out = new Map<string, Card>();
  for (const card of cards)
    for (const name of [card.name, ...card.name.split(" // ")]) out.set(key(name), card);
  return out;
}

export const identityOf = (commanders: Card[]): Color[] => {
  const set = new Set(commanders.flatMap((c) => c.colorIdentity));
  return COLORS.filter((c) => set.has(c));
};

export const totalCards = (deck: Deck) =>
  deck.commanders.length + deck.slots.reduce((n, s) => n + s.qty, 0);

export const totalPrice = (deck: Deck) =>
  Math.round(
    [...deck.commanders.map((card) => ({ card, qty: 1 })), ...deck.slots].reduce(
      (n, s) => n + (s.card.priceUsd ?? 0) * s.qty,
      0,
    ) * 100,
  ) / 100;

export const toEntries = (deck: Deck): DeckEntry[] =>
  deck.slots.map((s) => ({ name: s.card.name, qty: s.qty }));

export function cloneDeck(deck: Deck): Deck {
  return { commanders: [...deck.commanders], slots: deck.slots.map((s) => ({ ...s })) };
}

export function countRoles(deck: Deck, isCommander: boolean): RoleCount[] {
  const counts = new Map<Role, number>();
  for (const s of deck.slots)
    for (const r of s.card.roles) counts.set(r, (counts.get(r) ?? 0) + s.qty);
  const roles: Role[] = [
    "land",
    "ramp",
    "draw",
    "removal",
    "wipe",
    "counter",
    "tutor",
    "protection",
    "recursion",
    "wincon",
    "other",
  ];
  return roles.map((role) => ({
    role,
    count: counts.get(role) ?? 0,
    target: isCommander ? (ROLE_TARGETS[role] ?? null) : null,
  }));
}

const GROUPS = [
  "Creature",
  "Planeswalker",
  "Battle",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Land",
];

function typeGroup(card: Card): string {
  const front = card.typeLine.split(" // ")[0];
  return GROUPS.find((g) => new RegExp(`\\b${g}\\b`).test(front)) ?? "Other";
}

export function toDecklist(deck: Deck, initial: Deck): DecklistCard[] {
  const before = new Map(initial.slots.map((s) => [s.card.name, s.qty]));
  const all = [
    ...deck.commanders.map((card) => ({ card, qty: 1, group: "Commander" })),
    ...deck.slots.map((s) => ({ ...s, group: typeGroup(s.card) })),
  ];
  return all.map(({ card, qty, group }) => ({
    name: card.name,
    manaCost: card.manaCost,
    qty,
    group,
    cmc: card.cmc,
    image: card.image,
    scryfallUri: card.scryfallUri,
    priceUsd: card.priceUsd,
    isNew: group !== "Commander" && !before.has(card.name),
    delta: group === "Commander" ? 0 : qty - (before.get(card.name) ?? 0),
  }));
}
