import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const out=await build({entryPoints:[new URL("../src/bot/watching.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {createWatcher,watchText,idleStatus}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const setup=(tickets,rnd=()=>0)=>{
  let t=0;const statuses=[];
  const tick=createWatcher({openTickets:async()=>tickets.list,setStatus:(s,at)=>statuses.push(at===undefined?s:`${s}@${at/60000}`),now:()=>t,random:rnd});
  return {tick,statuses,advance:m=>{t+=m*60_000;}};
};
test("formats the ticket name",()=>{
  assert.equal(watchText("antoxx"),"antoxx's ticket");
});
test("idle status with no open tickets",async()=>{
  const s=setup({list:[]});await s.tick();assert.deepEqual(s.statuses,[idleStatus]);
});
test("keeps one status and start time while watching the same ticket",async()=>{
  const s=setup({list:[{id:"a",username:"A"},{id:"b",username:"B"}]});
  await s.tick();s.advance(1);await s.tick();s.advance(2);await s.tick();
  assert.deepEqual(s.statuses,["A's ticket@0"]);
});
test("moves to a different ticket after the random window with a new start time",async()=>{
  const s=setup({list:[{id:"a",username:"A"},{id:"b",username:"B"}]});
  await s.tick();s.advance(30);await s.tick();
  assert.deepEqual(s.statuses,["A's ticket@0","B's ticket@30"]);
});
test("switches immediately when the watched ticket closes",async()=>{
  const tickets={list:[{id:"a",username:"A"},{id:"b",username:"B"}]};
  const s=setup(tickets);await s.tick();s.advance(5);
  tickets.list=[{id:"b",username:"B"}];await s.tick();
  assert.equal(s.statuses.at(-1),"B's ticket@5");
});
