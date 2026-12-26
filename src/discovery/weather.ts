import { z } from "zod";
import type { Coordinates } from "../commerce/eta";

export const weatherOutput = z.object({
  condition: z.enum(["rainy","hot","cold","pleasant"]),
  temperature: z.number()
});
export type Weather = z.infer<typeof weatherOutput>;

export function interpretWeather(temperature: number, code: number): Weather {
  const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  return { temperature, condition: wet ? "rainy" : temperature >= 30 ? "hot" : temperature < 18 ? "cold" : "pleasant" };
}

const current = z.object({
  current:z.object({temperature_2m:z.number().min(-90).max(70), weather_code:z.number().int().min(0).max(99)})
});
// Coarsen to a grid of roughly 10 km. No account or precise address goes to the provider.
const cache = new Map<string,{ expires:number; response:Promise<Weather|null> }>();
export async function getWeather(destination: Coordinates, consent: boolean): Promise<Weather|null> {
  if (!consent || process.env.TWIGGY_WEATHER_ENABLED === "false") return null;
  const query = new URLSearchParams({
    latitude: destination.lat.toFixed(1),
    longitude: destination.lng.toFixed(1),
    current:"temperature_2m,weather_code"
  }).toString();
  const hit=cache.get(query);
  if(hit && hit.expires > Date.now()) return hit.response;
  if(cache.size >= 128) cache.delete(cache.keys().next().value!);
  const entry = { expires:Date.now()+900_000, response:load() };
  cache.set(query,entry);
  async function load(){
    try{
      const r=await fetch("https://api.open-meteo.com/v1/forecast?"+query,{
        cache:"no-store", signal:AbortSignal.timeout(2000),redirect:"error"
      });
      if(!r.ok) return null;
      const {current:reading}=current.parse(await r.json());
      return interpretWeather(reading.temperature_2m,reading.weather_code);
    }catch{ return null; }
  }
  const result=await entry.response;
  if (!result) entry.expires=Date.now()+30_000;
  return result;
}
