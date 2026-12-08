
const DAY_MS = 24 * 60 * 60 * 1000;

// These are the authoritative billing rates.
// The frontend rates.js file is only used for the bill preview.
const RATES = {
    Potato: {
        type: 'flat',
        perCrate: 600,
        late: 5
    },

    Apple: {
        type: 'slab',
        slabs: [
            { from: 1, to: 3, rate: 45 },
            { from: 4, to: Infinity, rate: 60 }
        ],
        late: 6
    },

    Kinnow: {
        type: 'flat',
        perCrate: 450,
        late: 4
    }
};

function billingError(message) {
    const error = new Error(message);
    error.statusCode = 400;
    return error;
}

function round2(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Current date in Pakistan, so server and frontend
// use the same date for pickup validation.
function todayInPakistan() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Karachi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());

    const values = Object.fromEntries(
        parts.map(part => [part.type, part.value])
    );

    return `${values.year}-${values.month}-${values.day}`;
}

// Strictly validate YYYY-MM-DD dates.
function parsePickupDate(value) {
    if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
        throw billingError('Pickup date must be in YYYY-MM-DD format');
    }

    const date = new Date(`${value}T00:00:00.000Z`);

    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
    ) {
        throw billingError('Invalid pickup date');
    }

    return date;
}

// Main billing calculation function.
function calculateBill({
    cropName,
    crates,
    intakeAt,
    seasonEndDate,
    pickupDate
}) {

    // ----------------------------------
    // 1. Validate crop
    // ----------------------------------

    const rate = RATES[cropName];

    if (!rate) {
        throw billingError(
            `No billing rate is configured for ${cropName}`
        );
    }

    // ----------------------------------
    // 2. Validate crates
    // ----------------------------------

    if (!Number.isSafeInteger(crates) || crates <= 0) {
        throw billingError(
            'Crates must be a whole number above 0'
        );
    }

    // ----------------------------------
    // 3. Validate dates
    // ----------------------------------

    const pickup = parsePickupDate(pickupDate);

    if (pickupDate > todayInPakistan()) {
        throw billingError(
            'Pickup date cannot be in the future'
        );
    }

    const intake = new Date(intakeAt);

    if (Number.isNaN(intake.getTime())) {
        throw billingError('Invalid lot intake date');
    }

    if (pickupDate < String(intakeAt).slice(0, 10)) {
        throw billingError(
            'Pickup date cannot be before the intake date'
        );
    }

    const end = seasonEndDate
        ? new Date(seasonEndDate)
        : null;

    if (end && Number.isNaN(end.getTime())) {
        throw billingError('Invalid season end date');
    }

    const lines = [];

    // ----------------------------------
    // 4. Calculate storage charge
    // ----------------------------------

    if (rate.type === 'flat') {

        const storageCharge = crates * rate.perCrate;

        lines.push({
            label: `${crates} crates × Rs ${rate.perCrate} seasonal rate`,
            amount: round2(storageCharge),
            crates
        });

    } else if (rate.type === 'slab') {

        // Apple storage is charged up to the season end
        // if the pickup happens after the season ends.

        const storedUntil =
            end && pickup > end
                ? end
                : pickup;

        const days = Math.max(
            1,
            Math.ceil(
                (storedUntil.getTime() - intake.getTime()) / DAY_MS
            )
        );

        // Every partial 30-day period counts as a full month.
        const months = Math.max(
            1,
            Math.ceil(days / 30)
        );

        rate.slabs.forEach(slab => {

            const upper = Math.min(months, slab.to);

            const monthsInSlab = Math.max(
                0,
                upper - slab.from + 1
            );

            if (monthsInSlab > 0) {

                const charge =
                    crates *
                    monthsInSlab *
                    slab.rate;

                lines.push({
                    label:
                        `${crates} crates × ${monthsInSlab} month(s) × Rs ${slab.rate}`,
                    amount: round2(charge),
                    crates
                });

            }

        });

    }

    // ----------------------------------
    // 5. Calculate late pickup penalty
    // ----------------------------------

    if (end && pickup > end) {

        const lateDays = Math.ceil(
            (pickup.getTime() - end.getTime()) / DAY_MS
        );

        const penalty =
            lateDays *
            crates *
            rate.late;

        lines.push({
            label:
                `Late pickup: ${lateDays} days × ${crates} crates × Rs ${rate.late}`,
            amount: round2(penalty),
            crates,
            late: true
        });

    }

    // ----------------------------------
    // 6. Calculate final amount
    // ----------------------------------

    const total = round2(
        lines.reduce(
            (sum, line) => sum + line.amount,
            0
        )
    );

    if (!(total > 0)) {
        throw billingError(
            'Bill total must be greater than zero'
        );
    }

    return {
        lines,
        total
    };

}

module.exports = {
    calculateBill
};
