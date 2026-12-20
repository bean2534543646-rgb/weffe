import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const out=await build({entryPoints:[new URL("../src/bot/name-guard.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node",external:["discord.js"],
  plugins:[{name:"m",setup(b){b.onResolve({filter:/^\.\/store$/},()=>({path:"store",namespace:"m"}));b.onLoad({filter:/.*/,namespace:"m"},()=>({contents:"export const botError=()=>{}"}))}}]});
const {isBlockedName,enforceName}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
test("blocks shop and bio names",()=>{
  for(const n of ["shop in bio","antoxx | sh0p in bi0","Shop","BIO","xX_shop_Xx","bi0","s h o p i n b i o","ＳＨＯＰ in bio","shopinbio"]) assert.equal(isBlockedName(n),true,n);
});
test("keeps normal names",()=>{
  for(const n of ["Viper","Biology Fan","Bioshock","Workshop","Gabio","Shopify Dev ok".replace("Shopify","Sho"),"",null,undefined]) assert.equal(isBlockedName(n),false,String(n));
});
test("renames only non-bot, non-exempt members with blocked names",async()=>{
  const mk=(o)=>{const calls=[];return {calls,m:{user:{bot:false},displayName:"shop in bio",setNickname:async(n)=>{calls.push(n)},...o}}};
  const a=mk();assert.equal(await enforceName(a.m,()=>false),true);assert.deepEqual(a.calls,["Unknown User"]);
  const b=mk({user:{bot:true}});assert.equal(await enforceName(b.m,()=>false),false);
  const c=mk();assert.equal(await enforceName(c.m,()=>true),false);
  const d=mk({displayName:"Unknown User"});assert.equal(await enforceName(d.m,()=>false),false);
  const e=mk({setNickname:async()=>{throw new Error("Missing Permissions")}});assert.equal(await enforceName(e.m,()=>false),false);
});
