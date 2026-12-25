// Actual mobile browser smoke, using a local test server and disposable DB.
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const base=process.env.V08_BASE_URL ?? "http://localhost:3000";
if (!["localhost","127.0.0.1"].includes(new URL(base).hostname) || process.env.V08_TEST_DATABASE !== "YES") throw Error("Use a local TEST server only.");
const email=`v08-ui-${randomUUID()}@example.invalid`;
const password=`V08Test-${randomUUID()}!`;
const browser=await chromium.launch({
  headless:true,
  ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox","--disable-dev-shm-usage"]}:{})
});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await page.goto(base+"/genie");
  await page.getByRole("button",{name:"New here? Create account"}).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Create account",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Show me vegetarian options",exact:true}).click();
  const plus=page.getByRole("button",{name:/^Add .* to cart$/}).first();
  await plus.waitFor({timeout:30000});
  assert.equal(await page.getByText("Tool activity",{exact:false}).count(),0);
  await plus.click();
  await page.getByRole("button",{name:"Cart (1)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Cart (1)",exact:true}).click();
  await page.getByRole("button",{name:/Increase .* quantity/}).click();
  await page.getByRole("button",{name:"Cart (2)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Remove",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).waitFor();
  console.log("[PASS] Mobile Add +, quantity increment, remove and live cart count");
  await page.getByRole("button",{name:"Genie chat",exact:true}).click();
  await plus.click();
  await page.getByRole("button",{name:"Cart (1)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).click();
  await page.getByText("Your cart is empty.",{exact:true}).waitFor();
  console.log("[PASS] Login state clean and database cart empty");
  assert.equal(await page.getByText("Tool activity",{exact:false}).count(),0);
  console.log("V0.8 MOBILE BROWSER SMOKE PASSED");
}finally{await browser.close();}
