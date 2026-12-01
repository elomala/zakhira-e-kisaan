// Billing rates. 
// Change numbers here and the Billing page updates automatically.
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
    text: "Monthly slabs per crate: months 1-3 Rs 45, months 4-6 Rs 60",
  },
  Kinnow: {
    type: "flat",
    perCrate: 450,
    late: 4,
    text: "Season flat rate Rs 450 per crate",
  },
};

const DAY = 24 * 60 * 60 * 1000;

export function calculateBill({ cropName, crates, intakeAt, seasonEnd, pickupDate }) {
  const rate = RATES[cropName];
  if (!rate || !crates || crates < 1 || !pickupDate) return null;

  const pickup = new Date(pickupDate);
  const end = seasonEnd ? new Date(seasonEnd) : null;
  const lines = [];

  if (rate.type === "flat") {
    lines.push({
      label: `${crates} crates × Rs ${rate.perCrate} seasonal rate`,
      amount: crates * rate.perCrate,
    });
  } else {
    // Apples: bill for each month stored (rounded up), up to the season end
    const storedUntil = end && pickup > end ? end : pickup;
    const days = Math.max(1, Math.ceil((storedUntil - new Date(intakeAt)) / DAY));
    const months = Math.max(1, Math.ceil(days / 30));
    rate.slabs.forEach((s) => {
      const inSlab = Math.max(0, Math.min(months, s.to) - s.from + 1);
      if (inSlab > 0) {
        lines.push({
          label: `${crates} crates × ${inSlab} month(s) × Rs ${s.rate}`,
          amount: crates * inSlab * s.rate,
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
      late: true,
    });
  }

  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0) };
}