import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { env } from "../src/config/env.js";
import { getOpenAiClient } from "../src/services/ai-model.js";
import { characters } from "../src/services/characters.js";
import { AiUsage } from "../src/models/AiUsage.js";
import { Book } from "../src/models/Book.js";
import { ReadingSession } from "../src/models/ReadingSession.js";

env.openAiApiKey = "mock";
env.openAiModels = ["gpt-6-luna"];
const limit = { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } };
const fact = (name, note) => ({
  status: "completed",
  output_text: JSON.stringify({ facts: [{ name, note, field: "Age", value: "24" }] }),
});
function fixture(t, responses, count = 4, conflict = false) {
  const calls = [], ledger = [];
  const book = { _id: "book" };
  const notes = Array.from({ length: count }, (_, i) => ({ _id: String(i), content: "Note " + i }));
  t.mock.method(mongoose.model("AiModelSelection"), "findById", () => null);
  t.mock.method(Book, "findOne", () => ({ select: () => book }));
  t.mock.method(Book, "updateOne", (_, update) => {
    if (!conflict) book.directory = update.$set.directory;
    return { matchedCount: conflict ? 0 : 1 };
  });
  t.mock.method(ReadingSession, "find", () => ({ sort: () => ({ select: () => [{ notes }] }) }));
  t.mock.method(AiUsage, "countDocuments", query => {
    assert.deepEqual(query.$or[0], { countsTowardQuota: true });
    assert.equal(query.$or[1].outputTokens.$ne, 3000);
    return ledger.filter(row => row.countsTowardQuota).length;
  });
  t.mock.method(AiUsage, "create", row => {
    ledger.push(row);
    return { _id: ledger.length - 1 };
  });
  t.mock.method(AiUsage, "updateOne", ({ _id }, update) => Object.assign(ledger[_id], update.$set));
  t.mock.method(getOpenAiClient().responses, "create", async options => {
    calls.push(options);
    return { ...responses.shift(), usage: { output_tokens: 100 } };
  });
  const run = (body = {}) => characters(
    { auth: { userId: "reader" }, params: { bookId: book._id }, method: "POST", body },
    { json: data => data },
  );
  return { calls, ledger, book, run };
}

test("split preserves source IDs and charges one credit across three billed calls", async t => {
  const { calls, ledger, run } = fixture(t, [limit, fact("A", 1), fact("B", 0)]);
  const result = await run();
  assert.deepEqual(calls.map(c => JSON.parse(c.input).notes.length), [4, 2, 2]);
  for (const call of calls) {
    assert.equal(call.reasoning.effort, "none");
    assert.equal(call.max_output_tokens, 6000);
  }
  assert.deepEqual(result.pending.map(f => f.noteId), ["1", "2"]);
  assert.deepEqual(ledger.map(row => row.countsTowardQuota), [false, true, false]);
  assert.equal(ledger[0].outcome, "max_output_tokens");
  assert.equal((await run()).unchanged, true);
  assert.equal(calls.length, 3);
});

test("bounded retry never saves partial results or charges failed batches", async t => {
  const { calls, ledger, run, book } = fixture(t, [limit, fact("A", 0), limit, fact("B", 3)]);
  await assert.rejects(run(), /response limit/);
  assert.equal(calls.length, 3);
  assert.equal(book.directory, undefined);
  assert.ok(ledger.every(row => !row.countsTowardQuota));
  assert.equal((await run()).pending[0].noteId, "3");
});

for (const [label, response, count, message] of [
  ["single note", limit, 1, /response limit/],
  ["filtered", { status: "incomplete", incomplete_details: { reason: "content_filter" } }, 4, /declined/],
  ["invalid", { status: "completed", output_text: "bad" }, 4, /unreadable/],
  ["revision conflict", fact("A", 0), 4, /Characters changed/],
]) {
  test(label + " uses no credit and does not retry", async t => {
    const { run, ledger, calls } = fixture(t, [response], count, true);
    await assert.rejects(run(), message);
    assert.equal(calls.length, 1);
    assert.equal(ledger[0].countsTowardQuota, false);
  });
}

test("discovery allows physical traits and theories but excludes manual fields", async t => {
  const { calls, run } = fixture(t, [fact("Ana", 0)]);
  await run();
  const fields = calls[0].text.format.schema.properties.facts.items.properties.field.enum;
  for (const field of ["History", "Personality", "First appearance", "Affiliation"])
    assert.ok(!fields.includes(field));
  for (const field of ["Appearance", "Powers & abilities", "Theory"]) assert.ok(fields.includes(field));
});

test("save custom fields on creatures and accept legacy cards", async t => {
  const { book } = fixture(t, []);
  const cards = [
    { id: "p", name: "Ana", main: true, facts: [{id:"f",field:"Personality",value:"Curious"}] },
    { id: "c", kind: "creature", species: "Dragon", name: "Aro", main: false,
      facts: [{id:"h",field:"History",value:"Raised in the mountains"}],
      customFields: [{id:"scale",label:"Scales",value:"Gold"}] },
  ];
  const patch = revision => characters(
    { auth: { userId: "reader" }, params: { bookId: book._id }, method: "PATCH",
      body: { revision, cards, dismiss: [] } }, { json: data => data });
  assert.deepEqual((await patch(0)).cards, cards);
  cards[1].customFields[0].label = " ";
  await assert.rejects(patch(1), /Invalid character data/);
});

test("ability suggestions retain their source and can be saved on a card", async t => {
  const response = { status: "completed", output_text: JSON.stringify({ facts: [
    { name: "Aro", field: "Powers & abilities", value: "Healing by touch", note: 0, related: "", inverse: "" },
  ] }) };
  const { book, run } = fixture(t, [response]);
  const { pending, revision } = await run();
  assert.equal(pending[0].noteId, "0");
  const { id, noteId, field, value } = pending[0];
  const cards = [{ id: "c", kind: "creature", name: "Aro", main: false, facts: [{id, noteId, field, value}] }];
  await characters({ auth: { userId: "reader" }, params: { bookId: book._id },
    method: "PATCH", body: { revision, cards, dismiss: [id] } }, { json: data => data });
  assert.equal(book.directory.cards[0].facts[0].value, "Healing by touch");
});

test("uses a matching alias without disclosing unrelated or personal fields", async t => {
  const response = { status:"completed", output_text:JSON.stringify({facts:[
    {name:"Note", field:"Age", value:"24", note:0},
    {name:"Note", field:"Hair color", value:"auburn", note:0},
    {name:"Note", field:"Eye color", value:"Green", note:0},
    {name:"Note", field:"Eye color", value:"green", note:1},
  ]})};
  const { book,run,calls }=fixture(t,[response,response]);
  book.directory={cards:[
    {name:"Ana",id:"a",personalNotes:"SECRET",customFields:[{label:"SECRET",value:"SECRET"}],
     hairColor:"Auburn",eyeColor:"Blue",facts:[{field:"Aliases",value:"Note"},{field:"Age",value:"24"},{field:"History",value:"SECRET"}]},
    {name:"Unrelated",id:"b",facts:[]}, {name:"No",id:"n",facts:[]}
  ]};
  const first=await run();
  assert.equal(first.pending.length,1);
  assert.equal(first.pending[0].name,"Ana");
  assert.equal(first.cards[0].eyeColor,"Blue");
  assert.doesNotMatch(calls[0].input,/SECRET|Unrelated/);
  assert.equal(JSON.parse(calls[0].input).existing[0].name,"Ana");
  assert.equal(JSON.parse(calls[0].input).existing.length,1);
  assert.ok((await run()).unchanged);
  assert.equal((await run({mode:"all"})).pending.length,1);
});

test("rescan continues through all notes, preserves hashes and can rediscover dismissed facts", async t=>{
  const {run,book,calls}=fixture(t,[fact("A",0),fact("A",0),fact("B",0)],31);
  await run();
  book.directory.pending=[];
  const first=await run({mode:"all"});
  assert.equal(first.pending.length,1);
  assert.equal(first.after,"29");
  const second=await run({mode:"all",after:first.after});
  assert.equal(second.pending.length,2);
  assert.equal(second.after,undefined);
  assert.equal(book.directory.seen.length,31);
  assert.equal(JSON.parse(calls[2].input).notes[0].content,"Note 30");
  assert.ok((await run()).unchanged);
});
