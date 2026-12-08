// Frontend preview rates only.
// The authoritative rates and final calculations are in:
// backend/src/services/billing.js
//
// Keep these rates synchronized with the backend.

export const RATES = {
  Potato: {
    type: "flat",
    perCrate: 600,
    late: 5,
    text: "Season flat rate Rs 600 per crate",
  },
  Apple: {
    type: "slab",
    // Rs per crate per month. The last slab has no upper limit.
    slabs: [
      { from: 1, to: 3, rate: 45 },
      { from: 4, to: Infinity, rate: 60 },
    ],
    late: 6,
    text: "Monthly slabs per crate: months 1-3 Rs 45, months 4 onwards Rs 60",
  },
  Kinnow: {
    type: "flat",
    perCrate: 450,
    late: 4,
    text: "Season flat rate Rs 450 per crate",
  },
};

const DAY = 24 * 60 * 60 * 1000;
const round2 = (n) => Math.round(n * 100) / 100;

// Today as YYYY-MM-DD in the user's local time
export const todayStr = () => new Date().toLocaleDateString("en-CA");

// Returns an error message, or null when the input is valid.
export function validateBillInput({ cropName, crates, maxCrates, intakeAt, pickupDate }) {
  if (!RATES[cropName]) return `No billing rate is set for ${cropName || "this crop"}.`;
  if (!Number.isInteger(crates)) return "Crates must be a whole number.";
  if (crates < 1) return "Crates to bill must be at least 1.";
  if (crates > maxCrates) return `Only ${maxCrates} crates can be billed for this lot.`;
  if (!pickupDate) return "Choose a pickup date.";
  if (pickupDate > todayStr()) return "Pickup date cannot be in the future.";
  if (intakeAt && pickupDate < intakeAt.slice(0, 10)) return "Pickup date cannot be before the intake date.";
  return null;
}

// Callers validate first. This throws if invalid input slips through.
export function calculateBill(input) {
  const err = validateBillInput(input);
  if (err) throw new Error(err);

  const { cropName, crates, intakeAt, seasonEnd, pickupDate } = input;
  const rate = RATES[cropName];
  const pickup = new Date(pickupDate);
  const end = seasonEnd ? new Date(seasonEnd) : null;
  const lines = [];

  if (rate.type === "flat") {
    lines.push({
      label: `${crates} crates × Rs ${rate.perCrate} seasonal rate`,
      amount: crates * rate.perCrate,
      crates,
    });
  } else {
    // Apples: bill each month stored (rounded up), up to the season end
    const storedUntil = end && pickup > end ? end : pickup;
    const days = Math.max(1, Math.ceil((storedUntil - new Date(intakeAt)) / DAY));
    const months = Math.max(1, Math.ceil(days / 30));
    rate.slabs.forEach((s) => {
      const inSlab = Math.max(0, Math.min(months, s.to) - s.from + 1);
      if (inSlab > 0) {
        lines.push({
          label: `${crates} crates × ${inSlab} month(s) × Rs ${s.rate}`,
          amount: crates * inSlab * s.rate,
          crates,
        });
      }
    });
  }

  // Late pickup: days after the season end date
  if (end && pickup > end) {
    const lateDays = Math.ceil((pickup - end) / DAY);
    lines.push({
      label: `Late pickup: ${lateDays} days × ${crates} crates × Rs ${rate.late}`,
      amount: lateDays * crates * rate.late,
      crates,
      late: true,
    });
  }

  const total = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  if (!(total > 0)) throw new Error("Bill total must be greater than zero.");
  return { lines, total };
}