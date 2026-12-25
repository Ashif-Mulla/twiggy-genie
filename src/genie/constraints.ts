import { normalizeAllergens, unknownAllergens } from "../commerce/allergens";
export type Limits = { budget?: number; maxEtaMinutes?: number; minSpiceLevel?: number; allergens?: string[] };
// Conservative extraction of common explicit English constraints; not a general NLP parser.
export function extractLimits(messages: string[]): Limits {
  const result: Limits = {};
  for (const text of messages) {
    const budgets = [...text.matchAll(/(?:under|below|within|budget(?: of)?|at most|up to|less than|max(?:imum)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)\s*(?:rupees|rs\.?|inr)?(?!\d)/gi)];
    const eta = text.match(/(?:within|in|under|at most)\s*(\d+)\s*(?:minutes?|mins?)\b/i);
    for (const budget of budgets) { if (!/^\s*(?:minutes?|mins?|hours?)\b/i.test(text.slice((budget.index??0)+budget[0].length))) { const n=Number(budget[1]); if(n>0&&n<=100000) result.budget=Math.min(result.budget??n,n); } }
    if (eta) { const n=Number(eta[1]); if(n>0&&n<=1440) result.maxEtaMinutes=Math.min(result.maxEtaMinutes??n,n); }
    if (/\bspicy\b/i.test(text)&&! /\b(?:not|no|less)\s+spicy\b/i.test(text)) result.minSpiceLevel=2;
    const found = [...text.matchAll(/\b(?:no|avoid|without|allergic\s+(?:to|tp))\s+(peanuts?|groundnuts?|tree nuts?|dairy|milk|eggs?|gluten|shellfish|prawns?|shrimp|soy|soya)\b/gi)].map(m=>m[1]);
    if(found.length) result.allergens=normalizeAllergens([...(result.allergens??[]),...found]);
  }
  return result;
}
export function mergeLimits<T extends Limits>(args:T, limits:Limits):T {
  return {...args,...(limits.budget===undefined?{}:{budget:Math.min(args.budget??limits.budget,limits.budget)}),...(limits.maxEtaMinutes===undefined?{}:{maxEtaMinutes:Math.min(args.maxEtaMinutes??limits.maxEtaMinutes,limits.maxEtaMinutes)}),...(limits.minSpiceLevel===undefined?{}:{minSpiceLevel:Math.max(args.minSpiceLevel??0,limits.minSpiceLevel)}),...(limits.allergens?.length?{allergens:normalizeAllergens([...(args.allergens??[]),...limits.allergens])}:{})};
}
export function declaredAllergies(text:string):string[] {
  const match=text.match(/^\s*(?:i am|i'm|im)\s+allergic\s+(?:to|tp)\s+(.+?)[.!]?\s*$/i);
  if(!match)return [];
  return normalizeAllergens(match[1].split(/\s+and\s+|,/i));
}
export function supportedAllergies(values:string[]):boolean {return unknownAllergens(values).length===0;}
