"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { z } from "zod";
import type { cartOutput, orderSnapshotOutput } from "../../src/mcp/schemas";
import styles from "./genie.module.css";

type Cart = z.infer<typeof cartOutput>;
type Preview = {
  confirmationId: string;
  expiresAt: string;
  stage: number;
  requiresAdditionalConfirmation: boolean;
  preview: z.infer<typeof orderSnapshotOutput>;
};
type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
type FoodType = "veg" | "egg" | "nonveg";
type Dish = {
  id: string;
  name: string;
  price: number;
  veg_type: FoodType;
  delivery: { etaMinutes: number };
};
type Restaurant = { id: string; name: string; dishes: Dish[] };
type Message = { role: string; content: string; recommendations?: Restaurant[] };
type Session = { id: string; createdAt: string };
type Order = { orderId: string; status: string; total: number; canCancel: boolean; remainingMinutes: number };
type Address = { id: string; label: string; lat: number; lng: number };
type Profile = { city: string; diet: Diet; allergens: string[]; budget: number | null };
type Tracking = { orderId: string; status: string; remainingMinutes: number; history: { status: string; at: string }[] };
type View = "chat" | "account" | "cart";
type Busy = "auth" | "chat" | "cart" | "checkout" | "account";
type CartAction =
  | { action: "add" | "update"; dishId: string; quantity: number }
  | { action: "remove"; dishId: string }
  | { action: "clear" }
  | { action: "select_address"; addressId: string };
type GenieEvent =
  | { type: "session"; id: string }
  | { type: "recommendations"; restaurants: Restaurant[] }
  | { type: "message"; content: string; recommendations?: Restaurant[] }
  | { type: "cart"; cart: Cart }
  | { type: "preview"; data: Preview }
  | { type: "error"; message: string }
  | { type: "metrics" };

const cityCoordinates: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
const cities = Object.keys(cityCoordinates);
const dietOptions: { value: Diet; label: string }[] = [
  { value: "nonveg", label: "All foods (veg, egg & non-veg)" },
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Vegetarian & egg" },
];
const foodGroups: { value: FoodType; label: string; group: string }[] = [
  { value: "veg", label: "Veg", group: "Vegetarian" },
  { value: "egg", label: "Egg", group: "Egg" },
  { value: "nonveg", label: "Non-veg", group: "Non-vegetarian" },
];
const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const stageLabels: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Preparing your meal",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
const price = (value: number) => `₹${value.toLocaleString("en-IN")}`;

function readableViolation(code: string) {
  if (code.includes("ALLERGEN_VIOLATION")) return "Contains an allergen you have excluded.";
  if (code.includes("UNKNOWN_ALLERGEN")) return "Please check your saved allergens.";
  if (code.includes("RESTAURANT_CLOSED")) return "The restaurant is currently closed.";
  if (code.includes("CITY_MISMATCH")) return "This restaurant is outside your delivery city.";
  if (code.includes("DIET_VIOLATION")) return "Does not match the selected food preference.";
  if (code.includes("BUDGET_EXCEEDED")) return "Exceeds the requested budget.";
  if (code.includes("ETA_EXCEEDED")) return "Exceeds the requested delivery time.";
  if (code.includes("SPICE_REQUIREMENT")) return "Does not match the requested spice level.";
  return "Review your cart and try again.";
}

class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function responseError(response: Response) {
  const data = await response.json().catch(() => null);
  const violations = Array.isArray(data?.violations)
    ? [...new Set(data.violations.filter((v: unknown): v is string => typeof v === "string").map(readableViolation))]
    : [];
  return new ApiError(
    violations.length
      ? violations.join(" ")
      : typeof data?.error === "string" ? data.error : "The request failed. Please try again.",
    response.status,
  );
}

function FoodLabel({ type }: { type: FoodType }) {
  const label = foodGroups.find(group => group.value === type)?.label;
  return <span className={styles.foodLabel} data-food={type}><span aria-hidden="true" className={styles.foodMark} />{label}</span>;
}

function FormattedText({ content }: { content: string }) {
  return <>{content.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : part
  )}</>;
}

function RecommendationList({ restaurants, cart, disabled, onAdd }: {
  restaurants: Restaurant[];
  cart?: Cart;
  disabled: boolean;
  onAdd: (dishId: string, dishName: string) => void;
}) {
  // Group only server-provided recommendations attached to this conversation turn.
  const groups = foodGroups.map(group => ({
    ...group,
    restaurants: restaurants.flatMap(restaurant => {
      const dishes = restaurant.dishes.filter(dish => dish.veg_type === group.value);
      return dishes.length ? [{ ...restaurant, dishes }] : [];
    }),
  })).filter(group => group.restaurants.length > 0);
  if (!groups.length) return null;
  return <div className={styles.recommendations} aria-label="Recommended menu items">
    {groups.map(group => <section key={group.value} className={styles.recommendationGroup}>
      <h3 data-food={group.value}><span aria-hidden="true" className={styles.foodMark} />{group.group} options</h3>
      {group.restaurants.map(restaurant => <div key={restaurant.id} className={styles.restaurantCard}>
        <h4>{restaurant.name}</h4>
        {restaurant.dishes.map(dish => {
          const quantity = cart?.items.find(item => item.dishId === dish.id)?.quantity ?? 0;
          return <div className={styles.dishCard} key={dish.id}>
            <div className={styles.dishInfo}>
              <strong>{dish.name}</strong>
              <small>{price(dish.price)} · {dish.delivery.etaMinutes} min</small>
              {quantity > 0 && <small className={styles.inCart}>{quantity} in cart</small>}
            </div>
            <button className={styles.addButton} disabled={disabled || quantity >= 100}
              aria-label={`Add ${dish.name} from ${restaurant.name} to cart`}
              onClick={() => onAdd(dish.id, dish.name)}>Add +</button>
          </div>;
        })}
      </div>)}
    </section>)}
  </div>;
}

export default function Genie() {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState(cities[0]);
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [allergens, setAllergens] = useState("");
  const [budget, setBudget] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [session, setSession] = useState<string>();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [message, setMessage] = useState("");
  const [cart, setCart] = useState<Cart>();
  const [preview, setPreview] = useState<Preview>();
  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressLabel, setAddressLabel] = useState("Home");
  const [tracking, setTracking] = useState<Tracking>();
  const [tab, setTab] = useState<View>("chat");
  const messagesRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const container = messagesRef.current;
    if (tab !== "chat" || !container) return;
    // Start at the actionable recommendations, not at the bottom of a long
    // reply. Do not jump the conversation when a quantity button is clicked.
    const latest = container.children.item(messages.length - 1);
    if (messages.at(-1)?.recommendations?.length && latest instanceof HTMLElement) {
      container.scrollTop += latest.getBoundingClientRect().top - container.getBoundingClientRect().top;
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, tab]);

  function showView(view: View) {
    setTab(view);
    window.requestAnimationFrame(() => {
      document.getElementById(`genie-${view}`)?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }

  function resetConversation() {
    setSession(undefined);
    setMessages([]);
    setMessage("");
    setPreview(undefined);
    setNotice("");
    setTab("chat");
  }

  function resetWorkspace() {
    resetConversation();
    setCart(undefined);
    setOrders([]);
    setSessions([]);
    setAddresses([]);
    setTracking(undefined);
    setLatitude("");
    setLongitude("");
    setAddressLabel("Home");
    setCity(cities[0]);
    setDiet("nonveg");
    setAllergens("");
    setBudget("");
  }

  function applyProfile(profile: Profile | undefined) {
    if (!profile) return;
    setCity(profile.city);
    setDiet(profile.diet);
    setAllergens(profile.allergens.join(", "));
    setBudget(profile.budget?.toString() ?? "");
  }

  async function api<T>(path: string, method = "GET", body?: unknown, auth = token): Promise<T> {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw await responseError(response);
    return response.json() as Promise<T>;
  }

  function adoptCart(next: Cart) {
    // A delayed read must never overwrite a newer successful cart mutation.
    setCart(current => current && current.version > next.version ? current : next);
  }

  async function refreshCart(auth = token) {
    const data = await api<{ cart: Cart }>("/api/cart/manual", "GET", undefined, auth);
    adoptCart(data.cart);
  }

  async function refresh(auth = token) {
    // Each successful read updates its own state. History/profile failure must not
    // suppress a successful cart refresh.
    const results = await Promise.allSettled([
      refreshCart(auth),
      api<{ sessions: Session[] }>("/api/genie", "GET", undefined, auth).then(data => setSessions(data.sessions)),
      api<{ orders: Order[] }>("/api/orders", "GET", undefined, auth).then(data => setOrders(data.orders)),
      api<{ addresses: Address[]; profile?: Profile }>("/api/profile", "GET", undefined, auth).then(data => {
        setAddresses(data.addresses ?? []);
        applyProfile(data.profile);
      }),
    ]);
    const failed = results.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  }

  async function run(kind: Busy, fn: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && token) {
        resetWorkspace();
        setToken("");
        setPassword("");
        setError("Your session has ended. Please sign in again.");
      } else {
        setError(e instanceof Error ? e.message : "The request failed. Please try again.");
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  function auth(e: FormEvent) {
    e.preventDefault();
    void run("auth", async () => {
      const creating = register;
      const registerCity = city;
      const response = await api<{ token: string; user: { profile?: Profile } }>(
        `/api/auth/${creating ? "register" : "login"}`,
        "POST",
        creating ? { email, password, city, diet } : { email, password },
        "",
      );
      resetWorkspace();
      setPassword("");
      setToken(response.token);
      setRegister(false);
      applyProfile(response.user.profile);
      if (creating) {
        const [lat, lng] = cityCoordinates[registerCity];
        await api("/api/addresses", "POST", { label: "City centre (demo)", lat, lng }, response.token);
      }
      await refresh(response.token);
    });
  }

  function signOut() {
    void run("auth", async () => {
      try {
        await api("/api/auth/logout", "POST");
      } finally {
        resetWorkspace();
        setToken("");
        setPassword("");
        setEmail("");
        setRegister(false);
      }
    });
  }

  function send(text = message) {
    if (!text.trim() || inFlight.current) return;
    void run("chat", async () => {
      setMessage("");
      setPreview(undefined);
      setMessages(old => [...old, { role: "user", content: text.trim() }]);
      let pendingRecommendations: Restaurant[] | undefined;
      let receivedReply = false;
      let streamError = "";
      try {
        const response = await fetch("/api/genie", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ sessionId: session, message: text.trim(), mode: "shopping" }),
        });
        if (!response.ok) throw await responseError(response);
        if (!response.body) throw new Error("Genie did not return a response. Please try again.");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const consume = (line: string) => {
          if (!line.trim()) return;
          const event = JSON.parse(line) as GenieEvent;
          switch (event.type) {
            case "session":
              setSession(event.id);
              break;
            case "recommendations":
              pendingRecommendations = event.restaurants;
              break;
            case "cart":
              adoptCart(event.cart);
              setPreview(current => current?.preview.cartVersion === event.cart.version ? current : undefined);
              break;
            case "message": {
              receivedReply = true;
              // Capture this turn's data before React schedules the state updater.
              // Clearing a mutable stream variable earlier loses the Add buttons.
              const recommendations = event.recommendations ?? pendingRecommendations;
              setMessages(old => [...old, {
                role: "assistant",
                content: event.content,
                recommendations,
              }]);
              pendingRecommendations = undefined;
              break;
            }
            case "preview":
              setPreview(event.data);
              showView("cart");
              break;
            case "error":
              streamError = event.message;
              break;
          }
        };
        try {
          while (true) {
            const { done, value } = await reader.read();
            buffer += decoder.decode(value, { stream: !done });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) consume(line);
            if (done) {
              if (buffer.trim()) consume(buffer);
              break;
            }
          }
        } finally {
          reader.releaseLock();
        }
        if (streamError) throw new Error(streamError);
        if (!receivedReply) throw new Error("Genie did not finish replying. Review your cart before retrying.");
      } finally {
        // The canonical cart is refreshed even after an interrupted stream.
        // A failed history/profile request cannot prevent it from updating.
        await refresh().catch(() => setError("Some account details could not refresh. Please retry or sign in again."));
      }
    });
  }

  function edit(action: CartAction, dishName?: string) {
    void run("cart", async () => {
      setPreview(undefined);
      try {
        const data = await api<{ cart: Cart }>("/api/cart/manual", "POST", action);
        adoptCart(data.cart);
        setNotice(action.action === "add"
          ? `${dishName ?? "Item"} added to your cart.`
          : action.action === "clear" ? "Your cart is now empty."
          : action.action === "select_address" ? "Delivery address updated."
          : action.action === "remove" ? "Item removed from your cart." : "Cart quantity updated.");
      } catch (err) {
        // Refresh after conflicts so controls never keep a stale quantity.
        await refreshCart().catch(() => undefined);
        throw err;
      }
    });
  }

  function approve() {
    if (!preview) return;
    void run("checkout", async () => {
      const extra = preview.stage === 1 && preview.requiresAdditionalConfirmation;
      const path = `/api/orders/${extra ? "confirm" : "place"}`;
      if (extra) {
        const data = await api<Preview>(path, "POST", { confirmationId: preview.confirmationId, approved: true });
        setPreview(data);
      } else {
        const data = await api<{ orderId: string; total: number }>(path, "POST", { confirmationId: preview.confirmationId, approved: true });
        setPreview(undefined);
        setNotice(`Simulated order placed · ${price(data.total)}`);
        setMessages(old => [...old, { role: "assistant", content: `Order placed: ${data.orderId}. Total ${price(data.total)}.` }]);
        await refresh();
      }
    });
  }

  const disabled = busy !== null;
  const itemCount = cart?.itemCount ?? 0;
  const total = cart?.total ?? 0;

  return <main className={styles.shell}>
    <header className={styles.header}>
      <strong>✦ Twiggy <span>Genie</span></strong>
      <Link href="/">Browse menus</Link>
      {token && <button disabled={disabled} onClick={signOut}>Sign out</button>}
    </header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!token ? <section className={styles.login}>
      <h1>What are you craving?</h1>
      <p>Chat with Genie to discover food and place simulated orders.</p>
      <form onSubmit={auth}>
        <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Password<input type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={8} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {register && <>
          <label>City<select value={city} onChange={e => setCity(e.target.value)}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Food preference<select value={diet} onChange={e => setDiet(e.target.value as Diet)}>{dietOptions.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
          <p className={styles.help}>A city-centre delivery address will be created for your demo account.</p>
        </>}
        <button disabled={disabled}>{busy === "auth" ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
      </form>
      <button disabled={disabled} onClick={() => { setRegister(!register); setError(""); }}>{register ? "Already registered? Sign in" : "New here? Create account"}</button>
    </section> : <>
      <div className={styles.mobileNav} aria-label="Workspace views">
        {(["chat", "account", "cart"] as const).map(t => <button key={t} aria-pressed={tab === t} onClick={() => showView(t)}>
          {t === "chat" ? "Genie chat" : t === "account" ? "Account & orders" : `Cart (${itemCount})`}
        </button>)}
      </div>
      {notice && <div role="status" className={styles.notice}>
        <span>✓ {notice}</span>
        {itemCount > 0 && <button onClick={() => showView("cart")}>View cart · {itemCount}</button>}
      </div>}
      <div className={styles.columns} data-tab={tab}>
        <aside id="genie-account" className={`${styles.panel} ${styles.accountPanel}`}>
          <button disabled={disabled} onClick={() => { resetConversation(); showView("chat"); }}>＋ New chat</button>
          <h2>History</h2>
          {!sessions.length && <p className={styles.help}>Your conversations will appear here.</p>}
          {sessions.map(s => <button key={s.id} disabled={disabled} onClick={() => void run("account", async () => {
            const d = await api<{ messages: Message[] }>(`/api/genie?sessionId=${s.id}`);
            setSession(s.id);
            setMessages(d.messages);
            setMessage("");
            setPreview(undefined);
            showView("chat");
          })}>{new Date(s.createdAt).toLocaleString()}</button>)}
          <h2>Profile</h2>
          <label>City<select value={city} onChange={e => setCity(e.target.value)}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Food preference<select value={diet} onChange={e => setDiet(e.target.value as Diet)}>{dietOptions.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
          <label>Allergens (comma separated)<input value={allergens} onChange={e => setAllergens(e.target.value)} /></label>
          <label>Budget preference ₹ (optional)<input type="number" min="1" max="100000" value={budget} onChange={e => setBudget(e.target.value)} /></label>
          <p className={styles.help}>Food and budget preferences are not spending or cart limits in this shopping view. Genie follows your request. Saved allergens are still checked.</p>
          <button disabled={disabled} onClick={() => void run("account", async () => {
            await api("/api/profile", "PATCH", { city, diet, allergens: allergens.split(",").map(s => s.trim()).filter(Boolean), budget: budget ? Number(budget) : null });
            setPreview(undefined);
            await refresh();
            setNotice("Profile saved.");
          })}>Save profile</button>
          <h2>Delivery address</h2>
          <label>Use saved address<select disabled={disabled} value={cart?.destination?.addressId ?? ""} onChange={e => {
            if (e.target.value) edit({ action: "select_address", addressId: e.target.value });
          }}><option value="" disabled>Choose address</option>{addresses.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
          <label>New address label<input maxLength={100} value={addressLabel} onChange={e => setAddressLabel(e.target.value)} /></label>
          <label>Latitude<input type="number" step="any" value={latitude} onChange={e => setLatitude(e.target.value)} /></label>
          <label>Longitude<input type="number" step="any" value={longitude} onChange={e => setLongitude(e.target.value)} /></label>
          <button disabled={disabled || !latitude || !longitude} onClick={() => void run("account", async () => {
            await api("/api/addresses", "POST", { label: addressLabel.trim() || "Saved address", lat: Number(latitude), lng: Number(longitude) });
            setPreview(undefined);
            setLatitude("");
            setLongitude("");
            await refresh();
            setNotice("Address saved.");
          })}>Save address</button>
          <p className={styles.help}>Changing the delivery address invalidates checkout previews.</p>
          <h2>Previous orders</h2>
          {!orders.length && <p className={styles.help}>No orders yet.</p>}
          {orders.map(o => <div key={o.orderId} className={styles.item}>
            <b>{stageLabels[o.status] ?? o.status} · {price(o.total)}</b>
            <small>{o.orderId}</small>
            <button disabled={disabled} onClick={() => void run("account", async () => {
              const d = await api<{ order: Tracking }>(`/api/orders/${o.orderId}`);
              setTracking(d.order);
              await refresh();
            })}>Track</button>
            {o.canCancel && <button disabled={disabled} onClick={() => {
              if (window.confirm(`Cancel order ${o.orderId}?`)) void run("account", async () => {
                await api(`/api/orders/${o.orderId}/cancel`, "POST");
                setTracking(undefined);
                await refresh();
                setNotice("Order cancelled.");
              });
            }}>Cancel order</button>}
          </div>)}
          {tracking && <section className={styles.timeline}>
            <h2>Delivery progress</h2>
            <p>{stageLabels[tracking.status] ?? tracking.status} · {tracking.remainingMinutes} min remaining</p>
            <ol>{(tracking.status === "CANCELLED" ? [...stages.filter(t => tracking.history.some(h => h.status === t)), "CANCELLED"] : stages).map(t => {
              const event = tracking.history.find(h => h.status === t);
              return <li key={t} data-complete={!!event}><span>{event ? "✓" : "○"}</span><div>{stageLabels[t]}{event && <small>{new Date(event.at).toLocaleTimeString()}</small>}</div></li>;
            })}</ol>
            <button disabled={disabled} onClick={() => void run("account", async () => {
              const d = await api<{ order: Tracking }>(`/api/orders/${tracking.orderId}`);
              setTracking(d.order);
              await refresh();
            })}>Refresh tracking</button>
          </section>}
        </aside>

        <section id="genie-chat" className={styles.chat}>
          <h1>Let’s find your next meal.</h1>
          {!messages.length && <div className={styles.suggestions}>{["Something spicy under ₹300 in 30 minutes", "Show me vegetarian options", "Show me non-vegetarian options"].map(t =>
            <button key={t} disabled={disabled} onClick={() => send(t)}>{t}</button>
          )}</div>}
          <div ref={messagesRef} aria-live="polite" className={styles.messages}>
            {messages.map((m, i) => <div key={i} className={m.role === "user" ? styles.user : styles.assistant}>
              <small>{m.role === "user" ? "You" : "Genie"}</small>
              {m.role === "assistant" && !!m.recommendations?.length && <RecommendationList restaurants={m.recommendations} cart={cart} disabled={disabled} onAdd={(dishId, dishName) => edit({ action: "add", dishId, quantity: 1 }, dishName)} />}
              <p>{m.role === "user" ? m.content : <FormattedText content={m.content} />}</p>
            </div>)}
            {busy === "chat" && <div className={styles.thinking} role="status"><span className={styles.thinkingDots} aria-hidden="true"><i /><i /><i /></span><span>Finding something tasty for you…</span></div>}
          </div>
          <form className={styles.composer} onSubmit={e => { e.preventDefault(); send(); }}>
            <input aria-label="Your message" value={message} maxLength={2000} onChange={e => setMessage(e.target.value)} placeholder="Tell Genie what you want…" />
            <button disabled={disabled || !message.trim()}>Send</button>
          </form>
        </section>

        <aside id="genie-cart" className={`${styles.panel} ${styles.cartPanel}`}>
          <div className={styles.cartHeading}><h2>Your cart</h2><small>{itemCount} {itemCount === 1 ? "item" : "items"}</small></div>
          {!cart && <p>Loading your cart…</p>}
          {cart && !cart.items.length && <div className={styles.emptyCart}><p>Your cart is empty.</p><button onClick={() => showView("chat")}>Find something to eat</button></div>}
          {cart?.items.map(i => <div key={i.dishId} className={styles.item}>
            <FoodLabel type={i.veg_type} />
            <p><b>{i.name}</b></p>
            <p>{i.restaurantName}</p>
            <p>{price(i.unitPrice)} × {i.quantity} <b> · {price(i.subtotal)}</b></p>
            <div className={styles.controls}>
              <button disabled={disabled} aria-label={`Decrease ${i.name} quantity`} onClick={() => edit(i.quantity === 1 ? { action: "remove", dishId: i.dishId } : { action: "update", dishId: i.dishId, quantity: i.quantity - 1 })}>−</button>
              <span className={styles.quantity} aria-label="Quantity">{i.quantity}</span>
              <button disabled={disabled || i.quantity >= 100} aria-label={`Increase ${i.name} quantity`} onClick={() => edit({ action: "update", dishId: i.dishId, quantity: i.quantity + 1 })}>＋</button>
              <button disabled={disabled} onClick={() => edit({ action: "remove", dishId: i.dishId })}>Remove</button>
            </div>
          </div>)}
          {!!itemCount && <>
            <div className={styles.total}><span>Subtotal</span><strong>{price(total)}</strong></div>
            <p>Estimated delivery: {cart?.etaMinutes ?? 0} min</p>
            {cart && !cart.valid && <div className={styles.cartWarning} role="alert">
              <b>Review before checkout</b>
              {[...new Set(cart.violations.map(readableViolation))].map(v => <p key={v}>{v}</p>)}
              <p>You can still remove items, update quantities or clear the cart.</p>
            </div>}
          </>}
          <div className={styles.cartActions}>
            <button className={styles.primary} disabled={disabled || !itemCount || !cart?.valid} onClick={() => void run("checkout", async () => {
              setPreview(await api<Preview>("/api/orders/preview", "POST"));
            })}>Preview order</button>
            <button disabled={disabled || !itemCount} onClick={() => edit({ action: "clear" })}>Clear cart</button>
            {!cart && <button disabled={disabled} onClick={() => void run("cart", () => refreshCart())}>Refresh cart</button>}
          </div>
          {preview && <div className={styles.approval}>
            <h2>{preview.stage === 2 ? "Final confirmation" : "Review order"}</h2>
            {preview.preview.items.map(i => <p key={i.dishId}>{i.name} × {i.quantity} · {price(i.subtotal)}</p>)}
            <p><b>Total {price(preview.preview.total)} · {preview.preview.etaMinutes} min</b></p>
            <p>Delivery: {addresses.find(a => a.id === preview.preview.destination.addressId)?.label ?? "Selected address"}</p>
            <p>Expires {new Date(preview.expiresAt).toLocaleTimeString()}</p>
            <button disabled={disabled} onClick={approve}>{preview.stage === 1 && preview.requiresAdditionalConfirmation ? "Approve high-value preview" : "Confirm and place simulated order"}</button>
            <button disabled={disabled} onClick={() => setPreview(undefined)}>Dismiss</button>
          </div>}
        </aside>
      </div>
    </>}
  </main>;
}
