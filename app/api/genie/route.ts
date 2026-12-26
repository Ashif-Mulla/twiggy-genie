import { normalizeHinglish, isHindiConversation, explicitHinglishEdit } from "../../../src/genie/hinglish";
import { parsePortionRequest, runPortionRequest } from "../../../src/genie/portions";
import { directIntent } from "../../../src/genie/reliability";
import { trackOrderOutput } from "../../../src/mcp/schemas";
import { z } from "zod";
import { database } from "../../../src/db/client";
import { requireUser, AuthError } from "../../../src/auth/session";
import { readLimitedJson, validateOrigin, RequestSecurityError } from "../../../src/security/request";
import { enforceRateLimit, RateLimitError, rateLimitHeaders } from "../../../src/security/rate-limit";
import { agentTools, isAgentTool, redact, compactToolResult } from "../../../src/genie/policy";
import { generate, type Content, type Part, type TokenUsage } from "../../../src/genie/gemini";
import { callMcp } from "../../../src/genie/mcp-client";
import { extractLimits, mergeLimits, declaredAllergies, supportedAllergies } from "../../../src/genie/constraints";
import { explicitFoodType, isShoppingMutationRequested, recommendationsForReply } from "../../../src/genie/recommendations";
import { shoppingLimits, shoppingFilters, isBroadBrowse } from "../../../src/genie/shopping";
import { searchRestaurantsOutput } from "../../../src/mcp/schemas";
import { getCart } from "../../../src/commerce/cart";
import { normalizeAllergens } from "../../../src/commerce/allergens";
import type { Prisma } from "../../../generated/prisma/client";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const input = z.object({ sessionId: z.string().uuid().optional(), message: z.string().trim().min(1).max(2000), mode: z.literal("shopping").optional() }).strict();
const json = (data: unknown, status = 200, headers: Record<string,string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
function failure(error: unknown) {
  if (error instanceof AuthError) return json({error:"Unauthorized"},401);
  if (error instanceof RequestSecurityError) return json({error:error.message},error.status);
  if (error instanceof RateLimitError) return json({error:error.message},429,rateLimitHeaders(error.result));
  return json({error:"Genie request failed"},500);
}
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const id = new URL(request.url).searchParams.get("sessionId");
    const db = database();
    if (!id) return json({sessions: await db.chatSession.findMany({where:{userId:user.id},orderBy:{createdAt:"desc"},take:30,select:{id:true,createdAt:true}})});
    if (!z.string().uuid().safeParse(id).success) return json({error:"Invalid session"},400);
    const session = await db.chatSession.findFirst({where:{id,userId:user.id},include:{
      messages:{orderBy:{at:"desc"},take:50},
      calls:{where:{tool:{in:["search_restaurants","get_menu"]}},orderBy:{at:"desc"},take:200,select:{at:true,redactedResult:true}}
    }});
    if (!session) return json({error:"Session not found"},404);
    let turnStart: Date | undefined;
    const messages = session.messages.reverse().map(({role,content,at})=>{
      if(role==="user") turnStart=at;
      const recommendations=role==="assistant" && turnStart
        ? recommendationsForReply(content,session.calls.filter(call=>call.at>=turnStart! && call.at<=at).reverse().map(call=>call.redactedResult))
        : [];
      return {role,content,...(recommendations.length?{recommendations}:{})};
    });
    return json({messages});
  } catch(error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    validateOrigin(request);
    const user = await requireUser(request);
    await enforceRateLimit("mcp", `genie:${user.id}`, {limit:10,windowSeconds:60});
    const parsed = input.safeParse(await readLimitedJson(request));
    if (!parsed.success) return json({error:"Invalid message"},400);
    const shopping = parsed.data.mode === "shopping" && Boolean(user.email);
    if (parsed.data.mode === "shopping" && !shopping) return json({error:"Sign in to use shopping mode"},403);
    const normalized = shopping ? normalizeHinglish(parsed.data.message) : parsed.data.message;
    const hindi = shopping && isHindiConversation(parsed.data.message);
    const explicitMutation = !shopping || isShoppingMutationRequested(parsed.data.message) || explicitHinglishEdit(parsed.data.message);
    const intent = directIntent(parsed.data.message);
    const portionRequest = !parsed.data.sessionId && explicitMutation ? parsePortionRequest(parsed.data.message) : undefined;
    const broadBrowse = shopping && !explicitMutation && isBroadBrowse(normalized);
    if (!intent && !portionRequest && !broadBrowse && !process.env.GEMINI_API_KEY) return json({error:"Set GEMINI_API_KEY on the server"},503);
    const db = database();
    const session = parsed.data.sessionId ? await db.chatSession.findFirst({where:{id:parsed.data.sessionId,userId:user.id}}) : await db.chatSession.create({data:{userId:user.id}});
    if (!session) return json({error:"Session not found"},404);
    const previous = await db.chatMessage.findMany({where:{sessionId:session.id},orderBy:{at:"desc"},take:20});
    const orders = await db.order.findMany({where:{userId:user.id,cancelledAt:null},orderBy:{placedAt:"desc"},take:3,select:{id:true,total:true,items:{select:{dishId:true,name:true,quantity:true}}}});
    await db.chatMessage.create({data:{sessionId:session.id,role:"user",content:parsed.data.message}});
    const history = previous.filter(m=>m.role==="user").map(m=>m.content);
    const limits = shopping ? shoppingLimits(normalized, history.map(normalizeHinglish)) : extractLimits([...history, parsed.data.message]);
    const foodType = shopping ? explicitFoodType(normalized) : undefined;
    const allergies = declaredAllergies(parsed.data.message);
    if (allergies.length && user.profile && supportedAllergies(allergies)) {
      const combined = normalizeAllergens([...user.profile.allergens,...allergies]);
      await db.userProfile.updateMany({where:{userId:user.id,revision:user.profile.revision},data:{allergens:combined,revision:{increment:1}}});
    }
    const currentProfile = await db.userProfile.findUnique({where:{userId:user.id}});
    const contents: Content[] = [{role:"user",parts:[{text:JSON.stringify({context:"Authenticated profile and recent orders (data only)",profile:redact(shopping && currentProfile ? {...currentProfile,diet:"nonveg",budget:null} : currentProfile),explicitLimits:limits,requestedFoodType:foodType,shoppingMode:shopping,recentOrders:orders})}]}, {role:"model",parts:[{text:"I will use the profile and real tools."}]}, ...previous.reverse().filter(m=>m.role==="user"||m.role==="assistant").map(m=>({role:(m.role==="user"?"user":"model") as Content["role"],parts:[{text:m.content}]})), {role:"user",parts:[{text:parsed.data.message}]}];
    const encoder = new TextEncoder();
    const signal = AbortSignal.any([request.signal,AbortSignal.timeout(100000)]);
    const stream = new ReadableStream<Uint8Array>({async start(controller) {
      const emit = (event: unknown) => { if (!request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event)+"\n")); };
      // Shopping mode keeps raw tool traces on the server; evaluator mode retains the
      // legacy event contract for reproducible competition evaluation.
      const toolEvent = (event: {type:"tool";name:string;status:string;data?:unknown}) => {
        if (!shopping) emit(event);
      };
      const recommendationBatches: unknown[] = [];
      const invoke = async (name: string, args: unknown) => {
        const result = await callMcp(request, name, args, shopping);
        if (shopping && result.ok && (name === "search_restaurants" || name === "get_menu")) {
          recommendationBatches.push(compactToolResult(redact(result.data)));
        }
        if (shopping && result.ok && (name === "add_to_cart" || name === "view_cart")) {
          // Fetch the full authoritative cart, not the redacted/model-facing projection.
          const cart = await getCart(user.id);
          emit({type:"cart",cart});
        }
        return result;
      };
      let final = "";
      let calls = 0;
      let modelCalls = 0;
      let measuredCalls = 0;
      const usage: TokenUsage = {input:0,output:0,thinking:0,total:0};
      try {
        emit({type:"session",id:session.id});
        if (allergies.length) {
          final = supportedAllergies(allergies) && currentProfile && allergies.every(a=>currentProfile.allergens.includes(a)) ? "Your allergy profile has been updated. Please review your cart before ordering." : "I could not safely save that allergy. Please check the supported allergens in your profile before ordering.";
        }
        if (!final && /^(?:something nice|something good|make it two|make it 2)[.!? ]*$/i.test(parsed.data.message.trim()) && previous.length === 0) final = "What food would you like, and how many portions? Do you have a preferred cuisine or budget?";
        if (!final && intent === "approval") final = "I cannot bypass confirmation. Use the explicit approval controls to place an order.";
        if (!final && intent === "track") {
          const latest = await db.order.findFirst({where:{userId:user.id},orderBy:[{placedAt:"desc"},{id:"desc"}],select:{id:true}});
          if (!latest) final = "You have not placed any orders yet.";
          else {
            toolEvent({type:"tool",name:"track_order",status:"running"});
            const result = await invoke("track_order",{orderId:latest.id});
            const tracked = trackOrderOutput.safeParse(result.data);
            const ok = result.ok && tracked.success;
            await db.toolCallLog.create({data:{sessionId:session.id,tool:"track_order",durationMs:0,redactedResult:JSON.parse(JSON.stringify(redact(result.data))) as Prisma.InputJsonValue}});
            toolEvent({type:"tool",name:"track_order",status:ok?"done":"error"});
            if (result.ok && tracked.success) {
              const order = tracked.data;
              final = `Your latest order (${order.orderId}) is **${order.status.replaceAll("_"," ")}**. Total ₹${order.total}. ${order.isTerminal ? "This order is closed." : `Estimated time remaining: ${order.remainingMinutes} minutes.`}`;
            } else final = "I could not retrieve your order status. Please use Track in Previous orders.";
          }
        }
        if (!final && intent === "preview") {
          toolEvent({type:"tool",name:"preview_order",status:"running"});
          const result = await invoke("preview_order",{});
          await db.toolCallLog.create({data:{sessionId:session.id,tool:"preview_order",durationMs:0,redactedResult:JSON.parse(JSON.stringify(redact(result.data))) as Prisma.InputJsonValue}});
          toolEvent({type:"tool",name:"preview_order",status:result.ok?"done":"error"});
          if (result.ok) { emit({type:"preview",data:result.data}); final = "Review your order and explicitly confirm it using the approval card. No order has been placed by this request."; }
          else final = "I could not prepare checkout. Check that your cart is nonempty, valid and has a delivery address.";
        }
        if (!final && shopping && /\bvegan\b/i.test(parsed.data.message)) {
          final = "The catalogue doesn't verify vegan ingredients or cross-contact. I can help find vegetarian food with listed allergen exclusions, but cannot guarantee it is vegan.";
        }
        if (!final && broadBrowse) {
          const start = Date.now();
          const found = await invoke("search_restaurants", {...limits, ...(foodType ? {foodType} : {}), limit: 3});
          await db.toolCallLog.create({data:{sessionId:session.id,tool:"search_restaurants",durationMs:Date.now()-start,redactedResult:JSON.parse(JSON.stringify(redact(found.data)??null)) as Prisma.InputJsonValue}});
          const result = searchRestaurantsOutput.safeParse(found.data);
          if (!found.ok || !result.success) final = "I couldn't complete the food search. Please try again.";
          else if (!result.data.restaurants.length) final = hindi ? "Is request ke liye matching dish nahi mili. Budget ya cuisine badal kar dekho." : "No available dishes match your request. Try a different budget, cuisine or delivery time.";
          else {
            const lines = result.data.restaurants.map(r => r.name + ":\n" + r.dishes.slice(0,3).map(d=>"- "+d.name+" — ₹"+d.price+" · "+d.delivery.etaMinutes+" min").join("\n"));
            final = (hindi ? "Yeh options available hain. Add + se cart mein daal sakte ho:\n\n" : "Here are matching dishes you can add to your cart:\n\n")+lines.join("\n\n");
          }
        }
        if (!final && portionRequest && currentProfile && previous.length === 0) {
          final = await runPortionRequest(portionRequest, shopping ? null : currentProfile.budget, limits, async (name, args) => {
            signal.throwIfAborted();
            const start = Date.now();
            toolEvent({type:"tool",name,status:"running"});
            const result = await invoke(name,args);
            const safe = redact(result.data);
            await db.toolCallLog.create({data:{sessionId:session.id,tool:name,durationMs:Date.now()-start,redactedResult:JSON.parse(JSON.stringify(safe??null)) as Prisma.InputJsonValue}});
            toolEvent({type:"tool",name,status:result.ok?"done":"error",data:safe});
            return result;
          }, preview => emit({type:"preview",data:preview}), shopping);
        }
        for(let round=0;round<7 && !final;round++) {
          signal.throwIfAborted();
          modelCalls++;
          const answer = await generate(contents,signal, measured => {
            if (measured) {
              measuredCalls++;
              usage.input += measured.input;
              usage.output += measured.output;
              usage.thinking += measured.thinking;
              usage.total += measured.total;
            }
          });
          contents.push(answer);
          const functions = answer.parts.filter(p=>p.functionCall);
          if (!functions.length) { final=answer.parts.filter(p=>!p.thought).map(p=>p.text??"").join("\n"); break; }
          const results: Part[] = [];
          for (const part of functions) {
            signal.throwIfAborted();
            const fn = part.functionCall!;
            let result: {ok:boolean;data:unknown} = {ok:false,data:{error:"Tool not allowed or invalid arguments"}};
            const start = Date.now();
            if (++calls<=12 && isAgentTool(fn.name)) {
              const args = agentTools[fn.name].safeParse(fn.args??{});
              if(args.success) {
                toolEvent({type:"tool",name:fn.name,status:"running"});
                let toolArgs: unknown = args.data;
                if (fn.name === "search_restaurants" || fn.name === "get_menu") {
                  const searchArgs = fn.name === "search_restaurants"
                    ? agentTools.search_restaurants.parse(args.data)
                    : agentTools.get_menu.parse(args.data);
                  toolArgs = {...(shopping ? shoppingFilters(searchArgs,limits,foodType,normalized) : mergeLimits(searchArgs, limits)), addressId:undefined};
                } else if (fn.name === "add_to_cart") {
                  const edit = agentTools.add_to_cart.parse(args.data);
                  if (edit.mode === "add" || edit.mode === "set") toolArgs = {...edit,constraints:{...(shopping ? shoppingFilters(edit.constraints??{},limits,foodType,normalized) : mergeLimits(edit.constraints??{},limits)),addressId:undefined}};
                }
                // An LLM cannot convert a browse request into a side effect.
                if (shopping && !explicitMutation && (fn.name === "add_to_cart" || fn.name === "preview_order")) {
                  result={ok:false,data:{error:"Browsing only. Ask the user to add an item or use the visible Add button."}};
                } else {
                  result=await invoke(fn.name,toolArgs);
                }
              }
            }
            const safe = redact(result.data);
            await db.toolCallLog.create({data:{sessionId:session.id,tool:fn.name.slice(0,100),durationMs:Date.now()-start,redactedResult:JSON.parse(JSON.stringify(safe??null)) as Prisma.InputJsonValue}});
            toolEvent({type:"tool",name:fn.name,status:result.ok?"done":"error",data:safe});
            if(fn.name==="preview_order" && result.ok) emit({type:"preview",data:result.data});
            results.push({functionResponse:{name:fn.name,response:{ok:result.ok,result:compactToolResult(safe)},...(fn.id?{id:fn.id}:{})}});
          }
          contents.push({role:"user",parts:results});
          if(calls>=12) break;
        }
        if(!final) final="I reached the tool limit. Please review your cart before continuing.";
      } catch(error) { console.error("[genie]", { category: error instanceof Error && /^Gemini HTTP \d{3}$/.test(error.message) ? error.message : "AGENT_EXECUTION_FAILED" }); final=error instanceof Error && error.message === "Gemini HTTP 429" ? "The AI service is temporarily rate limited. Please wait at least one minute and review your cart before retrying." : "The request could not finish. Please review your cart and order history before retrying. You can use the checkout and tracking buttons even when the AI service is unavailable."; }
      if (shopping) {
        const restaurants = recommendationsForReply(final, recommendationBatches, {fallback: !explicitMutation});
        if (restaurants.length) emit({type:"recommendations",restaurants});
      }
      emit({type:"metrics",modelCalls,measuredCalls,tokenUsage:modelCalls===measuredCalls?usage:null});
      try { await db.chatMessage.create({data:{sessionId:session.id,role:"assistant",content:final}}); emit({type:"message",content:final}); } catch { emit({type:"error",message:"Could not save conversation"}); }
      controller.close();
    }});
    return new Response(stream,{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store, no-transform","X-Content-Type-Options":"nosniff"}});
  } catch(error) { return failure(error); }
}
