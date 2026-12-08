// F4 billing rules (frontend/src/config/rates.js). Run with:  cd frontend && npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBill, validateBillInput, RATES } from '../src/config/rates.js';

const base = { crates: 10, intakeAt: '2026-08-01T00:00:00.000Z', seasonEnd: '2026-12-31', pickupDate: '2026-10-30', maxCrates: 100 };
const bill = (o) => calculateBill({ ...base, ...o });

test('Potato flat rate: 10 crates x Rs 600 = 6000', () => {
  const r = bill({ cropName: 'Potato' });
  assert.equal(r.total, 6000);
  assert.equal(r.lines.length, 1);
});
test('Kinnow flat rate: 20 crates x Rs 450 = 9000', () => {
  assert.equal(bill({ cropName: 'Kinnow', crates: 20 }).total, 9000);
});
test('flat rate does not depend on storage days', () => {
  assert.equal(bill({ cropName: 'Potato', pickupDate: '2026-08-02' }).total, 6000);
});
test('Apple slab: exactly 30 days = 1 month = 45/crate', () => {
  assert.equal(bill({ cropName: 'Apple', pickupDate: '2026-08-31' }).total, 450);
});
test('Apple slab: 31 days rounds up to 2 months = 90/crate', () => {
  assert.equal(bill({ cropName: 'Apple', pickupDate: '2026-09-01' }).total, 900);
});
test('Apple slab: 90 days = 3 months, all in slab 1 = 135/crate', () => {
  const r = bill({ cropName: 'Apple' }); // pickup 2026-10-30
  assert.equal(r.total, 1350);
  assert.equal(r.lines.length, 1);
});
test('Apple slab: 91 days = 4 months = 3x45 + 1x60 = 195/crate, two lines', () => {
  const r = bill({ cropName: 'Apple', pickupDate: '2026-10-31' });
  assert.equal(r.total, 1950);
  assert.equal(r.lines.length, 2);
});
test('Apple on the same day as intake is billed 1 month minimum', () => {
  assert.equal(bill({ cropName: 'Apple', pickupDate: '2026-08-01' }).total, 450);
});
test('late pickup (Potato): 3 days late x 10 crates x Rs 5 = 150 added', () => {
  const r = bill({ cropName: 'Potato', seasonEnd: '2026-10-27', pickupDate: '2026-10-30' });
  assert.equal(r.total, 6150);
  assert.equal(r.lines.at(-1).late, true);
});
test('late pickup (Kinnow) uses Rs 4/day, Apple uses Rs 6/day', () => {
  assert.equal(bill({ cropName: 'Kinnow', seasonEnd: '2026-10-29', pickupDate: '2026-10-30' }).total, 4500 + 40);
  const a = bill({ cropName: 'Apple', seasonEnd: '2026-10-29', pickupDate: '2026-10-30' });
  assert.equal(a.lines.at(-1).amount, 60);
});
test('pickup exactly ON the season end date has no penalty', () => {
  const r = bill({ cropName: 'Potato', seasonEnd: '2026-10-30' });
  assert.equal(r.total, 6000);
  assert.equal(r.lines.length, 1);
});
test('Apple storage months stop at season end when pickup is late', () => {
  // season ends day 90 (3 months), picked up 5 days later: 3 x 45 + 5 x 6 = 165/crate
  const r = bill({ cropName: 'Apple', seasonEnd: '2026-10-30', pickupDate: '2026-11-04' });
  assert.equal(r.total, 1650);
});
test('no season end date = no penalty', () => {
  assert.equal(bill({ cropName: 'Potato', seasonEnd: null, pickupDate: '2026-10-30' }).total, 6000);
});
test('every line amount adds up to the total', () => {
  const r = bill({ cropName: 'Apple', seasonEnd: '2026-10-30', pickupDate: '2026-11-04' });
  assert.equal(r.lines.reduce((s, l) => s + l.amount, 0), r.total);
});

// ---- validation ----
const err = (o) => validateBillInput({ ...base, cropName: 'Potato', ...o });
test('valid input returns null', () => assert.equal(err({}), null));
test('unknown crop is rejected', () => assert.match(validateBillInput({ ...base, cropName: 'Mango' }), /No billing rate/));
test('non-whole crates rejected', () => assert.match(err({ crates: 2.5 }), /whole number/));
test('0 and negative crates rejected', () => {
  assert.match(err({ crates: 0 }), /at least 1/);
  assert.match(err({ crates: -3 }), /at least 1/);
});
test('crates above the lot balance rejected; equal is allowed', () => {
  assert.match(err({ crates: 101 }), /Only 100 crates/);
  assert.equal(err({ crates: 100 }), null);
});
test('missing pickup date rejected', () => assert.match(err({ pickupDate: '' }), /Choose a pickup date/));
test('future pickup date rejected', () => assert.match(err({ pickupDate: '2999-01-01' }), /future/));
test('pickup before intake date rejected', () => assert.match(err({ pickupDate: '2026-07-31' }), /before the intake/));
test('calculateBill throws on invalid input instead of returning a bill', () => {
  assert.throws(() => bill({ cropName: 'Potato', crates: 0 }));
});
test('rate table matches the report: Potato 600/5, Kinnow 450/4, Apple 45/60 and 6', () => {
  assert.equal(RATES.Potato.perCrate, 600); assert.equal(RATES.Potato.late, 5);
  assert.equal(RATES.Kinnow.perCrate, 450); assert.equal(RATES.Kinnow.late, 4);
  assert.equal(RATES.Apple.slabs[0].rate, 45); assert.equal(RATES.Apple.slabs[1].rate, 60); assert.equal(RATES.Apple.late, 6);
});
