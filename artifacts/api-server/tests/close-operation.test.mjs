import assert from "node:assert/strict";
import test from "node:test";
import { deleteArchivedTicket } from "../src/bot/close-operation.ts";

const steps = ["saveTranscript", "deliverArchive", "notifyCustomer", "markClosed", "announceDeletion", "deleteChannel"];
function operation(calls, failAt) {
  return Object.fromEntries(steps.map(step => [step, async () => {
    calls.push(step);
    if (step === failAt) throw new Error(`${step} failed`);
  }]));
}

test("saves the transcript and delivers the staff archive before deleting the channel", async () => {
  const calls = [];
  await deleteArchivedTicket(operation(calls));
  assert.deepEqual(calls, steps);
});

for (const step of ["saveTranscript", "deliverArchive", "markClosed"]) {
  test(`does not delete the channel when ${step} fails`, async () => {
    const calls = [];
    await assert.rejects(deleteArchivedTicket(operation(calls, step)), /failed/);
    assert.equal(calls.includes("deleteChannel"), false);
  });
}

test("a handled DM failure still allows deletion once the staff archive is delivered", async () => {
  const calls = [];
  const callbacks = operation(calls);
  callbacks.notifyCustomer = async () => {
    calls.push("notifyCustomer");
    try { throw new Error("DMs disabled"); } catch { /* Staff archive already delivered. */ }
  };
  await deleteArchivedTicket(callbacks);
  assert.deepEqual(calls, steps);
});

test("reports a failed deletion instead of silently claiming success", async () => {
  const calls = [];
  await assert.rejects(deleteArchivedTicket(operation(calls, "deleteChannel")), /deleteChannel failed/);
  assert.deepEqual(calls, steps);
});
