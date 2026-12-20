import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const mocks={
  "@workspace/db":"export const db={};export const shockSettings={};export const shockTickets={};",
  "./tickets":`export const closeTicketFromMessage=async()=>{};export const holdTicket=()=>{};export const textChannel=async()=>({
    send:async payload=>globalThis.__say.sent.push(payload)
  });`,
  "./images":"export const uploadedImage=()=>{};",
  "./transcript":"export const createTranscript=()=>{};export const transcriptFile=()=>{};",
  "./store":"export const botError=()=>{};",
};
// Use the actual Discord builders and UI helper to verify the modal payload too.
const bundle=await build({
  entryPoints:[new URL("../src/bot/actions.ts",import.meta.url).pathname],
  bundle:true,write:false,platform:"node",format:"esm",
  plugins:[{name:"say-adapters",setup(b){
    b.onResolve({filter:/^(@workspace\/db|\.\/tickets|\.\/images|\.\/transcript|\.\/store)$/},
      a=>({path:a.path,namespace:"mock"}));
    b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js"}));
  }}],
});
// Discord.js uses a few dynamic Node requires when bundled as ESM.
const {createRequire}=await import("node:module");
globalThis.__sayRequire=createRequire(import.meta.url);
const code="const require=globalThis.__sayRequire;\n"+bundle.outputFiles[0].text;
const {slashCommand,sayModal}=await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
function setup({owner=true,text=null}={}){
  const t=globalThis.__say={sent:[],deferred:false,reply:null,modal:null};
  const member={id:"person",guild:{ownerId:owner?"person":"other"},roles:{cache:new Map()}};
  t.interaction={
    commandName:"say",guildId:"1546266739057234002",channelId:"channel",user:{id:"person"},
    guild:{members:{fetch:async()=>member}},
    options:{getString:()=>text},fields:{getTextInputValue:()=>text},
    showModal:async value=>{t.modal=value.toJSON();},
    deferReply:async()=>{t.deferred=true;},editReply:async value=>{t.reply=value;},
  };
  return t;
}
test("/say always opens a paragraph editor and never posts an inline draft",async()=>{
  const t=setup({text:"# NITRO # BOOST"});
  await slashCommand(t.interaction);
  assert.equal(t.sent.length,0);
  assert.equal(t.deferred,false);
  assert.equal(t.modal.custom_id,"sm:say");
  const field=t.modal.components[0].components[0];
  assert.equal(field.style,2);
  assert.equal(field.value,"# NITRO # BOOST");
  assert.equal(field.max_length,2000);
});
test("/say without text opens an empty multiline editor",async()=>{
  const t=setup();
  await slashCommand(t.interaction);
  assert.equal(t.modal.components[0].components[0].value,undefined);
  assert.equal(t.sent.length,0);
});
test("submitted Markdown keeps line breaks, spacing, emoji, mentions, and code exactly",async()=>{
  const text="\n# N1TRO <:NITRO:123456789012345678>\n-# Please note: no refunds.\n\n────────────\n# N1TRO BOOST\n$2.50 – $4.00\n\n**DESCRIPTION** ✓\n➤ Full Warranty\n➤ Delivered via Gift Link\n\nTO PURCHASE › <#1546606838718398514>\n\n```txt\n  indented text\nliteral \\\\n and # characters\n```\n";
  const t=setup({text});
  await sayModal(t.interaction);
  assert.equal(t.sent[0].content,text);
  assert.deepEqual(t.sent[0].allowedMentions.parse,[]);
  assert.equal(t.sent[0].allowedMentions.repliedUser,false);
  assert.equal(t.reply,"Message sent.");
});
test("non-owners cannot open or submit the speech editor",async()=>{
  const t=setup({owner:false,text:"hello"});
  await assert.rejects(slashCommand(t.interaction),/only available/);
  await assert.rejects(sayModal(t.interaction),/only available/);
  assert.equal(t.modal,null);
  assert.equal(t.sent.length,0);
});
test("explicitly authorized owner can use owner commands without the owner role",async()=>{
  const t=setup({owner:false,text:"Owner access"});
  const member={id:"1462534029516603462",guild:{ownerId:"other"},roles:{cache:new Map()}};
  t.interaction.guild.members.fetch=async()=>member;
  t.interaction.user.id=member.id;
  await slashCommand(t.interaction);
  assert.equal(t.modal.custom_id,"sm:say");
  await sayModal(t.interaction);
  assert.equal(t.sent[0].content,"Owner access");
});
