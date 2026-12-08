const { createContext, HOUR, DAY, ago, ahead, reading } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

const lot1 = () => ctx.db.prepare('SELECT exposure_hours, alert_level FROM lots WHERE id = 1').get();
const eventsOf = (lotId, type) => ctx.db.prepare('SELECT * FROM events WHERE lot_id = ? AND event_type = ? ORDER BY id').all(lotId, type);

// Seed lot 1 = Potato (safe 4-8 C, 48 h tolerated) in Chamber 1, taken in 10 days ago.

describe('F2 - exposure calculation (README example)', () => {
  test('F2-1 in-range reading: 0 h, NORMAL, no alert', async () => {
    const res = await reading(ctx, 1, 9 * DAY, 6);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true, affected: [{ lot_id: 1, exposure_hours: 0, level: 'NORMAL' }] });
    expect(eventsOf(1, 'ALERT').length).toBe(0);
  });

  test('F2-2 / F2-3 day 2 at 12 C -> 24 h WARNING, day 3 at 12 C -> 48 h CRITICAL', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    const r2 = await reading(ctx, 1, 8 * DAY, 12);
    expect(r2.body.affected[0]).toEqual({ lot_id: 1, exposure_hours: 24, level: 'WARNING' });
    expect(eventsOf(1, 'ALERT').map((e) => JSON.parse(e.payload).level)).toEqual(['WARNING']);

    const r3 = await reading(ctx, 1, 7 * DAY, 12);
    expect(r3.body.affected[0]).toEqual({ lot_id: 1, exposure_hours: 48, level: 'CRITICAL' });
    expect(eventsOf(1, 'ALERT').map((e) => JSON.parse(e.payload).level)).toEqual(['WARNING', 'CRITICAL']);
    expect(lot1()).toEqual({ exposure_hours: 48, alert_level: 'CRITICAL' });
  });

  test('exposure endpoint reports hours, tolerance, percent and level', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    await reading(ctx, 1, 8 * DAY, 12);
    const res = await ctx.api('clerk').get('/lots/1/exposure');
    expect(res.body).toEqual({ exposure_hours: 24, tolerance_hours: 48, percent: 50, level: 'WARNING' });
  });

  test('every accepted reading writes a READING event with the hours added', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    await reading(ctx, 1, 8 * DAY, 12);
    const ev = eventsOf(1, 'READING').map((e) => JSON.parse(e.payload));
    expect(ev.length).toBe(2);
    expect(ev[0]).toMatchObject({ temperature: 6, out_of_range: false, hours_added: 0, exposure_hours: 0 });
    expect(ev[1]).toMatchObject({ temperature: 12, out_of_range: true, hours_added: 24, exposure_hours: 24 });
  });

  test('ALERT is only written when the level gets worse (second WARNING gives no extra alert)', async () => {
    await reading(ctx, 1, 9 * DAY, 12); // 24 h -> WARNING
    await reading(ctx, 1, 9 * DAY - 6 * HOUR, 12); // +6 h -> 30 h, still WARNING
    expect(eventsOf(1, 'ALERT').length).toBe(1);
    expect(lot1().exposure_hours).toBe(30);
  });

  test('level never goes back down after a normal reading', async () => {
    await reading(ctx, 1, 9 * DAY, 12); // WARNING
    await reading(ctx, 1, 8 * DAY, 6); // in range: adds nothing
    expect(lot1()).toEqual({ exposure_hours: 24, alert_level: 'WARNING' });
  });
});

describe('F2 - boundaries', () => {
  test.each([[4], [8], [5.5]])('F2-10 %s C is inside the range (limits count as inside)', async (t) => {
    const res = await reading(ctx, 1, 9 * DAY, t);
    expect(res.body.affected[0].exposure_hours).toBe(0);
  });

  test.each([[3.99], [8.01], [3], [9], [-5]])('%s C is outside the Potato range', async (t) => {
    const res = await reading(ctx, 1, 9 * DAY, t);
    expect(res.body.affected[0].exposure_hours).toBe(24);
  });

  test('just below 50% stays NORMAL (23.9 h of 48)', async () => {
    await reading(ctx, 1, 5 * DAY, 6);
    const res = await reading(ctx, 1, 5 * DAY - 23.9 * HOUR, 12);
    expect(res.body.affected[0].level).toBe('NORMAL');
    expect(res.body.affected[0].exposure_hours).toBeCloseTo(23.9, 5);
  });

  test('exactly 50% (24 h of 48) is WARNING', async () => {
    await reading(ctx, 1, 5 * DAY, 6);
    const res = await reading(ctx, 1, 4 * DAY, 12);
    expect(res.body.affected[0].level).toBe('WARNING');
  });

  test('just below 100% stays WARNING (47.9 h)', async () => {
    await reading(ctx, 1, 9 * DAY, 12); // 24 h
    const res = await reading(ctx, 1, 9 * DAY - 23.9 * HOUR, 12); // +23.9
    expect(res.body.affected[0].level).toBe('WARNING');
  });

  test('exactly 100% (48 h of 48) is CRITICAL', async () => {
    await reading(ctx, 1, 9 * DAY, 12);
    const res = await reading(ctx, 1, 8 * DAY, 12);
    expect(res.body.affected[0]).toMatchObject({ exposure_hours: 48, level: 'CRITICAL' });
  });

  test('a gap longer than 24 h is capped at 24 h', async () => {
    const res = await reading(ctx, 1, 2 * HOUR, 12); // 10 days since intake, still only +24
    expect(res.body.affected[0].exposure_hours).toBe(24);
  });

  test('a short gap adds only the real hours (6 h)', async () => {
    await reading(ctx, 1, 5 * DAY, 6);
    const res = await reading(ctx, 1, 5 * DAY - 6 * HOUR, 12);
    expect(res.body.affected[0]).toMatchObject({ exposure_hours: 6, level: 'NORMAL' });
  });

  test('exposure keeps growing past 100% (not capped at tolerance)', async () => {
    for (const d of [9, 8, 7, 6]) await reading(ctx, 1, d * DAY, 12);
    const res = await ctx.api('clerk').get('/lots/1/exposure');
    expect(res.body).toMatchObject({ exposure_hours: 96, percent: 200, level: 'CRITICAL' });
  });
});

describe('F2 - validation (README order of checks)', () => {
  const post = (b) => ctx.api('clerk').post('/readings', b);
  const ok = () => ({ chamber_id: 1, recorded_at: ago(9 * DAY), temperature: 6 });

  test('F2-6 unknown chamber', async () => {
    const res = await post({ ...ok(), chamber_id: 99 });
    expect([res.status, res.body.error]).toEqual([400, 'Unknown chamber']);
  });

  test('missing chamber', async () => {
    const res = await post({ ...ok(), chamber_id: undefined });
    expect(res.status).toBe(400);
  });

  test.each([['abc'], [''], [null], [undefined]])('F2-5 temperature %p -> not a number', async (temperature) => {
    const res = await post({ ...ok(), temperature });
    expect([res.status, res.body.error]).toEqual([400, 'Temperature is not a number']);
  });

  test.each([[200], [-31], [61], [60.01]])('F2-5 temperature %p -> outside possible range', async (temperature) => {
    const res = await post({ ...ok(), temperature });
    expect([res.status, res.body.error]).toEqual([400, 'Temperature outside possible range (-30 to 60)']);
  });

  test.each([[-30], [60]])('temperature %p is the allowed limit', async (temperature) => {
    expect((await post({ ...ok(), temperature })).status).toBe(201);
  });

  test('temperature sent as numeric text is accepted', async () => {
    expect((await post({ ...ok(), temperature: '6.5' })).status).toBe(201);
  });

  test.each([['not-a-date'], [''], [undefined], ['2026-13-45T00:00:00Z']])('invalid date %p', async (recorded_at) => {
    const res = await post({ ...ok(), recorded_at });
    expect([res.status, res.body.error]).toEqual([400, 'Invalid date or time']);
  });

  test('F2-7 date 2 days ahead is rejected', async () => {
    const res = await post({ ...ok(), recorded_at: ahead(2 * DAY) });
    expect([res.status, res.body.error]).toEqual([400, 'Date is in the future']);
  });

  test('date 2 hours ahead is rejected, 30 minutes ahead is tolerated', async () => {
    expect((await post({ ...ok(), recorded_at: ahead(2 * HOUR) })).status).toBe(400);
    expect((await post({ ...ok(), recorded_at: ahead(30 * 60000) })).status).toBe(201);
  });

  test('F2-4 duplicate reading for the same chamber and time', async () => {
    const body = ok();
    expect((await post(body)).status).toBe(201);
    const dup = await post(body);
    expect([dup.status, dup.body.error]).toEqual([400, 'Duplicate reading for this chamber and time']);
  });

  test('same time but different chamber is NOT a duplicate', async () => {
    const body = ok();
    expect((await post(body)).status).toBe(201);
    expect((await post({ ...body, chamber_id: 2 })).status).toBe(201);
  });

  test('F2-8 reading older than the latest saved one is rejected', async () => {
    await post({ ...ok(), recorded_at: ago(8 * DAY) });
    const res = await post({ ...ok(), recorded_at: ago(9 * DAY) });
    expect([res.status, res.body.error]).toEqual([400, 'Older than the latest saved reading of this chamber']);
  });

  test('older reading for another chamber is fine (order is per chamber)', async () => {
    await post({ ...ok(), chamber_id: 1, recorded_at: ago(8 * DAY) });
    expect((await post({ ...ok(), chamber_id: 2, recorded_at: ago(9 * DAY) })).status).toBe(201);
  });

  test('a rejected reading changes nothing (no reading row, no event, exposure unchanged)', async () => {
    const before = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    await post({ ...ok(), temperature: 200 });
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM readings').get().c).toBe(0);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c).toBe(before);
    expect(lot1().exposure_hours).toBe(0);
  });

  test('time is stored in UTC ISO format even if sent with an offset', async () => {
    await post({ chamber_id: 1, recorded_at: new Date(Date.now() - 9 * DAY).toISOString().replace('Z', '+00:00'), temperature: 6 });
    const row = ctx.db.prepare('SELECT recorded_at FROM readings').get();
    expect(row.recorded_at).toMatch(/Z$/);
  });
});

describe('F2 - which lots are affected', () => {
  test('F2 A3: chamber with no lots saves the reading and affects nothing', async () => {
    const res = await reading(ctx, 2, 9 * DAY, 2);
    expect(res.status).toBe(201);
    expect(res.body.affected).toEqual([]);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM readings WHERE chamber_id = 2').get().c).toBe(1);
  });

  test('a reading in one chamber does not touch lots in another chamber', async () => {
    const other = ctx.insertLot({ crop_id: 1, chamber_id: 3, crates: 10, value: 10000 });
    await reading(ctx, 1, 9 * DAY, 12);
    expect(ctx.db.prepare('SELECT exposure_hours FROM lots WHERE id = ?').get(other).exposure_hours).toBe(0);
  });

  test('one reading is judged separately per crop in a shared chamber (6 C: fine for Potato, too warm for Apple)', async () => {
    const apple = ctx.insertLot({ crop_id: 2, chamber_id: 3, crates: 10, value: 10000 }); // Apple 0-4 C, 36 h
    const potato = ctx.insertLot({ crop_id: 1, chamber_id: 3, crates: 10, value: 10000 }); // Potato 4-8 C, 48 h
    const res = await reading(ctx, 3, 9 * DAY, 6);
    const by = Object.fromEntries(res.body.affected.map((a) => [a.lot_id, a]));
    expect(by[potato]).toMatchObject({ exposure_hours: 0, level: 'NORMAL' });
    expect(by[apple]).toMatchObject({ exposure_hours: 24, level: 'WARNING' }); // 24/36 = 67%
    const exp = await ctx.api('clerk').get(`/lots/${apple}/exposure`);
    expect(exp.body).toMatchObject({ tolerance_hours: 36, percent: 67 });
  });

  test('Kinnow has the shortest tolerance (24 h): one bad day is already CRITICAL', async () => {
    const kinnow = ctx.insertLot({ crop_id: 3, chamber_id: 1, crates: 10, value: 10000 });
    const res = await reading(ctx, 1, 9 * DAY, 12);
    expect(res.body.affected.find((a) => a.lot_id === kinnow)).toMatchObject({ exposure_hours: 24, level: 'CRITICAL' });
  });

  test('a lot with no crates left is not affected any more', async () => {
    const empty = ctx.insertLot({ crates: 10, value: 10000, remaining: 0 });
    const res = await reading(ctx, 1, 9 * DAY, 12);
    expect(res.body.affected.map((a) => a.lot_id)).toEqual([1]);
    expect(ctx.db.prepare('SELECT exposure_hours FROM lots WHERE id = ?').get(empty).exposure_hours).toBe(0);
  });

  test('a lot taken in AFTER the reading time is not affected by that reading', async () => {
    const recent = ctx.insertLot({ crates: 10, value: 10000, intakeAgoMs: 1 * DAY });
    const res = await reading(ctx, 1, 5 * DAY, 12);
    expect(res.body.affected.map((a) => a.lot_id)).toEqual([1]);
    expect(ctx.db.prepare('SELECT exposure_hours FROM lots WHERE id = ?').get(recent).exposure_hours).toBe(0);
  });

  test('a lot only counts time since its own intake (gap starts at intake, not at the previous reading)', async () => {
    await reading(ctx, 1, 8 * DAY, 6); // previous reading of the chamber
    const young = ctx.insertLot({ crates: 10, value: 10000, intakeAgoMs: 8 * DAY - 6 * HOUR }); // taken in 6 h after it
    const res = await reading(ctx, 1, 8 * DAY - 12 * HOUR, 12); // next reading 12 h after the previous one
    const by = Object.fromEntries(res.body.affected.map((a) => [a.lot_id, a.exposure_hours]));
    expect(by[young]).toBe(6); // intake -> reading = 6 h
    expect(by[1]).toBe(12); // previous reading -> reading = 12 h
  });
});

describe('F2 - manual readings list', () => {
  test('GET /readings returns newest first with source MANUAL', async () => {
    await reading(ctx, 1, 9 * DAY, 6);
    await reading(ctx, 1, 8 * DAY, 7);
    const { body } = await ctx.api('clerk').get('/readings?chamber_id=1');
    expect(body.map((r) => r.temperature)).toEqual([7, 6]);
    expect(body.every((r) => r.source === 'MANUAL')).toBe(true);
  });
});

describe('F2 - CSV upload', () => {
  const upload = (csv, role = 'clerk') =>
    ctx.api(role).raw('post', '/readings/csv').attach('file', Buffer.from(csv), 'readings.csv');
  const HEADER = 'chamber_id,recorded_at,temperature';

  test('F2-9 mixed file: valid rows saved, bad rows listed with row number and reason', async () => {
    const csv = [
      HEADER,
      `1,${ago(9 * DAY)},6.0`, // row 2 ok
      `1,${ago(8 * DAY)},12.5`, // row 3 ok -> 24 h WARNING
      `1,${ago(8 * DAY)},12.5`, // row 4 duplicate
      `1,${ago(7 * DAY)},abc`, // row 5 not a number
      `99,${ago(7 * DAY)},5`, // row 6 unknown chamber
      `1,garbage,5`, // row 7 bad date
      `1,${ahead(3 * DAY)},5`, // row 8 future
      `1,${ago(20 * DAY)},5`, // row 9 older than latest
    ].join('\n');
    const res = await upload(csv);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 8, accepted_count: 2, rejected_count: 6 });
    expect(res.body.accepted.map((a) => a.row)).toEqual([2, 3]);
    expect(res.body.accepted[1].affected[0]).toEqual({ lot_id: 1, exposure_hours: 24, level: 'WARNING' });
    expect(res.body.rejected).toEqual([
      { row: 4, reason: 'Duplicate reading for this chamber and time' },
      { row: 5, reason: 'Temperature is not a number' },
      { row: 6, reason: 'Unknown chamber' },
      { row: 7, reason: 'Invalid date or time' },
      { row: 8, reason: 'Date is in the future' },
      { row: 9, reason: 'Older than the latest saved reading of this chamber' },
    ]);
    expect(ctx.db.prepare("SELECT COUNT(*) c FROM readings WHERE source = 'CSV'").get().c).toBe(2);
    expect(lot1()).toEqual({ exposure_hours: 24, alert_level: 'WARNING' });
  });

  test('100 hourly out-of-range rows add up correctly (24 h cap on the first, then 1 h each = 123 h)', async () => {
    const rows = [HEADER];
    for (let h = 100; h >= 1; h--) rows.push(`1,${ago(h * HOUR)},12`);
    const res = await upload(rows.join('\n'));
    expect(res.body).toMatchObject({ total: 100, accepted_count: 100, rejected_count: 0 });
    expect(lot1()).toEqual({ exposure_hours: 123, alert_level: 'CRITICAL' });
    expect(eventsOf(1, 'READING').length).toBe(100);
    expect(eventsOf(1, 'ALERT').length).toBe(2); // WARNING once, CRITICAL once
  });

  test('CSV with Windows line endings and spaces around values is accepted', async () => {
    const csv = `${HEADER}\r\n 1 , ${ago(9 * DAY)} , 6.0 \r\n`;
    const res = await upload(csv);
    expect(res.body.accepted_count).toBe(1);
  });

  test('header only -> nothing to process', async () => {
    const res = await upload(HEADER + '\n');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, accepted_count: 0, rejected_count: 0 });
  });

  test('empty file does not crash the server', async () => {
    const res = await upload('');
    expect(res.status).toBeLessThan(500);
  });

  test('wrong column names do not crash and save nothing', async () => {
    const res = await upload(`id,time,temp\n1,${ago(9 * DAY)},6`);
    expect(res.status).toBeLessThan(500);
    if (res.status === 200) expect(res.body.accepted_count).toBe(0);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM readings').get().c).toBe(0);
  });

  test('a row with an extra column makes the whole file invalid (400) and saves nothing', async () => {
    const csv = `${HEADER}\n1,${ago(9 * DAY)},6\n1,${ago(8 * DAY)},6,EXTRA`;
    const res = await upload(csv);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The file is not a valid CSV');
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM readings').get().c).toBe(0);
  });

  test('unbalanced quote -> 400 not a valid CSV', async () => {
    const res = await upload(`${HEADER}\n"1,${ago(9 * DAY)},6`);
    expect(res.status).toBe(400);
  });

  test('no file attached -> 400 with message', async () => {
    const res = await ctx.api('clerk').post('/readings/csv', {});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Please upload a CSV file in the field named file');
  });

  test('file sent in the wrong field name -> 500 or 400, never accepted', async () => {
    const res = await ctx.api('clerk').raw('post', '/readings/csv').attach('wrongfield', Buffer.from(HEADER), 'r.csv');
    expect(res.status).not.toBe(200);
    expect(res.status).not.toBe(201);
  });

  test('binary garbage file does not crash with 500', async () => {
    const res = await ctx.api('clerk').raw('post', '/readings/csv').attach('file', Buffer.from([0, 1, 2, 255, 254, 10, 13, 0]), 'x.csv');
    expect(res.status).toBeLessThan(500);
  });

  test('trader cannot upload, anonymous cannot upload', async () => {
    expect((await upload(HEADER, 'trader')).status).toBe(403);
    const anon = await ctx.api(null).raw('post', '/readings/csv').attach('file', Buffer.from(HEADER), 'r.csv');
    expect(anon.status).toBe(401);
  });
});
