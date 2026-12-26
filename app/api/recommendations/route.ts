import { requireUser, AuthError } from "../../../src/auth/session";
import { validateOrigin, readLimitedJson, RequestSecurityError } from "../../../src/security/request";
import { enforceRateLimit, RateLimitError } from "../../../src/security/rate-limit";
import { recommendations, recommendationInput } from "../../../src/discovery/recommend";
import { McpToolError } from "../../../src/mcp/context";
export async function POST(request:Request){
 try{
  validateOrigin(request);const user=await requireUser(request);
  await enforceRateLimit("mcp","recommendations:"+user.id,{limit:30,windowSeconds:60});
  const parsed=recommendationInput.safeParse(await readLimitedJson(request));
  if(!parsed.success)return Response.json({error:"Invalid recommendation filters"},{status:400});
  return Response.json(await recommendations(user.id,parsed.data,!!user.email),{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return Response.json({error:e instanceof Error&&(e instanceof AuthError||e instanceof McpToolError||e instanceof RequestSecurityError||e instanceof RateLimitError)?e.message:"Recommendations temporarily unavailable"},{status:e instanceof AuthError?401:e instanceof RequestSecurityError||e instanceof RateLimitError?e.status:e instanceof McpToolError?400:503});}
}
