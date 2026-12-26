import { z } from "zod";
import { database } from "../db/client";
import { getCommerceContext, McpToolError } from "../mcp/context";
import { searchRestaurants } from "../commerce/search";
import { searchRestaurantsInput, restaurantOutput, dishOutput } from "../mcp/schemas";
import { getWeather, weatherOutput, type Weather } from "./weather";

export const recommendationInput=searchRestaurantsInput.extend({
  browseAll:z.boolean().default(false),
  timeZone:z.string().trim().min(1).max(80).default("Asia/Kolkata"),
  weather:z.boolean().default(false).describe("Set true only with user permission to send rounded delivery coordinates to Open-Meteo."),
  limit:z.number().int().min(1).max(24).default(12)
});
export const recommendationOutput=z.object({
  success:z.literal(true), heading:z.string(), period:z.string(), weather:weatherOutput.nullable(),
  recommendations:z.array(dishOutput.extend({restaurantId:z.string(),restaurantName:z.string(),cuisine:z.string(),etaMinutes:z.number(),reason:z.string()})),
  restaurants:z.array(restaurantOutput.extend({matchingDishCount:z.number(),minimumPrice:z.number(),minimumEtaMinutes:z.number()}))
});

const meals = {
  "early morning":/tea|chai|coffee|idli|poha|upma/i,
  breakfast:/dosa|paratha|sandwich|breakfast|idli|poha/i,
  lunch:/biryani|thali|rice|bowl|meal/i,
  evening:/tea|chai|samosa|momo|sandwich|snack|chaat|puri/i,
  dinner:/pizza|biryani|paneer|naan|butter chicken|dal |roti|dinner/i,
  "late night":/roll|noodle|ice cream|dessert|jamun|rasmalai|brownie/i
};
const forecasts = {
  rainy:/chai|pakor|samosa|soup|momo|hot chocolate/i,
  cold:/soup|hot chocolate|biryani|khichdi|dal |chai|coffee/i,
  hot:/cold coffee|ice cream|lassi|juice|lemonade|shake|kulfi|sorbet/i,
  pleasant:/$^/
};
export function periodAt(timeZone:string,now=new Date()):keyof typeof meals {
  let hour:number;
  try {
    hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone,hour:"2-digit",hourCycle:"h23"}).format(now));
  }catch{throw new McpToolError("Choose a valid IANA time zone.","INVALID_TIME_ZONE");}
  return hour<5 || hour>=23 ? "late night" : hour<8 ? "early morning" : hour<11 ? "breakfast" : hour<15 ? "lunch" : hour<18 ? "evening" : "dinner";
}

type Restaurant = Awaited<ReturnType<typeof searchRestaurants>>["restaurants"][number];
export function rankDishes(restaurants: Restaurant[],period:keyof typeof meals, weather:Weather|null, history:Map<string,number>,budget:number|null,limit:number){
  const rows=restaurants.flatMap(r=>r.dishes.map(d=>{
    const familiar=history.get(d.id)??0;
    const seasonal=weather && forecasts[weather.condition].test(d.name);
    const meal=meals[period].test(d.name) || (period==="dinner" && r.cuisine==="North Indian");
    const eta=d.delivery.etaMinutes;
    const economical=budget!==null && d.price<=budget;
    const score=Math.min(familiar,3)*2 + (seasonal?7:0)+(meal?4:0)+(economical?2:0)
      + d.rating + r.rating/2 - Math.min(eta,90)/30 - Math.min(d.delivery.distanceKm,30)/20;
    const reason=seasonal ? weather.condition==="hot"?"A cool pick for hot weather":weather.condition==="cold"?"Warm comfort for a cold day":"A rainy-day pick"
      :familiar?"You’ve ordered this before":meal?"A "+period+" pick":economical?"Within your saved budget":eta+" min estimated delivery";
    return {score, data:{...d, restaurantId:r.id, restaurantName:r.name, cuisine:r.cuisine, etaMinutes:eta,reason}};
  })).sort((a,b)=>b.score-a.score||a.data.id.localeCompare(b.data.id));
  const seen=new Set<string>();
  return rows.filter(({data:d})=>{
    const key=d.veg_type+":"+d.name.toLowerCase();
    if(seen.has(key))return false;
    seen.add(key);return true;
  }).slice(0,limit).map(r=>r.data);
}

export async function recommendations(userId:string,input:z.input<typeof recommendationInput>,shopping=false){
  const {timeZone,weather:permission,addressId,limit,browseAll,...filters}=recommendationInput.parse(input);
  const period=periodAt(timeZone);
  const {profile,destination}=await getCommerceContext(userId,addressId);
  // Web browsing may explicitly override voluntary preferences. Allergy checks always remain.
  const selected=shopping ? {...profile,diet:browseAll || filters.foodType || filters.jainOnly ? "nonveg" as const : profile.diet,budget:null}:profile;
  if(shopping && filters.jainOnly) selected.diet="jain";
  const [catalogue,orders,weather]=await Promise.all([
    searchRestaurants(selected,destination,{...filters,limit:1000}),
    database().order.findMany({where:{userId,cancelledAt:null},orderBy:{placedAt:"desc"},take:12,select:{items:{select:{dishId:true}}}}),
    getWeather(destination,permission)
  ]);
  const history=new Map<string,number>();
  for(const order of orders)for(const {dishId} of order.items)history.set(dishId,(history.get(dishId)??0)+1);
  const picks=rankDishes(catalogue.restaurants,period,weather,history,profile.budget,limit);
  const heading=weather?.condition==="rainy"?"Rainy-day picks":weather?.condition==="hot"?"Picks for a hot day":weather?.condition==="cold"?"Cold-weather comfort":period==="late night"?"Late-night cravings":"Your "+period+" picks";
  return recommendationOutput.parse({success:true,heading,period,weather,recommendations:picks,restaurants:catalogue.restaurants.slice(0,24)});
}
