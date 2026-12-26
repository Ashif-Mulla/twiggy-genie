"use client";

import { useEffect, useState, useCallback } from "react";
import Image from "next/image";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, Clock, CloudSun, CookingPot, Plus, Search, SlidersHorizontal, Sparkles, Star, X } from "lucide-react";

type Dish = { id: string; name: string; price: number; rating: number; veg_type: "veg" | "egg" | "nonveg"; delivery?: { etaMinutes: number }; etaMinutes?: number; restaurantName?: string; restaurantId?: string; reason?: string };
type Restaurant = { id: string; name: string; city: string; cuisine: string; rating: number; minimumEtaMinutes: number; minimumPrice: number; dishes?: Dish[] };
type Props = {
  token: string; city: string; addressId?: string; home: boolean; busy: boolean;
  onChat: (s: string) => void; onAdd: (id: string, name: string) => void;
  onSearch: () => void;
  orders: { orderId: string; total: number; items?: { name: string; quantity: number }[] }[];
  onReorder: (id: string) => void;
  quantities: Record<string, number>;
};
const categories = [["biryani", "Biryani"], ["dosa", "Dosa"], ["pizza", "Pizza"], ["burger", "Burger"], ["momos", "Momos"], ["paneer", "Paneer"], ["noodles", "Noodles"], ["sweets", "Desserts"], ["chai", "Chai"]];
const displayPrice = (amount: number) => "₹" + amount.toLocaleString("en-IN");
const categoryQuery = (key: string) => key === "sweets" ? "dessert" : key;

// These are category illustrations, not restaurant photography. Avoid using
// the chicken biryani or burger illustration on vegetarian recommendations.
function photo(dish: Dish) {
  const n = dish.name.toLowerCase();
  const key = categories.find(([k]) => k === "sweets" ? /gulab|rasmalai|dessert|jamun/.test(n) : k === "chai" ? /chai|tea/.test(n) : n.includes(k))?.[0];
  if (key === "biryani" || key === "burger") return dish.veg_type === "nonveg" ? key : undefined;
  return dish.veg_type === "veg" ? key : undefined;
}

export default function Discovery({ token, city, addressId, home, busy, onChat, onAdd, onSearch, orders, onReorder, quantities }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [budget, setBudget] = useState("");
  const [weather, setWeather] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [heading, setHeading] = useState("Discover your next meal");
  const [weatherLabel, setWeatherLabel] = useState("");
  const [picks, setPicks] = useState<Dish[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [menu, setMenu] = useState<{ restaurant: Restaurant; dishes: Dish[] }>();
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);
  const api = useCallback(async (path: string, body: unknown, signal?: AbortSignal) => {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body), signal, cache: "no-store" });
    const data = await res.json();
    if (!res.ok || data.success === false) throw Error(data.error ?? "Unable to load food");
    return data;
  }, [token]);

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true); setError(""); setMenu(undefined);
      const params = { addressId, ...(filter ? { foodType: filter } : {}), ...(budget ? { budget: Number(budget) } : {}), ...(category ? { dishName: category } : {}), ...(search ? { query: search } : {}) };
      try {
        const d = await api("/api/recommendations", { ...params, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, weather: home && weather, browseAll: !home || !!search || !!category, limit: 12 }, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setPicks(d.recommendations); setHeading(d.heading); setRestaurants(d.restaurants);
        setWeatherLabel(d.weather ? d.weather.temperature + "°C · " + d.weather.condition + " · Open-Meteo" : home && weather ? "Weather unavailable · showing time-based suggestions" : "");
      } catch (e) {
        if (!ctrl.signal.aborted) { setPicks([]); setRestaurants([]); setError(e instanceof Error ? e.message : "Unable to load food"); }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [api, addressId, city, filter, budget, category, search, home, weather, retry]);

  const openMenu = async (r: Restaurant) => {
    setLoading(true); setError("");
    try {
      const d = await api("/api/discovery", { action: "menu", restaurantId: r.id, addressId, ...(filter ? { foodType: filter } : {}) });
      setMenu({ restaurant: r, dishes: d.dishes });
      document.getElementById("food-results")?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (e) { setError(e instanceof Error ? e.message : "Menu unavailable"); } finally { setLoading(false); }
  };
  const clearFilters = () => { setCategory(""); setFilter(""); setSearch(""); setBudget(""); setMenu(undefined); };
  const filtered = !!(category || search || filter || budget);

  const dishCard = (d: Dish) => {
    const img = photo(d);
    const count = quantities[d.id] ?? 0;
    const eta = d.etaMinutes ?? d.delivery?.etaMinutes;
    return <article key={d.id} className="food-card">
      <div className={img ? "food-photo" : "food-placeholder"}>
        {img ? <Image src={"/food/" + img + ".webp"} alt="" fill sizes="(max-width: 650px) 46vw, (max-width: 1000px) 30vw, 250px" /> : <CookingPot size={44} strokeWidth={1.3} aria-hidden="true" />}
        <span className={"diet " + d.veg_type}><i aria-hidden="true" />{d.veg_type === "veg" ? "Veg" : d.veg_type === "egg" ? "Egg" : "Non-veg"}</span>
        {count > 0 && <span className="in-cart-tag"><Check size={12} /> {count} in cart</span>}
      </div>
      <div className="food-body">
        <h3>{d.name}</h3>
        {d.restaurantName && <p>{d.restaurantName}</p>}
        <div className="food-meta">
          {Number.isFinite(d.rating) && <span><Star size={13} fill="currentColor" /> {d.rating.toFixed(1)}</span>}
          {eta != null && <span><Clock size={14} /> {eta} min</span>}
        </div>
        {d.reason && <small className="food-reason">{d.reason}</small>}
        <div className="food-price"><strong>{displayPrice(d.price)}</strong><button className="add-food" aria-label={"Add " + d.name + " to cart"} disabled={busy || count >= 100} onClick={() => onAdd(d.id, d.name)}><Plus size={17} /> Add</button></div>
      </div>
    </article>;
  };

  return <section className="discovery" id="genie-discovery">
    {home ? <>
      <div className="page-intro"><div><p className="location-kicker">Discover in {city}</p><h1>Find your next meal.</h1></div></div>
      <div className="feature-row">
        <section className="shop-hero">
          <div className="hero-copy">
            <span className="hero-label"><Sparkles size={16} /> Ask Genie</span>
            <h2>Good food.<br />Less searching.</h2>
            <p>Tell Genie your cravings, taste and budget. Find available dishes from real menus.</p>
            <form className="hero-input" onSubmit={e => { e.preventDefault(); if (query.trim()) onChat(query.trim()); }}>
              <Search size={19} aria-hidden="true" /><input aria-label="Ask Genie" placeholder="Something spicy under ₹300..." value={query} maxLength={2000} onChange={e => setQuery(e.target.value)} />
              <button className="shop-primary" aria-label="Ask Genie" disabled={busy || !query.trim()} type="submit"><ArrowUpRight size={20} /></button>
            </form>
            <button className="example-prompt" disabled={busy} onClick={() => onChat("Show me vegetarian options")}><Sparkles size={14} /> Try: Vegetarian options <ChevronRight size={14} /></button>
          </div>
          <div className="hero-visual" aria-hidden="true"><Image src="/food/hero.webp" alt="" fill priority sizes="(max-width: 750px) 60vw, 40vw" /></div>
        </section>
      </div>
    </> : <div className="page-intro"><div><p className="location-kicker">Explore {city}</p><h1>Search menus.</h1><p className="muted">Find a restaurant, a dish or a new favourite.</p></div></div>}
    <section className="category-section">
      <div className="section-head"><h2>{home ? "What are you in the mood for?" : "Browse categories"}</h2>{home && <button className="link-button" onClick={onSearch}>See all <ArrowRight size={16} /></button>}</div>
      <div className="categories">{categories.map(([key, label]) => <button className={category === categoryQuery(key) ? "selected" : ""} aria-pressed={category === categoryQuery(key)} onClick={() => { setMenu(undefined); setCategory(category === categoryQuery(key) ? "" : categoryQuery(key)); }} key={key}>
        <span className="category-image"><Image src={"/food/" + key + ".webp"} alt="" width={100} height={100} /></span><b>{label}</b>
      </button>)}</div>
    </section>
    <div className="search-filters">
      <div className="search-field"><Search size={19} /><input aria-label="Search restaurants or dishes" placeholder="Search dishes or restaurants" value={search} onChange={e => setSearch(e.target.value)} />{search && <button aria-label="Clear search" onClick={() => setSearch("")}><X size={16} /></button>}</div>
      <span className="filter-icon"><SlidersHorizontal size={17} /> Filters</span>
      <select aria-label="Diet filter" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All food</option><option value="veg">Vegetarian</option><option value="nonveg">Non-veg</option><option value="egg">Egg</option></select>
      <input aria-label="Maximum dish price" type="number" min={1} max={100000} placeholder="Max ₹" value={budget} onChange={e => setBudget(e.target.value)} />
      {filtered && <button className="link-button" onClick={clearFilters}>Reset</button>}
    </div>
    <div className="section-head results-heading" id="food-results">
      <div><h2>{menu ? menu.restaurant.name : filtered ? "Matching dishes" : heading}</h2><p className="muted">{menu ? menu.restaurant.cuisine + " · " + city : "Available from your delivery city"}</p></div>
      {home && !menu && <label className="weather-toggle"><CloudSun size={19} /><input type="checkbox" checked={weather} onChange={e => setWeather(e.target.checked)} /><span>Weather picks{weatherLabel && <small>{weatherLabel}</small>}</span></label>}
    </div>
    {error && <div role="alert" className="shop-error"><span>{error}</span><button onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
    {menu ? <>
      <div className="menu-actions"><button onClick={() => setMenu(undefined)}><ArrowLeft size={16} /> All restaurants</button></div>
      {loading ? <div className="food-grid">{[1, 2, 3, 4].map(i => <div className="food-skeleton" key={i} />)}</div> : menu.dishes.length ? <div className="food-grid">{menu.dishes.map(dishCard)}</div> : <p className="empty-result">No dishes match your selected diet.</p>}
    </> : <>
      {loading ? <div className="food-grid" aria-busy="true" aria-label="Loading food">{[1, 2, 3, 4].map(i => <div className="food-skeleton" key={i} />)}</div> : picks.length ? <div className="food-grid">{picks.map(dishCard)}</div> : !error && <div className="empty-result"><CookingPot size={32}/><h3>No matching dishes</h3><p>Try a different search or remove a filter.</p><button onClick={clearFilters}>Reset filters</button></div>}
      <div className="section-head"><h2>Restaurants near you</h2><span className="muted">{restaurants.length ? restaurants.length + " matching" : ""}</span></div>
      <div className="restaurant-grid">{restaurants.map(r => <button key={r.id} onClick={() => openMenu(r)} disabled={loading}>
        <span className="restaurant-icon"><CookingPot size={25}/></span>
        <div><strong>{r.name}</strong><p>{r.cuisine}</p><small><Star size={12} fill="currentColor"/> {r.rating} · {r.minimumEtaMinutes} min · from ₹{r.minimumPrice}</small></div><ChevronRight size={18}/>
      </button>)}</div>
    </>}
    {home && orders.length > 0 && <><div className="section-head"><h2>Order again</h2></div><div className="restaurant-grid reorder-grid">{orders.slice(0, 3).map(o => <article key={o.orderId}><b>{o.items?.map(i => i.name).join(", ") ?? "Previous order"}</b><p>Previous total ₹{o.total}</p><button disabled={busy} onClick={() => onReorder(o.orderId)}><Plus size={15}/> Add again</button></article>)}</div></>}
    {home && !menu && picks.length > 0 && <button className="bottom-explore" onClick={onSearch}>Explore more menus <ArrowDown size={16}/></button>}
  </section>;
}
