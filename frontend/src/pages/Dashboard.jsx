import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, Thermometer, ShieldAlert, Banknote, Ban, AlertTriangle, Bell } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

const cropIcon = { Potato: "🥔", Apple: "🍎", Kinnow: "🍊" };
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

const safe = (promise, fallback) => promise.catch(() => fallback);
const isToday = (iso) => new Date(iso).toDateString() === new Date().toDateString();

const tempBadge = {
  ok: "bg-green-100 text-green-800",
  warm: "bg-red-100 text-red-700",
  cold: "bg-blue-100 text-blue-700",
};
const tones = {
  red: "bg-red-50 text-red-700",
  amber: "bg-amber-50 text-amber-800",
};

function Stat({ icon: Icon, tone, label, urdu, value }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 flex items-center gap-3">
      <span className={`w-11 h-11 rounded-xl grid place-items-center shrink-0 ${tone}`}>
        <Icon size={20} />
      </span>
      <div>
        <p className="text-[11px] text-gray-500">
          {label} · <span className="font-urdu">{urdu}</span>
        </p>
        <p className="text-2xl font-bold">{value}</p>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const staff = user.role !== "trader";

  const [lots, setLots] = useState([]);
  const [chambers, setChambers] = useState([]);
  const [crops, setCrops] = useState([]);
  const [unpaid, setUnpaid] = useState(null);
  const [blocked, setBlocked] = useState(null); // null = still loading
  const [temps, setTemps] = useState({});
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const [l, ch, cr] = await Promise.all([api.get("/lots"), api.get("/chambers"), api.get("/crops")]);
        setLots(l.data);
        setChambers(ch.data);
        setCrops(cr.data);

        // Unpaid balances: sum over all traders (a trader only sees their own)
        (async () => {
          let ids = [];
          if (staff) ids = (await safe(api.get("/traders"), { data: [] })).data.map((t) => t.id);
          else if (user.trader_id) ids = [user.trader_id];
          const results = await Promise.all(ids.map((id) => safe(api.get(`/traders/${id}/balance`), null)));
          setUnpaid(results.reduce((sum, r) => sum + (r?.data?.unpaid || 0), 0));
        })();

        // Blocked Gate Passes today: read from the newest 50 lots' histories
        (async () => {
          const recent = [...l.data].sort((a, b) => b.id - a.id).slice(0, 50);
          const results = await Promise.all(recent.map((lot) => safe(api.get(`/lots/${lot.id}/history`), null)));
          const found = [];
          results.forEach((r, i) => {
            (r?.data?.events || []).forEach((e) => {
              if (e.event_type === "GATE_PASS_BLOCKED" && isToday(e.created_at)) {
                found.push({ lot: recent[i], event: e });
              }
            });
          });
          setBlocked(found);
        })();

        // Latest temperature per chamber (clerk and owner only)
        if (staff) {
          (async () => {
            const entries = await Promise.all(
              ch.data.map(async (c) => {
                const r = await safe(api.get(`/readings?chamber_id=${c.id}`), null);
                const rows = Array.isArray(r?.data) ? r.data : [];
                const latest = rows.reduce(
                  (a, b) => (!a || new Date(b.recorded_at) > new Date(a.recorded_at) ? b : a),
                  null
                );
                return [c.id, latest ? latest.temperature : null];
              })
            );
            setTemps(Object.fromEntries(entries));
          })();
        }
      } catch {
        setError("Could not load the dashboard. Is the backend running?");
      }
    }
    load();
  }, [staff, user.trader_id]);

  // ---- numbers ----
  const active = lots.filter((l) => l.crates_remaining > 0);
  const cratesInStorage = active.reduce((sum, l) => sum + l.crates_remaining, 0);
  const alertLots = active.filter((l) => l.alert_level !== "NORMAL");
  // One entry per lot, so repeated checks of the same pass count once
  const blockedLots = blocked ? [...new Map(blocked.map((b) => [b.lot.id, b])).values()] : [];

  const chamberName = (id) => chambers.find((c) => c.id === id)?.name || `Chamber ${id}`;

  const attention = [
    ...blockedLots.map(({ lot }) => ({
      key: `b${lot.id}`, tone: "red", icon: Ban, to: "/gatepass",
      title: "Gate Pass blocked", detail: `${lot.trader_name} · Lot ${lot.id}`,
    })),
    ...alertLots.filter((l) => l.alert_level === "CRITICAL").map((l) => ({
      key: `c${l.id}`, tone: "red", icon: AlertTriangle, to: "/temperature",
      title: "Critical temperature", detail: `${l.crop_name} lot ${l.id} · ${chamberName(l.chamber_id)}`,
    })),
    ...alertLots.filter((l) => l.alert_level === "WARNING").map((l) => ({
      key: `w${l.id}`, tone: "amber", icon: Thermometer, to: "/temperature",
      title: "Warming up", detail: `${l.crop_name} lot ${l.id} · ${chamberName(l.chamber_id)}`,
    })),
  ];

    // A trader only sees chambers that hold his own stock
  // (the API already returns only his lots)
  const visibleChambers = staff
    ? chambers
    : chambers.filter((c) => active.some((l) => l.chamber_id === c.id));

  const chamberRows = visibleChambers.map((c) => {
    const inChamber = active.filter((l) => l.chamber_id === c.id);
    const stockedIds = [...new Set(inChamber.map((l) => l.crop_id))];
    const ids = stockedIds.length ? stockedIds : c.crop_ids;
    const cropList = ids.map((id) => crops.find((x) => x.id === id)).filter(Boolean);
    const t = temps[c.id];
    let status = null;
    if (t != null) {
      status = cropList.some((x) => t > x.max_temp) ? "warm" : cropList.some((x) => t < x.min_temp) ? "cold" : "ok";
    }
    // Staff see how full the whole chamber is.
    // A trader only sees his own crates, not other traders' stock.
    const mine = inChamber.reduce((sum, l) => sum + l.crates_remaining, 0);
    const used = staff ? c.capacity_crates - c.free_crates : mine;
    return { c, cropList, t, status, used, mine };
  });

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });

  return (
    <div className="space-y-6">
      {/* Welcome banner */}
      <section className="rounded-3xl bg-brand-800 text-white p-8 flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="font-urdu text-2xl leading-loose">السلام علیکم</p>
          <h1 className="text-2xl font-bold">Assalam o Alaikum, {user.username}</h1>
          <p className="text-white/80 mt-1">{today} · Here is how the cold store looks today.</p>
          <div className="flex flex-wrap gap-3 mt-5">
            {staff && (
              <Link
                to="/temperature"
                className="bg-white text-brand-900 font-semibold rounded-xl px-4 py-2 flex items-center gap-2 hover:brightness-95"
              >
                <Bell size={16} /> {attention.length} alerts
              </Link>
            )}
            {staff && (
              <Link
                to="/intake"
                className="bg-gold text-brand-900 font-semibold rounded-xl px-5 py-2 hover:brightness-95"
              >
                + New intake · نیا اندراج
              </Link>
            )}
          </div>
        </div>
        <div className="flex gap-3">
          {crops.map((c) => (
            <div key={c.id} className="bg-white/10 rounded-2xl px-5 py-3 text-center">
              <div className="text-3xl">{cropIcon[c.name] || "🌱"}</div>
              <div className="text-xs mt-1">{c.name}</div>
            </div>
          ))}
        </div>
      </section>

      {error && <p className="text-red-600 text-sm">{error}</p>}

      {/* Stat cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={Package} tone="bg-green-100 text-green-800" label="Crates in storage" urdu="ذخیرہ شدہ کریٹ"
          value={cratesInStorage.toLocaleString("en-US")} />
        <Stat icon={Thermometer} tone="bg-amber-100 text-amber-700" label="Temperature alerts" urdu="درجہ حرارت الرٹ"
          value={alertLots.length} />
        <Stat icon={ShieldAlert} tone="bg-red-100 text-red-600" label="Gate Passes blocked today" urdu="بند گیٹ پاس"
          value={blocked === null ? "…" : blockedLots.length} />
        <Stat icon={Banknote} tone="bg-gray-100 text-gray-700" label="Unpaid balances" urdu="بقایا رقم"
          value={unpaid === null ? "…" : `Rs ${compact.format(unpaid)}`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
                {/* Chambers */}
        <section className="bg-white rounded-2xl shadow-sm p-6">
          <h2 className="font-semibold text-lg mb-4">{staff ? "Chambers" : "Your chambers"}</h2>
          {!staff && chamberRows.length === 0 && (
            <p className="text-sm text-gray-500">You have no stock in storage right now.</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {chamberRows.map(({ c, cropList, t, status, used, mine }) => {
              const pct = Math.min(100, (used / c.capacity_crates) * 100);
              return (
                <div key={c.id} className="rounded-xl bg-cream p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm">
                      {c.name}
                      {cropList.length > 0 && (
                        <span className="font-normal text-gray-500">
                          {" "}· {cropList.map((x) => `${cropIcon[x.name] || ""} ${x.name}`).join(", ")}
                        </span>
                      )}
                    </p>
                    {status && (
                      <span className={`text-xs rounded-full px-2 py-0.5 shrink-0 ${tempBadge[status]}`}>
                        {Number(t).toFixed(1)}°C
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-1 mb-2">
                    {staff ? `${used} of ${c.capacity_crates} crates` : `Your stock: ${mine} crates`}
                  </p>
                  {staff && (
                    <div className="h-2 rounded-full bg-gray-200">
                      <div
                        className={`h-2 rounded-full ${pct > 90 ? "bg-gold" : "bg-brand-700"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Needs attention */}
        <section className="bg-white rounded-2xl shadow-sm p-6 self-start">
          <h2 className="font-semibold text-lg mb-4">Needs your attention</h2>
          {attention.length === 0 && (
            <p className="text-sm text-gray-500">Nothing needs attention right now.</p>
          )}
          <div className="space-y-3">
            {attention.map(({ key, tone, icon: Icon, title, detail, to }) => {
              const body = (
                <div className={`rounded-xl p-3 flex items-start gap-3 ${tones[tone]}`}>
                  <Icon size={18} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-sm">{title}</p>
                    <p className="text-xs opacity-80">{detail}</p>
                  </div>
                </div>
              );
              return staff ? <Link key={key} to={to} className="block hover:brightness-95">{body}</Link> : <div key={key}>{body}</div>;
            })}
          </div>
        </section>
      </div>
    </div>
  );
}