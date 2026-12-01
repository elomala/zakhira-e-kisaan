import { useEffect, useState } from "react";
import { AlertTriangle, Receipt, Lock, ShieldCheck, FileDown, FileSpreadsheet } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageHeader from "../components/PageHeader";

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;
const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;
const when = (iso) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const hrs = (n) => Number(n || 0).toFixed(1);

// Turn one event into a title, detail line and dot colour
function describe(e) {
  const p = e.payload || {};
  switch (e.event_type) {
    case "LOT_INTAKE":
      return { color: "bg-green-600", title: `Intake · ${p.crates} crates`, detail: `Chamber ${p.chamber_id}` };

    case "READING":
      return {
        color: p.out_of_range ? "bg-amber-500" : "bg-green-600",
        title: `Temperature ${p.temperature}°C${p.out_of_range ? " · outside safe range" : ""}`,
        detail: p.out_of_range ? `+${hrs(p.hours_added)} h outside range · ${hrs(p.exposure_hours)} h total` : "In range",
        time: p.recorded_at,
      };

    case "ALERT":
      return {
        color: p.level === "CRITICAL" ? "bg-red-500" : "bg-amber-500",
        title: `Alert · ${p.level || "exposure"}`,
        detail: p.message || (p.exposure_hours != null ? `${hrs(p.exposure_hours)} h of exposure` : ""),
      };

    case "BILL": {
      const lines = Array.isArray(p.breakdown) ? p.breakdown : [];
      return {
        color: lines.some((l) => l.late) ? "bg-amber-500" : "bg-green-600",
        title: `Bill created${p.amount != null ? ` · ${rs(p.amount)}` : ""}`,
        detail: lines.map((l) => l.label).join(" + "),
      };
    }

    case "PAYMENT":
      return {
        color: "bg-green-600",
        title: `Payment received${p.amount != null ? ` · ${rs(p.amount)}` : ""}`,
        detail: p.method ? `by ${p.method}` : "",
      };

    case "WITHDRAWAL":
      return { color: "bg-green-600", title: `Withdrawal · ${p.crates} crates`, detail: "" };

    case "GATE_PASS_ALLOWED":
      return {
        color: p.overridden ? "bg-amber-500" : "bg-green-600",
        title: `Gate Pass issued · ${p.crates} crates`,
        detail: p.overridden ? "Owner override" : "",
      };

    case "GATE_PASS_BLOCKED":
      return {
        color: "bg-red-500",
        title: `Withdrawal of ${p.crates} crates blocked`,
        detail:
          p.unpaid_bill != null && p.remaining_value != null
            ? `Unpaid ${rs(p.unpaid_bill)} was higher than stock ${rs(p.remaining_value)}`
            : p.reason || "",
      };

    case "OWNER_OVERRIDE":
      return { color: "bg-red-500", title: "Owner override", detail: p.reason || p.override_reason || "" };

    default:
      return { color: "bg-gray-400", title: e.event_type, detail: "" };
  }
}

// ---- report helpers ----
const esc = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function download(filename, text) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Bills are saved with the breakdown as a JSON string
const parseBreakdown = (b) => {
  try {
    const v = typeof b === "string" ? JSON.parse(b) : b;
    if (Array.isArray(v)) return v;
    if (v && v.note) return [{ label: v.note }];
    return [];
  } catch {
    return [];
  }
};
const breakdownText = (b) =>
  parseBreakdown(b).map((l) => (l.amount != null ? `${l.label}: ${l.amount}` : l.label)).join(" | ");

const section = (title, cols, rows) => [
  esc(title),
  cols.map(esc).join(","),
  ...rows.map((r) => r.map(esc).join(",")),
  "",
];

function spoilageCsv(d) {
  return [
    ...section(
      "Spoilage report",
      ["Lot", "Trader", "Crop", "Safe range (C)", "Exposure (h)", "Tolerance (h)", "Alert level"],
      [[d.lot.id, d.lot.trader_name, d.lot.crop_name, `${d.safe_range.min}-${d.safe_range.max}`, hrs(d.exposure_hours), d.tolerance_hours, d.alert_level]]
    ),
    ...section(
      "Readings outside the safe range",
      ["Recorded at", "Chamber", "Temperature (C)", "Hours added", "Total exposure (h)"],
      d.out_of_range_readings.map((e) => [e.payload.recorded_at, e.payload.chamber_id, e.payload.temperature, hrs(e.payload.hours_added), hrs(e.payload.exposure_hours)])
    ),
    ...section(
      "Alerts",
      ["Time", "Alert"],
      d.alerts.map((a) => [a.created_at, describe(a).title])
    ),
  ].join("\n");
}

function settlementCsv(d) {
  return [
    ...section(
      "Settlement report",
      ["Trader", "Phone", "Billed", "Paid", "Unpaid", "Stock value"],
      [[d.trader.name, d.trader.phone, d.balance.billed, d.balance.paid, d.balance.unpaid, d.balance.stock_value]]
    ),
    ...section(
      "Bills",
      ["Bill", "Lot", "Date", "Breakdown", "Amount"],
      d.bills.map((b) => [b.id, b.lot_id, b.created_at, breakdownText(b.breakdown), b.amount])
    ),
    ...section(
      "Payments",
      ["Payment", "Lot", "Date", "Method", "Amount"],
      d.payments.map((p) => [p.id, p.lot_id, p.created_at, p.method, p.amount])
    ),
    ...section(
      "Gate passes",
      ["Gate pass", "Lot", "Date", "Crates", "Status", "Unpaid bill", "Stock value", "Override reason"],
      d.gate_passes.map((g) => [g.id, g.lot_id, g.created_at, g.crates, g.status, g.unpaid_bill, g.remaining_value, g.override_reason || ""])
    ),
    ...section(
      "Lots",
      ["Lot", "Crates in", "Remaining", "Declared value", "Season end", "Alert"],
      d.lots.map((l) => [l.id, l.crates_in, l.crates_remaining, l.declared_value, l.season_end_date || "", l.alert_level])
    ),
  ].join("\n");
}

function Table({ title, cols, rows, empty }) {
  return (
    <div className="mb-5 overflow-x-auto">
      <h3 className="font-semibold text-sm mb-1">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-400">{empty || "None"}</p>
      ) : (
        <table className="w-full text-xs border border-gray-200">
          <thead className="bg-gray-50">
            <tr>
              {cols.map((c) => (
                <th key={c} className="text-left p-2 border-b border-gray-200">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="p-2 border-b border-gray-100 align-top">{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="bg-cream rounded-xl p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="font-semibold text-sm">{value}</p>
    </div>
  );
}

function Spoilage({ d }) {
  const pct = d.tolerance_hours ? Math.round((d.exposure_hours / d.tolerance_hours) * 100) : 0;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat label="Crop" value={d.lot.crop_name} />
        <Stat label="Safe range" value={`${d.safe_range.min}–${d.safe_range.max}°C`} />
        <Stat label="Exposure" value={`${hrs(d.exposure_hours)} of ${d.tolerance_hours} h (${pct}%)`} />
        <Stat label="Alert level" value={d.alert_level} />
      </div>
      <Table
        title="Readings outside the safe range"
        cols={["Recorded at", "Chamber", "Temperature", "Hours added", "Total exposure"]}
        rows={d.out_of_range_readings.map((e) => [
          when(e.payload.recorded_at),
          e.payload.chamber_id,
          `${e.payload.temperature}°C`,
          `${hrs(e.payload.hours_added)} h`,
          `${hrs(e.payload.exposure_hours)} h`,
        ])}
        empty="No readings outside the safe range."
      />
      <Table
        title="Alerts"
        cols={["Time", "Alert"]}
        rows={d.alerts.map((a) => {
          const x = describe(a);
          return [when(a.created_at), x.detail ? `${x.title} · ${x.detail}` : x.title];
        })}
        empty="No alerts raised."
      />
    </>
  );
}

function Settlement({ d }) {
  return (
    <>
      <p className="text-sm text-gray-600 mb-3">
        {d.trader.name} · {d.trader.phone}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat label="Billed" value={rs(d.balance.billed)} />
        <Stat label="Paid" value={rs(d.balance.paid)} />
        <Stat label="Unpaid" value={rs(d.balance.unpaid)} />
        <Stat label="Stock value" value={rs(d.balance.stock_value)} />
      </div>
      <Table
        title="Bills"
        cols={["Bill", "Lot", "Date", "Breakdown", "Amount"]}
        rows={d.bills.map((b) => [
          `#${b.id}`,
          `Lot ${b.lot_id}`,
          when(b.created_at),
          <div key="b">
            {parseBreakdown(b.breakdown).map((l, i) => (
              <div key={i}>
                {l.label}
                {l.amount != null && `: ${rs(l.amount)}`}
              </div>
            ))}
          </div>,
          rs(b.amount),
        ])}
        empty="No bills yet."
      />
      <Table
        title="Payments"
        cols={["Payment", "Lot", "Date", "Method", "Amount"]}
        rows={d.payments.map((p) => [`#${p.id}`, `Lot ${p.lot_id}`, when(p.created_at), p.method, rs(p.amount)])}
        empty="No payments yet."
      />
      <Table
        title="Gate passes"
        cols={["Gate pass", "Lot", "Date", "Crates", "Status", "Unpaid bill", "Stock value", "Override reason"]}
        rows={d.gate_passes.map((g) => [
          `#${g.id}`,
          `Lot ${g.lot_id}`,
          when(g.created_at),
          g.crates,
          g.status,
          rs(g.unpaid_bill),
          rs(g.remaining_value),
          g.override_reason || "—",
        ])}
        empty="No gate passes yet."
      />
      <Table
        title="Lots"
        cols={["Lot", "Crates in", "Remaining", "Declared value", "Season end", "Alert"]}
        rows={d.lots.map((l) => [
          `Lot ${l.id}`,
          l.crates_in,
          l.crates_remaining,
          rs(l.declared_value),
          l.season_end_date || "—",
          l.alert_level,
        ])}
      />
    </>
  );
}

function ReportView({ report }) {
  return (
    <div className="mt-6 bg-white rounded-2xl shadow-sm p-6">
      <h2 className="text-xl font-bold">{report.title}</h2>
      <p className="text-xs text-gray-500 mb-4">Generated {when(new Date().toISOString())}</p>
      {report.kind === "spoilage" ? <Spoilage d={report.data} /> : <Settlement d={report.data} />}
    </div>
  );
}

export default function History() {
  const { user } = useAuth();
  const [lots, setLots] = useState([]);
  const [lotId, setLotId] = useState("");
  const [history, setHistory] = useState(null);
  const [report, setReport] = useState(null); // { title, data }
  const [verify, setVerify] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.get("/lots")
      .then((r) => setLots(r.data))
      .catch((err) => setMessage({ type: "error", text: errText(err, "Could not load lots") }));
  }, []);

  async function chooseLot(id) {
    setLotId(id);
    setHistory(null);
    setReport(null);
    setVerify(null);
    setMessage(null);
    if (!id) return;
    try {
      const { data } = await api.get(`/lots/${id}/history`);
      setHistory(data);
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not load the history.") });
    }
  }

  async function fetchReport(kind) {
    const lot = history.lot;
    const url = kind === "spoilage" ? `/reports/spoilage/${lot.id}` : `/reports/settlement/${lot.trader_id}`;
    const title = kind === "spoilage" ? `Spoilage report · Lot ${lot.id} · ${lot.trader_name}` : `Settlement report · ${lot.trader_name}`;
    const { data } = await api.get(url);
    return { kind, title, data };
  }

  async function exportCsv(kind) {
    setMessage(null);
    try {
      const r = await fetchReport(kind);
      download(`${kind}-report.csv`, kind === "spoilage" ? spoilageCsv(r.data) : settlementCsv(r.data));    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not create the report.") });
    }
  }

  async function exportPdf(kind) {
    setMessage(null);
    try {
      const r = await fetchReport(kind);
      setReport(r);
      setTimeout(() => window.print(), 400); // choose "Save as PDF" in the print window
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not create the report.") });
    }
  }

  async function verifyChain() {
    try {
      const { data } = await api.get("/events/verify");
      setVerify(data);
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not verify the history.") });
    }
  }

  const input = "w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700";
  const lot = history?.lot;

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          step={6}
          label="History & Reports"
          title="Lot history and reports"
          urdu="لاٹ کا ریکارڈ اور رپورٹیں"
          subtitle="A permanent record of everything that happened to a lot."
        />

        {message && (
          <div className="mb-4 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">
            {message.text}
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm p-5 mb-6 max-w-xl">
          <label className="text-xs text-gray-500">Lot</label>
          <select className={input} value={lotId} onChange={(e) => chooseLot(e.target.value)}>
            <option value="">Select a lot</option>
            {lots.map((l) => (
              <option key={l.id} value={l.id}>
                Lot {l.id} · {l.trader_name} · {l.crop_name}
              </option>
            ))}
          </select>
        </div>

        {history && (
          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="bg-white rounded-2xl shadow-sm p-6 self-start">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="font-bold text-lg">
                  Lot {lot.id} · {lot.trader_name}
                </h2>
                <span className="text-xs border border-gray-200 rounded-full px-3 py-1 flex items-center gap-1 text-gray-600">
                  <Lock size={12} /> Cannot be edited <span className="font-urdu">تبدیل نہیں ہو سکتا</span>
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {lot.crop_name} · {lot.crates_in} crates in · {lot.crates_remaining} remaining
              </p>

              <ol className="mt-5 space-y-4">
                {history.events.map((e) => {
                  const d = describe(e);
                  return (
                    <li key={e.id} className="flex gap-3">
                      <span className={`mt-1.5 w-3 h-3 rounded-full shrink-0 ${d.color}`} />
                      <div className="min-w-0">
                        <p className="font-semibold text-sm">{d.title}</p>
                        <p className="text-xs text-gray-500">
                          {when(d.time || e.created_at)}
                          {d.detail && ` · ${d.detail}`}
                        </p>
                        <p className="text-[10px] text-gray-300 font-mono truncate" title={e.hash}>
                          hash {e.hash.slice(0, 16)}…
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {user.role === "owner" && (
                <div className="mt-6 pt-4 border-t border-gray-100">
                  <button onClick={verifyChain} className="text-sm text-brand-700 font-semibold flex items-center gap-2 hover:underline">
                    <ShieldCheck size={16} /> Verify the whole history
                  </button>
                  {verify && (
                    <p className={`text-sm mt-2 ${verify.valid ? "text-green-700" : "text-red-700"}`}>
                      {verify.valid
                        ? `History is intact: ${verify.count} events checked.`
                        : "Warning: the history chain is broken."}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-4 self-start">
              {[
                { kind: "spoilage", icon: AlertTriangle, title: "Spoilage report", text: "Which lots were too warm, and for how long." },
                { kind: "settlement", icon: Receipt, title: "Settlement report", text: "What is owed, what was paid, and by whom." },
              ].map(({ kind, icon: Icon, title, text }) => (
                <div key={kind} className="bg-white rounded-2xl shadow-sm p-5">
                  <h3 className="font-bold flex items-center gap-2">
                    <Icon size={18} className="text-brand-700" /> {title}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">{text}</p>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => exportPdf(kind)} className="bg-brand-700 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-brand-800 flex items-center gap-1">
                      <FileDown size={14} /> Export PDF
                    </button>
                    <button onClick={() => exportCsv(kind)} className="border border-gray-200 text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-50 flex items-center gap-1">
                      <FileSpreadsheet size={14} /> CSV
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {report && <ReportView report={report} />}
    </div>
  );
}