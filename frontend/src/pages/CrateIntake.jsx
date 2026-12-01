import { useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import api from "../api/client";
import PageHeader from "../components/PageHeader";

const cropIcon = { Potato: "🥔", Apple: "🍎", Kinnow: "🍊" };

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;

export default function CrateIntake() {
  const [traders, setTraders] = useState([]);
  const [crops, setCrops] = useState([]);
  const [chambers, setChambers] = useState([]);

  const [traderId, setTraderId] = useState("");
  const [cropId, setCropId] = useState(null);
  const [crates, setCrates] = useState("");
  const [valuePerCrate, setValuePerCrate] = useState("");
  const [seasonEnd, setSeasonEnd] = useState("");
  const [chosenId, setChosenId] = useState(null);

  const [showNewTrader, setShowNewTrader] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");

  const [message, setMessage] = useState(null); // { type: "ok" | "error", text }
  const [saving, setSaving] = useState(false);

  const loadChambers = () => api.get("/chambers").then((r) => setChambers(r.data));

  useEffect(() => {
    Promise.all([api.get("/traders"), api.get("/crops"), api.get("/chambers")])
      .then(([t, c, ch]) => {
        setTraders(t.data);
        setCrops(c.data);
        setChambers(ch.data);
      })
      .catch((err) => setMessage({ type: "error", text: errText(err, "Could not load data") }));
  }, []);

  const n = Number(crates);
  const cropName = crops.find((c) => c.id === cropId)?.name;

  // Work out which chambers can take this crop + quantity
  const options = useMemo(() => {
    if (!cropId || !n || n < 1) return [];
    const list = chambers.map((c) => {
      let status = "ok";
      if (!c.crop_ids.includes(cropId)) status = "wrongCrop";
      else if (c.free_crates < n) status = "full";
      return { ...c, status };
    });
    const best = list
      .filter((c) => c.status === "ok")
      .sort((a, b) => b.free_crates - a.free_crates)[0];
    return list
      .map((c) => ({ ...c, best: best?.id === c.id }))
      .sort((a, b) => (a.status === "ok" ? 0 : 1) - (b.status === "ok" ? 0 : 1));
  }, [chambers, cropId, n]);

  const selected =
    options.find((o) => o.id === chosenId && o.status === "ok") ||
    options.find((o) => o.best);

  async function addTrader() {
    if (!newName.trim()) return;
    try {
      const { data } = await api.post("/traders", { name: newName.trim(), phone: newPhone.trim() });
      setTraders((t) => [...t, data]);
      setTraderId(String(data.id));
      setShowNewTrader(false);
      setNewName("");
      setNewPhone("");
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not add trader") });
    }
  }

  async function handleAssign() {
    setMessage(null);
    if (!traderId) return setMessage({ type: "error", text: "Please choose a trader." });
    if (!cropId) return setMessage({ type: "error", text: "Please choose a crop." });
    if (!n || n < 1) return setMessage({ type: "error", text: "Enter the number of crates." });
    if (!Number(valuePerCrate)) return setMessage({ type: "error", text: "Enter the declared value per crate." });
    if (!seasonEnd) return setMessage({ type: "error", text: "Choose the season end date." });
    if (!selected) return setMessage({ type: "error", text: "No chamber can take this lot." });

    setSaving(true);
    try {
      await api.post("/lots", {
        trader_id: Number(traderId),
        crop_id: cropId,
        chamber_id: selected.id,
        crates: n,
        declared_value: n * Number(valuePerCrate),
        season_end_date: seasonEnd,
      });
      setMessage({ type: "ok", text: `${n} crates of ${cropName} assigned to ${selected.name}.` });
      setCrates("");
      setValuePerCrate("");
      setChosenId(null);
      await loadChambers();
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not save the lot.") });
    } finally {
      setSaving(false);
    }
  }

  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const input = "w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700";

  return (
    <div>
      <PageHeader
        step={2}
        label="Crate Intake"
        title="Crate intake"
        urdu="مال کی آمد"
        subtitle="Add new crates. We will suggest a safe chamber for them."
      />

      {message && (
        <div
          className={`mb-4 rounded-xl px-4 py-3 text-sm flex items-center gap-2 ${
            message.type === "ok"
              ? "bg-green-50 text-green-800 border border-green-200"
              : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {message.type === "ok" && <CheckCircle2 size={16} />}
          {message.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Form */}
        <div className="bg-white rounded-2xl shadow-sm p-6 space-y-5 self-start">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500">Trader</label>
              <select className={input} value={traderId} onChange={(e) => setTraderId(e.target.value)}>
                <option value="">Select a trader</option>
                {traders.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowNewTrader((v) => !v)}
                className="text-xs text-brand-700 mt-1 hover:underline"
              >
                + New trader
              </button>
            </div>
            <div>
              <label className="text-xs text-gray-500">Date</label>
              <input className={`${input} bg-gray-50`} value={today} disabled />
            </div>
          </div>

          {showNewTrader && (
            <div className="grid sm:grid-cols-3 gap-3 bg-cream rounded-xl p-3">
              <input className={input} placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <input className={input} placeholder="Phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
              <button type="button" onClick={addTrader} className="mt-1 bg-brand-700 text-white rounded-lg font-semibold hover:bg-brand-800">
                Save trader
              </button>
            </div>
          )}

          <div>
            <label className="text-xs text-gray-500">Crop</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {crops.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCropId(c.id)}
                  className={`px-4 py-2 rounded-lg border text-sm font-medium ${
                    cropId === c.id
                      ? "bg-brand-700 text-white border-brand-700"
                      : "bg-white border-gray-200 hover:border-brand-700"
                  }`}
                >
                  {cropIcon[c.name] || "🌱"} {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500">Number of crates</label>
              <input type="number" min="1" className={input} value={crates} onChange={(e) => setCrates(e.target.value)} />
            </div>
            <div>
              <label className="text-xs text-gray-500">Declared value per crate (Rs)</label>
              <input type="number" min="1" className={input} value={valuePerCrate} onChange={(e) => setValuePerCrate(e.target.value)} />
              <p className="text-[11px] text-gray-400 mt-1">Used later to check Gate Passes.</p>
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-500">Season end date</label>
            <input type="date" className={input} value={seasonEnd} onChange={(e) => setSeasonEnd(e.target.value)} />
            <p className="text-[11px] text-gray-400 mt-1">Used later to calculate late-pickup charges.</p>
          </div>
        </div>

        {/* Chamber suggestions */}
        <div>
          <h2 className="font-bold text-lg mb-3">
            {n > 0 ? `Where should the ${n} crates go?` : "Where should the crates go?"}
          </h2>

          {options.length === 0 && (
            <p className="text-sm text-gray-500 bg-white rounded-2xl p-4">
              Choose a crop and enter the number of crates to see suitable chambers.
            </p>
          )}

          <div className="space-y-3">
            {options.map((o) => {
              const usable = o.status === "ok";
              const isSelected = selected?.id === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={!usable}
                  onClick={() => setChosenId(o.id)}
                  className={`w-full text-left rounded-2xl p-4 border-2 transition ${
                    isSelected ? "border-brand-700 bg-green-50" : "border-transparent bg-white"
                  } ${usable ? "hover:border-brand-700" : "opacity-60 cursor-not-allowed"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{o.name}</span>
                    {o.best && <span className="text-xs bg-green-100 text-green-800 rounded-full px-2 py-0.5">Best choice</span>}
                    {o.status !== "ok" && <span className="text-xs bg-red-100 text-red-700 rounded-full px-2 py-0.5">Cannot use</span>}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    {o.status === "wrongCrop" && `${cropName} is not stored in this chamber.`}
                    {o.status === "full" && `Only ${o.free_crates} crates free.`}
                    {o.status === "ok" && `${o.free_crates} of ${o.capacity_crates} crates free`}
                  </p>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleAssign}
            disabled={saving || !selected}
            className="w-full mt-4 bg-brand-700 text-white font-semibold py-3 rounded-xl hover:bg-brand-800 disabled:opacity-50"
          >
            {saving ? "Saving..." : selected ? `Assign to ${selected.name}` : "Assign"}
          </button>
        </div>
      </div>
    </div>
  );
}