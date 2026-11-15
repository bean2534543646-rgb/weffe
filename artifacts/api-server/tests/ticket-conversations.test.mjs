import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const schema=new URL("../../../lib/db/src/schema/shock.ts",import.meta.url).pathname;
const mocks={
  "@workspace/db":`export {shockTickets} from ${JSON.stringify(schema)};
    export const db={select:()=>({from:()=>({where:async()=>[structuredClone(globalThis.__history.ticket)]})}),
      update:()=>({set:values=>({where:async()=>Object.assign(globalThis.__history.ticket,values)})})};`,
  "./channels":"export const textChannel=async()=>globalThis.__history.channel;",
  "./ui":"export const isOwner=member=>member.owner;",
  "./store":`export const getTicket=async()=>structuredClone(globalThis.__history.ticket);
    export const botError=()=>{globalThis.__history.failed=true;};`,
};
const bundle=await build({
  entryPoints:[new URL("../src/bot/ticket-conversations.ts",import.meta.url).pathname],
  bundle:true,write:false,platform:"node",format:"esm",
  plugins:[{name:"history-adapters",setup(b){
    b.onResolve({filter:/^(@workspace\/db|\.\/channels|\.\/ui|\.\/store)$/},
      a=>({path:a.path,namespace:"mock"}));
    b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js",resolveDir:process.cwd()}));
  }}],
});
const {checkExistingConversations}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
let n=0;
function setup(pages,stage="red"){
  const t=globalThis.__history={
    ticket:{id:`history-${++n}`,channelId:`history-channel-${n}`,status:"open",guildId:"guild",
      category:"nitro",username:"Jane",userId:"client",ownerSpoken:false,clientSpoken:false,
      conversationChecked:false,idleStage:stage},
    fetches:[],failed:false,
  };
  let page=0;
  t.channel={
    id:t.ticket.channelId,setName:async name=>{t.name=name;},
    messages:{fetch:async options=>{
      t.fetches.push(options);
      if(t.failFetch)throw new Error("History unavailable");
      const rows=(pages[page++]??[]).map((author,i)=>({
        id:`${page}-${i}`,author:{id:author,bot:author==="bot"},
      }));
      const map=new Map(rows.map(r=>[r.id,r]));
      map.last=()=>rows.at(-1);
      return map;
    }},
  };
  t.guild={id:"guild",members:{fetch:async id=>({owner:id==="owner"})}};
  return t;
}
test("existing owner/client conversations are protected and green before timers run",async()=>{
  const t=setup([["client","bot","owner"]]);
  await checkExistingConversations(t.guild);
  assert.equal(t.ticket.conversationChecked,true);
  assert.equal(t.ticket.ownerSpoken,true);
  assert.equal(t.ticket.clientSpoken,true);
  assert.equal(t.ticket.idleStage,"engaged");
  assert.equal(t.name,"🟢-nitro-jane");
});
test("history checking paginates beyond the newest 100 messages",async()=>{
  const t=setup([["client",...Array(99).fill("bot")],["owner"]]);
  await checkExistingConversations(t.guild);
  assert.equal(t.fetches.length,2);
  assert.equal(t.fetches[1].before,"1-99");
  assert.equal(t.ticket.idleStage,"engaged");
});
test("bot messages and client-only history do not count as an owner reply",async()=>{
  const t=setup([["client","bot"]],"yellow");
  await checkExistingConversations(t.guild);
  assert.equal(t.ticket.clientSpoken,true);
  assert.equal(t.ticket.ownerSpoken,false);
  assert.equal(t.ticket.conversationChecked,true);
  assert.equal(t.ticket.idleStage,"yellow");
});
test("a failed history check leaves the ticket exempt from automatic deletion",async()=>{
  const t=setup([]);t.failFetch=true;
  await checkExistingConversations(t.guild);
  assert.equal(t.failed,true);
  assert.equal(t.ticket.conversationChecked,false);
});
test("history protection never removes an existing white hold",async()=>{
  const t=setup([["owner","client"]],"hold");
  await checkExistingConversations(t.guild);
  assert.equal(t.ticket.idleStage,"hold");
  assert.equal(t.name,"⚪-nitro-jane");
});
