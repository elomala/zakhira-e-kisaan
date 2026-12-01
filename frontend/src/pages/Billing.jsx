import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, Wallet } from "lucide-react";
import api from "../api/client";
import PageHeader from "../components/PageHeader";
import { RATES, calculateBill } from "../config/rates";

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;
const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;

export default function Billing() {
  const [lots, setLots] = useState([]);
  const [lotId, setLotId] = useState("");
  const [crates, setCrates] = useState("");
  const [pickupDate, setPickupDate] = useState(new Date().toISOString().slice(0, 10));
  const [balance, setBalance] = useState(null);
  const [billSaved, setBillSaved] = useState(false);
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.get("/lots")
      .then((r) => setLots(r.data))
      .catch((err) => setMessage({ type: "error", text: errText(err, "Could not load lots") }));
  }, []);

  const lot = lots.find((l) => l.id === Number(lotId));

  const loadBalance = (traderId) =>
    api.get(`/traders/${traderId}/balance`).then((r) => setBalance(r.data)).catch(() => setBalance(null));

  function chooseLot(id) {
    setLotId(id);
    setBillSaved(false);
    setMessage(null);
    const l = lots.find((x) => x.id === Number(id));
    if (l) {
      setCrates(String(l.crates_remaining));
      loadBalance(l.trader_id);
    } else {
      setCrates("");
      setBalance(null);
    }
  }

  const bill = useMemo(
    () =>
      lot
        ? calculateBill({
            cropName: lot.crop_name,
            crates: Number(crates),
            intakeAt: lot.intake_at,
            seasonEnd: lot.season_end_date,
            pickupDate,
          })
        : null,
    [lot, crates, pickupDate]
  );

  async function saveBill() {
    setBusy(true);
    setMessage(null);
    try {
      await api.post("/bills", {
        trader_id: lot.trader_id,
        lot_id: lot.id,
        amount: bill.total,
        breakdown: bill.lines,
      });
      setBillSaved(true);
      setMessage({ type: "ok", text: "Bill saved." });
      await loadBalance(lot.trader_id);
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not save the bill.") });
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment() {
    setBusy(true);
    setMessage(null);
    try {
      await api.post("/payments", {
        trader_id: lot.trader_id,
        lot_id: lot.id,
        amount: bill.total,
        method,
      });
      setMessage({ type: "ok", text: `Payment of ${rs(bill.total)} recorded.` });
      await loadBalance(lot.trader_id);
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not record the payment.") });
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700";
  const isLate = bill?.lines.some((l) => l.late);

  return (
    <div>
      <PageHeader
        step={5}
        label="Billing"
        title="Storage billing"
        urdu="اسٹوریج بل"
        subtitle="Every charge is shown step by step, so nobody has to argue about the total."
      />

      {message && (
        <div
          className={`mb-4 rounded-xl px-4 py-3 text-sm flex items-center gap-2 print:hidden ${
            message.type === "ok"
              ? "bg-green-50 text-green-800 border border-green-200"
              : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {message.type === "ok" && <CheckCircle2 size={16} />}
          {message.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* Rates */}
        <div className="print:hidden">
          <h2 className="font-bold mb-3">Rates set by the owner</h2>
          <div className="space-y-3">
            {Object.entries(RATES).map(([name, r]) => (
              <div key={name} className="bg-white rounded-2xl shadow-sm p-4">
                <p className="font-semibold">{name}</p>
                <p className="text-xs text-gray-600 mt-1">{r.text}</p>
                <p className="text-xs text-gray-600">Late pickup Rs {r.late} per crate per day</p>
              </div>
            ))}
          </div>
        </div>

        {/* Bill */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl shadow-sm p-5 grid sm:grid-cols-3 gap-4 print:hidden">
            <div className="sm:col-span-3">
              <label className="text-xs text-gray-500">Lot</label>
              <select className={input} value={lotId} onChange={(e) => chooseLot(e.target.value)}>
                <option value="">Select a lot</option>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    Lot {l.id} · {l.trader_name} · {l.crop_name} · {l.crates_remaining} crates left
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500">Crates to bill</label>
              <input type="number" min="1" className={input} value={crates} onChange={(e) => { setCrates(e.target.value); setBillSaved(false); }} />
            </div>
            <div>
              <label className="text-xs text-gray-500">Pickup date</label>
              <input type="date" className={input} value={pickupDate} onChange={(e) => { setPickupDate(e.target.value); setBillSaved(false); }} />
            </div>
          </div>

          {!bill && (
            <p className="text-sm text-gray-500 bg-white rounded-2xl p-5">
              Choose a lot to see its bill.
            </p>
          )}

          {bill && (
            <div className="bg-white rounded-2xl shadow-sm p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">Bill · {lot.trader_name}</h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Lot {lot.id} · {lot.crop_name} · pickup {pickupDate}
                    {!lot.season_end_date && " · no season end date set"}
                  </p>
                </div>
                {isLate && (
                  <span className="text-xs bg-amber-100 text-amber-800 rounded-full px-3 py-1">Late pickup</span>
                )}
              </div>

              <div className="mt-4 divide-y divide-gray-100">
                {bill.lines.map((l, i) => (
                  <div key={i} className="flex justify-between py-2 text-sm">
                    <span>{l.label}</span>
                    <span className="font-medium">{rs(l.amount)}</span>
                  </div>
                ))}
              </div>

              <div className="mt-3 rounded-xl bg-green-50 px-4 py-3 flex justify-between items-center">
                <span className="font-semibold">Total to pay</span>
                <span className="text-2xl font-bold text-brand-800">{rs(bill.total)}</span>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 print:hidden">
                {!billSaved ? (
                  <button onClick={saveBill} disabled={busy}
                    className="bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50">
                    {busy ? "Saving..." : "Save bill"}
                  </button>
                ) : (
                  <>
                    <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm" value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="cash">Cash</option>
                      <option value="bank">Bank transfer</option>
                      <option value="cheque">Cheque</option>
                    </select>
                    <button onClick={recordPayment} disabled={busy}
                      className="bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50 flex items-center gap-2">
                      <Wallet size={16} /> {busy ? "Recording..." : "Record payment"}
                    </button>
                  </>
                )}
                <button onClick={() => window.print()}
                  className="border border-gray-200 px-5 py-2.5 rounded-xl font-medium hover:bg-gray-50 flex items-center gap-2">
                  <Download size={16} /> Download PDF
                </button>
              </div>
            </div>
          )}

          {balance && (
            <div className="bg-white rounded-2xl shadow-sm p-5 print:hidden">
              <h3 className="font-semibold mb-3">{lot?.trader_name}'s account</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                {[
                  ["Billed", balance.billed],
                  ["Paid", balance.paid],
                  ["Unpaid", balance.unpaid],
                  ["Stock value", balance.stock_value],
                ].map(([label, v]) => (
                  <div key={label} className="bg-cream rounded-xl p-3">
                    <p className="text-xs text-gray-500">{label}</p>
                    <p className="font-semibold">{rs(v)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}