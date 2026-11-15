import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const schema = new URL("../../../lib/db/src/schema/shock.ts", import.meta.url).pathname;
const mocks = {
  "@workspace/db": `export {shockTickets,shockSettings} from ${JSON.stringify(schema)};
    export const db={
      select:()=>({from:()=>({where:async()=>[globalThis.__closeTest.settings]})}),
      update:()=>({set:values=>({where:()=>({
        returning:async()=>{
          const t=globalThis.__closeTest;
          if(t.rejectClaim && values.status==="closing") return [];
          Object.assign(t.ticket,values); t.calls.push(values.status || "saveTranscript");
          return [structuredClone(t.ticket)];
        },
        then:resolve=>{
          const t=globalThis.__closeTest;Object.assign(t.ticket,values);
          t.calls.push(values.status || "saveTranscript");return resolve();
        }
      })})})
    };`,
  "./store": `export const getTicket=async()=>structuredClone(globalThis.__closeTest.ticket);
    export const botError=()=>{};`,
  "./ui": `export const noMentions={parse:[]};export const closedEmbed=()=>({title:"Ticket closed"});`,
  "./channels": `export const textChannel=async(guild,id)=>id==="log" ? globalThis.__closeTest.log : globalThis.__closeTest.channel;`,
  "./transcript": `export const createTranscript=async()=>{
      const t=globalThis.__closeTest;t.calls.push("snapshot");
      if(t.abortDuringSnapshot)t.controller.abort();
      if(t.snapshotFailure)throw new Error("snapshot failed");
      return "<html>transcript</html>";
    };export const transcriptFile=()=>({name:"transcript.html"});`,
};
const result = await build({
  entryPoints: [new URL("../src/bot/ticket-closing.ts", import.meta.url).pathname],
  bundle:true,write:false,platform:"node",format:"esm",
  plugins:[{name:"close-adapters",setup(builder){
    builder.onResolve({filter:/^(@workspace\/db|\.\/store|\.\/ui|\.\/channels|\.\/transcript)$/},
      args=>({path:args.path,namespace:"mock"}));
    builder.onLoad({filter:/.*/,namespace:"mock"},
      args=>({contents:mocks[args.path],loader:"js",resolveDir:process.cwd()}));
  }}],
});
// discord.js is a runtime dependency of the bundled service; provide require for CJS.
import { createRequire } from "node:module";
globalThis.require = createRequire(import.meta.url);
const { closeTicketChannel } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);

function setup() {
  const t=globalThis.__closeTest={
    calls:[],controller:new AbortController(),settings:{transcriptChannelId:"log"},
    ticket:{id:"ticket",guildId:"guild",channelId:"ticket-channel",userId:"customer",
      status:"open",idleStage:"red",idleStageAt:new Date(20*60_000),lastActivityAt:new Date(0),details:{}},
  };
  t.channel={
    id:"ticket-channel",deletable:true,
    permissionOverwrites:{cache:new Map(),edit:async(id,permission)=>{
      t.calls.push(permission.SendMessages===false?"pause":"restore");
    }},
    delete:async()=>{
      t.calls.push("delete");
      if(t.deleteFailure)throw new Error("delete failed");
      t.deleted=true;
    },
  };
  t.log={
    permissionsFor:()=>({has:()=>Boolean(t.publicLog)}),
    send:async()=>{t.calls.push("archive");if(t.archiveFailure)throw new Error("upload failed");},
  };
  t.client={users:{fetch:async()=>({send:async payload=>{
    t.calls.push("DM");
    if(t.closedDMs)throw new Error("DMs disabled");
    t.dm=payload;
  }})}};
  t.request={
    ticket:structuredClone(t.ticket),guild:{roles:{everyone:{id:"everyone"}}},client:t.client,
    actor:{id:"bot",name:"Inactivity timer"},reason:"Inactivity",automatic:{signal:t.controller.signal},
  };
  return t;
}
test("automatic closure archives before deleting and sends the apology only afterwards",async()=>{
  const t=setup();
  assert.equal(await closeTicketChannel(t.request),true);
  assert.ok(t.calls.indexOf("saveTranscript")<t.calls.indexOf("archive"));
  assert.ok(t.calls.indexOf("archive")<t.calls.indexOf("delete"));
  assert.ok(t.calls.indexOf("delete")<t.calls.indexOf("DM"));
  assert.equal(t.ticket.status,"closed");
  assert.match(t.dm.content,/Sorry! my owners arent online right now/);
});
test("held and answered tickets reject automatic closure even from a stale red snapshot",async()=>{
  for (const protectedState of [
    {idleStage:"hold"},
    {ownerSpoken:true,clientSpoken:true},
    {conversationChecked:false},
  ]) {
    const t=setup();
    Object.assign(t.ticket,protectedState);
    assert.equal(await closeTicketChannel(t.request),false);
    assert.deepEqual(t.calls,[]);
  }
});
test("a held ticket can still be manually archived and closed",async()=>{
  const t=setup();
  t.ticket.idleStage="hold";
  t.request.ticket=structuredClone(t.ticket);
  delete t.request.automatic;
  assert.equal(await closeTicketChannel(t.request),true);
  assert.ok(t.calls.indexOf("archive")<t.calls.indexOf("delete"));
  assert.equal(t.deleted,true);
  assert.equal(t.dm.content,undefined);
});
for(const failure of ["snapshotFailure","archiveFailure","deleteFailure"]){
  test(`${failure} preserves a usable ticket and sends no automatic apology`,async()=>{
    const t=setup();t[failure]=true;
    await assert.rejects(closeTicketChannel(t.request));
    assert.equal(t.ticket.status,"open");
    assert.equal(t.deleted,undefined);
    assert.ok(t.calls.includes("restore"));
    assert.equal(t.calls.includes("DM"),false);
  });
}
test("human activity during archiving cancels automatic closure",async()=>{
  const t=setup();t.abortDuringSnapshot=true;
  assert.equal(await closeTicketChannel(t.request),false);
  assert.equal(t.ticket.status,"open");
  assert.equal(t.calls.includes("delete"),false);
  assert.equal(t.calls.includes("DM"),false);
  assert.ok(t.calls.includes("restore"));
});
test("closed DMs cannot prevent a safely archived ticket from closing",async()=>{
  const t=setup();t.closedDMs=true;
  assert.equal(await closeTicketChannel(t.request),true);
  assert.equal(t.deleted,true);
  assert.equal(t.ticket.status,"closed");
});
for(const issue of ["missingLog","publicLog","missingDeletePermission"]){
  test(`${issue} blocks automatic deletion`,async()=>{
    const t=setup();
    if(issue==="missingLog")t.settings={};
    if(issue==="publicLog")t.publicLog=true;
    if(issue==="missingDeletePermission")t.channel.deletable=false;
    await assert.rejects(closeTicketChannel(t.request));
    assert.equal(t.ticket.status,"open");
    assert.equal(t.calls.includes("delete"),false);
    assert.equal(t.calls.includes("DM"),false);
  });
}
test("a cancelled or stale close cannot claim the ticket",async()=>{
  const cancelled=setup();cancelled.controller.abort();
  assert.equal(await closeTicketChannel(cancelled.request),false);
  assert.deepEqual(cancelled.calls,[]);
  const stale=setup();stale.ticket.idleStage="green";
  assert.equal(await closeTicketChannel(stale.request),false);
  assert.deepEqual(stale.calls,[]);
});
