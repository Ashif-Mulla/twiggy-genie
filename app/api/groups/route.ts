import { requireUser, AuthError } from "../../../src/auth/session";
import { validateOrigin, RequestSecurityError, readLimitedJson } from "../../../src/security/request";
import { RateLimitError, enforceRateLimit } from "../../../src/security/rate-limit";
import { groupAction, groupFailure } from "../../../src/groups/service";
export const runtime = "nodejs";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(request:Request){
 try{
  validateOrigin(request);
  const user=await requireUser(request);
  await enforceRateLimit("mcp","group:"+user.id);
  return reply(await groupAction(user.id,await readLimitedJson(request)));
 }catch(e){
   if(e instanceof AuthError)return reply({error:"Sign in to use group orders."},401);
   if(e instanceof RequestSecurityError || e instanceof RateLimitError)return reply({error:e.message},e.status);
   const {error,status}=groupFailure(e);
   return reply({error},status);
 }
}
