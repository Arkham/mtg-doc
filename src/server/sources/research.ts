import type { Research } from "../../shared/types.ts";
import { config } from "../config.ts";
import { webSearch } from "../llm.ts";
import { refsIn } from "../../shared/card-refs.ts";
import { CARD_REFS_RULE } from "../analysis/prose.ts";

/** Host name for an inline link, without the www. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Makes bare URLs in the model's research markdown proper links the UI can open. */
function linkify(text: string): string {
  return text.replace(/(?<!\]\()https?:\/\/[^\s<>()]+[^\s<>().,;:!?]/g, (url) => {
    const label = hostOf(url);
    return `[${label}](${url})`;
  });
}

const SECTION =
  /strateg|archetype|main build|synerg|key (cards|engines)|engines|combo|mistake|underperform|mana base/i;

const sectionTitle = (raw: string): string => {
  const t = raw
    .replace(/^\d+\.\s*/, "")
    .replace(/:$/, "")
    .trim();
  const key = t.toLowerCase();
  if (/strateg|archetype|main build/.test(key)) return "Main strategies";
  if (/synerg|key (cards|engines)|engines/.test(key)) return "Key cards and engines";
  if (/combo/.test(key)) return "Popular combos";
  if (/mistake|underperform/.test(key)) return "Common mistakes and underperformers";
  if (/mana base/.test(key)) return "Mana base";
  return t;
};

/**
 * Tidies the research brief so it renders as clean markdown: drops provider preamble, turns
 * numbered/bold section labels into headings and links bare source URLs.
 */
export function cleanResearchMarkdown(text: string): string {
  const raw = text.replace(/\r\n?/g, "\n").trim().split("\n");
  const numbered = (line: string) => /^\s*\d+\.\s+([^:\n]{2,80}?):\s*(.*)$/.exec(line);
  const isHeading = (line: string) => {
    const n = numbered(line);
    return (
      /^#{1,6}\s+\S/.test(line) ||
      /^\s*(?:\d+\.\s*)?\*\*[^*\n]+\*\*(?:\s*:|:\s*.*|\s*)$/.test(line) ||
      Boolean(n && SECTION.test(n[1]))
    );
  };
  const first = raw.findIndex(isHeading);
  let lines = first > 0 ? raw.slice(first) : raw;
  const title = lines[0]?.trim() ?? "";
  if (/^#{1,6}\s+/.test(title) && !SECTION.test(title)) {
    let skip = 1;
    while (skip < lines.length && !lines[skip].trim()) skip++;
    lines = lines.slice(skip);
  }
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    const md = /^#{1,6}\s+(.*)$/.exec(trimmed);
    if (md) {
      out.push(`### ${sectionTitle(md[1])}`, "");
      continue;
    }
    const num = numbered(line);
    if (num && SECTION.test(num[1])) {
      out.push(`### ${sectionTitle(num[1])}`, "");
      if (num[2].trim()) out.push(linkify(num[2].trim()), "");
      continue;
    }
    const bold = /^\s*(?:\d+\.\s*)?\*\*([^*]+?)\*\*\s*:?\s*(.*)$/.exec(line);
    if (
      bold &&
      (trimmed.endsWith("**") || /\*\*\s*:/.test(line) || /^\s*\d+\.\s*\*\*/.test(line))
    ) {
      out.push(`### ${sectionTitle(bold[1])}`, "");
      if (bold[2].trim()) out.push(linkify(bold[2].trim()), "");
      continue;
    }
    out.push(linkify(line.replace(/^[\s]*[\u2013\u2014\u2022]\s+/, "- ")));
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Web research via the Responses API web_search tool; null when disabled. */
export async function researchCommander(commanders: string[]): Promise<Research | null> {
  if (!config.llm.webSearch) return null;
  const who = commanders.join(" + ");
  const { text, citations } = await webSearch(
    `Search the web (EDHREC, Commander Spellbook, MTGGoldfish, Moxfield, Command Zone, Card Kingdom blog, etc.) for current Commander/EDH deckbuilding advice for ${who}.
Report concisely:
1. The main strategies/archetypes people build around this commander.
2. Key synergy cards and engines (name specific cards).
3. Popular combos (exact card names and what they produce).
4. Common mistakes or cards that underperform in this deck.
5. Mana base advice specific to this commander.
Use exact Magic card names. ${CARD_REFS_RULE}`,
    `${who} Commander EDH deck guide combos mana base`,
  );
  const cards = [...new Set(refsIn(text))].filter((n) => !commanders.includes(n));
  return { summary: cleanResearchMarkdown(text), cardsMentioned: cards, sources: citations };
}
