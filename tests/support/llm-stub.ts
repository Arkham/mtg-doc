import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Minimal Responses API stand-in. It answers like a cooperative model: accepts the solver's
 * proposals (plus one invalid swap to exercise validation), returns vision and research results.
 */
export interface LlmStub {
  url: string;
  requests: { body: Record<string, unknown>; text: string }[];
  close: () => Promise<void>;
}

const message = (text: string, annotations: unknown[] = []) => ({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text, annotations }] }],
});

/** Verification answers by card: confirmed, unsure-but-yes, and a hallucination to reject. */
const DECISIONS: Record<string, number> = {
  "Lightning Greaves": 0.92,
  Divination: 0.7,
  Counterspell: 0.05,
};

/** Synergies the stub proposes but a second check rejects. */
const FAKE_INTERACTION = "Stub: not a real interaction.";
/** Contradictions the stub reports: one a second check confirms, one it rejects. */
const REAL_CONTRADICTION = "Stub: says Forest is cut, but the deck keeps it.";
const FAKE_CONTRADICTION = "Stub: an invented contradiction.";

function decisions(body: Record<string, unknown>) {
  const questions = body.questions as { name: string; instructions: string }[];
  const context = JSON.stringify(body.input);
  return {
    answers: questions.map((q) => {
      if (q.name === "confirms")
        return {
          type: "predicate",
          name: q.name,
          probability: /The user replied: \\"(yes|go ahead)/i.test(context) ? 0.95 : 0.1,
        };
      if (q.name === "reoptimize")
        return {
          type: "predicate",
          name: q.name,
          probability: /remove 3 Forest/.test(context) ? 0.9 : 0.2,
        };
      if (q.instructions.includes(REAL_CONTRADICTION) || q.instructions.includes("corrected."))
        return { type: "predicate", name: q.name, probability: 0.9 };
      if (q.instructions.includes(FAKE_CONTRADICTION) || q.instructions.includes("Stub rewrite"))
        return { type: "predicate", name: q.name, probability: 0.08 };
      if (q.instructions.includes(FAKE_INTERACTION))
        return { type: "predicate", name: q.name, probability: 0.08 };
      const card = Object.keys(DECISIONS).find((c) => q.instructions.includes(`"${c}"`));
      return { type: "predicate", name: q.name, probability: card ? DECISIONS[card] : 0.5 };
    }),
  };
}

const CONTENT_FILTER = {
  status: 400,
  body: {
    error: {
      message:
        "The response was filtered due to the prompt triggering the content management policy.",
      code: "content_filter",
    },
  },
};

function answer(body: Record<string, unknown>, text: string, hasImage: boolean): unknown {
  if (text.includes("Write a short, friendly guide to playing this Commander deck")) {
    return message(
      JSON.stringify({
        summary: "Go wide with elves, then drain the table with Lathril.",
        early: [
          "Play a mana elf on turn one.",
          "Cast [[Lathril, Blade of the Elves]] on turn three.",
          "Hold up a removal spell.",
          "A fourth bullet to cut.",
        ],
        mid: ["Attack to make Elf Warrior tokens."],
        late: ["Tap ten elves to drain everyone."],
        winConditions: ["Lathril's drain ability."],
        keyCards: [
          { name: "lathril, blade of the elves", why: "The engine and the finisher." },
          { name: "Not A Real Card", why: "Invented, so it's dropped." },
          { name: "[[Forest]]", why: "Makes green mana." },
        ],
        mulligan: "Keep hands with three lands and a mana elf.",
        watchOut: ["Board wipes reset your tokens."],
      }),
    );
  }
  if (text.includes("You check a Commander deck report for contradictions")) {
    const synergy = /\[(synergy-\d+)\] \(synergy "Lands matter"/.exec(text)?.[1];
    return message(
      JSON.stringify({
        issues: [
          ...(synergy
            ? [
                {
                  id: synergy,
                  quote: "Stub synergy two.",
                  problem: REAL_CONTRADICTION,
                  fixed: "Stub synergy two, corrected.",
                },
              ]
            : []),
          {
            id: "strategy",
            quote: "go wide",
            problem: FAKE_CONTRADICTION,
            fixed: "Stub rewrite of the strategy: go wide with elves.",
          },
          { id: "swap-999", quote: "x", problem: "No such text.", fixed: "Ignored." },
        ],
      }),
    );
  }
  if (text.includes("were just added to this Commander deck")) {
    return message(
      JSON.stringify({
        synergies: [
          {
            title: "Rock into the commander",
            cards: ["[[Mind Stone]]", "Lathril, Blade of the Elves"],
            explanation: "Stub synergy for an added card.",
          },
          {
            title: "Doesn't involve the new card",
            cards: ["Forest", "Lathril, Blade of the Elves"],
            explanation: "Should be skipped.",
          },
        ],
      }),
    );
  }
  if (text.includes("more notable synergies")) {
    return message(
      JSON.stringify({
        synergies: [
          {
            title: "Repeat of a known one",
            cards: ["Forest", "Lathril, Blade of the Elves"],
            explanation: "Should be skipped as a duplicate.",
          },
          {
            title: "Signet into the commander",
            cards: ["Lathril, Blade of the Elves", "Arcane Signet"],
            explanation: "Stub extra synergy.",
          },
        ],
      }),
    );
  }
  if (text.includes("most notable synergies")) {
    return message(
      JSON.stringify({
        synergies: [
          {
            title: "Ramp into the commander",
            cards: ["sol ring", "Lathril, Blade of the Elves"],
            explanation: "Stub synergy.",
          },
          {
            title: "Invented",
            cards: ["Lathril, Blade of the Elves", "Not A Real Card"],
            explanation: "Should be dropped.",
          },
          {
            title: "Lands matter",
            cards: ["Lathril, Blade of the Elves", "Forest"],
            explanation: "Stub synergy two.",
          },
          {
            title: "Made up",
            cards: ["Lathril, Blade of the Elves", "Sol Ring", "Forest"],
            explanation: FAKE_INTERACTION,
          },
        ],
      }),
    );
  }
  if (text.includes("You are the mtg doc, an expert Commander")) {
    // Simulates the provider refusing a request, which the app must survive.
    if (/Fellwar Stone|risky/.test(text)) return CONTENT_FILTER;
    const last = (body.input as { content: { text?: string }[] }[]).at(-1)?.content[0]?.text ?? "";
    if (/synergies again/i.test(last))
      return message(JSON.stringify({ reply: "Looking again.", changes: [], synergies: "again" }));
    if (/more synergies/i.test(last))
      return message(JSON.stringify({ reply: "Digging deeper.", changes: [], synergies: "more" }));
    if (/published/i.test(last))
      return message(
        JSON.stringify({
          reply: "Done.",
          changes: [],
          publishSuggestions: /again/i.test(last),
        }),
      );
    if (/to my deck/i.test(last)) {
      const [, out, add] = /suggested swaps \(cut → add\): (.+?) → (.+?)(?:;|\n)/.exec(text)!;
      return message(
        JSON.stringify({
          reply: `Making ${out} → ${add} in your deck.`,
          changes: [
            { action: "remove", name: out, qty: 1, reason: "stub" },
            { action: "add", name: add, qty: 1, reason: "stub" },
          ],
          target: "original",
        }),
      );
    }
    if (/don't want the swap/i.test(last)) {
      const [, out, add] = /swap (.+?) → (.+)$/.exec(last)!;
      return message(
        JSON.stringify({
          reply: `Keeping ${out} over ${add}.`,
          changes: [
            { action: "remove", name: add, qty: 1, reason: "stub" },
            { action: "add", name: out, qty: 1, reason: "stub" },
          ],
          target: "optimized",
        }),
      );
    }
    if (/don't want the land swap/i.test(last))
      return message(JSON.stringify({ reply: "Dropping it.", changes: [], declineLandSwaps: [1] }));
    if (/run it again/i.test(last))
      return message(
        JSON.stringify({ reply: "Same settings, fresh run?", changes: [], rerun: {} }),
      );
    if (/bracket 2/i.test(last))
      return message(
        JSON.stringify({
          reply: "I can re-run the optimizer for bracket 2. Want me to go ahead?",
          changes: [{ action: "add", name: "Sol Ring", qty: 1, reason: "ignored for re-runs" }],
          rerun: { bracket: 2 },
        }),
      );
    return message(
      JSON.stringify({
        reply: "Stub chat: trade Sol Ring for a fairer rock.",
        changes: [
          { action: "remove", name: "[[Sol Ring]]", qty: 1, reason: "stub" },
          { action: "add", name: "Mind Stone", qty: 1, reason: "stub" },
        ],
      }),
    );
  }
  if (
    Array.isArray(body.tools) &&
    body.tools.some((t: { type: string }) => t.type === "web_search")
  ) {
    return message(
      "Lathril decks lean on [[Elvish Archdruid]] and [[Priest of Titania]] for mana.",
      [
        {
          type: "url_citation",
          url: "https://edhrec.com/commanders/lathril-blade-of-the-elves?utm_source=x",
          title: "EDHREC",
        },
      ],
    );
  }
  if (hasImage && text.includes("This is a crop of a photo")) {
    return message(
      JSON.stringify({
        cards: [
          { name: "Llanowar Elves", printed: "Elfi di Llanowar", lang: "it", qty: 1 },
          { name: "Swiftfoot Boots", printed: "Stivali Piedelesto", lang: "it", qty: 1 },
        ],
      }),
    );
  }
  if (hasImage) {
    return message(
      JSON.stringify({
        isCommanderDeck: true,
        formatConfidence: 0.9,
        commanders: [
          {
            name: "Lathril, Blade of the Elves",
            printed: "Lathril, Blade of the Elves",
            lang: "en",
          },
        ],
        cards: [
          { name: "Llanowar Elfs", printed: "Llanowar Elfs", lang: "en", qty: 1 },
          { name: "Swiftfoot Boots", printed: "Stivali Piedelesto", lang: "it", qty: 1 },
          { name: "Divination", qty: 1 },
          { name: "Lightning Greaves", qty: 1 },
          { name: "Counterspell", qty: 1 },
        ],
        notes: ["Read from a test photo."],
      }),
    );
  }
  if (text.includes("constraint solver has proposed swaps")) {
    const swaps = [...text.matchAll(/OUT (.+?) \(\$[^)]*\) → IN (.+?) \(\$/g)].map(
      ([, out, inName], i) => ({
        // Real models mark names here too, following the copy's card-reference rule.
        out: i === 0 ? `[[${out}]]` : out,
        in: i === 0 ? `[[${inName}]]` : inName,
        category: "synergy",
        reason: `Stub reason: ${inName} fits the elves plan.`,
      }),
    );
    swaps.unshift({
      out: "Card Not In Deck",
      in: "Sol Ring",
      category: "other",
      reason: "invalid on purpose",
    });
    return message(
      JSON.stringify({
        strategy: "Stub strategy: go wide with elves.",
        themes: ["Elves"],
        swaps,
      }),
    );
  }
  return message("{}");
}

/** Characters per streamed piece: small, so a reply arrives in many. */
const STREAM_PIECE = 7;

/** Streams a response the way the Responses API does: text deltas, then the whole response. */
async function stream(res: http.ServerResponse, out: ReturnType<typeof message>, delayMs: number) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (data: Record<string, unknown>) =>
    res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  const text = out.output[0].content[0].text;
  for (let i = 0; i < text.length; i += STREAM_PIECE) {
    send({ type: "response.output_text.delta", delta: text.slice(i, i + STREAM_PIECE) });
    await new Promise((r) => setTimeout(r, delayMs));
  }
  send({ type: "response.completed", response: out });
  res.end();
}

/** `streamDelayMs`: the pause between streamed pieces, long enough to watch a reply grow. */
export async function startLlmStub({ streamDelayMs = 2 } = {}): Promise<LlmStub> {
  const requests: LlmStub["requests"] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      const parts = (body.input ?? []).flatMap(
        (m: { content: { type: string; text?: string }[] }) => m.content ?? [],
      );
      const text = parts.map((p: { text?: string }) => p.text ?? "").join("\n");
      requests.push({ body, text });
      const hasImage = parts.some((p: { type: string }) => p.type === "input_image");
      const out = req.url?.endsWith("/decisions") ? decisions(body) : answer(body, text, hasImage);
      if (out === CONTENT_FILTER) {
        res.writeHead(CONTENT_FILTER.status, { "content-type": "application/json" });
        res.end(JSON.stringify(CONTENT_FILTER.body));
      } else if (body.stream) void stream(res, out as ReturnType<typeof message>, streamDelayMs);
      else {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(out));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
