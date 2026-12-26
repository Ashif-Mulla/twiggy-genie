import { requireUser, AuthError } from "../../../../src/auth/session";
import { validateOrigin, readLimitedJson, RequestSecurityError } from "../../../../src/security/request";
import { enforceRateLimit, RateLimitError } from "../../../../src/security/rate-limit";
import { reorderPrevious,reorderInput } from "../../../../src/discovery/reorder";
import { CartError } from "../../../../src/commerce/cart";
export async function POST(request:Request){
 try{
  validateOrigin(request);const user=await requireUser(request);
  await enforceRateLimit("mcp","reorder:"+user.id,{limit:20,windowSeconds:60});
  const p=reorderInput.safeParse(await readLimitedJson(request));
  if(!p.success)return Response.json({error:"Invalid reorder request"},{status:400});
  return Response.json({success:true,cart:await reorderPrevious(user.id,p.data,!!user.email)});
 }catch(e){return Response.json({error:e instanceof CartError||e instanceof AuthError||e instanceof RequestSecurityError||e instanceof RateLimitError?e.message:"Unable to reorder. Refresh your cart."},{status:e instanceof AuthError?401:e instanceof CartError||e instanceof RequestSecurityError||e instanceof RateLimitError?e.status:409});}
}
