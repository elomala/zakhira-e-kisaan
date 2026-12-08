// One complete lot from arrival to settlement, through the real API (F1 -> F2 -> F4 -> F3 -> F5).
const { createContext, HOUR, DAY, ago } = require('./helpers');

let ctx;
beforeAll(() => { ctx = createContext(); });
afterAll(() => ctx.close());

test('full lifecycle of one lot', async () => {
  const clerk = ctx.api('clerk');
  const owner = ctx.api('owner');

  // 1. new trader + intake of 200 crates of Potato into Chamber C (F1)
  const trader = await clerk.post('/traders', { name: 'Lifecycle Traders', phone: '0300-0000000' });
  expect(trader.status).toBe(201);
  const t = trader.body.id;
  const compat = await clerk.get('/chambers/compatible?crop_id=1&crates=200');
  expect(compat.body.map((c) => c.id)).toContain(3);
  const lot = await clerk.post('/lots', { trader_id: t, crop_id: 1, chamber_id: 3, crates: 200, declared_value: 200000, season_end_date: '2027-03-31' });
  expect(lot.status).toBe(201);
  const L = lot.body.id;
  ctx.db.prepare('UPDATE lots SET intake_at = ? WHERE id = ?').run(ago(100 * HOUR), L); // back-date so readings can follow

  // 2. temperature log (F2): 6 C fine, then two bad days
  const r1 = await clerk.post('/readings', { chamber_id: 3, recorded_at: ago(72 * HOUR), temperature: 6 });
  const r2 = await clerk.post('/readings', { chamber_id: 3, recorded_at: ago(48 * HOUR), temperature: 12 });
  const r3 = await clerk.post('/readings', { chamber_id: 3, recorded_at: ago(24 * HOUR), temperature: 12 });
  const mine = (r) => r.body.affected.find((a) => a.lot_id === L);
  expect(mine(r1)).toMatchObject({ exposure_hours: 0, level: 'NORMAL' });
  expect(mine(r2)).toMatchObject({ exposure_hours: 24, level: 'WARNING' });
  expect(mine(r3)).toMatchObject({ exposure_hours: 48, level: 'CRITICAL' });

  // 3. billing (F4): 200 crates x Rs 600 flat = 120000
  const bill = await clerk.post('/bills', { trader_id: t, lot_id: L, amount: 120000, breakdown: { rate_type: 'flat', storage: 120000 } });
  expect(bill.status).toBe(201);

  // 4. gate pass (F3): 150 crates out leaves 50 crates = 50000 < 120000 -> blocked, minimum 70000
  const blocked = await clerk.post('/gatepass/issue', { lot_id: L, crates: 150 });
  expect(blocked.status).toBe(403);
  expect(blocked.body).toEqual({ allowed: false, unpaid_bill: 120000, remaining_value: 50000, min_payment: 70000 });

  // 5. pay the minimum, issue again
  const pay = await clerk.post('/payments', { trader_id: t, lot_id: L, amount: 70000, method: 'cash' });
  expect(pay.body.balance.unpaid).toBe(50000);
  const allowed = await clerk.post('/gatepass/issue', { lot_id: L, crates: 150 });
  expect(allowed.status).toBe(201);
  expect(ctx.db.prepare('SELECT crates_remaining c FROM lots WHERE id = ?').get(L).c).toBe(50);

  // 6. history (F5): every step is there, in order
  const hist = await clerk.get(`/lots/${L}/history`);
  expect(hist.body.events.map((e) => e.event_type)).toEqual([
    'LOT_INTAKE', 'READING', 'READING', 'ALERT', 'READING', 'ALERT',
    'BILL', 'GATE_PASS_BLOCKED', 'PAYMENT', 'WITHDRAWAL', 'GATE_PASS_ALLOWED',
  ]);

  // 7. spoilage + settlement reports
  const spoil = await clerk.get(`/reports/spoilage/${L}`);
  expect(spoil.body).toMatchObject({ exposure_hours: 48, alert_level: 'CRITICAL' });
  expect(spoil.body.alerts.length).toBe(2);
  const settle = await owner.get(`/reports/settlement/${t}`);
  expect(settle.body.balance).toEqual({ billed: 120000, paid: 70000, unpaid: 50000, stock_value: 50000 });
  expect(settle.body.gate_passes.map((g) => g.status)).toEqual(['BLOCKED', 'ALLOWED']);

  // 8. the whole chain is still intact
  const verify = await owner.get('/events/verify');
  expect(verify.body.valid).toBe(true);
});
