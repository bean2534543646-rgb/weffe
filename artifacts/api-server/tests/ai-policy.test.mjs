import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: [new URL("../src/bot/ai-policy.ts", import.meta.url).pathname],
  bundle: true, write: false, platform: "node", format: "esm",
});
const policy = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

test("owner requests and financial disputes bypass the model", () => {
  for (const text of ["owner please", "I need a human", "I want a refund", "I paid but got nothing", "I was scammed"]) {
    assert.equal(policy.needsOwner(text), true, text);
  }
  assert.equal(policy.needsOwner("How do I change my Discord avatar?"), false);
});
test("common secrets, links, email and Discord IDs are excluded from model context", () => {
  const redacted = policy.redactSupportText("password: MY_PRIVATE_VALUE\nhelp a@example.com https://example.com/private <@123456789012345678>");
  for (const secret of ["MY_PRIVATE_VALUE", "a@example.com", "example.com/private", "123456789012345678"]) {
    assert.equal(redacted.includes(secret), false);
  }
  assert.equal(policy.redactSupportText("x".repeat(2000)).length, 1600);
});
test("malformed or empty model responses are rejected, not displayed", () => {
  for (const raw of ["oops", "{}", '{"reply":"","needs_owner":false}', '{"reply":"ok","needs_owner":"false"}']) {
    assert.throws(() => policy.parseAiReply(raw));
  }
  assert.deepEqual(policy.parseAiReply('{"reply":"Please contact an owner","needs_owner":true}'),
    { reply: "Please contact an owner", needsOwner: true });
});
test("per-ticket budget limits cost and resets after ten minutes", () => {
  const allow = policy.createAiBudget();
  for (let i = 0; i < 10; i++) assert.equal(allow("ticket", 1000), true);
  assert.equal(allow("ticket", 1001), false);
  assert.equal(allow("ticket", 601000), true);
});
test("global budget applies across tickets", () => {
  const allow = policy.createAiBudget();
  for (let i = 0; i < 60; i++) assert.equal(allow(`ticket-${i}`, 1000), true);
  assert.equal(allow("another", 1000), false);
  assert.equal(allow("another", 601000), true);
});
test("short replies remain unchanged and long replies end at a sentence when possible", () => {
  assert.equal(policy.shortAiReply("Open your settings. Tap Edit Profile."), "Open your settings. Tap Edit Profile.");
  const text = policy.shortAiReply("Open your settings. " + "word ".repeat(200));
  assert.equal(text, "Open your settings.");
});
test("output cannot exceed 50 words or 320 characters", () => {
  for (const raw of ["word ".repeat(200), "abcdefgh ".repeat(200), "x".repeat(2000)]) {
    const text = policy.shortAiReply(raw);
    assert.ok(text.length <= 320);
    assert.ok(text.split(/\s+/).length <= 50);
  }
});
test("scam reports are detected and do not trigger an owner handoff on their own", () => {
  for (const text of ["report scammer", "I was scammed", "this guy is a fraud", "he ripped me off"]) {
    assert.equal(policy.isScamReport(text), true, text);
    assert.equal(policy.needsOwnerBeyondScam(text), false, text);
  }
  assert.equal(policy.isScamReport("How do I change my avatar?"), false);
  assert.equal(policy.needsOwnerBeyondScam("I was scammed, I want a refund"), true);
  assert.equal(policy.needsOwnerBeyondScam("report scammer, owner please"), true);
});
