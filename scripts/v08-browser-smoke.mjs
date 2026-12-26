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
  await page.getByRole("heading",{name:"Welcome back."}).waitFor();
  if(process.env.V09_SCREENSHOT_DIR){await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-mobile-login.png"});}
  await page.getByRole("button",{name:"New here? Create account"}).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Create account",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).filter({visible:true}).waitFor();
  await page.getByText("Restaurants near you").waitFor();
  await page.locator(".food-card").first().waitFor({timeout:30000});
  assert.equal(await page.getByRole("button",{name:/voice ordering|microphone|stop speech/i}).count(),0);
  assert.equal(await page.getByRole("dialog",{name:/voice ordering/i}).count(),0);
  await page.getByRole("textbox",{name:"Ask Genie",exact:true}).fill("Show me vegetarian options");
  assert.equal(await page.getByRole("textbox",{name:"Ask Genie",exact:true}).inputValue(),"Show me vegetarian options");
  await page.getByRole("textbox",{name:"Ask Genie",exact:true}).clear();
  await page.getByRole("textbox",{name:"Ask Genie",exact:true}).blur();
  console.log("[PASS] Text-only homepage; no voice or microphone controls");
  {
    await page.waitForTimeout(1000);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Mobile homepage overflow");
    if(process.env.V09_SCREENSHOT_DIR) await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-mobile-home.png",fullPage:false});
    await page.setViewportSize({width:1440,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Desktop homepage overflow");
    if(process.env.V09_SCREENSHOT_DIR) await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-desktop-home.png",fullPage:false});
    await page.getByRole("button",{name:"Toggle color theme"}).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
    if(process.env.V09_SCREENSHOT_DIR) await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-desktop-dark.png"});
    await page.getByRole("button",{name:"Toggle color theme"}).click();
    await page.getByRole("button",{name:"Group",exact:true}).click();
    await page.getByRole("heading",{name:"Create a room"}).waitFor();
    if(process.env.V09_SCREENSHOT_DIR) await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-desktop-group.png"});
    await page.getByRole("button",{name:"Account & orders",exact:true}).click();
    await page.getByRole("heading",{name:"Delivery addresses"}).waitFor();
    if(process.env.V09_SCREENSHOT_DIR) await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-desktop-account.png"});
    console.log("[PASS] Desktop layout, dark theme, group and account screens");

    await page.setViewportSize({width:390,height:844});
  }
  await page.getByRole("button",{name:"Genie chat",exact:true}).click();
  await page.getByRole("textbox",{name:"Your message"}).fill("Show me vegetarian options");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  assert.equal(await page.getByRole("button",{name:/voice ordering|microphone|stop speech/i}).count(),0);
  const plus=page.getByRole("button",{name:/^Add .* to cart$/}).first();
  await plus.waitFor({timeout:30000});
  assert.equal(await page.getByText("Tool activity",{exact:false}).count(),0);
  await plus.click();
  await page.getByRole("button",{name:"Cart (1)",exact:true}).filter({visible:true}).waitFor();
  if(process.env.V09_SCREENSHOT_DIR){await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-mobile-chat.png"});}
  await page.getByRole("button",{name:"Cart (1)",exact:true}).filter({visible:true}).click();
  if(process.env.V09_SCREENSHOT_DIR){await page.screenshot({path:process.env.V09_SCREENSHOT_DIR+"/v09ui-mobile-cart.png"});}
  await page.getByRole("button",{name:/Increase .* quantity/}).click();
  await page.getByRole("button",{name:"Cart (2)",exact:true}).filter({visible:true}).waitFor();
  await page.getByRole("button",{name:"Remove",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).filter({visible:true}).waitFor();
  console.log("[PASS] Mobile Add +, quantity increment, remove and live cart count");
  await page.getByRole("button",{name:"Genie chat",exact:true}).click();
  await plus.click();
  await page.getByRole("button",{name:"Cart (1)",exact:true}).filter({visible:true}).waitFor();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).filter({visible:true}).waitFor();
  await page.getByRole("button",{name:"Cart (0)",exact:true}).filter({visible:true}).click();
  await page.getByText("Your cart is empty.",{exact:true}).waitFor();
  console.log("[PASS] Login state clean and database cart empty");
  assert.equal(await page.getByText("Tool activity",{exact:false}).count(),0);
  console.log("V0.9 UI MOBILE BROWSER SMOKE PASSED");
}finally{await browser.close();}
