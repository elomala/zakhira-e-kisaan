import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, Wallet } from "lucide-react";
import api from "../api/client";
import PageHeader from "../components/PageHeader";
import { RATES, calculateBill, validateBillInput, todayStr } from "../config/rates";

const errText = (err, fallback) =>
  err.response?.data?.error || err.response?.data?.message || fallback;
const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;
const round2 = (n) => Math.round(n * 100) / 100;
const ok = (text) => ({ type: "ok", text });
const bad = (text) => ({ type: "error", text });
const dateOnly = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const parseBreakdown = (b) => {
  try {
    const v = typeof b === "string" ? JSON.parse(b) : b;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// How many crates a bill covered. null = unknown (old or sample bills).
function billCrates(bill) {
  const nums = parseBreakdown(bill.breakdown)
    .map((l) => {
      if (Number.isFinite(l.crates)) return l.crates;
      const m = /^(\d+)\s+crates/.exec(l.label || "");
      return m ? Number(m[1]) : NaN;
    })
    .filter(Number.isFinite);
  return nums.length ? Math.max(...nums) : null;
}

// What is billed, paid and still billable for one lot
function lotAccount(lot, bills, payments) {
  const myBills = bills.filter((b) => b.lot_id === lot.id);
  const myPays = payments.filter((p) => p.lot_id === lot.id);
  const billed = round2(myBills.reduce((s, b) => s + b.amount, 0));
  const paid = round2(myPays.reduce((s, p) => s + p.amount, 0));
  const outstanding = Math.max(0, round2(billed - paid));

  let billedCrates = 0;
  let unknown = false;
  myBills.forEach((b) => {
    const c = billCrates(b);
    if (c == null) unknown = true;
    else billedCrates += c;
  });
  // Every crate is billed once, and never more than what is in the store
  const unbilled = unknown ? 0 : Math.max(0, lot.crates_in - billedCrates);
  const maxCrates = Math.min(lot.crates_remaining, unbilled);

  return { myBills, billed, paid, outstanding, maxCrates };
}

export default function Billing() {
  const [traders, setTraders] = useState([]);
  const [lots, setLots] = useState([]);
  const [traderId, setTraderId] = useState("");
  const [account, setAccount] = useState(null); // settlement report of the chosen trader
  const [lotId, setLotId] = useState("");
  const [crates, setCrates] = useState("");
  const [pickupDate, setPickupDate] = useState(todayStr());
  const [payAmount, setPayAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const lock = useRef(false); // stops a double click from sending twice

  async function loadAll(tid) {
    const [l, a] = await Promise.all([
      api.get("/lots"),
      tid ? api.get(`/reports/settlement/${tid}`) : Promise.resolve(null),
    ]);
    setLots(l.data);
    setAccount(a ? a.data : null);
    return { lots: l.data, account: a ? a.data : null };
  }

  useEffect(() => {
    Promise.all([api.get("/traders"), api.get("/lots")])
      .then(([t, l]) => {
        setTraders(t.data);
        setLots(l.data);
      })
      .catch((err) => setMessage(bad(errText(err, "Could not load data"))));
  }, []);

  async function chooseTrader(id) {
    setTraderId(id);
    setLotId("");
    setCrates("");
    setPayAmount("");
    setMessage(null);
    setAccount(null);
    if (!id) return;
    try {
      await loadAll(id);
    } catch (err) {
      setMessage(bad(errText(err, "Could not load this trader's account.")));
    }
  }

  // Only this trader's lots that still need billing or payment
  const rows = useMemo(() => {
    if (!traderId || !account) return [];
    return lots
      .filter((l) => l.trader_id === Number(traderId))
      .map((l) => ({ lot: l, ...lotAccount(l, account.bills, account.payments) }))
      .filter((r) => r.outstanding > 0 || r.maxCrates > 0);
  }, [lots, account, traderId]);

  const row = rows.find((r) => r.lot.id === Number(lotId));

  function chooseLot(id) {
    setLotId(id);
    setMessage(null);
    setPickupDate(todayStr());
    const r = rows.find((x) => x.lot.id === Number(id));
    if (!r) {
      setCrates("");
      setPayAmount("");
      return;
    }
    setCrates(r.outstanding > 0 ? "" : String(r.maxCrates));
    setPayAmount(r.outstanding > 0 ? String(r.outstanding) : "");
  }

  // Preview of the new bill (only while nothing is due on the lot)
  const draft = useMemo(() => {
    if (!row || row.outstanding > 0) return null;
    if (crates === "") return { error: "Enter the number of crates." };
    const billInput = {
      cropName: row.lot.crop_name,
      crates: Number(crates),
      maxCrates: row.maxCrates,
      intakeAt: row.lot.intake_at,
      seasonEnd: row.lot.season_end_date,
      pickupDate,
    };
    const error = validateBillInput(billInput);
    return error ? { error } : { bill: calculateBill(billInput) };
  }, [row, crates, pickupDate]);


    async function saveBill() {
        if (lock.current || !row || !draft?.bill) return;
        lock.current = true;
        setBusy(true);
        setMessage(null);
        try {
            const { bill } = draft;
            // Send calculation inputs, NOT the calculated amount.
            const { data: savedBill } = await api.post("/bills", {
                trader_id: row.lot.trader_id,
                lot_id: row.lot.id,
                crates: Number(crates),
                pickup_date: pickupDate
            });
            // Refresh account using the actual database records.
            await loadAll(traderId);
            // Use the backend-calculated amount for payment.
            const serverAmount = Number(savedBill.amount);

            setPayAmount(String(serverAmount));
            // Compare frontend preview with backend result.
            const differs = Math.abs(
                serverAmount - bill.total
            ) > 0.01;

            if (differs) {
                setMessage(ok(
                    `Bill saved. Backend calculated ${rs(serverAmount)}. ` +
                    `Frontend preview was ${rs(bill.total)}. ` +
                    `The backend amount is authoritative.`
                ));
            } else {
                setMessage(ok(
                    `Bill saved and verified: ${rs(serverAmount)}. ` +
                    `Record the payment below.`
                ));
            }
        } catch (err) {
            setMessage(
                bad(errText(err, "Could not save the bill."))
            );
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }

  async function recordPayment() {
    if (lock.current || !row) return;
    const amount = round2(Number(payAmount));
    if (!Number.isFinite(amount) || amount <= 0)
      return setMessage(bad("Enter a payment amount greater than 0."));
    if (amount > row.outstanding)
      return setMessage(bad(`Payment cannot be more than the amount due (${rs(row.outstanding)}).`));

    lock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await api.post("/payments", {
        trader_id: row.lot.trader_id,
        lot_id: row.lot.id,
        amount,
        method,
      });
      const fresh = await loadAll(traderId);
      const acc = lotAccount(row.lot, fresh.account.bills, fresh.account.payments);
      if (acc.outstanding > 0) {
        setPayAmount(String(acc.outstanding));
        setMessage(ok(`Payment of ${rs(amount)} recorded. ${rs(acc.outstanding)} is still due.`));
      } else if (acc.maxCrates > 0) {
        setCrates(String(acc.maxCrates));
        setPayAmount("");
        setMessage(ok(`Payment of ${rs(amount)} recorded. This bill is fully paid.`));
      } else {
        setLotId("");
        setCrates("");
        setPayAmount("");
        setMessage(ok(`Payment of ${rs(amount)} recorded. All dues for Lot ${row.lot.id} are cleared.`));
      }
    } catch (err) {
      setMessage(bad(errText(err, "Could not record the payment.")));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const input = "w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700";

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
          <h2 className="font-bold mb-3">Current billing rates</h2>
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

        <div className="space-y-4">
          {/* Trader and lot */}
          <div className="bg-white rounded-2xl shadow-sm p-5 grid sm:grid-cols-2 gap-4 print:hidden">
            <div>
              <label className="text-xs text-gray-500">Trader</label>
              <select className={input} value={traderId} onChange={(e) => chooseTrader(e.target.value)}>
                <option value="">Select a trader</option>
                {traders.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500">Lot</label>
              <select
                className={input}
                value={lotId}
                disabled={!traderId || rows.length === 0}
                onChange={(e) => chooseLot(e.target.value)}
              >
                <option value="">Select a lot</option>
                {rows.map((r) => (
                  <option key={r.lot.id} value={r.lot.id}>
                    Lot {r.lot.id} · {r.lot.crop_name} · {r.lot.crates_remaining} crates in store
                    {r.outstanding > 0 ? ` · due ${rs(r.outstanding)}` : ""}
                  </option>
                ))}
              </select>
            </div>
            {traderId && account && rows.length === 0 && (
              <p className="sm:col-span-2 text-sm text-gray-500">
                This trader has no lots waiting for billing. Everything is billed and paid.
              </p>
            )}
          </div>

          {/* A bill is waiting for payment */}
          {row && row.outstanding > 0 && (
            <div className="bg-white rounded-2xl shadow-sm p-6">
              <h2 className="text-xl font-bold">Bill · {row.lot.trader_name}</h2>
              <p className="text-xs text-gray-500 mt-1">
                Lot {row.lot.id} · {row.lot.crop_name}
              </p>

              <div className="mt-4 divide-y divide-gray-100">
                {row.myBills.map((b) => (
                  <div key={b.id} className="py-2 text-sm">
                    <div className="flex justify-between font-medium">
                      <span>Bill #{b.id} · {dateOnly(b.created_at)}</span>
                      <span>{rs(b.amount)}</span>
                    </div>
                    {parseBreakdown(b.breakdown).map((l, i) => (
                      <div key={i} className="text-xs text-gray-500 pl-3">{l.label}</div>
                    ))}
                  </div>
                ))}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                <div className="bg-cream rounded-xl p-3">
                  <p className="text-xs text-gray-500">Billed</p>
                  <p className="font-semibold">{rs(row.billed)}</p>
                </div>
                <div className="bg-cream rounded-xl p-3">
                  <p className="text-xs text-gray-500">Paid</p>
                  <p className="font-semibold">{rs(row.paid)}</p>
                </div>
                <div className="bg-green-50 rounded-xl p-3">
                  <p className="text-xs text-gray-500">Amount due</p>
                  <p className="font-bold text-brand-800">{rs(row.outstanding)}</p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3 print:hidden">
                <div>
                  <label className="text-xs text-gray-500">Payment amount (Rs)</label>
                  <input
                    inputMode="decimal"
                    className="block w-40 mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2"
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
                  className="bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50 flex items-center gap-2"
                >
                  <Wallet size={16} /> {busy ? "Recording..." : "Record payment"}
                </button>
                <button
                  onClick={() => window.print()}
                  className="border border-gray-200 px-5 py-2.5 rounded-xl font-medium hover:bg-gray-50 flex items-center gap-2"
                >
                  <Download size={16} /> Download PDF
                </button>
              </div>
            </div>
          )}

          {/* Nothing is due, so a new bill can be made */}
          {row && row.outstanding === 0 && (
            <>
              <div className="bg-white rounded-2xl shadow-sm p-5 grid sm:grid-cols-2 gap-4 print:hidden">
                <div>
                  <label className="text-xs text-gray-500">Crates to bill (up to {row.maxCrates})</label>
                  <input
                    inputMode="numeric"
                    className={input}
                    value={crates}
                    onChange={(e) => setCrates(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500">Pickup date</label>
                  <input
                    type="date"
                    className={input}
                    min={row.lot.intake_at.slice(0, 10)}
                    max={todayStr()}
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                  />
                </div>
                {draft?.error && <p className="sm:col-span-2 text-sm text-red-600">{draft.error}</p>}
              </div>

              {draft?.bill && (
                <div className="bg-white rounded-2xl shadow-sm p-6">
                  <h2 className="text-xl font-bold">Bill · {row.lot.trader_name}</h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Lot {row.lot.id} · {row.lot.crop_name} · pickup {pickupDate}
                    {!row.lot.season_end_date && " · no season end date set"}
                  </p>
                  <div className="mt-4 divide-y divide-gray-100">
                    {draft.bill.lines.map((l, i) => (
                      <div key={i} className="flex justify-between py-2 text-sm">
                        <span>{l.label}</span>
                        <span className="font-medium">{rs(l.amount)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 rounded-xl bg-green-50 px-4 py-3 flex justify-between items-center">
                    <span className="font-semibold">Total to pay</span>
                    <span className="text-2xl font-bold text-brand-800">{rs(draft.bill.total)}</span>
                  </div>
                  <button
                    onClick={saveBill}
                    disabled={busy}
                    className="mt-4 bg-brand-700 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50 print:hidden"
                  >
                    {busy ? "Saving..." : "Save bill"}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Trader's whole account */}
          {traderId && account?.balance && (
            <div className="bg-white rounded-2xl shadow-sm p-5 print:hidden">
              <h3 className="font-semibold mb-3">{account.trader.name}'s account</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                {[
                  ["Billed", account.balance.billed],
                  ["Paid", account.balance.paid],
                  ["Unpaid", account.balance.unpaid],
                  ["Stock value", account.balance.stock_value],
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