import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const result = await build({
  entryPoints: [new URL("../src/bot/ticket-lifecycle.ts", import.meta.url).pathname],
  bundle: true, write: false, platform: "node", format: "esm",
});
const { nextIdleAction, ticketChannelName, autoCloseDm, conversationUpdate } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const minute = 60_000;
const ticket = (idleStage, idleStageAt = 0, lastActivityAt = 0) => ({
  idleStage, idleStageAt: new Date(idleStageAt), lastActivityAt: new Date(lastActivityAt),
});
test("15 minutes green, then 5 yellow, then 5 red before close", () => {
  assert.equal(nextIdleAction(ticket("green"), 15 * minute - 1), null);
  assert.equal(nextIdleAction(ticket("green"), 15 * minute), "yellow");
  assert.equal(nextIdleAction(ticket("yellow", 15 * minute), 20 * minute - 1), null);
  assert.equal(nextIdleAction(ticket("yellow", 15 * minute), 20 * minute), "red");
  assert.equal(nextIdleAction(ticket("red", 20 * minute), 25 * minute - 1), null);
  assert.equal(nextIdleAction(ticket("red", 20 * minute), 25 * minute), "close");
});
test("downtime cannot skip warnings or shorten their five-minute countdowns", () => {
  assert.equal(nextIdleAction(ticket("green"), 120 * minute), "yellow");
  assert.equal(nextIdleAction(ticket("yellow", 120 * minute), 124 * minute), null);
  assert.equal(nextIdleAction(ticket("yellow", 120 * minute), 125 * minute), "red");
  assert.equal(nextIdleAction(ticket("red", 125 * minute), 129 * minute), null);
});
test("a human activity reset starts a fresh 15-minute green window", () => {
  assert.equal(nextIdleAction(ticket("green", 24 * minute, 24 * minute), 25 * minute), null);
  assert.equal(nextIdleAction(ticket("green", 24 * minute, 24 * minute), 39 * minute), "yellow");
});
test("blocked archiving cannot repeatedly delete or notify", () => {
  assert.equal(nextIdleAction(ticket("blocked"), 1000 * minute), null);
});
test("names follow emoji-product-client and safely fit Discord's limit", () => {
  assert.equal(ticketChannelName({category:"nitro",username:"Jane Doe"}), "🟢-nitro-jane-doe");
  assert.equal(ticketChannelName({category:"boost",username:"Jane"}, "yellow"), "🟡-server-boost-jane");
  assert.equal(ticketChannelName({category:"problem",username:"Jane"}, "red"), "🔴-problem-jane");
  assert.ok(ticketChannelName({category:"deco",username:"x".repeat(200)}).length <= 100);
});
test("automatic closing retains the customer's requested apology", () => {
  assert.equal(autoCloseDm, "Sorry! my owners arent online right now, please make a ticket again later and well see if their online, im closing your ticket now!");
});
test("owner and client messages permanently protect a conversation in either order", () => {
  for (const actors of [
    [{userId:"owner",owner:true},{userId:"client",owner:false}],
    [{userId:"client",owner:false},{userId:"owner",owner:true}],
  ]) {
    let state={...ticket("green"),userId:"client"};
    state={...state,...conversationUpdate(state,actors[0])};
    assert.equal(state.idleStage,"green");
    state={...state,...conversationUpdate(state,actors[1])};
    assert.equal(state.idleStage,"engaged");
    assert.equal(nextIdleAction(state,1000*minute),null);
    assert.equal(ticketChannelName({...state,category:"nitro",username:"Jane"}),"🟢-nitro-jane");
  }
});
test("typing, claims, client-only messages, and an owner's own ticket do not count as a two-person conversation", () => {
  const base={...ticket("green"),userId:"client"};
  assert.equal(conversationUpdate(base).ownerSpoken,false);
  assert.equal(conversationUpdate(base).clientSpoken,false);
  const self=conversationUpdate(base,{userId:"client",owner:true});
  assert.equal(self.ownerSpoken,false);
  assert.equal(self.clientSpoken,true);
  assert.equal(nextIdleAction({...base,...self},15*minute),"yellow");
});
test("hold stays white and protected across messages, typing, and long delays", () => {
  const held={...ticket("hold"),userId:"client",ownerSpoken:true,clientSpoken:true};
  const state={...held,...conversationUpdate(held,{userId:"client",owner:false})};
  assert.equal(state.idleStage,"hold");
  assert.equal(nextIdleAction(state,1000*minute),null);
  assert.equal(ticketChannelName({...state,category:"nitro",username:"Jane"}),"⚪-nitro-jane");
});
test("unchecked pre-upgrade history and protected flags prevent deletion even with an old red stage", () => {
  assert.equal(nextIdleAction({...ticket("red"),conversationChecked:false},1000*minute),null);
  assert.equal(nextIdleAction({...ticket("red"),ownerSpoken:true,clientSpoken:true},1000*minute),null);
});
