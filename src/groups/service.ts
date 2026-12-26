import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database } from "../db/client";
import { generateConfirmationToken, hashConfirmationToken, ConfirmationError } from "../commerce/confirmation";
import { confirmHighValueOrder, OrderError, previewOrder, placeOrder } from "../commerce/orders";
import { validateDish } from "../commerce/safety";
import { estimateCartDelivery } from "../commerce/eta";

const token=z.string().regex(/^[a-f0-9]{64}$/);
const displayName=z.string().trim().min(1).max(32);
const roomId=z.string().uuid();
export const createInput=z.strictObject({restaurantId:z.string().min(1).max(100),displayName,addressId:z.string().uuid().optional(),budget:z.number().int().min(1).max(100000).optional(),minutes:z.number().int().min(1).max(1440).optional()});
export const joinInput=z.strictObject({invite:token,displayName});
export const viewInput=z.strictObject({roomId});
export const editInput=z.strictObject({roomId,action:z.enum(["set","ready"]),dishId:z.string().min(1).max(100).optional(),quantity:z.number().int().min(0).max(100).optional(),note:z.string().trim().max(120).optional(),ready:z.boolean().optional(),ownRevision:z.number().int().nonnegative()});
export const manageInput=z.strictObject({roomId, action:z.enum(["kick","lock","unlock","cancel","preview","confirm","place","rotate"]),revision:z.number().int().positive(),participantId:z.string().uuid().optional(),confirmationId:token.optional(), approved:z.literal(true).optional()});
const input=z.union([createInput,joinInput,editInput,manageInput,viewInput]);
const line=z.object({dishId:z.string(),name:z.string(),quantity:z.number(),price:z.number(),note:z.string()});
const phase=z.enum(["open","locked","checkout","completed","cancelled","expired"]);
const member=z.object({id:roomId,name:displayName,userId:z.string(),ready:z.boolean(),seen:z.number(),revision:z.number(),items:z.array(line)});
const state=z.object({phase, members:z.array(member),addressId:z.string(),blocked:z.array(z.string()),budget:z.number().nullable(),messages:z.array(z.string()),digest:z.string().optional(),orderId:z.string().optional(),basketVersion:z.number().optional()});
type State=z.infer<typeof state>;
const publicMember=member.omit({seen:true,userId:true}).extend({online:z.boolean(),subtotal:z.number().int(),host:z.boolean()});
export const groupOutput=z.object({
  success:z.literal(true),roomId,revision:z.number(),phase,restaurant:z.object({name:z.string(),id:z.string(),city:z.string()}),me:roomId,host:z.boolean(),members:z.array(publicMember),messages:z.array(z.string()),budget:z.number().nullable(),total:z.number().int(),expiresAt:z.string(),delivery:z.number(),tax:z.number(),discount:z.number(),orderId:z.string().optional(),invite:token.optional(),
  menu:z.array(z.object({id:z.string(),name:z.string(),price:z.number(),veg_type:z.string(),allergens:z.array(z.string())})),
  checkout:z.object({confirmationId:token,expiresAt:z.string(),requiresAdditionalConfirmation:z.boolean(),etaMinutes:z.number(),total:z.number(),address:z.string()}).optional()
});
export type RoomView=z.infer<typeof groupOutput>;
export class GroupError extends Error {constructor(message:string, public status=409){super(message)}}
export function groupFailure(e:unknown){
  if(e instanceof GroupError || e instanceof OrderError || e instanceof ConfirmationError) return {error:e.message,status:e.status};
  if(e instanceof z.ZodError) return {error:"Check your group details and try again.",status:400};
  return {error:"Unable to update the group. Refresh and try again.",status:500};
}
function check(condition:unknown,reason:string,status=409):asserts condition{if(!condition)throw new GroupError(reason,status)}
function participant(userId:string,name:string){return {id:randomUUID(),userId,name,ready:false,seen:Date.now(),revision:0,items:[]}}
const subtotal=(m:State["members"][number])=>m.items.reduce((sum,i)=>sum+i.price*i.quantity,0);

export async function groupAction(userId:string,raw:unknown):Promise<RoomView>{
 const a=input.parse(raw);
 const db=database();
 for(let attempt=0;;attempt++){
 try{return await db.$transaction(async tx=>{
 const account=await tx.user.findUnique({where:{id:userId},select:{email:true}});
 check(account?.email,"Register a personal account to use group orders.",403);
 const now=Date.now();
 let invite:string|undefined;
 let id:string;
 if("restaurantId"in a){
   const address=await tx.address.findFirst({where:{userId,id:a.addressId},orderBy:{id:"asc"}});
   check(address,"Save a delivery address first.",400);
   const secret=generateConfirmationToken();invite=secret.token;
   const initial:State={phase:"open",addressId:address.id,budget:a.budget??null,members:[participant(userId,a.displayName)],blocked:[],messages:[a.displayName+" started a group."]};
   id=(await tx.groupRoom.create({data:{hostId:userId,restaurantId:a.restaurantId,inviteHash:secret.digest,expiresAt:new Date(now+(a.minutes??120)*60000),state:initial}})).id;
 }else if("invite"in a){
   const r=await tx.groupRoom.findUnique({where:{inviteHash:hashConfirmationToken(a.invite)},select:{id:true}});
   check(r,"Invitation not found.",404);id=r.id;
 }else id=a.roomId;
 // Serialize all adjustments against the same PostgreSQL row, including on other instances.
 await tx.groupRoom.updateMany({where:{id},data:{revision:{increment:0}}});
 const row=await tx.groupRoom.findUnique({where:{id}});
 check(row,"Group not found.",404);
 const r=state.parse(row.state),host=row.hostId===userId;
 const event=(message:string)=>{r.messages=[message,...r.messages].slice(0,8)};
 let changed=false, hash=row.inviteHash;
 if(row.expiresAt.getTime()<=now && !["completed","cancelled","expired"].includes(r.phase)){r.phase="expired";changed=true}
 const active=r.phase==="open";
 let me=r.members.find(m=>m.userId===userId);
 if("invite"in a){
   check(row.inviteHash===hashConfirmationToken(a.invite),"Invitation changed.",403);
   check(active,"This invitation is closed or expired.",410);
   if(!me){
     check(!r.blocked.includes(userId),"Invitation no longer valid.",403);
     check(r.members.length<20,"This group is full.");
     me=participant(userId,a.displayName);r.members.push(me);event(me.name+" joined.");changed=true;
   }
 }
 check(me,"You are not a member of this group.",403);
 const heartbeat=now-me.seen>12000;
 if(heartbeat)me.seen=now;
 const restaurant=await tx.restaurant.findUnique({where:{id:row.restaurantId},include:{dishes:{orderBy:{name:"asc"}}}});
 check(restaurant,"Restaurant not found.",404);
 const profiles=await tx.userProfile.findMany({where:{userId:{in:r.members.map(m=>m.userId)}}});
 const profile=profiles.find(p=>p.userId===userId);
 check(profile,"Complete your profile first.",400);
 check(profile.city===restaurant.city,"This group restaurant is in a different delivery city.",409);
 if("restaurantId"in a)check(restaurant.is_open&&restaurant.city===profile.city,"Restaurant unavailable at this location.");
 const menu=restaurant.dishes.filter(d=>validateDish({...profile,budget:null},d,restaurant).allowed);
 let checkout:RoomView["checkout"];
 if("action"in a){
  check(!["completed","cancelled","expired"].includes(r.phase),"This group is closed.");
  if("ownRevision"in a){
    check(active,"The host has locked this order.");
    check(a.ownRevision===me.revision,"Your items changed. Refresh to review.");
    if(a.action==="ready"){check(typeof a.ready==="boolean","Choose your ready state.",400);me.ready=a.ready;event(me.name+(a.ready?" is ready.":" is still choosing."))}
    else{
      check(a.dishId && typeof a.quantity==="number","Choose a dish and quantity.",400);
      const previous=me.items.find(i=>i.dishId===a.dishId);
      me.items=me.items.filter(i=>i.dishId!==a.dishId);
      if(a.quantity>0){
        const dish=menu.find(d=>d.id===a.dishId);
        check(dish,"Dish unavailable for your profile or restaurant.");
        me.items.push({dishId:dish.id,name:dish.name,quantity:a.quantity,price:dish.price,note:a.note??previous?.note??""});
        check(!r.budget||subtotal(me)<=r.budget,"That exceeds the per-person budget.");
        event(me.name+" chose "+a.quantity+" × "+dish.name+".");
      }else{check(previous,"Item not found.",404);event(me.name+" removed "+previous.name+".")}
      me.ready=false;
    }
    me.revision++;
  }else{
    check(host,"Only the host can manage checkout.",403);
    check(row.revision===a.revision,"The group changed. Review the latest cart.");
    if(a.action==="kick"){
      check(active,"Unlock the group to edit participants.");
      const target=r.members.find(m=>m.id===a.participantId);
      check(target&&target.userId!==userId,"Select another participant.",400);
      r.members=r.members.filter(m=>m!==target);r.blocked.push(target.userId);event(target.name+" was removed.");
    }else if(a.action==="rotate"){
      check(active,"Invitations closed.");const secret=generateConfirmationToken();invite=secret.token;hash=secret.digest;event("Invitation link replaced.");
    }else if(a.action==="cancel"){r.phase="cancelled";event("The host cancelled this group.")}
    else if(a.action==="unlock"){check(!active,"Group is already open.");r.phase="open";delete r.digest;event("The host reopened the cart.")}
    else if(a.action==="lock"){
      check(active&&r.members.some(m=>m.items.length),"Add at least one dish first.");
      r.phase="locked";event("The host locked the cart.");
    }else{
      check(r.phase==="locked"||r.phase==="checkout","Lock the group first.");
      const address=await tx.address.findFirst({where:{id:r.addressId,userId}});
      check(address,"Delivery address no longer available.");
      const items=new Map<string, {dishId:string,name:string,restaurantId:string,restaurantName:string,veg_type:"veg"|"egg"|"nonveg",allergens:string[],spice_level:number,quantity:number,unitPrice:number,subtotal:number}>();
      for(const m of r.members){
        const p=profiles.find(x=>x.userId===m.userId);
        check(p,"A member profile changed.");
        for(const item of m.items){
          const d=restaurant.dishes.find(d=>d.id===item.dishId);
          check(d&&d.price===item.price&&validateDish({...p,budget:null},d,restaurant).allowed&&validateDish({...profile,budget:null,diet:"nonveg"},d,restaurant).allowed,"Menu, allergy or profile changed. Unlock and review the items.");
          const quantity=item.quantity+(items.get(d.id)?.quantity??0);
          check(quantity<=100,"The group limit is 100 units per dish.");
          items.set(d.id,{dishId:d.id,name:d.name,restaurantId:restaurant.id,restaurantName:restaurant.name,veg_type:d.veg_type,allergens:d.allergens,spice_level:d.spice_level,quantity,unitPrice:d.price,subtotal:d.price*quantity});
        }
      }
      const lines=Array.from(items.values());
      const destination={addressId:address.id,lat:address.lat,lng:address.lng};
      const timing=estimateCartDelivery(lines.map(i=>({restaurantId:restaurant.id,restaurant,prepMinutes:restaurant.dishes.find(d=>d.id===i.dishId)!.prep_minutes,quantity:i.quantity})),destination);
      // Negative revisions separate group approvals from personal cart approvals.
      if(a.action==="preview")r.basketVersion=-row.revision;
      check(r.basketVersion,"Preview this group first.");
      const group={tx,cart:{version:r.basketVersion,items:lines,destination,constraints:{addressId:address.id},itemCount:lines.reduce((s,i)=>s+i.quantity,0),total:lines.reduce((s,i)=>s+i.subtotal,0),budget:null,...timing,valid:true,violations:[]}};
      if(a.action!=="preview"){
        check(a.approved===true && a.confirmationId && r.digest===hashConfirmationToken(a.confirmationId),"Explicit approval of the current preview is required.",400);
      }
      if(a.action==="place"){
        const order=await placeOrder(userId,a.confirmationId!,true,group);
        r.orderId=order.orderId;r.phase="completed";delete r.digest;event("Order confirmed.");
      }else{
        const preview=a.action==="preview"?await previewOrder(userId,group):await confirmHighValueOrder(userId,a.confirmationId!,true,group);
        r.phase="checkout";r.digest=hashConfirmationToken(preview.confirmationId);
        checkout={confirmationId:preview.confirmationId,expiresAt:preview.expiresAt,requiresAdditionalConfirmation:preview.stage===1&&preview.requiresAdditionalConfirmation,total:preview.preview.total,etaMinutes:preview.preview.etaMinutes,address:address.label};
      }
    }
  }
  changed=true;
 }
 const revision=row.revision+Number(changed);
 if(changed||heartbeat)await tx.groupRoom.update({where:{id},data:{state:r,revision,inviteHash:hash}});
 const members=r.members.map(m=>({name:m.name,items:m.items,id:m.id,revision:m.revision,ready:m.ready,online:now-m.seen<30000,host:m.userId===row.hostId,subtotal:subtotal(m)}));
 return groupOutput.parse({success:true,roomId:id,revision,phase:r.phase,restaurant,me:me.id,host,members,messages:r.messages,budget:r.budget,total:members.reduce((s,m)=>s+m.subtotal,0),expiresAt:row.expiresAt.toISOString(),delivery:0,tax:0,discount:0,orderId:r.orderId,invite,menu,checkout});
 },{isolationLevel:"Serializable",timeout:15000,maxWait:5000})}
 catch(error){
  if(attempt<5&&isSerializationError(error)){await new Promise(resolve=>setTimeout(resolve,10+Math.random()*35));continue}
  throw error;
 }
 }
}

function isSerializationError(error:unknown):boolean {
 if(!error||typeof error!=="object")return false;
 const e=error as {code?:string;meta?:{code?:string;driverAdapterError?:{cause?:{originalCode?:string;kind?:string}}};cause?:unknown};
 return e.code==="P2034" || e.code==="40001" || (e.code==="P2010" && (e.meta?.code==="40001" || e.meta?.driverAdapterError?.cause?.originalCode==="40001" || e.meta?.driverAdapterError?.cause?.kind==="TransactionWriteConflict")) || (e.cause!==error && !!e.cause && isSerializationError(e.cause));
}
