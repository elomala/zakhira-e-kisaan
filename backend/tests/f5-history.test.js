const { createContext, DAY, ago, reading } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

const dropTriggers = () => {
  ctx.db.exec('DROP TRIGGER events_no_update; DROP TRIGGER events_no_delete;');
};

describe('F5 - history of a lot', () => {
  test('F5-1 history lists events in order, each with a hash', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    await reading(ctx, 1, 8 * DAY, 12);
    const res = await ctx.api('clerk').get('/lots/1/history');
    expect(res.status).toBe(200);
    expect(res.body.lot).toMatchObject({ id: 1, crop_name: 'Potato', trader_name: 'Ali Traders' });
    const ids = res.body.events.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(res.body.events.map((e) => e.event_type)).toEqual(['LOT_INTAKE', 'BILL', 'READING', 'READING', 'ALERT']);
    for (const e of res.body.events) expect(e.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.body.events[0].payload).toMatchObject({ crates: 100 });
  });

  test('history only contains events of that lot', async () => {
    const other = ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 5, value: 5000 });
    const res = await ctx.api('clerk').get(`/lots/${other}/history`);
    expect(res.body.events.map((e) => e.event_type)).toEqual(['LOT_INTAKE']);
  });

  test('every event stores the hash of the previous one (chain), first starts at GENESIS', async () => {
    await reading(ctx, 1, 9 * DAY, 12);
    const rows = ctx.db.prepare('SELECT * FROM events ORDER BY id').all();
    expect(rows[0].prev_hash).toBe('GENESIS');
    for (let i = 1; i < rows.length; i++) expect(rows[i].prev_hash).toBe(rows[i - 1].hash);
  });

  test('history for a missing lot -> 404', async () => {
    const res = await ctx.api('clerk').get('/lots/999/history');
    expect([res.status, res.body.error]).toEqual([404, 'Lot not found']);
  });

  test('a trader sees the history of their own lot', async () => {
    expect((await ctx.api('trader').get('/lots/1/history')).status).toBe(200);
  });
});

describe('F5 - append-only and tamper detection', () => {
  test('F5-5 UPDATE on events is refused by the database', () => {
    expect(() => ctx.db.prepare("UPDATE events SET payload = '{}' WHERE id = 1").run()).toThrow(/append-only/);
  });
  test('F5-5 DELETE on events is refused by the database', () => {
    expect(() => ctx.db.prepare('DELETE FROM events WHERE id = 1').run()).toThrow(/append-only/);
  });
  test('refused changes leave the events untouched', () => {
    const before = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    try { ctx.db.prepare('DELETE FROM events').run(); } catch (e) { /* expected */ }
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c).toBe(before);
  });

  test('F5-3 owner verify on untouched history -> valid with the event count', async () => {
    await reading(ctx, 1, 9 * DAY, 12);
    const count = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    const res = await ctx.api('owner').get('/events/verify');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true, count });
  });

  test('verify works on an empty history too (nothing broken)', async () => {
    dropTriggers();
    ctx.db.exec('DELETE FROM events');
    const res = await ctx.api('owner').get('/events/verify');
    expect(res.body).toEqual({ valid: true, count: 0 });
  });

  test('verify detects an edited payload and names the broken event', async () => {
    await reading(ctx, 1, 9 * DAY, 12);
    dropTriggers(); // simulate someone with direct DB access removing the guard
    ctx.db.prepare("UPDATE events SET payload = '{\"crates\":1}' WHERE id = 2").run();
    const res = await ctx.api('owner').get('/events/verify');
    expect(res.body).toEqual({ valid: false, broken_at: 2 });
  });

  test('verify detects a deleted event (the next one no longer links)', async () => {
    await reading(ctx, 1, 9 * DAY, 12);
    dropTriggers();
    ctx.db.prepare('DELETE FROM events WHERE id = 2').run();
    const res = await ctx.api('owner').get('/events/verify');
    expect(res.body.valid).toBe(false);
    expect(res.body.broken_at).toBe(3);
  });

  test('verify detects an edited timestamp', async () => {
    dropTriggers();
    ctx.db.prepare("UPDATE events SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = 1").run();
    expect((await ctx.api('owner').get('/events/verify')).body).toEqual({ valid: false, broken_at: 1 });
  });

  test('verify detects an edited event type', async () => {
    dropTriggers();
    ctx.db.prepare("UPDATE events SET event_type = 'PAYMENT' WHERE id = 2").run();
    expect((await ctx.api('owner').get('/events/verify')).body).toEqual({ valid: false, broken_at: 2 });
  });

  test('there is no API to edit or delete an event', async () => {
    for (const method of ['put', 'patch', 'delete']) {
      const res = await ctx.api('owner').raw(method, '/events/1');
      expect(res.status).toBe(404);
    }
  });
});

describe('F5 - spoilage report', () => {
  test('F5-2 after the README example readings: exposure 48, CRITICAL, readings and alerts listed', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    await reading(ctx, 1, 8 * DAY, 12);
    await reading(ctx, 1, 7 * DAY, 12);
    const res = await ctx.api('clerk').get('/reports/spoilage/1');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      safe_range: { min: 4, max: 8 }, exposure_hours: 48, tolerance_hours: 48, alert_level: 'CRITICAL',
    });
    expect(res.body.out_of_range_readings.length).toBe(2); // the 12 C readings only
    expect(res.body.out_of_range_readings.every((e) => e.payload.out_of_range === true)).toBe(true);
    expect(res.body.alerts.map((a) => a.payload.level)).toEqual(['WARNING', 'CRITICAL']);
  });
  test('a lot with no bad readings has empty evidence lists', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    const res = await ctx.api('clerk').get('/reports/spoilage/1');
    expect(res.body).toMatchObject({ exposure_hours: 0, alert_level: 'NORMAL', out_of_range_readings: [], alerts: [] });
  });
  test('missing lot -> 404', async () => {
    expect((await ctx.api('clerk').get('/reports/spoilage/999')).status).toBe(404);
  });
});

describe('F5 - settlement report', () => {
  test('contains trader, lots, bills, payments, gate passes and the balance', async () => {
    await ctx.api('clerk').post('/payments', { trader_id: 1, lot_id: 1, amount: 10000 });
    await ctx.api('clerk').post('/gatepass/issue', { lot_id: 1, crates: 50 });
    const res = await ctx.api('owner').get('/reports/settlement/1');
    expect(res.status).toBe(200);
    expect(res.body.trader).toMatchObject({ id: 1, name: 'Ali Traders' });
    expect(res.body.lots.length).toBe(1);
    expect(res.body.bills.length).toBe(1);
    expect(res.body.payments.length).toBe(1);
    expect(res.body.gate_passes.length).toBe(1);
    expect(res.body.balance).toEqual({ billed: 60000, paid: 10000, unpaid: 50000, stock_value: 50000 });
  });
  test('blocked passes also appear in the settlement report', async () => {
    await ctx.api('clerk').post('/gatepass/issue', { lot_id: 1, crates: 50 }); // blocked
    const res = await ctx.api('owner').get('/reports/settlement/1');
    expect(res.body.gate_passes.map((g) => g.status)).toEqual(['BLOCKED']);
  });
  test('settlement of a trader with no activity is empty but valid', async () => {
    const res = await ctx.api('owner').get('/reports/settlement/2');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ lots: [], bills: [], payments: [], gate_passes: [] });
  });
  test('missing trader -> 404', async () => {
    const res = await ctx.api('owner').get('/reports/settlement/999');
    expect([res.status, res.body.error]).toEqual([404, 'Trader not found']);
  });
});
