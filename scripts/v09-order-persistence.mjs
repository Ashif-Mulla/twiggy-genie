// Run only against a local server connected to a disposable test database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base = 'http://localhost:3000';
if (process.env.V09_TEST_DATABASE !== 'YES') throw Error('Confirm a test database using V09_TEST_DATABASE=YES.');
const email = `order-persistence-${randomUUID()}@example.invalid`;
const password = `Test-${randomUUID()}!`;
let token = '';
async function call(path, method='GET', body, auth=token, expected=200) {
  const r = await fetch(base+path,{method,headers:{'Content-Type':'application/json',Origin:base,...(auth?{Authorization:`Bearer ${auth}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await r.json();
  assert.equal(r.status,expected,`${method} ${path}: ${r.status}`);
  return data;
}
token=(await call('/api/auth/register','POST',{email,password,city:'Bengaluru',diet:'veg'},'',201)).token;
await call('/api/addresses','POST',{label:'Test',lat:12.9716,lng:77.5946},token,201);
async function place(){
  await call('/api/cart/manual','POST',{action:'add',dishId:'D2114',quantity:1});
  const preview=await call('/api/orders/preview','POST');
  return (await call('/api/orders/place','POST',{confirmationId:preview.confirmationId,approved:true},token,201)).orderId;
}
const previous=await place();
await call(`/api/orders/${previous}/cancel`,'POST');
const current=await place();
await call('/api/cart/manual','POST',{action:'add',dishId:'D2114',quantity:1});
const old=token;
await call('/api/auth/logout','POST');
await call('/api/orders','GET',undefined,old,401);
token=(await call('/api/auth/login','POST',{email,password},'')).token;
assert.equal((await call('/api/cart/manual')).cart.itemCount,0);
const list=(await call('/api/orders?limit=50&offset=0')).orders;
assert.ok(list.some(o=>o.orderId===current && !o.isTerminal));
assert.ok(list.some(o=>o.orderId===previous && o.status==='CANCELLED'));
for(const id of [current,previous]){
  const detail=(await call(`/api/orders/${id}`)).order;
  assert.ok(detail.history.some(e=>e.status==='PLACED'));
  assert.equal(detail.total,272);
}
console.log('PASS: logout revokes token, login clears cart, current and cancelled orders and tracking survive.');
