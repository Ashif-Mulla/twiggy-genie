import type { McpServer } from "@modelcontextprotocol/server";
import { createInput, joinInput, viewInput, editInput, manageInput, groupAction, groupFailure, groupOutput } from "./service";
export function registerGroupTools(server:McpServer,userId:string){
 for(const [name,description,inputSchema] of [
 ["create_group_order","Create a group at one open restaurant. Share the private invite with the user's chosen participants only. Budget is INR per participant, minutes is the time limit.",createInput],
 ["join_group_order","Join a group using its private invitation and your display name.",joinInput],
 ["get_group_cart","Read the member-only cart, participant shares, current menu, ready states and revision.",viewInput],
 ["update_group_cart","Edit only your own group items using your member revision. set uses an absolute quantity (0 removes) and optional note. ready uses a boolean.",editInput],
 ["manage_group_order","Host controls using the latest revision. Lock then preview. Only after explicit user approval send approved=true and the confirmationId. For high value confirm first and obtain separate approval before place. Never infer approval.",manageInput]
 ] as const){
 server.registerTool(name,{description,inputSchema,outputSchema:groupOutput},async (args:unknown)=>{
 try{
 const structuredContent=await groupAction(userId,inputSchema.parse(args));
 return {structuredContent,content:[{type:"text" as const,text:JSON.stringify(structuredContent)}]};
 }catch(error){return {isError:true,content:[{type:"text" as const,text:JSON.stringify({success:false,...groupFailure(error)})}]}}
 });
 }
}
