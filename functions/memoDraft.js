// The AI draft of a memo's justification (draftMemoJustification in index.js): what is sent to Claude and what comes back.
// Pure, so it is tested without the API.

// Sonnet, as the user chose (2026-12-08); MEMO_MODEL in functions/.env changes it without a code change.
const DEFAULT_MODEL = "claude-sonnet-5-5";
// The models the page may pick (user, 2026-12-08): nothing else is sent to the API, whatever a client asks for.
const MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"];
// And how hard it thinks, for either model: medium unless the page asks for high.
const EFFORTS = ["medium", "high"];
const DAILY_LIMIT = 50; // drafts a day for the whole office: a mistake or a stolen login cannot run up a bill
const MAX_FACTS = 20000; // characters of records the page may send
const MAX_NOTES = 4000; // characters of the engineer's own notes

/** Attachments.storagePath, as web/logic.js storagePathOf: the Storage path of an `nhafile:` reference, or null. */
function storagePathOf(ref) {
  const m = /^nhafile:(?:([0-9a-f-]{36})\/)?([0-9a-f-]{36}\.(?:jpg|pdf))$/.exec(ref || "");
  if (!m) return null;
  return m[1] ? `attachments/${m[1]}/${m[2]}` : `attachments/${m[2]}`;
}

/** The checks on what the page sends; messages, none when it can go. */
function inputErrors(d) {
  return [
    !["WSO", "CWSO", "WRO", "CTE", "VO"].includes(d?.kind) && "Unknown kind of memo.",
    (typeof d?.facts !== "string" || !d.facts.trim() || d.facts.length > MAX_FACTS) && "The records sent are missing or too long.",
    d?.letterRef && !storagePathOf(d.letterRef) && "The letter is not a file of this app.",
    d?.model && !MODELS.includes(d.model) && "Unknown AI model.",
    d?.effort && !EFFORTS.includes(d.effort) && "Unknown AI effort.",
    d?.notes != null && (typeof d.notes !== "string" || d.notes.length > MAX_NOTES) && "Your notes are too long.",
  ].filter(Boolean);
}

const SYSTEM = `You draft the Justification section of a memorandum of the National Housing Authority (NHA), Philippines, that recommends a contract order for approval under NHA Memorandum Circulars 2020-053 and 2021-028: a Work Suspension Order (WSO), a Continuance of Work Suspension Order (CWSO), a Work Resumption Order (WRO), a Contract Time Extension (CTE) or a Variation Order (VO).

Write as the project engineer does: formal government English, third person ("the contractor", "this Office"), full sentences, no headings, no bullet points, no markdown. Two to four short paragraphs:
1. The contractor's letter, its date, what it asked for (full or partial, and from what date).
2. The cause: why the works were or must be suspended, or why they can now resume, as the letter and the records explain it, and its effect on the works.
3. For a WSO or CWSO, the days asked for and why that period is needed; for a WRO, that the cause is resolved and from when work resumes; for a CTE, the calendar days added, the orders or events that cost them and the basis (Annex E of the Revised IRR); for a VO, the items of work added, deleted or changed, whether the cost increases or decreases and by how much, and the revised contract cost.
For a WSO, CWSO or WRO, end with the recommendation sentence of the draft ("... is hereby recommended." or "With this, a ... Order shall be issued ..."). For a CTE or VO, end as the draft ends: its Recommendation is a separate section.

The engineer may add notes: reasons and facts the letter leaves out, from their own knowledge of the site. Treat them as facts from the engineer, weave them into the paragraphs where they belong, and keep the formal style whatever language the notes are in.

Use only facts from the contractor's letter, the engineer's notes and the records given. Never invent dates, days, amounts, names, annexes or causes. Keep the dates, days and order numbers of the records exactly. When the letter and the records disagree, follow the records and say so in "unconfirmed". If no letter is attached, improve the records draft without adding facts.`;

/** The Messages API request for one draft. `d` is what the page sent (its `effort`, if any); `letter` the letter's bytes and type, or null. */
function draftRequest(d, letter, model = DEFAULT_MODEL) {
  const content = [];
  if (letter) {
    const data = Buffer.from(letter.bytes).toString("base64");
    content.push(letter.type === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  }
  content.push({ type: "text", text: `${letter ? "Above is the contractor's scanned letter." : "No letter is attached."}\nMemo: ${d.kind}\n\n${d.notes?.trim() ? `The engineer's notes:\n${d.notes.trim()}\n\n` : ""}Records:\n${d.facts}` });
  return {
    model,
    max_tokens: 32000, // room for high effort's thinking; a draft is paid by the tokens used, not this cap
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // a declined request is run again on a fallback model in the same call
    output_config: {
      effort: d.effort || "medium",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            justification: { type: "string", description: "The paragraphs, separated by one blank line." },
            unconfirmed: { type: "array", items: { type: "string" }, description: "Facts in the draft the letter and records do not settle, for the engineer to check." },
          },
          required: ["justification", "unconfirmed"],
          additionalProperties: false,
        },
      },
    },
    system: SYSTEM,
    messages: [{ role: "user", content }],
  };
}

/** The draft from the API's response: {justification, unconfirmed}, or null when there is none. */
function draftOf(response) {
  if (response?.stop_reason === "refusal" || response?.stop_reason === "max_tokens") return null;
  const text = (response?.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  try {
    const out = JSON.parse(text);
    return typeof out.justification === "string" && out.justification.trim()
      ? { justification: out.justification.trim(), unconfirmed: Array.isArray(out.unconfirmed) ? out.unconfirmed.map(String) : [] } : null;
  } catch {
    return null;
  }
}

module.exports = { DEFAULT_MODEL, MODELS, EFFORTS, DAILY_LIMIT, storagePathOf, inputErrors, draftRequest, draftOf };
