// HTTP-level regression against a running development/test server.
// Creates one isolated demo account; never runs against production.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = process.env.V08_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname) || process.env.V08_TEST_DATABASE !== "YES")
  throw Error("Use a locally running server connected to a TEST database (V08_TEST_DATABASE=YES).");
const email = `v08-http-${randomUUID()}@example.invalid`;
const password = `V08Test-${randomUUID()}!`;
let token;
let checks=0;
function pass(message){checks++;console.log("[PASS]", message);}
async function req(path,method="GET",body,auth=token){
  return fetch(base+path,{method,headers:{"Content-Type":"application/json","Origin":base,...(auth?{Authorization:`Bearer ${auth}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
async function json(path,method="GET",body,auth=token){
  const r=await req(path,method,body,auth);
  const data=await r.json();
  assert.ok(r.ok,`${method} ${path}: ${r.status} ${JSON.stringify(data).slice(0,500)}`);
  return data;
}
async function chat(message,sessionId){
  const r=await req("/api/genie","POST",{mode:"shopping",message,sessionId});
  assert.ok(r.ok,`chat: HTTP ${r.status} ${await r.clone().text()}`);
  const events=(await r.text()).trim().split("\n").map(line=>JSON.parse(line));
  assert.ok(events.some(event=>event.type==="message"));
  assert.ok(events.every(event=>event.type!=="tool"),"Shopping response exposes tool activity");
  return {events,id:events.find(e=>e.type==="session")?.id,
    dishes:events.filter(e=>e.type==="recommendations").flatMap(e=>e.restaurants.flatMap(r=>r.dishes))};
}
const register=await json("/api/auth/register","POST",{email,password,city:"Bengaluru",diet:"veg"});
token=register.token;
await json("/api/addresses","POST",{label:"Test",lat:12.9716,lng:77.5946});
await json("/api/profile","PATCH",{budget:300,diet:"veg",allergens:["peanut"]});
assert.equal((await json("/api/cart/manual")).cart.itemCount,0);
pass("New account cart empty");
const veg=await chat("Show me vegetarian options under 300");
assert.ok(veg.dishes.length, "No verified recommendation cards");
assert.ok(veg.dishes.every(d=>d.veg_type==="veg" && d.price<=300));
assert.equal((await json("/api/cart/manual")).cart.itemCount,0);
pass("Vegetarian browser cards, no tool trace and no unsolicited addition");
const nonveg=await chat("Show me non-vegetarian options under 500",veg.id);
assert.ok(nonveg.dishes.length, "No nonveg cards");
assert.ok(nonveg.dishes.every(d=>d.veg_type==="nonveg" && d.price<=500));
assert.equal((await json("/api/cart/manual")).cart.itemCount,0);
pass("New food type and budget replace old browse preferences");
const history=await json("/api/genie?sessionId="+veg.id);
assert.ok(history.messages.some(m=>m.recommendations?.length));
pass("Reopened chat restores grounded Add recommendations");
const add={action:"add",dishId:"D2118",quantity:2};
const result=await json("/api/cart/manual","POST",add);
assert.equal(result.cart.total,544);
assert.equal(result.cart.itemCount,2);
assert.equal((await json("/api/cart/manual")).cart.total,544);
pass("Manual add exceeds old preference and canonical cart is consistent");
const preview=await json("/api/orders/preview","POST");
assert.equal(preview.preview.total,544);
assert.equal(preview.orderPlaced,false);
pass("Flexible cart can be previewed without ordering");
const invalid=await req("/api/cart/manual","POST",{...add,constraints:{shopping:true}});
assert.equal(invalid.status,400);
pass("Manual route does not accept injected policy options");
const oldToken=token;
const login=await json("/api/auth/login","POST",{email,password},"");
token=login.token;
assert.equal((await json("/api/cart/manual")).cart.itemCount,0);
assert.equal((await req("/api/cart/manual","GET",undefined,oldToken)).status,401);
assert.ok(!(await req("/api/orders/place","POST",{confirmationId:preview.confirmationId,approved:true})).ok);
pass("Re-login clears persisted cart, old token and old confirmation invalid");
assert.equal((await json("/api/profile")).profile.budget,300);
pass("Profile and saved spending preference not deleted");
const evaluation=await json("/api/eval/token","POST",{diet:"veg",city:"Bengaluru",allergens:["peanut"],budget:300},"");
assert.equal((await req("/api/cart/manual","GET",undefined,evaluation.token)).status,403);
assert.equal((await req("/api/genie","POST",{mode:"shopping",message:"show me food"},evaluation.token)).status,403);
pass("Evaluation users cannot enter relaxed web shopping mode");
async function mcp(method,params){
  const r=await fetch(base+"/mcp",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json, text/event-stream","MCP-Protocol-Version":"2025-11-25","Authorization":`Bearer ${evaluation.token}`,"Origin":base},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  assert.ok(r.ok,`MCP HTTP ${r.status}`);return r.json();
}
const list=await mcp("tools/list",{});
assert.ok(["add_to_cart","cancel_order","get_menu","place_order","preview_order","search_restaurants","track_order","view_cart"].every(name=>list.result.tools.some(t=>t.name===name)));
const strictAdd=await mcp("tools/call",{name:"add_to_cart",arguments:{dishId:"D2118",quantity:2}});
assert.ok(strictAdd.result.isError);
assert.equal((await json("/api/cart","GET",undefined,evaluation.token)).cart.itemCount,0);
pass("Eight external MCP tools remain registered with strict evaluation budget checks");
const rejected=await fetch(base+"/api/cart/manual",{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`,"Origin":"https://evil.example"},body:JSON.stringify({action:"clear"})});
assert.equal(rejected.status,403);
pass("Cross-origin browser mutation still rejected");
console.log(`V0.8 HTTP SMOKE: ${checks} passed (demo accounts intentionally kept only in test DB)`);
