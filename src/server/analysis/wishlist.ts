import type { DeckSummary } from "../../shared/types.ts";

export interface Wish {
  name: string;
  priceUsd: number | null;
  /** The decks whose suggested swaps bring the card in, one copy each. */
  decks: DeckSummary[];
}

/** Every card the decks' suggested swaps bring in, wanted by the most decks first. */
export function collectWishlist(decks: DeckSummary[]): Wish[] {
  const wishes = new Map<string, Wish>();
  for (const deck of decks)
    for (const [name, preview] of Object.entries(deck.wishlist ?? {})) {
      const wish = wishes.get(name) ?? { name, priceUsd: null, decks: [] };
      wish.priceUsd ??= preview.priceUsd ?? null;
      wish.decks.push(deck);
      wishes.set(name, wish);
    }
  return [...wishes.values()].sort(
    (a, b) => b.decks.length - a.decks.length || a.name.localeCompare(b.name),
  );
}
