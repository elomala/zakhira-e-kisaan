const { createContext } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

// Seed: lot 1 = Ali Traders, 100 crates Potato, value 100,000. Bill 60,000, nothing paid.
const check = (role, body) => ctx.api(role).post('/gatepass/check', body);
const issue = (role, body) => ctx.api(role).post('/gatepass/issue', body);
const pay = (amount, extra = {}) => ctx.api('clerk').post('/payments', { trader_id: 1, lot_id: 1, amount, method: 'cash', ...extra });
const bill = (amount, extra = {}) => ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount, breakdown: { note: 'test' }, ...extra });
const crates = () => ctx.db.prepare('SELECT crates_remaining c FROM lots WHERE id = 1').get().c;
const evTypes = (lot = 1) => ctx.db.prepare('SELECT event_type FROM events WHERE lot_id = ? ORDER BY id').all(lot).map((e) => e.event_type);

describe('F3 - balance (U) and stock value (V)', () => {
  test('F3-1 seed balance: billed 60000, paid 0, unpaid 60000, stock 100000', async () => {
    const res = await ctx.api('clerk').get('/traders/1/balance');
    expect(res.body).toEqual({ billed: 60000, paid: 0, unpaid: 60000, stock_value: 100000 });
  });
  test('a trader with nothing has an all-zero balance', async () => {
    expect((await ctx.api('clerk').get('/traders/2/balance')).body).toEqual({ billed: 0, paid: 0, unpaid: 0, stock_value: 0 });
  });
  test('stock value shrinks in proportion to crates withdrawn', async () => {
    await pay(60000); // so the pass is allowed
    await issue('clerk', { lot_id: 1, crates: 25 });
    expect((await ctx.api('clerk').get('/traders/1/balance')).body.stock_value).toBe(75000);
  });
  test('stock value adds up across all lots of the trader', async () => {
    ctx.insertLot({ trader_id: 1, crop_id: 2, chamber_id: 2, crates: 40, value: 20000 });
    expect((await ctx.api('clerk').get('/traders/1/balance')).body.stock_value).toBe(120000);
  });
  test('another trader\'s lots and bills do not change this trader\'s balance', async () => {
    ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 10, value: 99999 });
    await ctx.api('clerk').post('/bills', { trader_id: 2, amount: 5000 });
    expect((await ctx.api('clerk').get('/traders/1/balance')).body).toEqual({ billed: 60000, paid: 0, unpaid: 60000, stock_value: 100000 });
  });
});

describe('F3 - Gate Pass check and issue', () => {
  test('F3-2 U > V is BLOCKED (403) with min payment 10000', async () => {
    const res = await issue('clerk', { lot_id: 1, crates: 50 });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ allowed: false, unpaid_bill: 60000, remaining_value: 50000, min_payment: 10000 });
    expect(crates()).toBe(100); // stock unchanged
  });

  test('blocked attempt is kept: GATE_PASS_BLOCKED event and a BLOCKED gate_passes row', async () => {
    await issue('clerk', { lot_id: 1, crates: 50 });
    expect(evTypes()).toContain('GATE_PASS_BLOCKED');
    expect(evTypes()).not.toContain('WITHDRAWAL');
    const row = ctx.db.prepare('SELECT * FROM gate_passes').get();
    expect(row).toMatchObject({ status: 'BLOCKED', crates: 50, min_payment: 10000 });
  });

  test('check endpoint shows the same decision and changes nothing', async () => {
    const eventsBefore = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    const res = await check('clerk', { lot_id: 1, crates: 50 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ allowed: false, unpaid_bill: 60000, remaining_value: 50000, min_payment: 10000 });
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c).toBe(eventsBefore);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM gate_passes').get().c).toBe(0);
    expect(crates()).toBe(100);
  });

  test('F3-3 after paying the minimum (10000) the same pass is allowed and stock drops to 50', async () => {
    const p = await pay(10000);
    expect(p.status).toBe(201);
    expect(p.body.balance).toEqual({ billed: 60000, paid: 10000, unpaid: 50000, stock_value: 100000 });
    const res = await issue('clerk', { lot_id: 1, crates: 50 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ allowed: true, overridden: false });
    expect(crates()).toBe(50);
  });

  test('boundary U = V (50000 = 50000) is allowed (equal is allowed)', async () => {
    await pay(10000);
    const res = await check('clerk', { lot_id: 1, crates: 50 });
    expect(res.body).toEqual({ allowed: true, unpaid_bill: 50000, remaining_value: 50000, min_payment: 0 });
  });

  test('boundary U = V + 1 (one rupee more) is blocked, minimum payment 1', async () => {
    await pay(9999);
    const res = await check('clerk', { lot_id: 1, crates: 50 });
    expect(res.body).toEqual({ allowed: false, unpaid_bill: 50001, remaining_value: 50000, min_payment: 1 });
  });

  test('minimum payment is rounded UP (U - V = 0.01 -> 1)', async () => {
    await pay(9999.99);
    const res = await check('clerk', { lot_id: 1, crates: 50 });
    expect(res.body.allowed).toBe(false);
    expect(res.body.min_payment).toBe(1);
  });

  test('minimum payment paid exactly clears the block (works for several sizes)', async () => {
    for (const n of [10, 30, 70, 100]) {
      const c = createContext();
      const before = await c.api('clerk').post('/gatepass/check', { lot_id: 1, crates: n });
      if (!before.body.allowed) {
        await c.api('clerk').post('/payments', { trader_id: 1, amount: before.body.min_payment });
        const after = await c.api('clerk').post('/gatepass/check', { lot_id: 1, crates: n });
        expect([n, after.body.allowed]).toEqual([n, true]);
      }
      c.close();
    }
  });

  test('small withdrawal that keeps V above U is allowed straight away (40 crates: V = 60000 = U)', async () => {
    const res = await issue('clerk', { lot_id: 1, crates: 40 });
    expect(res.status).toBe(201);
    expect(crates()).toBe(60);
  });

  test('41 crates is the first blocked amount for the seed data (V = 59000 < 60000)', async () => {
    const ok = await check('clerk', { lot_id: 1, crates: 40 });
    const bad = await check('clerk', { lot_id: 1, crates: 41 });
    expect([ok.body.allowed, bad.body.allowed]).toEqual([true, false]);
    expect(bad.body.min_payment).toBe(1000);
  });

  test('allowed pass writes WITHDRAWAL then GATE_PASS_ALLOWED and an ALLOWED gate_passes row', async () => {
    await issue('clerk', { lot_id: 1, crates: 10 });
    expect(evTypes().slice(-2)).toEqual(['WITHDRAWAL', 'GATE_PASS_ALLOWED']);
    expect(ctx.db.prepare('SELECT status, override_reason FROM gate_passes').get()).toEqual({ status: 'ALLOWED', override_reason: null });
  });

  test('U is per TRADER: a second lot raises V and lets the first lot be emptied', async () => {
    ctx.insertLot({ trader_id: 1, crop_id: 1, chamber_id: 3, crates: 50, value: 50000 }); // lot 2
    // all 100 crates of lot 1 leave: V = 0 + 50000 = 50000 < U 60000 -> blocked, min 10000
    const blocked = await check('clerk', { lot_id: 1, crates: 100 });
    expect(blocked.body).toEqual({ allowed: false, unpaid_bill: 60000, remaining_value: 50000, min_payment: 10000 });
    // only 60 crates leave: V = 40000 + 50000 = 90000 >= 60000 -> allowed
    const ok = await check('clerk', { lot_id: 1, crates: 60 });
    expect(ok.body.allowed).toBe(true);
  });

  test('another trader\'s stock never counts towards V', async () => {
    ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 100, value: 1000000 });
    const res = await check('clerk', { lot_id: 1, crates: 50 });
    expect(res.body.remaining_value).toBe(50000);
    expect(res.body.allowed).toBe(false);
  });

  test('taking out ALL crates while a bill is unpaid is blocked (V = 0), min payment = whole unpaid bill', async () => {
    const res = await check('clerk', { lot_id: 1, crates: 100 });
    expect(res.body).toEqual({ allowed: false, unpaid_bill: 60000, remaining_value: 0, min_payment: 60000 });
  });

  test('fully paid trader can take out everything (U = V = 0)', async () => {
    await pay(60000);
    const res = await issue('clerk', { lot_id: 1, crates: 100 });
    expect(res.status).toBe(201);
    expect(crates()).toBe(0);
  });

  test('a new bill after the first one can block a pass that was allowed before', async () => {
    expect((await check('clerk', { lot_id: 1, crates: 40 })).body.allowed).toBe(true);
    await bill(5000);
    expect((await check('clerk', { lot_id: 1, crates: 40 })).body.allowed).toBe(false);
  });

  test('fractional stock value is rounded to 2 decimals (3 crates left of 7 worth 100)', async () => {
    const lot = ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 7, value: 100 });
    await ctx.api('clerk').post('/bills', { trader_id: 2, lot_id: lot, amount: 100 });
    const res = await check('clerk', { lot_id: lot, crates: 4 });
    expect(res.body.remaining_value).toBe(42.86);
  });
});

describe('F3 - input validation', () => {
  test('F3-4 more crates than remain -> 400 "Only N crates remain"', async () => {
    const res = await issue('clerk', { lot_id: 1, crates: 500 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Only 100 crates remain in this lot');
  });
  test('exactly the remaining crates is not over-withdrawal; one more is', async () => {
    await pay(60000);
    expect((await check('clerk', { lot_id: 1, crates: 101 })).status).toBe(400);
    expect((await check('clerk', { lot_id: 1, crates: 100 })).status).toBe(200);
  });
  test('cannot withdraw more than what is left after an earlier withdrawal', async () => {
    await pay(60000);
    await issue('clerk', { lot_id: 1, crates: 70 });
    const res = await issue('clerk', { lot_id: 1, crates: 40 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Only 30 crates remain in this lot');
  });
  test.each([[0], [-5], [2.5], ['10'], [null], [undefined]])('crates %p -> 400', async (c) => {
    const res = await issue('clerk', { lot_id: 1, crates: c });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Crates must be a whole number above 0');
  });
  test('lot that does not exist -> 400 Lot not found', async () => {
    const res = await issue('clerk', { lot_id: 999, crates: 1 });
    expect([res.status, res.body.error]).toEqual([400, 'Lot not found']);
  });
  test('trader cannot check or issue', async () => {
    expect((await check('trader', { lot_id: 1, crates: 1 })).status).toBe(403);
    expect((await issue('trader', { lot_id: 1, crates: 1 })).status).toBe(403);
  });
});

describe('F3 - owner override', () => {
  test('F3-5 clerk cannot override a block', async () => {
    const res = await issue('clerk', { lot_id: 1, crates: 50, override_reason: 'Owner approved, long-time client' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Only the owner can override a block');
    expect(crates()).toBe(100);
  });
  test('F3-6 owner with a too-short reason ("ok") -> 400', async () => {
    const res = await issue('owner', { lot_id: 1, crates: 50, override_reason: 'ok' });
    expect([res.status, res.body.error]).toEqual([400, 'Please give a proper reason for the override']);
    expect(crates()).toBe(100);
  });
  test('reason of only spaces is rejected, reason of 4 chars rejected, 5 chars accepted', async () => {
    expect((await issue('owner', { lot_id: 1, crates: 50, override_reason: '        ' })).status).toBe(400);
    expect((await issue('owner', { lot_id: 1, crates: 50, override_reason: 'abcd' })).status).toBe(400);
    expect((await issue('owner', { lot_id: 1, crates: 50, override_reason: 'abcde' })).status).toBe(201);
  });
  test('F3-7 owner with a proper reason -> 201 overridden, stock reduced, OWNER_OVERRIDE in history', async () => {
    const res = await issue('owner', { lot_id: 1, crates: 50, override_reason: 'Owner approved, long-time client' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ allowed: true, overridden: true });
    expect(crates()).toBe(50);
    expect(evTypes().slice(-3)).toEqual(['WITHDRAWAL', 'OWNER_OVERRIDE', 'GATE_PASS_ALLOWED']);
    const ov = JSON.parse(ctx.db.prepare("SELECT payload FROM events WHERE event_type = 'OWNER_OVERRIDE'").get().payload);
    expect(ov).toEqual({ reason: 'Owner approved, long-time client', unpaid_bill: 60000, remaining_value: 50000 });
    expect(ctx.db.prepare('SELECT status, override_reason FROM gate_passes').get()).toEqual({ status: 'ALLOWED', override_reason: 'Owner approved, long-time client' });
  });
  test('override does not clear the debt: unpaid bill stays 60000', async () => {
    await issue('owner', { lot_id: 1, crates: 50, override_reason: 'Owner approved' });
    expect((await ctx.api('owner').get('/traders/1/balance')).body.unpaid).toBe(60000);
  });
  test('a reason sent when the pass is NOT blocked is ignored (no override recorded)', async () => {
    const res = await issue('owner', { lot_id: 1, crates: 10, override_reason: 'not needed here' });
    expect(res.body).toMatchObject({ allowed: true, overridden: false });
    expect(evTypes()).not.toContain('OWNER_OVERRIDE');
  });
  test('owner without a reason is blocked just like a clerk', async () => {
    const res = await issue('owner', { lot_id: 1, crates: 50 });
    expect(res.status).toBe(403);
    expect(res.body.allowed).toBe(false);
  });
});

describe('F3 - payments', () => {
  test('F3-8 payment of 0 -> 400', async () => {
    const res = await pay(0);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('trader_id and an amount above 0 are required');
  });
  test.each([[-100], ['abc'], [null], [undefined]])('payment amount %p -> 400', async (a) => {
    expect((await pay(a)).status).toBe(400);
  });
  test('payment without trader_id -> 400', async () => {
    expect((await pay(100, { trader_id: undefined })).status).toBe(400);
  });
  test('payment is stored, returns the new balance and writes a PAYMENT event', async () => {
    const res = await pay(10000, { method: 'bank' });
    expect(res.status).toBe(201);
    expect(res.body.balance.unpaid).toBe(50000);
    const row = ctx.db.prepare('SELECT * FROM payments WHERE id = ?').get(res.body.id);
    expect(row).toMatchObject({ trader_id: 1, lot_id: 1, amount: 10000, method: 'bank', recorded_by: 1 });
    expect(evTypes()).toContain('PAYMENT');
  });
  test('method and lot_id are optional', async () => {
    const res = await ctx.api('clerk').post('/payments', { trader_id: 1, amount: 500 });
    expect(res.status).toBe(201);
  });
  test('several partial payments add up', async () => {
    await pay(1000); await pay(2000); const last = await pay(3000);
    expect(last.body.balance).toMatchObject({ paid: 6000, unpaid: 54000 });
  });
  test('trader cannot record a payment', async () => {
    expect((await ctx.api('trader').post('/payments', { trader_id: 1, amount: 100 })).status).toBe(403);
  });
});
