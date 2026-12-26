"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import type { z } from "zod";
import type { cartOutput, orderSnapshotOutput } from "../../src/mcp/schemas";
import styles from "./genie.module.css";
import Discovery from "./Discovery";
import { House, Search, Sparkles, ShoppingBag, UserRound, Moon, Sun, MapPin, ArrowRight, ArrowUpRight, ArrowUp, Plug, ChevronDown, Plus, MessageSquare, LogOut, X, CheckCircle2, Clock, Leaf, Flame, Utensils, ShieldCheck, Eye, EyeOff, ReceiptText } from "lucide-react";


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
type Order = { orderId: string; status: string; total: number; canCancel: boolean; remainingMinutes: number; items?: {name:string;quantity:number;unitPrice:number;subtotal:number}[]; placedAt: string; etaAt: string; isTerminal: boolean; destination?: {lat:number;lng:number;addressId?:string} };
type Address = { id: string; label: string; lat: number; lng: number };
type Profile = { city: string; diet: Diet; allergens: string[]; budget: number | null };
type Tracking = { orderId: string; status: string; remainingMinutes: number; history: { status: string; at: string }[] };
type View = "home" | "search" | "chat" | "account" | "orders" | "cart" | "mcp";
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
  const [showPassword, setShowPassword] = useState(false);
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
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressLabel, setAddressLabel] = useState("Home");
  const [tracking, setTracking] = useState<Tracking>();
  const [tab, setTab] = useState<View>("home");
  const [dark,setDark]=useState(false);
  useEffect(()=>{
    const preferred=localStorage.getItem("twiggy-theme")==="dark";
    queueMicrotask(()=>{setDark(preferred);if(location.hash.startsWith("#join="))history.replaceState(null,"",location.pathname+location.search);});
  },[]);
  useEffect(()=>{document.documentElement.dataset.theme=dark?"dark":"light"},[dark]);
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
      window.scrollTo({ top: 0, behavior: "instant" });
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
    setOrdersLoaded(false);
    setOrdersError("");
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

  async function refreshOrders(auth = token) {
    try {
      const all = new Map<string, Order>();
      let offset = 0;
      for (;;) {
        const data = await api<{ orders: Order[]; pagination: { hasMore: boolean } }>(`/api/orders?limit=50&offset=${offset}`, "GET", undefined, auth);
        for (const order of data.orders) all.set(order.orderId, order);
        if (!data.pagination.hasMore) break;
        if (!data.orders.length) throw new Error("Incomplete order history. Please retry.");
        offset += data.orders.length;
      }
      setOrders([...all.values()]);
      setOrdersLoaded(true);
      setOrdersError("");
    } catch (e) {
      setOrdersError(e instanceof Error ? e.message : "Could not load orders. Please retry.");
      throw e;
    }
  }

  async function refreshTracking(orderId: string) {
    const data = await api<{ order: Tracking }>(`/api/orders/${orderId}`);
    setTracking(data.order);
  }

  async function refresh(auth = token) {
    // Each successful read updates its own state. History/profile failure must not
    // suppress a successful cart refresh.
    const results = await Promise.allSettled([
      refreshCart(auth),
      api<{ sessions: Session[] }>("/api/genie", "GET", undefined, auth).then(data => setSessions(data.sessions)),
      refreshOrders(auth),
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
        setShowPassword(false);
        setError("Your session has ended. Please sign in again.");
      } else {
        setError(e instanceof Error ? e.message : "The request failed. Please try again.");
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  function auth(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    // Read the submitted input values, including browser/password-manager autofill
    // that may not fire a React change event. Never trim or alter the password.
    const form = new FormData(e.currentTarget);
    const submittedEmail = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const creating = register;
    const registerCity = city;
    void run("auth", async () => {
      if (creating && password !== String(form.get("confirmPassword") ?? "")) {
        throw new Error("Passwords do not match. Please check both fields.");
      }
      const response = await api<{ token: string; user: { email: string; profile?: Profile } }>(
        `/api/auth/${creating ? "register" : "login"}`,
        "POST",
        creating ? { email: submittedEmail, password, city: registerCity, diet } : { email: submittedEmail, password },
        "",
      );
      resetWorkspace();
      setShowPassword(false);
      setEmail(response.user.email);
      setToken(response.token);
      setRegister(false);
      applyProfile(response.user.profile);
      setTab("home");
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
        setShowPassword(false);
        setEmail("");
        setRegister(false);
      }
    });
  }

  function send(text = message) {
    if (!text.trim() || inFlight.current) return;
    showView("chat");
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
        showView("orders");
        await Promise.all([refresh(), refreshTracking(data.orderId)]);
      }
    });
  }

  function reorder(orderId:string){
    if(!cart)return;
    void run("cart",async()=>{const d=await api<{cart:Cart}>("/api/orders/reorder","POST",{orderId,expectedVersion:cart.version});adoptCart(d.cart);setPreview(undefined);setNotice("Previous items added at current prices.");showView("cart")});
  }
  const disabled = busy !== null;
  const itemCount = cart?.itemCount ?? 0;
  const total = cart?.total ?? 0;

  const navItems = [
    { key: "home", name: "Home", icon: House },
    { key: "search", name: "Search", icon: Search },
    { key: "chat", name: "Genie chat", icon: Sparkles },
    { key: "cart", name: `Cart (${itemCount})`, icon: ShoppingBag },
    { key: "orders", name: "Orders", icon: ReceiptText },
    { key: "account", name: "Account", icon: UserRound },
  ] as const;
  const address = addresses.find(a => a.id === cart?.destination?.addressId);
  const quantities = Object.fromEntries((cart?.items ?? []).map(i => [i.dishId, i.quantity]));
  const brand = <><span className="brand-icon"><Sparkles size={22} strokeWidth={2}/></span><strong>Twiggy<span>Genie</span></strong></>;

  const cartPanel = <aside id="genie-cart" className={`${styles.panel} ${styles.cartPanel}`}>
    <div className={styles.cartHeading}><div><h2>Your cart</h2><small>{itemCount} {itemCount === 1 ? "item" : "items"}</small></div><span className={styles.cartIcon}><ShoppingBag size={22}/></span></div>
    {!cart && <p role="status" className={styles.help}>Loading your cart…</p>}
    {cart && !cart.items.length && <div className={styles.emptyCart}><span className={styles.emptyCartIcon}><ShoppingBag size={32} strokeWidth={1.5}/></span><h3>Your cart is empty.</h3><p>Find something you love, then add it here.</p><button onClick={() => showView("search")}>Explore food <ArrowRight size={16}/></button></div>}
    <div className={styles.cartItems}>{cart?.items.map(i => <div key={i.dishId} className={styles.item}>
      <div className={styles.cartLine}><div><FoodLabel type={i.veg_type} /><h3>{i.name}</h3><small>{i.restaurantName}</small></div><strong>{price(i.subtotal)}</strong></div>
      <div className={styles.cartItemBottom}><small>{price(i.unitPrice)} each</small><div className={styles.controls}>
        <button disabled={disabled} aria-label={`Decrease ${i.name} quantity`} onClick={() => edit(i.quantity === 1 ? { action: "remove", dishId: i.dishId } : { action: "update", dishId: i.dishId, quantity: i.quantity - 1 })}>−</button>
        <span className={styles.quantity} aria-label="Quantity">{i.quantity}</span>
        <button disabled={disabled || i.quantity >= 100} aria-label={`Increase ${i.name} quantity`} onClick={() => edit({ action: "update", dishId: i.dishId, quantity: i.quantity + 1 })}>＋</button>
      </div></div>
      <button className={styles.removeButton} disabled={disabled} onClick={() => edit({ action: "remove", dishId: i.dishId })}>Remove</button>
    </div>)}</div>
    {!!itemCount && <>
      <div className={styles.deliveryPreview}><MapPin size={17}/><div><b>{address?.label ?? "Delivery address"}</b><small>{city}</small></div><button className={styles.textButton} disabled={disabled} onClick={() => showView("account")}>Change</button></div>
      <div className={styles.cartBreakdown}><div><span>Subtotal</span><b>{price(total)}</b></div><div><span><Clock size={15}/> Estimated delivery</span><b>{cart?.etaMinutes ?? 0} min</b></div></div>
      <div className={styles.total}><span>Order total</span><strong>{price(total)}</strong></div>
      {cart && !cart.valid && <div className={styles.cartWarning} role="alert">
        <b>Review before checkout</b>
        {[...new Set(cart.violations.map(readableViolation))].map(v => <p key={v}>{v}</p>)}
        <p>You can still remove items, update quantities or clear the cart.</p>
      </div>}
      <div className={styles.cartActions}>
        <button className={styles.primary} disabled={disabled || !cart?.valid} onClick={() => void run("checkout", async () => { setPreview(await api<Preview>("/api/orders/preview", "POST")); if (tab !== "cart") showView("cart"); })}>Preview order <ArrowRight size={16}/></button>
        <button className={styles.textButton} disabled={disabled} onClick={() => edit({ action: "clear" })}>Clear cart</button>
      </div>
      <p className={styles.checkoutNote}><ShieldCheck size={15}/> Simulated checkout. No payment required.</p>
    </>}
    {!cart && <button disabled={disabled} onClick={() => void run("cart", () => refreshCart())}>Refresh cart</button>}
    {preview && <div className={styles.approval}>
      <h2>{preview.stage === 2 ? "Final confirmation" : "Review order"}</h2>
      {preview.preview.items.map(i => <div className={styles.previewItem} key={i.dishId}><span>{i.name} × {i.quantity}</span><b>{price(i.subtotal)}</b></div>)}
      <p><b>Total {price(preview.preview.total)} · {preview.preview.etaMinutes} min</b></p>
      <p>Delivery: {addresses.find(a => a.id === preview.preview.destination.addressId)?.label ?? "Selected address"}</p>
      <p className={styles.help}>Expires {new Date(preview.expiresAt).toLocaleTimeString()}</p>
      <button className={styles.primary} disabled={disabled} onClick={approve}>{preview.stage === 1 && preview.requiresAdditionalConfirmation ? "Approve high-value preview" : "Confirm and place simulated order"}</button>
      <button disabled={disabled} onClick={() => setPreview(undefined)}>Dismiss</button>
    </div>}
  </aside>;

  return <main className={`${styles.shell} ${token ? styles.authenticated : styles.guest}`}>
    {token && <aside className="shop-sidebar">
      <button className="brand" aria-label="Twiggy Genie home" onClick={() => showView("home")}>{brand}</button>
      <nav className="shop-nav" aria-label="Workspace views">
        {navItems.map(({ key, name, icon: Icon }) => <button key={key} data-active={tab === key} data-view={key} aria-pressed={tab === key} aria-label={name} onClick={() => { showView(key); if (key === "orders" && !inFlight.current) void run("account", async () => { await refreshOrders(); if (tracking) await refreshTracking(tracking.orderId); }); }}><Icon size={21} strokeWidth={1.85}/><span>{key === "cart" ? "Cart" : key === "account" ? "Account" : name}</span>{key === "cart" && <small className="nav-count">{itemCount}</small>}</button>)}
      </nav>
      <div className="sidebar-bottom"><Link href="/mcp-guide" className="sidebar-link"><Plug size={18}/> Connect AI assistant <ArrowUpRight size={13}/></Link><div className="sidebar-account"><span className="account-avatar">{email.charAt(0).toUpperCase() || "G"}</span><div><b>My account</b><small title={email}>{email}</small></div></div></div>
    </aside>}
    {!token ? <>
      <header className={`${styles.header} ${styles.guestHeader}`}>
        <Link href="/" className="brand">{brand}</Link>
        <div className="head-actions"><Link href="/browse">Browse menus</Link><Link href="/mcp-guide">MCP guide</Link><button aria-label="Toggle color theme" onClick={() => { localStorage.setItem("twiggy-theme", dark ? "light" : "dark"); setDark(!dark); }}>{dark ? <Sun size={19}/> : <Moon size={19}/>}</button></div>
      </header>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className="welcome">
        <div className="welcome-photo"><div className="welcome-image"><Image src="/food/hero.webp" alt="" fill priority sizes="(max-width: 760px) 100vw, 55vw"/></div><div className="welcome-copy"><span><Sparkles size={18}/> Your AI food companion</span><h1>Great meals.<br />Made simple.</h1><p>Discover menus, chat with Genie and order your favourite meals.</p><Link href="/browse">Explore the catalogue <ArrowUpRight size={16}/></Link></div></div>
        <section className={styles.login}>
          <div className={styles.authTitle}><h1>{register ? "Create your account" : "Welcome back."}</h1><p>{register ? "Find food that matches your preferences." : "Sign in to find your next favourite meal."}</p></div>
          <form key={register ? "register" : "login"} onSubmit={auth}>
            <label>Email<input name="email" type="email" autoComplete="username" required placeholder="you@example.com" defaultValue={email} autoCapitalize="none" spellCheck={false} /></label>
            <label htmlFor="genie-password" className={styles.passwordLabel}>Password</label>
            <div className={styles.passwordField}>
              <input id="genie-password" name="password" type={showPassword ? "text" : "password"} autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : 1} placeholder={register ? "At least 8 characters" : "Enter your password"} autoCapitalize="none" spellCheck={false} />
              <button type="button" className={styles.passwordToggle} disabled={disabled} aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={19}/> : <Eye size={19}/>}</button>
            </div>
            {register && <>
              <label>Confirm password<input name="confirmPassword" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} placeholder="Re-enter your password" autoCapitalize="none" spellCheck={false} /></label>
              <label>City<select value={city} onChange={e => setCity(e.target.value)}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
              <label>Food preference<select value={diet} onChange={e => setDiet(e.target.value as Diet)}>{dietOptions.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
              <p className={styles.help}>A city-centre delivery address will be created for your demo account.</p>
            </>}
            <button className={styles.primary} disabled={disabled}>{busy === "auth" ? "Please wait…" : register ? "Create account" : "Sign in"} <ArrowRight size={17}/></button>
          </form>
          <button className={styles.authSwitch} disabled={disabled} onClick={() => { setRegister(!register); setShowPassword(false); setError(""); }}>{register ? "Already registered? Sign in" : "New here? Create account"}</button>
          <div className={styles.loginNote}><ShieldCheck size={16}/> Simulated food ordering. No real payments.</div>
        </section>
      </div>
    </> : <div className={styles.workspace}>
      <header className={styles.header}>
        <button className="brand mobile-brand" aria-label="Twiggy Genie home" onClick={() => showView("home")}>{brand}</button>
        <button className="location-button" onClick={() => showView("account")}><span className="location-icon"><MapPin size={19}/></span><span className="location-copy"><small>Delivery location</small><b>{address?.label ?? city}</b></span><ChevronDown size={15}/></button>
        <div className="head-actions"><button aria-label="Toggle color theme" title="Toggle color theme" onClick={() => { localStorage.setItem("twiggy-theme", dark ? "light" : "dark"); setDark(!dark); }}>{dark ? <Sun size={19}/> : <Moon size={19}/>}</button><button className="header-cart" aria-label={`View cart · ${itemCount} items`} onClick={() => showView("cart")}><ShoppingBag size={19}/><span>{price(total)}</span></button><button className="sign-out" aria-label="Sign out" disabled={disabled} onClick={signOut}><LogOut size={18}/><span>Sign out</span></button></div>
      </header>
      {error && <div role="alert" className={styles.error}><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={17}/></button></div>}
      {notice && <div role="status" className={styles.notice}><CheckCircle2 size={20}/><span>{notice}</span>{itemCount > 0 && <button onClick={() => showView("cart")}>View cart · {itemCount}</button>}<button aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={16}/></button></div>}
      {(tab === "home" || tab === "search") && <Discovery token={token} city={city} addressId={cart?.destination?.addressId ?? undefined} home={tab === "home"} busy={disabled} onChat={text => send(text)} onAdd={(dishId, name) => edit({ action: "add", dishId, quantity: 1 }, name)} onSearch={() => showView("search")} orders={orders} onReorder={reorder} quantities={quantities}/>}
      {tab === "orders" && <section className={styles.ordersPage} aria-label="My orders">
        <div className="page-intro"><div><p className="location-kicker">Your deliveries</p><h1>My orders.</h1><p className={styles.help}>Track current orders and revisit previous meals.</p></div><button className="quiet-action" disabled={disabled} onClick={() => void run("account", async () => { await refreshOrders(); if (tracking) await refreshTracking(tracking.orderId); })}>Refresh orders</button></div>
        {ordersError && <p role="alert" className={styles.error}>Order history could not be loaded: {ordersError}. Use Refresh orders to retry.</p>}
        {!ordersLoaded && !ordersError && <p role="status" className={styles.help}>Loading your orders…</p>}
        {ordersLoaded && <div className={styles.ordersGrid}>
          {[{ title: "Current orders", active: true }, { title: "Previous orders", active: false }].map(group => {
            const list = orders.filter(o => group.active === !o.isTerminal);
            return <section key={group.title} className={styles.panel}>
              <div className={styles.sectionTitle}><ReceiptText size={20}/><h2>{group.title} ({list.length})</h2></div>
              {!list.length && <div className={styles.simpleEmpty}><ShoppingBag size={26}/><p>{group.active ? "No active orders." : "No previous orders yet."}</p><button onClick={() => showView("search")}>Browse food</button></div>}
              {list.map(o => <article key={o.orderId} className={styles.orderCard}>
                <div className={styles.orderRow}><b>{stageLabels[o.status] ?? o.status}</b><strong>{price(o.total)}</strong></div>
                <p>Placed {new Date(o.placedAt).toLocaleString()}</p>
                {o.items?.map((item,i) => <div key={i} className={styles.orderRow}><span>{item.name} × {item.quantity}</span><span>{price(item.subtotal)}</span></div>)}
                {group.active && <p>Estimated arrival: {new Date(o.etaAt).toLocaleString()} · {o.remainingMinutes} min remaining</p>}
                {o.destination && <p>Delivery: {addresses.find(a => a.id === o.destination?.addressId)?.label ?? `${o.destination.lat}, ${o.destination.lng}`}</p>}
                <small className={styles.orderId}>Order ID: {o.orderId}</small>
                <div className={styles.orderActions}>
                  <button disabled={disabled} onClick={() => void run("account", async () => { await refreshTracking(o.orderId); await refreshOrders(); })}>{tracking?.orderId === o.orderId ? "Refresh tracking" : "View tracking"}</button>
                  {!group.active && <button disabled={disabled || !cart} onClick={() => reorder(o.orderId)}>Reorder</button>}
                  {o.canCancel && <button disabled={disabled} onClick={() => { if (window.confirm(`Cancel order ${o.orderId}?`)) void run("account", async () => { await api(`/api/orders/${o.orderId}/cancel`, "POST"); await refreshOrders(); await refreshTracking(o.orderId); setNotice("Order cancelled."); }); }}>Cancel order</button>}
                </div>
                {tracking?.orderId === o.orderId && <section className={styles.timeline} aria-label="Delivery tracking">
                  <h2>Delivery progress</h2><p>{stageLabels[tracking.status] ?? tracking.status}{group.active ? ` · ${tracking.remainingMinutes} min remaining` : ""}</p>
                  <ol>{(tracking.status === "CANCELLED" ? [...stages.filter(t => tracking.history.some(h => h.status === t)), "CANCELLED"] : stages).map(t => {
                    const event = tracking.history.find(h => h.status === t);
                    return <li key={t} data-complete={!!event}><span>{event ? "✓" : "○"}</span><div>{stageLabels[t]}{event && <small>{new Date(event.at).toLocaleString()}</small>}</div></li>;
                  })}</ol>
                </section>}
              </article>)}
            </section>;
          })}
        </div>}
      </section>}
      <div className={styles.columns} data-tab={tab} hidden={tab === "home" || tab === "search" || tab === "mcp" || tab === "orders"}>
        <div id="genie-account" className={styles.accountPanel}>
          <div className="page-intro"><div><p className="location-kicker">Your workspace</p><h1>My account.</h1></div><button className="quiet-action" disabled={disabled} onClick={() => { resetConversation(); showView("chat"); }}><Plus size={17}/> New chat</button></div>
          <div className={styles.accountGrid}>
            <section className={styles.panel}>
              <div className={styles.sectionTitle}><UserRound size={20}/><h2>Profile & preferences</h2></div>
              <p className={styles.help}>{email}</p>
              <label>City<select value={city} onChange={e => setCity(e.target.value)}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
              <label>Food preference<select value={diet} onChange={e => setDiet(e.target.value as Diet)}>{dietOptions.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
              <label>Allergens (comma separated)<input value={allergens} onChange={e => setAllergens(e.target.value)} placeholder="e.g. peanut, dairy" /></label>
              <label>Budget preference ₹ (optional)<input type="number" min="1" max="100000" value={budget} onChange={e => setBudget(e.target.value)} placeholder="No preference" /></label>
              <p className={styles.help}>Food and budget preferences are not spending or cart limits in this shopping view. Genie follows your request. Saved allergens are still checked.</p>
              <button className={styles.primary} disabled={disabled} onClick={() => void run("account", async () => {
                await api("/api/profile", "PATCH", { city, diet, allergens: allergens.split(",").map(s => s.trim()).filter(Boolean), budget: budget ? Number(budget) : null });
                setPreview(undefined); await refresh(); setNotice("Profile saved.");
              })}>Save profile</button>
            </section>
            <section className={styles.panel}>
              <div className={styles.sectionTitle}><MapPin size={20}/><h2>Delivery addresses</h2></div>
              <label>Use saved address<select disabled={disabled} value={cart?.destination?.addressId ?? ""} onChange={e => { if (e.target.value) edit({ action: "select_address", addressId: e.target.value }); }}><option value="" disabled>Choose address</option>{addresses.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
              <h3>Add a new address</h3>
              <label>New address label<input maxLength={100} value={addressLabel} onChange={e => setAddressLabel(e.target.value)} /></label>
              <div className={styles.coordinates}><label>Latitude<input type="number" step="any" value={latitude} onChange={e => setLatitude(e.target.value)} /></label><label>Longitude<input type="number" step="any" value={longitude} onChange={e => setLongitude(e.target.value)} /></label></div>
              <button className={styles.primary} disabled={disabled || !latitude || !longitude} onClick={() => void run("account", async () => {
                await api("/api/addresses", "POST", { label: addressLabel.trim() || "Saved address", lat: Number(latitude), lng: Number(longitude) });
                setPreview(undefined); setLatitude(""); setLongitude(""); await refresh(); setNotice("Address saved.");
              })}>Save address</button>
              <p className={styles.help}>Changing the delivery address invalidates checkout previews.</p>
            </section>
            <section className={styles.panel}>
              <div className={styles.sectionTitle}><MessageSquare size={20}/><h2>Chat history</h2></div>
              {!sessions.length && <p className={styles.help}>Your conversations will appear here.</p>}
              <div className={styles.historyList}>{sessions.map(s => <button key={s.id} disabled={disabled} onClick={() => void run("account", async () => {
                const d = await api<{ messages: Message[] }>(`/api/genie?sessionId=${s.id}`); setSession(s.id); setMessages(d.messages); setMessage(""); setPreview(undefined); showView("chat");
              })}><MessageSquare size={16}/>{new Date(s.createdAt).toLocaleString()}<ArrowUpRight size={14}/></button>)}</div>
              <Link className={styles.connectLink} href="/mcp-guide"><Plug size={18}/> Connect an AI assistant <ArrowRight size={15}/></Link>
            </section>
          </div>
        </div>
        <section id="genie-chat" className={styles.chat}>
          <header className={styles.chatHeader}><div className={styles.chatTitle}><span className={styles.genieAvatar}><Sparkles size={21}/></span><div><h1>Genie chat</h1><p>English, Hindi & Hinglish</p></div></div><div className={styles.chatHeaderActions}><button aria-label="Chat history" title="Chat history" onClick={() => showView("account")}><MessageSquare size={17}/></button><button disabled={disabled} onClick={() => resetConversation()}><Plus size={17}/> New chat</button></div></header>
          {!messages.length && <div className={styles.chatWelcome}>
            <div className={styles.chatWelcomeIcon}><Sparkles size={32} strokeWidth={1.7}/></div>
            <h2>What sounds good today?</h2><p>Ask about food, find dishes that match your budget, or build your cart in a conversation.</p>
            <div className={styles.suggestions}>{[
              { text: "Something spicy under ₹300 in 30 minutes", icon: Flame },
              { text: "Show me vegetarian options", icon: Leaf },
              { text: "Show me non-vegetarian options", icon: Utensils },
              { text: "Bhai, ₹300 mein kuch spicy suggest karo", icon: MessageSquare },
            ].map(({ text, icon: Icon }) => <button key={text} disabled={disabled} onClick={() => send(text)}><Icon size={19}/><span>{text}</span><ArrowUpRight size={14}/></button>)}</div>
          </div>}
          <div ref={messagesRef} aria-live="polite" className={styles.messages} data-empty={!messages.length}>
            {messages.map((m, i) => <div key={i} className={m.role === "user" ? styles.user : styles.assistant}>
              <div className={styles.messageAuthor}>{m.role === "user" ? <UserRound size={15}/> : <Sparkles size={16}/>}<small>{m.role === "user" ? "You" : "Genie"}</small></div>
              {m.role === "assistant" && !!m.recommendations?.length ? <>
                <RecommendationList restaurants={m.recommendations} cart={cart} disabled={disabled} onAdd={(dishId, dishName) => edit({ action: "add", dishId, quantity: 1 }, dishName)}/>
                <details className={styles.fullResponse}><summary>Genie’s full response</summary><p><FormattedText content={m.content}/></p></details>
              </> : <p>{m.role === "user" ? m.content : <FormattedText content={m.content}/>}</p>}
            </div>)}
            {busy === "chat" && <div className={styles.thinking} role="status"><span className={styles.thinkingDots} aria-hidden="true"><i/><i/><i/></span><span>Finding something tasty for you…</span></div>}
          </div>
          <div className={styles.composerArea}><form className={styles.composer} onSubmit={e => { e.preventDefault(); send(); }}>
            <input aria-label="Your message" value={message} maxLength={2000} onChange={e => setMessage(e.target.value)} placeholder="Tell Genie what you want…" />
            <button className={styles.primary} aria-label="Send" disabled={disabled || !message.trim()}><ArrowUp size={21}/></button>
          </form><p>Review prices and available items before placing your order.</p></div>
        </section>
        {cartPanel}
      </div>
      {itemCount > 0 && tab !== "cart" && tab !== "chat" && <button className="sticky-cart" onClick={() => showView("cart")}><ShoppingBag size={19}/><span>{itemCount} {itemCount === 1 ? "item" : "items"} · {price(total)}</span><span>View cart <ArrowRight size={16}/></span></button>}
      <footer className="shop-footer"><span>Twiggy Genie · Simulated catalogue and delivery · Illustrative food imagery</span><Link href="/mcp-guide">MCP connection guide <ArrowUpRight size={13}/></Link></footer>
    </div>}
  </main>;
}
