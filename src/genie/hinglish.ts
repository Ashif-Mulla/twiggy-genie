// Normalize only recognized request phrases. Preserve negation and food names.
export function normalizeHinglish(text:string):string{
 return text.normalize("NFKC")
 .replace(/[०-९]/g,d=>String("०१२३४५६७८९".indexOf(d)))
 .replace(/(?:₹\s*)?(\d+)\s*(?:rupees?|rupaye|रुपये)?\s*(?:ke\s+andar|mein|me\b|में|के अंदर)/gi,"under ₹$1 ")
 .replace(/\b(?:bhai|yaar)\b|भाई|यार/gi," ")
 .replace(/(?:कुछ|\bkuch\b)/gi,"something")
 .replace(/(?:तीखा|\bteekha\b|\btikha\b)/gi,"spicy")
 .replace(/(?:शाकाहारी|\bshakahari\b)/gi,"vegetarian")
 .replace(/(?:मांसाहारी|\bmasahari\b)/gi,"non-vegetarian")
 .replace(/(?:खाना|\bkhana\b|\bkhaane\b)/gi,"food")
 .replace(/(?:\bmann\s+hai\b|\bka\s+mann\s+hai\b|मन है)/gi," ")
 .replace(/(?:\b(?:suggest|dikha|bata)\s*(?:karo|do|o)?\b|दिखाओ|बताओ)/gi,"show")
 .replace(/\b(?:do|don)\s+(?:plate|plates|portion|portions)\b/gi,"two portions")
 .replace(/\bek\b|एक/g,"one")
 .replace(/\b(?:aur)\b|और/g," and ")
 .replace(/^\s*,\s*/,"").replace(/\s+/g," ").trim();
}
export function isHindiConversation(text:string){return /[\u0900-\u097f]|\b(?:bhai|yaar|kuch|khana|mein|andar|karo|chahiye|hata|daal|batao|dikhao)\b/i.test(text)}
export function explicitHinglishEdit(text:string){
 const value=text.normalize("NFKC").toLowerCase();
 // Deny negative/conditional phrases rather than guessing their intent.
 if(/\b(?:mat|nahi|nahin|agar|kaise|kya|suggest|recommend|batao|dikhao)\b|मत|नहीं|अगर|कैसे|क्या/.test(value))return false;
 return /\b(?:add|remove|delete|replace|update|clear|hata|daal|badha|ghata)\s*(?:kar\s*)?(?:do|de|dijiye|karo|dena|lo)\b|(?:जोड़ दो|हटा दो|डाल दो|बदल दो|बढ़ा दो|कम कर दो)/.test(value);
}
