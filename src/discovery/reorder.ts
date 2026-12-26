import { z } from "zod";
import { database } from "../db/client";
import { buildCart, CartError, cartConstraintsSchema, manualConstraints } from "../commerce/cart";
export const reorderInput=z.strictObject({orderId:z.string().uuid(),expectedVersion:z.number().int().nonnegative()});
export async function reorderPrevious(userId:string, input:z.infer<typeof reorderInput>,shopping=false){
 return database().$transaction(async tx=>{
  const order=await tx.order.findFirst({where:{id:input.orderId,userId},include:{items:true}});
  if(!order)throw new CartError("Order not found",404);
  const cart=await tx.cart.findUnique({where:{userId},include:{items:true}});
  if(!cart||cart.version!==input.expectedVersion)throw new CartError("Cart changed. Refresh before reordering.");
  const {shopping:ignored,...stored}=cart.constraints as Record<string,unknown> ?? {};
  void ignored;
  const constraints=cartConstraintsSchema.parse(stored);
  const changed=await tx.cart.updateMany({where:{userId,version:cart.version},data:{version:{increment:1},constraints:shopping?{...manualConstraints(constraints),shopping:true}:constraints}});
  if(!changed.count)throw new CartError("Cart changed. Refresh before reordering.");
  for(const item of order.items){
   const dish=await tx.dish.findUnique({where:{id:item.dishId}});
   if(!dish)throw new CartError("A previous item is no longer available.",409);
   const quantity=item.quantity+(cart.items.find(i=>i.dishId===item.dishId)?.quantity??0);
   if(quantity>100)throw new CartError("Maximum quantity is 100 per dish.");
   await tx.cartItem.upsert({where:{userId_dishId:{userId,dishId:item.dishId}},create:{userId,dishId:item.dishId,quantity},update:{quantity}});
  }
  const result=await buildCart(tx,userId);
  if(!result.valid)throw new CartError("Some previous items cannot be reordered.",409,result.violations);
  return result;
 },{isolationLevel:"Serializable"});
}
