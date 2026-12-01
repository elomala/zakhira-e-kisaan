import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, CheckCircle2 } from "lucide-react";
import api from "../api/client";
import PageHeader from "../components/PageHeader";

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;

const statusStyle = {
  ok: { label: "In range", cls: "bg-green-100 text-green-800" },
  warm: { label: "Too warm", cls: "bg-red-100 text-red-700" },
  cold: { label: "Too cold", cls: "bg-blue-100 text-blue-700" },
};

const levelStyle = {
  NORMAL: { label: "Normal", badge: "bg-green-100 text-green-800", bar: "bg-green-600" },
  WARNING: { label: "Warning", badge: "bg-amber-100 text-amber-800", bar: "bg-amber-500" },
  CRITICAL: { label: "Critical", badge: "bg-red-100 text-red-700", bar: "bg-red-500" },
};

export default function TemperatureLog() {
  const [chambers, setChambers] = useState([]);
  const [crops, setCrops] = useState([]);
  const [lots, setLots] = useState([]);
  const [values, setValues] = useState({}); // chamberId -> typed reading
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [csvResult, setCsvResult] = useState(null);
  const fileRef = useRef(null);

  const load = () =>
    Promise.all([api.get("/chambers"), api.get("/crops"), api.get("/lots")]).then(
      ([ch, cr, lo]) => {
        setChambers(ch.data);
        setCrops(cr.data);
        setLots(lo.data);
      }
    );

  useEffect(() => {
    load().catch((err) => setMessage({ type: "error", text: errText(err, "Could not load data") }));
  }, []);

  // One row per chamber: which crops it holds, allowed range, and the status of the typed reading
  const rows = useMemo(
    () =>
      chambers.map((ch) => {
        const stockedIds = [
          ...new Set(
            lots.filter((l) => l.chamber_id === ch.id && l.crates_remaining > 0).map((l) => l.crop_id)
          ),
        ];
        const ids = stockedIds.length ? stockedIds : ch.crop_ids;
        const cropList = ids.map((id) => crops.find((c) => c.id === id)).filter(Boolean);

        const raw = values[ch.id];
        let status = null;
        if (raw !== undefined && raw !== "" && !isNaN(Number(raw))) {
          const t = Number(raw);
          if (cropList.some((c) => t > c.max_temp)) status = "warm";
          else if (cropList.some((c) => t < c.min_temp)) status = "cold";
          else status = "ok";
        }
        return { ch, cropList, status };
      }),
    [chambers, crops, lots, values]
  );

  // Lots that have some exposure or an alert
  const alerts = useMemo(
    () =>
      lots
        .filter((l) => l.crates_remaining > 0 && (l.alert_level !== "NORMAL" || l.exposure_hours > 0))
        .map((l) => {
          const tol = crops.find((c) => c.id === l.crop_id)?.tolerance_hours || 0;
          const chamber = chambers.find((c) => c.id === l.chamber_id);
          return {
            ...l,
            tol,
            chamberName: chamber?.name || `Chamber ${l.chamber_id}`,
            pct: tol ? Math.min(100, (l.exposure_hours / tol) * 100) : 0,
          };
        })
        .sort((a, b) => b.pct - a.pct),
    [lots, crops, chambers]
  );

  async function saveReadings() {
    const entries = Object.entries(values).filter(([, v]) => v !== "" && !isNaN(Number(v)));
    if (!entries.length) return setMessage({ type: "error", text: "Type at least one reading first." });

    setSaving(true);
    setMessage(null);
    const recorded_at = new Date().toISOString();
    const failed = [];
    const saved = [];

    for (const [id, v] of entries) {
      const name = chambers.find((c) => c.id === Number(id))?.name || `Chamber ${id}`;
      try {
        await api.post("/readings", { chamber_id: Number(id), recorded_at, temperature: Number(v) });
        saved.push(id);
      } catch (err) {
        failed.push(`${name}: ${errText(err, "could not save")}`);
      }
    }

    setValues((prev) => {
      const next = { ...prev };
      saved.forEach((id) => delete next[id]);
      return next;
    });
    await load().catch(() => {});
    setSaving(false);

    if (failed.length) setMessage({ type: "error", text: failed.join(" • ") });
    else setMessage({ type: "ok", text: `${saved.length} reading(s) saved.` });
  }

  async function uploadCsv(file) {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    setUploading(true);
    setCsvResult(null);
    setMessage(null);
    try {
      const { data } = await api.post("/readings/csv", form);
      setCsvResult({ ok: true, data });
      await load().catch(() => {});
    } catch (err) {
      setCsvResult({ ok: false, text: errText(err, "Upload failed"), data: err.response?.data });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // Try to find a list of rejected rows in whatever the backend returns
  const rejected = csvResult?.data?.rejected || [];
  const acceptedCount = csvResult?.data?.accepted_count ?? 0;

  return (
    <div>
      <PageHeader
        step={3}
        label="Temperature Log"
        title="Temperature log"
        urdu="درجہ حرارت کا ریکارڈ"
        subtitle="Type in today's readings, or upload a CSV. We watch how long each lot stays too warm."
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
        {/* Today's readings */}
        <div className="bg-white rounded-2xl shadow-sm p-6 self-start">
          <h2 className="font-semibold mb-3">Today's readings</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400">
                  <th className="pb-2 font-normal">Chamber</th>
                  <th className="pb-2 font-normal">Crop</th>
                  <th className="pb-2 font-normal">Allowed</th>
                  <th className="pb-2 font-normal">Reading (°C)</th>
                  <th className="pb-2 font-normal">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ ch, cropList, status }) => (
                  <tr key={ch.id} className="border-t border-gray-100">
                    <td className="py-3 font-semibold">{ch.name}</td>
                    <td className="py-3">{cropList.map((c) => c.name).join(", ")}</td>
                    <td className="py-3 text-gray-600">
                      {cropList.map((c) => (
                        <div key={c.id}>
                          {cropList.length > 1 && <span className="text-xs text-gray-400">{c.name} </span>}
                          {c.min_temp}–{c.max_temp}°C
                        </div>
                      ))}
                    </td>
                    <td className="py-3">
                      <input
                        type="number"
                        step="0.1"
                        className="w-24 border border-gray-200 rounded-lg px-3 py-1.5 outline-none focus:border-brand-700"
                        value={values[ch.id] ?? ""}
                        onChange={(e) => setValues({ ...values, [ch.id]: e.target.value })}
                      />
                    </td>
                    <td className="py-3">
                      {status && (
                        <span className={`text-xs rounded-full px-2.5 py-1 ${statusStyle[status].cls}`}>
                          {statusStyle[status].label}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            onClick={saveReadings}
            disabled={saving}
            className="mt-4 bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save readings"}
          </button>
        </div>

        {/* Right column: CSV + alerts */}
        <div className="space-y-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); uploadCsv(e.dataTransfer.files[0]); }}
            onClick={() => fileRef.current?.click()}
            className={`cursor-pointer text-center rounded-2xl border-2 border-dashed p-6 ${
              dragOver ? "border-brand-700 bg-green-100" : "border-brand-700/50 bg-green-50"
            }`}
          >
            <UploadCloud className="mx-auto text-brand-700" />
            <p className="font-semibold mt-1">{uploading ? "Uploading..." : "Upload a CSV instead"}</p>
            <p className="text-xs text-gray-500">Drag a file here or browse</p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => uploadCsv(e.target.files[0])}
            />
          </div>

          {csvResult && (
  <div
    className={`rounded-2xl p-4 text-sm border ${
      csvResult.ok && rejected.length === 0
        ? "bg-green-50 border-green-200"
        : "bg-amber-50 border-amber-200"
    }`}
  >
    {csvResult.ok ? (
      <>
        <p className="font-semibold">
          {acceptedCount} reading(s) saved
          {rejected.length > 0 && `, ${rejected.length} rejected`}
        </p>
        {rejected.length > 0 && (
          <ul className="mt-2 space-y-1 text-red-700">
            {rejected.map((r) => (
              <li key={r.row}>
                Row {r.row}: {r.reason}
              </li>
            ))}
          </ul>
        )}
      </>
    ) : (
      <p className="font-semibold text-red-700">{csvResult.text}</p>
    )}
  </div>
)}

          <div className="bg-white rounded-2xl shadow-sm p-5">
            <h2 className="font-semibold mb-3">Exposure alerts</h2>
            {alerts.length === 0 && <p className="text-sm text-gray-500">No lots have been too warm yet.</p>}
            <div className="space-y-4">
              {alerts.map((l) => {
                const lv = levelStyle[l.alert_level] || levelStyle.NORMAL;
                return (
                  <div key={l.id}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold">
                        Lot {l.id} · {l.crop_name} · {l.chamberName}
                      </span>
                      <span className={`text-xs rounded-full px-2.5 py-0.5 ${lv.badge}`}>{lv.label}</span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-200 mt-2">
                      <div className={`h-2 rounded-full ${lv.bar}`} style={{ width: `${l.pct}%` }} />
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {Number(l.exposure_hours).toFixed(1)} of {l.tol} tolerated hours
                    </p>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-gray-400 mt-4">Warning at 50% · Critical at 100% of tolerated time</p>
          </div>
        </div>
      </div>
    </div>
  );
}