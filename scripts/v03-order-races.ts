import "dotenv/config";
import assert from "node:assert/strict";
import { database } from "../src/db/client";
import { mutateCart } from "../src/commerce/cart";
import { previewOrder, placeOrder, cancelOrder } from "../src/commerce/orders";
import { hashConfirmationToken } from "../src/commerce/confirmation";
import { CITY_COORDINATES } from "../src/commerce/cities";
const db = database();
let userId: string | undefined;
try {
  const user = await db.user.create({data:{profile:{create:{diet:"veg",city:"Bengaluru",allergens:["peanut"],budget:300}},cart:{create:{}},addresses:{create:{label:"Test",...CITY_COORDINATES.Bengaluru}}}});
  userId = user.id;
  await mutateCart(user.id,{action:"add",dishId:"D2118",quantity:1});
  const expired = await previewOrder(user.id);
  await db.orderConfirmation.update({where:{digest:hashConfirmationToken(expired.confirmationId)},data:{expiresAt:new Date(Date.now()-60000)}});
  await assert.rejects(placeOrder(user.id,expired.confirmationId,true),{code:"CONFIRMATION_EXPIRED"});
  assert.equal(await db.order.count({where:{userId:user.id}}),0);
  const preview = await previewOrder(user.id);
  const attempts = await Promise.allSettled(Array.from({length:5},()=>placeOrder(user.id,preview.confirmationId,true)));
  assert.equal(attempts.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(await db.order.count({where:{userId:user.id}}),1);
  const order = await db.order.findFirstOrThrow({where:{userId:user.id}});
  await db.order.update({where:{id:order.id},data:{placedAt:new Date(Date.now()-120000),dispatchAt:new Date(Date.now()-60000),etaAt:new Date(Date.now()+60000)}});
  await assert.rejects(cancelOrder(user.id,order.id));
  assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).cancelledAt,null);
  console.log("PASS: expired confirmation, concurrent placement, post-dispatch cancellation");
} finally {
  if(userId){
    await db.$transaction(async tx=>{
      const orders=await tx.order.findMany({where:{userId},select:{id:true}});
      const ids=orders.map(o=>o.id);
      await tx.orderStatusEvent.deleteMany({where:{orderId:{in:ids}}});
      await tx.orderItem.deleteMany({where:{orderId:{in:ids}}});
      await tx.order.deleteMany({where:{userId}});
      await tx.orderConfirmation.deleteMany({where:{userId}});
      await tx.cartItem.deleteMany({where:{userId}});
      await tx.cart.deleteMany({where:{userId}});
      await tx.address.deleteMany({where:{userId}});
      await tx.userProfile.deleteMany({where:{userId}});
      await tx.user.delete({where:{id:userId}});
    });
  }
  await db.$disconnect();
}
