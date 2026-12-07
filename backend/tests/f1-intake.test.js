const { createContext } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

const lot = (o = {}) => ({ trader_id: 1, crop_id: 1, chamber_id: 3, crates: 20, declared_value: 20000, ...o });
const freeOf = async (id) => (await ctx.api('clerk').get('/chambers')).body.find((c) => c.id === id).free_crates;

describe('F1 - Crate intake and chamber allocation', () => {
  test('F1-3 valid intake into a compatible chamber -> 201 with id', async () => {
    const res = await ctx.api('clerk').post('/lots', lot({ season_end_date: '2027-03-31' }));
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(2);
    const row = ctx.db.prepare('SELECT * FROM lots WHERE id = 2').get();
    expect(row).toMatchObject({ trader_id: 1, crop_id: 1, chamber_id: 3, crates_in: 20, crates_remaining: 20, declared_value: 20000, season_end_date: '2027-03-31', exposure_hours: 0, alert_level: 'NORMAL' });
  });

  test('owner can also record an intake', async () => {
    expect((await ctx.api('owner').post('/lots', lot())).status).toBe(201);
  });

  test('intake writes a LOT_INTAKE event', async () => {
    const { body } = await ctx.api('clerk').post('/lots', lot());
    const ev = ctx.db.prepare("SELECT * FROM events WHERE lot_id = ? AND event_type = 'LOT_INTAKE'").all(body.id);
    expect(ev.length).toBe(1);
    expect(JSON.parse(ev[0].payload)).toMatchObject({ crates: 20, declared_value: 20000, chamber_id: 3 });
  });

  test('F1-1 chamber that does not accept the crop is rejected (Apple in Chamber A)', async () => {
    const res = await ctx.api('clerk').post('/lots', lot({ crop_id: 2, chamber_id: 1 }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('This chamber does not accept this crop');
  });

  test.each([
    [1, 2, 'Potato in Apple-only Chamber B'],
    [2, 1, 'Apple in Chamber A'],
    [2, 3, 'Kinnow in Apple-only Chamber B'],
  ])('compatibility matrix rejects chamber %i / crop %i (%s)', async (chamber, crop) => {
    // chamber 2 only accepts Apple (crop 2); chamber 1 accepts Potato+Kinnow
    const accepts = { 1: [1, 3], 2: [2], 3: [1, 2, 3] };
    const res = await ctx.api('clerk').post('/lots', lot({ chamber_id: chamber, crop_id: crop, crates: 1, declared_value: 1 }));
    expect(res.status).toBe(accepts[chamber].includes(crop) ? 201 : 400);
  });

  test('non-existent chamber is rejected with 400', async () => {
    const res = await ctx.api('clerk').post('/lots', lot({ chamber_id: 99 }));
    expect(res.status).toBe(400);
  });

  test('F1-2 over capacity is rejected and tells the free space', async () => {
    const res = await ctx.api('clerk').post('/lots', lot({ chamber_id: 1, crates: 450 }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Not enough space. Free crates: 400');
  });

  test('boundary: exactly the free space is accepted, one more is rejected', async () => {
    const over = await ctx.api('clerk').post('/lots', lot({ chamber_id: 1, crates: 401 }));
    expect(over.status).toBe(400);
    const exact = await ctx.api('clerk').post('/lots', lot({ chamber_id: 1, crates: 400 }));
    expect(exact.status).toBe(201);
    expect(await freeOf(1)).toBe(0);
    const full = await ctx.api('clerk').post('/lots', lot({ chamber_id: 1, crates: 1 }));
    expect(full.status).toBe(400);
    expect(full.body.error).toBe('Not enough space. Free crates: 0');
  });

  test('free capacity drops after intake and is shared by several lots', async () => {
    expect(await freeOf(3)).toBe(400);
    await ctx.api('clerk').post('/lots', lot({ crates: 150 }));
    await ctx.api('clerk').post('/lots', lot({ crates: 100, crop_id: 2 }));
    expect(await freeOf(3)).toBe(150);
  });

  test('crates withdrawn through a Gate Pass free the space again', async () => {
    const { body } = await ctx.api('clerk').post('/lots', lot({ crates: 100 }));
    expect(await freeOf(3)).toBe(300);
    const pass = await ctx.api('clerk').post('/gatepass/issue', { lot_id: body.id, crates: 40 });
    expect(pass.status).toBe(201);
    expect(await freeOf(3)).toBe(340);
  });

  test.each([
    ['zero', 0], ['negative', -5], ['decimal', 2.5], ['text', 'abc'], ['numeric text', '10'], ['null', null], ['missing', undefined],
  ])('F1-4 invalid crates (%s) -> 400', async (_, crates) => {
    const res = await ctx.api('clerk').post('/lots', lot({ crates }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Crates must be a whole number above 0');
  });

  test.each([['zero', 0], ['negative', -1], ['text', 'abc'], ['missing', undefined]])(
    'invalid declared value (%s) -> 400', async (_, declared_value) => {
      const res = await ctx.api('clerk').post('/lots', lot({ declared_value }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Declared value must be above 0');
    });

  test.each([['trader_id'], ['crop_id'], ['chamber_id']])('missing %s -> 400', async (field) => {
    const res = await ctx.api('clerk').post('/lots', lot({ [field]: undefined }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Trader, crop and chamber are required');
  });

  test('a rejected intake creates no lot and no event', async () => {
    const lots = ctx.db.prepare('SELECT COUNT(*) c FROM lots').get().c;
    const events = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    await ctx.api('clerk').post('/lots', lot({ crates: 10000 }));
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM lots').get().c).toBe(lots);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c).toBe(events);
  });
});

describe('F1 - compatible chamber suggestions', () => {
  const compat = async (crop, crates) => (await ctx.api('clerk').get(`/chambers/compatible?crop_id=${crop}&crates=${crates}`)).body;

  test('Potato x 80 -> Chamber A and C', async () => {
    expect((await compat(1, 80)).map((c) => c.id)).toEqual([1, 3]);
  });
  test('Apple x 300 -> Chamber B (exactly full) and C', async () => {
    expect((await compat(2, 300)).map((c) => c.id)).toEqual([2, 3]);
  });
  test('Apple x 301 -> only Chamber C', async () => {
    expect((await compat(2, 301)).map((c) => c.id)).toEqual([3]);
  });
  test('Apple x 401 -> nothing fits, empty list', async () => {
    expect(await compat(2, 401)).toEqual([]);
  });
  test('a chamber that filled up disappears from the suggestions', async () => {
    await ctx.api('clerk').post('/lots', lot({ chamber_id: 1, crates: 400 }));
    expect((await compat(1, 1)).map((c) => c.id)).toEqual([3]);
  });
  test('results include free_crates', async () => {
    const list = await compat(3, 10);
    expect(list.find((c) => c.id === 1).free_crates).toBe(400);
  });
  test('GET /chambers lists capacity, free space and accepted crop ids', async () => {
    const { body } = await ctx.api('clerk').get('/chambers');
    expect(body.map((c) => [c.name, c.capacity_crates, c.free_crates, c.crop_ids.slice().sort()])).toEqual([
      ['Chamber A', 500, 400, [1, 3]],
      ['Chamber B', 300, 300, [2]],
      ['Chamber C', 400, 400, [1, 2, 3]],
    ]);
  });
  test('GET /crops returns the three crops with ranges', async () => {
    const { body } = await ctx.api('clerk').get('/crops');
    expect(body.map((c) => [c.name, c.min_temp, c.max_temp, c.tolerance_hours])).toEqual([
      ['Potato', 4, 8, 48], ['Apple', 0, 4, 36], ['Kinnow', 4, 8, 24],
    ]);
  });
});

describe('F1 - traders', () => {
  test('add a trader with phone', async () => {
    const res = await ctx.api('clerk').post('/traders', { name: 'New Trader', phone: '0300-3333333' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 3, name: 'New Trader', phone: '0300-3333333' });
  });
  test('phone is optional', async () => {
    const res = await ctx.api('clerk').post('/traders', { name: 'No Phone' });
    expect(res.status).toBe(201);
    expect(res.body.phone).toBeNull();
  });
  test('missing name -> 400', async () => {
    const res = await ctx.api('clerk').post('/traders', { phone: '1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Trader name is required');
  });
  test('GET /traders lists the seeded traders', async () => {
    const { body } = await ctx.api('owner').get('/traders');
    expect(body.map((t) => t.name)).toEqual(['Ali Traders', 'Bashir and Sons']);
  });
});

describe('F1 - lot listing', () => {
  test('GET /lots returns crop and trader names', async () => {
    const { body } = await ctx.api('clerk').get('/lots');
    expect(body[0]).toMatchObject({ id: 1, crop_name: 'Potato', trader_name: 'Ali Traders', crates_remaining: 100 });
  });
  test('GET /lots/:id for a missing lot -> 404', async () => {
    const res = await ctx.api('clerk').get('/lots/999');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Lot not found');
  });
});
