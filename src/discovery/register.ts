import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { recommendationInput,recommendationOutput,recommendations } from "./recommend";
import { reorderInput,reorderPrevious } from "./reorder";
import { listOrders } from "../commerce/orders";
import { cartOutput } from "../mcp/schemas";
export function registerDiscovery(server:McpServer,userId:string,shopping:boolean){
 const error=()=>({isError:true,content:[{type:"text" as const,text:"Request rejected. Review your inputs or refresh your cart."}]});
 server.registerTool("get_food_recommendations",{description:"Find available contextual food suggestions. Weather requires user permission.",inputSchema:recommendationInput,outputSchema:recommendationOutput},async args=>{
  try{const data=await recommendations(userId,args,shopping);return {structuredContent:data,content:[{type:"text" as const,text:JSON.stringify(data)}]}}catch{return error()}
 });
 server.registerTool("get_order_history",{description:"List the authenticated user's recent simulated orders.",inputSchema:z.strictObject({limit:z.number().int().min(1).max(50).default(10)})},async args=>{
  try{const data=await listOrders(userId,{limit:args.limit,offset:0});return {structuredContent:data,content:[{type:"text" as const,text:JSON.stringify(data)}]}}catch{return error()}
 });
 server.registerTool("reorder_previous_order",{description:"Append previous order items at current prices. Only after the user requests reorder. Never places an order.",inputSchema:reorderInput,outputSchema:z.object({success:z.literal(true),cart:cartOutput})},async args=>{
  try{const data={success:true as const,cart:await reorderPrevious(userId,args,shopping)};return {structuredContent:data,content:[{type:"text" as const,text:JSON.stringify(data)}]}}catch{return error()}
 });
}
