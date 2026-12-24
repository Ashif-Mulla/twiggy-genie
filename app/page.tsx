import { Soup, Star, MapPin, ArrowDownRight } from "lucide-react";
import Link from "next/link";
import { database } from "../src/db/client";
export const dynamic = "force-dynamic";
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
async function browse(city: string) {
  try {
    return await database().restaurant.findMany({
      where: { city },
      orderBy: [{ is_open: "desc" }, { rating: "desc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        cuisine: true,
        is_open: true,
        rating: true,
        dishes: {
          orderBy: [{ price: "asc" }, { id: "asc" }],
          select: { id: true, name: true, price: true, veg_type: true },
        },
      },
    });
  } catch {
    return null;
  }
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const requested = (await searchParams).city;
  const city = cities.find((c) => c === requested) ?? cities[0];
  const rows = await browse(city);
  return (
    <main className="mx-auto max-w-6xl px-5 pb-16">
      <header className="flex items-center gap-2 py-6">
        <Soup size={34} color="#e94b0c" />
        <strong className="text-2xl tracking-tight">Twiggy Genie</strong>
        <Link className="ml-auto rounded-full bg-orange-600 px-5 py-3 font-bold text-white" href="/genie">Chat with Genie →</Link>
      </header>
      <section className="hero">
        <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest">
          <MapPin size={16} />
          AI-powered food discovery · {city}
        </div>
        <h1>
          What’s cooking in <br />
          <em>{city}?</em>
        </h1>
        <p>Discover local favourites, compare menus and let Genie find a meal that fits your preferences.</p>
        <div className="hero-actions"><Link href="/genie">Find my next meal →</Link><span>Simulated ordering · No payments</span></div><Soup className="bowl" strokeWidth={1.2} />
      </section>
      <p className="city-label">Explore by city</p><nav aria-label="Choose city" className="my-6 flex flex-wrap gap-2">
        {cities.map((c) => (
          <Link
            key={c}
            aria-current={c === city ? "page" : undefined}
            href={"/?city=" + c}
          >
            {c}
          </Link>
        ))}
      </nav>
      {!rows ? (
        <p role="alert">
          Menus are unavailable. Check the database connection and reload.
        </p>
      ) : !rows.length ? (
        <p>No menus available in {city} yet.</p>
      ) : (
        <>
          <h2 className="mb-4 text-xl font-bold">
            {rows.length} restaurants · {rows.filter((r) => r.is_open).length}{" "}
            open
          </h2>
          <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
            {rows.map((r) => (
              <article key={r.id} className="restaurant-card"><div className="cuisine-art" aria-hidden="true"><Soup size={44} strokeWidth={1.4}/><span>{r.cuisine}</span></div>
                <div className="flex justify-between text-sm">
                  <span
                    className={r.is_open ? "text-green-800" : "text-red-800"}
                  >
                    {r.is_open ? "● Open" : "Closed"}
                  </span>
                  <span className="flex items-center gap-1">
                    <Star size={15} fill="#ffb648" stroke="none" />
                    {r.rating.toFixed(1)}
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-bold">{r.name}</h3>
                <p className="text-sm text-stone-600">
                  {r.cuisine} · {r.dishes.length} dishes
                </p>
                <details>
                  <summary>
                    View menu <ArrowDownRight size={17} />
                    <span className="ml-auto text-stone-700">
                      {r.dishes.length
                        ? "From ₹" + r.dishes[0].price
                        : "Empty menu"}
                    </span>
                  </summary>
                  {r.dishes.map((d) => (
                    <div
                      key={d.id}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <div>
                        {d.name}
                        <small className="block text-stone-600">
                          {d.veg_type} · {d.id}
                        </small>
                      </div>
                      ₹{d.price}
                    </div>
                  ))}
                </details><Link className="restaurant-link" href="/genie">Ask Genie to order →</Link>
              </article>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
