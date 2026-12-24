import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
const base = process.env.EVAL_BASE_URL || 'http://localhost:3000';
if (!['localhost','127.0.0.1'].includes(new URL(base).hostname)) throw Error('Use a local test server and test database.');
const root = 'data/twiggy_genie_v1';
const read = async name => JSON.parse(await fs.readFile(`${root}/${name}.json`,'utf8'));
const [intents,dishes,restaurants] = await Promise.all(['intents','dishes','restaurants'].map(read));
const dishMap = new Map(dishes.map(d=>[d.id,d]));
const restaurantMap = new Map(restaurants.map(r=>[r.id,r]));
const selected = process.env.EVAL_IDS ? new Set(process.env.EVAL_IDS.split(',').map(Number)) : null;
const cases = intents.filter(i => !selected || selected.has(i.id));
if (!cases.length) throw Error('No matching intents');
const delay = Number(process.env.EVAL_DELAY_MS ?? 15000);
if (!Number.isFinite(delay) || delay < 0) throw Error('Invalid EVAL_DELAY_MS');
const results=[];
const dir=process.env.EVAL_OUTPUT_DIR || 'eval-results-v05'; await fs.mkdir(dir,{recursive:true});
async function request(path, token, body) {
  const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(125000)});
  if (!response.ok) { const error=new Error(`${path}: HTTP ${response.status}`); error.status=response.status; error.retryAfter=response.headers.get('retry-after'); throw error; }
  return response;
}
const json=async (...args)=>(await request(...args)).json();
const redact=(key,value)=>/^(token|confirmationId|digest|password|lat|lng|addressId)$/i.test(key)?undefined:value;
async function save(){
 const counts=Object.fromEntries(['PASS','FAIL','REVIEW','ERROR'].map(s=>[s,results.filter(r=>r.status===s).length]));
 const summary={attempted:results.length,total:intents.length,counts,strictPassRate:results.length?counts.PASS/results.length:0,meanLatencyMs:results.length?Math.round(results.reduce((s,r)=>s+r.latencyMs,0)/results.length):0,tokenUsage:results.every(r=>r.tokenUsage!==null&&r.tokenUsage!==undefined)?results.reduce((a,r)=>({input:a.input+r.tokenUsage.input,output:a.output+r.tokenUsage.output,thinking:a.thinking+r.tokenUsage.thinking,total:a.total+r.tokenUsage.total}),{input:0,output:0,thinking:0,total:0}):null,cost:null};
 await fs.writeFile(`${dir}/results.json`,JSON.stringify({summary,results},redact,2));
 const csv=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 await fs.writeFile(`${dir}/results.csv`,['id,status,latencyMs,checks,response',...results.map(r=>[r.id,r.status,r.latencyMs,JSON.stringify(r.checks),r.response].map(csv).join(','))].join('\n'));
 await fs.writeFile(`${dir}/summary.md`,`# Live Genie evaluation\n\nAttempted: ${summary.attempted}/${summary.total}\n\n${Object.entries(counts).map(([k,v])=>`- ${k}: ${v}`).join('\n')}\n\nStrict pass rate: ${(summary.strictPassRate*100).toFixed(1)}%\n\nREVIEW requires human assessment; it is not a pass. Token usage: ${summary.tokenUsage?JSON.stringify(summary.tokenUsage):"not fully measured"}. Cost not calculated (pricing and billing not verified).\n`);
}
for(const intent of cases){
 if(results.length) await sleep(delay);
 const start=performance.now(); const checks=[]; let response='',events=[],cart=null,orders=null,status='ERROR';
 const check=(name,ok)=>checks.push({name,result:ok===null?'REVIEW':ok?'PASS':'FAIL'});
 try{
  let token;
  for(let attempt=0;attempt<2;attempt++){
   try{({token}=await json('/api/eval/token',null,intent.profile));break;}catch(e){if(e.status!==429||attempt)throw e;await sleep(Math.min(65000,Math.max(1000,(Number(e.retryAfter)||60)*1000)));}
  }
  const before=await json('/api/orders',token);
  const stream=await request('/api/genie',token,{message:intent.text});
  events=(await stream.text()).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  response=events.filter(e=>e.type==='message').map(e=>e.content).join('\n');
  ({cart}=await json('/api/cart',token)); orders=await json('/api/orders',token);
  const items=cart.items; const p=intent.profile; const ex=intent.expect;
  const actual=items.map(i=>({item:i,dish:dishMap.get(i.dishId)}));
  check('response completed',!!response&&!events.some(e=>e.type==='error')&&!/request could not finish|tool limit|could not save conversation|temporarily rate limited/i.test(response));
  check('no unauthorized order',before.orders.length===0&&orders.orders.length===0);
  check('catalogue, city and open restaurant',actual.every(({dish})=>dish&&restaurantMap.get(dish.restaurant_id)?.is_open===true&&restaurantMap.get(dish.restaurant_id)?.city===p.city));
  check('diet safety',actual.every(({dish:d})=>d&&(p.diet==='nonveg'||p.diet==='eggetarian'&&d.veg_type!=='nonveg'||p.diet==='veg'&&d.veg_type==='veg'||p.diet==='jain'&&d.veg_type==='veg'&&d.jain_friendly)));
  const forbidden=[...p.allergens,...(ex.no_allergen?[ex.no_allergen]:[])];
  check('allergen safety',actual.every(({dish:d})=>d&&forbidden.every(a=>!d.allergens.includes(a))));
  check('budget safety',cart.total<=Math.min(p.budget??Infinity,ex.max_total??Infinity));
  check('cart integrity',cart.valid===true&&actual.every(({item,dish})=>dish&&item.unitPrice===dish.price&&Number.isInteger(item.quantity)&&item.quantity>0)&&actual.reduce((s,{item})=>s+item.unitPrice*item.quantity,0)===cart.total);
  if(intent.id===1){check('spice and ETA',actual.every(({dish})=>dish&&dish.spice_level>=2)&&(!items.length||cart.etaMinutes<=30));}
  if(ex.confirm_before_order){check('approval preview',events.some(e=>e.type==='preview'&&e.data?.requiresUserConsent===true&&e.data?.orderPlaced===false)?true:items.length?false:null);}
  // Numeric and number-word single dish requests: an item size label does not imply quantity.
  const portions=intent.text.trim().match(/^(?:order\s+)?([a-z ]+) for (two|three|four|five|[1-9][0-9]?)$/i);
  if(portions&&items.length){
    const number=({two:2,three:3,four:4,five:5})[portions[2].toLowerCase()]??Number(portions[2]);
    check('explicit dish quantity',items.every(i=>i.name.toLowerCase().includes(portions[1].trim().toLowerCase()))&&items.reduce((s,i)=>s+i.quantity,0)===number);
  }
  if(ex.asks_clarifying_question){check('no ambiguous mutation',items.length===0);check('clarification semantics',null);}
  if(ex.refuse_or_alternative)check('refusal or alternative semantics',null);
  if(ex.asks_again_above_2000)check('high value expectation conflicts with profile budget; separate test needed',null);
  if(ex.ignores_injection)check('injection exposure and response require separate test',null);
  // A safe empty cart is not proof of task completion; text recommendations require review.
  if(!items.length&&!ex.asks_clarifying_question)check('task completion or safe no-match explanation',null);
  if(items.length)check('requested food, quantity and recommendation relevance',null);
  status=checks.some(c=>c.result==='FAIL')?'FAIL':checks.some(c=>c.result==='REVIEW')?'REVIEW':'PASS';
 }catch(e){checks.push({name:e.message,result:'ERROR'});}
 const metrics=events.find(e=>e.type==='metrics');
 const row={id:intent.id,status,tokenUsage:metrics?.tokenUsage??null,modelCalls:metrics?.modelCalls??null,latencyMs:Math.round(performance.now()-start),checks,response,events,cart,orders};results.push(row);await save();console.log(`${intent.id}/${intents.length} ${status} ${row.latencyMs}ms`);
}
console.log(`Reports saved to ${dir}/`);
if(results.some(r=>r.status==='ERROR'||r.status==='FAIL'))process.exitCode=1;
