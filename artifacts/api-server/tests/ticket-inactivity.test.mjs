import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const schema = new URL("../../../lib/db/src/schema/shock.ts", import.meta.url).pathname;
const mocks = {
  "discord.js": `export const ChannelType={GuildText:0,GuildCategory:4};
    export const MessageFlags={Ephemeral:64};export const PermissionFlagsBits={};`,
  "@workspace/db": `export {shockTickets} from ${JSON.stringify(schema)};
    export const db={
      select:()=>({from:()=>({where:async()=>globalThis.__idleTest.ticket.status==="open"
        ?[structuredClone(globalThis.__idleTest.ticket)]:[]})}),
      update:()=>({set:values=>({where:()=>({
        returning:async()=>{Object.assign(globalThis.__idleTest.ticket,values);return [structuredClone(globalThis.__idleTest.ticket)];},
        then:resolve=>{Object.assign(globalThis.__idleTest.ticket,values);return resolve();}
      })})})
    };`,
  "./store": `export const getTicket=async()=>structuredClone(globalThis.__idleTest.ticket);
    export const botError=()=>{};`,
  "./ui": `export const noMentions={parse:[]};export const display=s=>s;
    export const isStaff=()=>true;export const modal=()=>{};
    export const ticketButtons=()=>{};export const ticketEmbed=()=>{};`,
  "./channels": `export const textChannel=async()=>{
    const t=globalThis.__idleTest;if(t.onFetch){const fn=t.onFetch;t.onFetch=undefined;fn();}
    return t.channel;
  };`,
  "./ai": `export const startTicketAssistance=async()=>{};`,
  "./ticket-closing": `export const closeTicketChannel=async request=>{
    const t=globalThis.__idleTest;t.closeAttempts++;
    if(t.failClose)throw new Error("No transcript log");
    if(request.automatic.signal.aborted)return false;
    t.ticket.status="closed";t.deleted=true;return true;
  };`,
};
const bundle = await build({
  entryPoints:[new URL("../src/bot/tickets.ts",import.meta.url).pathname],
  bundle:true,write:false,platform:"node",format:"esm",
  plugins:[{name:"idle-adapters",setup(builder){
    builder.onResolve({filter:/^(discord\.js|@workspace\/db|\.\/store|\.\/ui|\.\/channels|\.\/ai|\.\/ticket-closing)$/},
      args=>({path:args.path,namespace:"mock"}));
    builder.onLoad({filter:/.*/,namespace:"mock"},
      args=>({contents:mocks[args.path],loader:"js",resolveDir:process.cwd()}));
  }}],
});
const handlers = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const NativeDate=Date;
const minute=60_000;
afterEach(()=>{globalThis.Date=NativeDate;});
let sequence=0;
function setup(){
  const t=globalThis.__idleTest={
    now:0,closeAttempts:0,messages:[],
    ticket:{id:`idle-${++sequence}`,guildId:"guild",channelId:`channel-${sequence}`,userId:"customer",
      username:"Jane",category:"nitro",status:"open",idleStage:"green",
      ownerSpoken:false,clientSpoken:false,conversationChecked:true,
      idleStageAt:new NativeDate(0),lastActivityAt:new NativeDate(0),reminderSentAt:null},
  };
  globalThis.Date=class extends NativeDate{
    constructor(...args){super(...(args.length?args:[globalThis.__idleTest.now]));}
    static now(){return globalThis.__idleTest.now;}
  };
  t.channel={
    id:t.ticket.channelId,type:0,name:"🟢-nitro-jane",
    send:async message=>{
      if(t.failWarning)throw new Error("Cannot send");
      t.messages.push(message);return {createdTimestamp:t.now};
    },
    setName:async name=>{t.channel.name=name;},
  };
  t.client={user:{id:"bot"},guilds:{cache:new Map([["guild",{}]])},
    channels:{cache:new Map([[t.channel.id,t.channel]])}};
  t.tick=async minutes=>{t.now=minutes*minute;await handlers.idleReminders(t.client);};
  return t;
}
test("actual timer sends yellow owner/customer warning, red warning, and closes in order",async()=>{
  const t=setup();
  await t.tick(14);
  assert.equal(t.messages.length,0);
  await t.tick(15);
  assert.equal(t.ticket.idleStage,"yellow");
  assert.equal(t.channel.name,"🟡-nitro-jane");
  assert.match(t.messages[0].content,/This ticket has been inactive!/);
  assert.deepEqual(t.messages[0].allowedMentions,{parse:[],roles:["1546617510936445008"],users:["customer"]});
  await t.tick(19);
  assert.equal(t.messages.length,1);
  await t.tick(20);
  assert.equal(t.ticket.idleStage,"red");
  assert.equal(t.channel.name,"🔴-nitro-jane");
  assert.match(t.messages[1].content,/close in 5 minutes/);
  await t.tick(24);
  assert.equal(t.closeAttempts,0);
  await t.tick(25);
  assert.equal(t.closeAttempts,1);
  assert.equal(t.deleted,true);
});
test("a human activity event resets the name and cancels the old close deadline",async()=>{
  const t=setup();
  await t.tick(15);await t.tick(20);
  t.now=24*minute;
  await handlers.recordActivity(t.channel.id,t.client);
  assert.equal(t.ticket.idleStage,"green");
  assert.equal(t.channel.name,"🟢-nitro-jane");
  await t.tick(25);
  assert.equal(t.closeAttempts,0);
  await t.tick(39);
  assert.equal(t.ticket.idleStage,"yellow");
});
test("a failed warning cannot start a red countdown",async()=>{
  const t=setup();t.failWarning=true;
  await t.tick(15);
  assert.equal(t.ticket.idleStage,"green");
  assert.equal(t.closeAttempts,0);
});
test("archive configuration failure keeps the ticket and pauses automatic retries",async()=>{
  const t=setup();
  await t.tick(15);await t.tick(20);
  t.failClose=true;await t.tick(25);
  assert.equal(t.ticket.status,"open");
  assert.equal(t.ticket.idleStage,"blocked");
  assert.match(t.messages.at(-1).content,/ticket has been kept/);
  await t.tick(26);
  assert.equal(t.closeAttempts,1);
});
test("human activity received during the channel fetch prevents an automatic close",async()=>{
  const t=setup();
  await t.tick(15);await t.tick(20);
  t.onFetch=()=>{t.pendingRecord=handlers.recordActivity(t.channel.id,t.client);};
  await t.tick(25);
  await t.pendingRecord;
  assert.equal(t.closeAttempts,0);
  assert.equal(t.ticket.idleStage,"green");
});
test("owner and client messages stop all later warnings and closure, while remaining green",async()=>{
  const t=setup();
  await handlers.recordActivity(t.channel.id,t.client,{userId:"owner",owner:true});
  await handlers.recordActivity(t.channel.id,t.client,{userId:"customer",owner:false});
  assert.equal(t.ticket.idleStage,"engaged");
  await t.tick(1000);
  assert.equal(t.messages.length,0);
  assert.equal(t.closeAttempts,0);
  assert.equal(t.channel.name,"🟢-nitro-jane");
  // Subsequent typing must not undo the permanent exemption.
  await handlers.recordActivity(t.channel.id,t.client);
  assert.equal(t.ticket.idleStage,"engaged");
});
test("hold cancels a red timer and stays white across subsequent activity",async()=>{
  const t=setup();
  await t.tick(15);await t.tick(20);
  await handlers.holdTicket(t.channel.id,t.client);
  assert.equal(t.ticket.idleStage,"hold");
  assert.equal(t.channel.name,"⚪-nitro-jane");
  await handlers.recordActivity(t.channel.id,t.client,{userId:"customer",owner:false});
  await handlers.recordActivity(t.channel.id,t.client);
  await t.tick(1000);
  assert.equal(t.ticket.idleStage,"hold");
  assert.equal(t.channel.name,"⚪-nitro-jane");
  assert.equal(t.closeAttempts,0);
  assert.equal(t.messages.length,2);
});
