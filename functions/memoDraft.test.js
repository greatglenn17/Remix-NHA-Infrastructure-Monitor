const test = require("node:test");
const assert = require("node:assert/strict");
const { storagePathOf, inputErrors, draftRequest, draftOf, DEFAULT_MODEL } = require("./memoDraft");

const ref = "nhafile:11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf";

test("only an app file can be sent as the letter", () => {
  assert.equal(storagePathOf(ref), "attachments/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf");
  assert.equal(storagePathOf("nhafile:../../secrets.pdf"), null);
  assert.equal(storagePathOf("gs://other-bucket/x.pdf"), null);
  assert.deepEqual(inputErrors({ kind: "WRO", facts: "Project Title: X", letterRef: ref }), []);
  assert.equal(inputErrors({ kind: "WRO", facts: "x", letterRef: "nhafile:x.pdf" }).length, 1);
  assert.equal(inputErrors({ kind: "VO", facts: "x" }).length, 0);
  assert.equal(inputErrors({ kind: "BILLING", facts: "x" }).length, 1);
  assert.equal(inputErrors({ kind: "WSO", facts: "x".repeat(20001) }).length, 1);
  assert.equal(inputErrors(null).length, 2);
  assert.deepEqual(inputErrors({ kind: "WRO", facts: "x", model: "claude-opus-5-5" }), []);
  assert.equal(inputErrors({ kind: "WRO", facts: "x", model: "claude-haiku-5-5" }).length, 1);
  assert.deepEqual(inputErrors({ kind: "WRO", facts: "x", effort: "high" }), []);
  assert.equal(inputErrors({ kind: "WRO", facts: "x", effort: "max" }).length, 1);
  assert.deepEqual(inputErrors({ kind: "WRO", facts: "x", notes: "Flooding on site", }), []);
  assert.deepEqual(inputErrors({ kind: "WRO", facts: "x", notes: null }), []);
  assert.equal(inputErrors({ kind: "WRO", facts: "x", notes: "x".repeat(4001) }).length, 1);
  assert.equal(inputErrors({ kind: "WRO", facts: "x", notes: 5 }).length, 1);
});

test("the request: the letter first, then the records, Sonnet by default", () => {
  const r = draftRequest({ kind: "WRO", facts: "Records here" }, { bytes: Buffer.from("%PDF"), type: "application/pdf" });
  assert.equal(r.model, DEFAULT_MODEL);
  assert.equal(r.model, "claude-sonnet-5-5");
  assert.equal(r.output_config.effort, "medium");
  assert.equal(draftRequest({ kind: "WSO", facts: "r", effort: "high" }, null, "claude-opus-5-5").output_config.effort, "high");
  const [doc, text] = r.messages[0].content;
  assert.equal(doc.type, "document");
  assert.equal(doc.source.data, Buffer.from("%PDF").toString("base64"));
  assert.match(text.text, /scanned letter[\s\S]*Memo: WRO[\s\S]*Records here/);
  assert.equal(draftRequest({ kind: "WSO", facts: "r" }, { bytes: Buffer.from("x"), type: "image/jpeg" }).messages[0].content[0].type, "image");
  assert.equal(draftRequest({ kind: "WSO", facts: "r" }, null, "claude-opus-5-5").messages[0].content.length, 1);
  assert.doesNotMatch(text.text, /engineer's notes/);
  const noted = draftRequest({ kind: "WSO", facts: "Records here", notes: " Road access cut by flood. " }, null).messages[0].content[0].text;
  assert.match(noted, /Memo: WSO\n\nThe engineer's notes:\nRoad access cut by flood\.\n\nRecords:\nRecords here/);
});

test("the draft read back, and nothing on a refusal or bad JSON", () => {
  const ok = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ justification: " Para 1.\n\nPara 2. ", unconfirmed: ["Annex A"] }) }] };
  assert.deepEqual(draftOf(ok), { justification: "Para 1.\n\nPara 2.", unconfirmed: ["Annex A"] });
  assert.equal(draftOf({ ...ok, stop_reason: "refusal" }), null);
  assert.equal(draftOf({ stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] }), null);
  assert.equal(draftOf({ stop_reason: "end_turn", content: [{ type: "text", text: '{"justification":"","unconfirmed":[]}' }] }), null);
});
