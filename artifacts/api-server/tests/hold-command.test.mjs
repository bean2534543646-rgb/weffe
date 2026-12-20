import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const mocks={
  "discord.js":"export const AttachmentBuilder=class {};export const ChannelType={GuildText:0};export const MessageFlags={};export const PermissionFlagsBits={};",
  "@workspace/db":"export const db={};export const shockSettings={};export const shockTickets={};",
  "./ui":`export const isOwner=m=>Boolean(m.owner);export const isStaff=m=>Boolean(m.staff||m.owner);
    export const noMentions={parse:[],repliedUser:false};
    export const display=x=>x;export const embed=()=>{};export const emojiText=()=>{};
    export const modal=()=>{};export const ticketPanel=()=>{};`,
  "./tickets":`export const textChannel=()=>{};export const closeTicketFromMessage=async()=>{};export const holdTicket=async(id,client)=>{
    globalThis.__holdCalls.push(id);
    if(!client.validTicket)throw new Error("Use $hold inside an open ticket.");
  };`,
  "./images":"export const uploadedImage=()=>{};",
  "./transcript":"export const createTranscript=()=>{};export const transcriptFile=()=>{};",
  "./store":"export const botError=()=>{};",
};
const bundle=await build({
  entryPoints:[new URL("../src/bot/actions.ts",import.meta.url).pathname],
  bundle:true,write:false,platform:"node",format:"esm",
  plugins:[{name:"command-adapters",setup(b){
    b.onResolve({filter:/^(discord\.js|@workspace\/db|\.\/ui|\.\/tickets|\.\/images|\.\/transcript|\.\/store)$/},
      a=>({path:a.path,namespace:"mock"}));
    b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js"}));
  }}],
});
const {prefixCommand}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
function message(member={},validTicket=true){
  globalThis.__holdCalls=[];
  const replies=[];
  return {content:"$hold",guildId:"1546266739057234002",channelId:"ticket",
    author:{id:"person",bot:false},guild:{members:{fetch:async()=>member}},
    client:{validTicket},reply:async value=>replies.push(value),replies};
}
test("staff who are not owners can use $hold",async()=>{
  const m=message({staff:true});
  await prefixCommand(m);
  assert.deepEqual(globalThis.__holdCalls,["ticket"]);
  assert.match(m.replies[0].content,/on hold/);
  assert.deepEqual(m.replies[0].allowedMentions.parse,[]);
});
test("owners can use $hold",async()=>{
  const m=message({owner:true});
  await prefixCommand(m);
  assert.equal(globalThis.__holdCalls.length,1);
});
test("customers cannot put their own tickets on hold",async()=>{
  const m=message();
  await prefixCommand(m);
  assert.equal(globalThis.__holdCalls.length,0);
  assert.match(m.replies[0].content,/Only the Shock Market team/);
});
test("$hold rejects channels without an open ticket instead of reporting success",async()=>{
  await assert.rejects(prefixCommand(message({owner:true},false)),/inside an open ticket/);
});
