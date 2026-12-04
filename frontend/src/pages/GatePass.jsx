import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, CheckCircle2, ShieldCheck } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageHeader from "../components/PageHeader";

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;
const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;

export default function GatePass() {
  const { user } = useAuth();
  const [traders, setTraders] = useState([]);
  const [lots, setLots] = useState([]);
  const [traderId, setTraderId] = useState("");
  const [lotId, setLotId] = useState("");
  const [crates, setCrates] = useState("");
  const [result, setResult] = useState(null); // { allowed, unpaid_bill, remaining_value, min_payment }
  const [payAmount, setPayAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const payLock = useRef(false); // stops a double click from sending twice

  const loadLots = () => api.get("/lots").then((r) => setLots(r.data));

  useEffect(() => {
    Promise.all([api.get("/traders"), api.get("/lots")])
      .then(([t, l]) => {
        setTraders(t.data);
        setLots(l.data);
      })
      .catch((err) => setMessage({ type: "error", text: errText(err, "Could not load data") }));
  }, []);

  const traderLots = useMemo(
    () => lots.filter((l) => l.trader_id === Number(traderId) && l.crates_remaining > 0),
    [lots, traderId]
  );
  const lot = lots.find((l) => l.id === Number(lotId));
  const n = Number(crates);

  function resetResult() {
    setResult(null);
    setMessage(null);
    setReason("");
  }

  async function check() {
    setMessage(null);
    if (!lot) return setMessage({ type: "error", text: "Choose a trader and a lot." });
    if (!Number.isInteger(n) || n < 1)
      return setMessage({ type: "error", text: "Enter how many crates to take out (a whole number, at least 1)." });
    if (n > lot.crates_remaining)
      return setMessage({ type: "error", text: `This lot only has ${lot.crates_remaining} crates left.` });

    setBusy(true);
    try {
      const { data } = await api.post("/gatepass/check", { lot_id: lot.id, crates: n });
      setResult(data);
      setPayAmount(String(data.min_payment || ""));
      if (!data.allowed) {
        // Trying to issue is what makes the backend record the blocked attempt.
        // It should refuse with 403, since the check already said blocked.
        api.post("/gatepass/issue", { lot_id: lot.id, crates: n }).catch(() => {});
      }
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not check the Gate Pass.") });
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment() {
    if (payLock.current) return;
    const amount = Math.round(Number(payAmount) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0)
      return setMessage({ type: "error", text: "Enter a payment amount greater than 0." });
    if (amount > result.unpaid_bill)
      return setMessage({ type: "error", text: `Payment cannot be more than the unpaid bill (${rs(result.unpaid_bill)}).` });

    payLock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await api.post("/payments", { trader_id: lot.trader_id, lot_id: lot.id, amount, method });
      const { data } = await api.post("/gatepass/check", { lot_id: lot.id, crates: n });
      setResult(data);
      setPayAmount(String(data.min_payment || ""));
      setMessage({ type: "ok", text: `Payment of ${rs(amount)} recorded.` });
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not record the payment.") });
    } finally {
      payLock.current = false;
      setBusy(false);
    }
  }

  async function issue(withOverride) {
    if (payLock.current) return;
    payLock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const body = { lot_id: lot.id, crates: n };
      if (withOverride) body.override_reason = reason.trim();
      await api.post("/gatepass/issue", body);
      setMessage({ type: "ok", text: `Gate Pass issued for ${n} crates.` });
      setResult(null);
      setCrates("");
      setReason("");
      await loadLots();
    } catch (err) {
      setMessage({ type: "error", text: errText(err, "Could not issue the Gate Pass.") });
    } finally {
      payLock.current = false;
      setBusy(false);
    }
  }

  const input = "w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700";

  // What things look like if the trader pays the amount typed in
  const pay = Number(payAmount) || 0;
  const unpaidAfter = result ? Math.max(0, result.unpaid_bill - pay) : 0;
  const okAfter = result ? unpaidAfter <= result.remaining_value : false;

  return (
    <div>
      <PageHeader
        step={4}
        label="Gate Pass"
        title="Gate Pass check"
        urdu="گیٹ پاس کی چیک"
        subtitle="Before crates leave, we check the trader's bill against the stock that stays inside."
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

      <div className="bg-white rounded-2xl shadow-sm p-5 grid sm:grid-cols-3 gap-4">
        <div>
          <label className="text-xs text-gray-500">Trader</label>
          <select
            className={input}
            value={traderId}
            onChange={(e) => { setTraderId(e.target.value); setLotId(""); setCrates(""); resetResult(); }}
          >
            <option value="">Select a trader</option>
            {traders.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500">Lot</label>
          <select
            className={input}
            value={lotId}
            disabled={!traderId}
            onChange={(e) => { setLotId(e.target.value); resetResult(); }}
          >
            <option value="">Select a lot</option>
            {traderLots.map((l) => (
              <option key={l.id} value={l.id}>
                Lot {l.id} · {l.crop_name} · {l.crates_remaining} crates
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500">Crates to take out</label>
          <input
            inputMode="numeric"
            className={input}
            value={crates}
            onChange={(e) => { setCrates(e.target.value.replace(/\D/g, "")); resetResult(); }}
          />
        </div>
        <div className="sm:col-span-3">
          <button
            onClick={check}
            disabled={busy}
            className="bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50"
          >
            {busy && !result ? "Checking..." : "Check Gate Pass"}
          </button>
        </div>
      </div>

      {result && result.allowed && (
        <div className="mt-6 rounded-2xl border border-green-300 bg-green-50 p-6 max-w-2xl">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-green-700" size={32} />
            <div>
              <h2 className="text-xl font-bold text-green-800">
                Gate Pass can be issued <span className="font-urdu text-lg">گیٹ پاس جاری ہو سکتا ہے</span>
              </h2>
              <p className="text-sm text-gray-600">The unpaid bill is not higher than the stock staying inside.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4 text-sm">
            <div>
              <p className="text-xs text-gray-500">Unpaid bill</p>
              <p className="text-lg font-bold">{rs(result.unpaid_bill)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Stock left</p>
              <p className="text-lg font-bold">{rs(result.remaining_value)}</p>
            </div>
          </div>
          <button
            onClick={() => issue(false)}
            disabled={busy}
            className="mt-5 bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50"
          >
            {busy ? "Issuing..." : `Issue Gate Pass for ${n} crates`}
          </button>
        </div>
      )}

      {result && !result.allowed && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="rounded-2xl border border-red-300 bg-red-50 p-6">
            <div className="flex items-start gap-3">
              <Ban className="text-red-600 shrink-0" size={36} />
              <div>
                <h2 className="text-2xl font-bold text-red-700">
                  Gate Pass blocked <span className="font-urdu text-xl">گیٹ پاس روک دیا گیا</span>
                </h2>
                <p className="text-sm text-gray-600">
                  {lot.trader_name} owes more than the stock staying inside is worth.
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 mt-5">
              <div>
                <p className="text-xs text-gray-500">Unpaid bill</p>
                <p className="text-xl font-bold">{rs(result.unpaid_bill)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Stock left</p>
                <p className="text-xl font-bold">{rs(result.remaining_value)}</p>
              </div>
              <div className="bg-brand-700 text-white rounded-xl p-3">
                <p className="text-xs opacity-80">Pay at least</p>
                <p className="text-xl font-bold">{rs(result.min_payment)}</p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-end gap-3">
              <div>
                <label className="text-xs text-gray-500">Payment amount (Rs)</label>
                <input
                  inputMode="decimal"
                  className="block w-36 mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value.replace(/[^\d.]/g, ""))}
                />
              </div>
              <select
                className="border border-gray-200 rounded-lg px-3 py-2 bg-white"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="bank">Bank transfer</option>
                <option value="cheque">Cheque</option>
              </select>
              <button
                onClick={recordPayment}
                disabled={busy}
                className="bg-brand-700 text-white font-semibold px-5 py-2 rounded-xl hover:bg-brand-800 disabled:opacity-50"
              >
                {busy ? "Recording..." : "Record payment"}
              </button>
              <button
                onClick={resetResult}
                className="border border-gray-300 bg-white px-5 py-2 rounded-xl hover:bg-gray-50"
              >
                Go back
              </button>
            </div>

            {user.role === "owner" && (
              <div className="mt-6 pt-5 border-t border-red-200">
                <p className="text-sm font-semibold">Owner override</p>
                <p className="text-xs text-gray-500 mb-2">
                  Issue the pass anyway. A reason (at least 5 characters) is recorded permanently.
                </p>
                <div className="flex flex-wrap gap-3">
                  <input
                    className="flex-1 min-w-[200px] bg-white border border-gray-200 rounded-lg px-3 py-2"
                    placeholder="Reason for override"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <button
                    onClick={() => issue(true)}
                    disabled={busy || reason.trim().length < 5}
                    className="bg-red-600 text-white font-semibold px-5 py-2 rounded-xl hover:bg-red-700 disabled:opacity-50"
                  >
                    Override and issue
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl shadow-sm p-5 self-start">
            <h3 className="font-bold flex items-center gap-2">
              <CheckCircle2 className="text-brand-700" size={20} /> After the payment
            </h3>
            <div className="mt-3 text-sm divide-y divide-gray-100">
              <div className="flex justify-between py-2">
                <span className="text-gray-500">Unpaid bill</span>
                <span className="font-semibold">{rs(unpaidAfter)}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-gray-500">Stock left</span>
                <span className="font-semibold">{rs(result.remaining_value)}</span>
              </div>
            </div>
            <p className="text-xs text-gray-500 mt-3">
              {okAfter
                ? "The unpaid bill is no longer higher than the stock, so the Gate Pass can be issued."
                : "The unpaid bill is still higher than the stock. A larger payment is needed."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}