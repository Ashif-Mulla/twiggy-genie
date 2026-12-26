import { requireUser, AuthError } from "../../../src/auth/session";
import { validateOrigin, readLimitedJson, RequestSecurityError } from "../../../src/security/request";
import { enforceRateLimit, RateLimitError } from "../../../src/security/rate-limit";
import { getCommerceContext } from "../../../src/mcp/context";
import { searchRestaurantsInput,getMenuInput } from "../../../src/mcp/schemas";
import { searchRestaurants } from "../../../src/commerce/search";
import { getRestaurantMenu } from "../../../src/commerce/menu";
import { z } from "zod";
const input=z.discriminatedUnion("action",[searchRestaurantsInput.extend({action:z.literal("search")}),getMenuInput.extend({action:z.literal("menu")})]);
export async function POST(request:Request){
 try{
  validateOrigin(request);const user=await requireUser(request);
  await enforceRateLimit("mcp","discovery:"+user.id,{limit:45,windowSeconds:60});
  const parsed=input.safeParse(await readLimitedJson(request));
  if(!parsed.success)return Response.json({error:"Invalid search filters"},{status:400});
  const {addressId,...data}=parsed.data;
  const ctx=await getCommerceContext(user.id,addressId,!!user.email);
  const result=data.action==="menu"?await getRestaurantMenu(data.restaurantId,ctx.profile,ctx.destination,data):await searchRestaurants(ctx.profile,ctx.destination,data);
  return Response.json(result,{status:"success" in result && !result.success?404:200,headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return Response.json({error:e instanceof AuthError?"Sign in first":e instanceof RequestSecurityError||e instanceof RateLimitError?e.message:"Unable to load menu"},{status:e instanceof AuthError?401:e instanceof RequestSecurityError||e instanceof RateLimitError?e.status:400});}
}
