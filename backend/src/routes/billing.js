
const router = require('express').Router();

const db = require('../db');

const {
    requireAuth,
    requireRole
} = require('../middleware/auth');

const {
    recordEvent
} = require('../services/events');

const {
    getTraderBalance
} = require('../services/gatepass');

const {
    calculateBill
} = require('../services/billing');


// ============================================
// COMMON VALIDATION FUNCTIONS
// ============================================

function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function toPositiveId(value) {
    const id = Number(value);

    return Number.isSafeInteger(id) && id > 0
        ? id
        : null;
}

function toCents(value) {
    if (
        value === undefined ||
        value === null ||
        value === ''
    ) {
        return null;
    }

    const amount = Number(value);

    if (!Number.isFinite(amount)) {
        return null;
    }

    return Math.round(amount * 100);
}


// Extract the number of crates covered by an old bill.
// Returns null when the number cannot be determined.
function extractBillCrates(bill) {

    let lines;

    try {
        const parsed =
            typeof bill.breakdown === 'string'
                ? JSON.parse(bill.breakdown)
                : bill.breakdown;

        lines = Array.isArray(parsed) ? parsed : [];

    } catch {
        return null;
    }

    const crateCounts = lines
        .map(line => {

            if (
                Number.isSafeInteger(line?.crates) &&
                line.crates > 0
            ) {
                return line.crates;
            }

            const match = /^(\d+)\s+crates/.exec(
                line?.label || ''
            );

            return match ? Number(match[1]) : NaN;

        })
        .filter(Number.isSafeInteger);

    return crateCounts.length
        ? Math.max(...crateCounts)
        : null;
}


// ============================================
// GET LOT BILLING STATUS
// ============================================

function getLotBillingStatus(lotId) {

    const bills = db.prepare(
        `SELECT amount, breakdown
         FROM bills
         WHERE lot_id = ?
         ORDER BY id`
    ).all(lotId);

    const payments = db.prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE lot_id = ?`
    ).get(lotId);

    const billedCents = bills.reduce(
        (sum, bill) => {
            return sum + (toCents(bill.amount) || 0);
        },
        0
    );

    const paidCents = Math.round(
        Number(payments.total) * 100
    );

    const outstandingCents = Math.max(
        0,
        billedCents - paidCents
    );

    let billedCrates = 0;
    let unknownCrateCount = false;

    bills.forEach(bill => {

        const crates = extractBillCrates(bill);

        if (crates === null) {
            unknownCrateCount = true;
        } else {
            billedCrates += crates;
        }

    });

    return {
        outstandingCents,
        billedCrates,
        unknownCrateCount
    };
}


// ============================================
// POST /api/bills
// ============================================

router.post(
    '/bills',
    requireAuth,
    requireRole('clerk', 'owner'),
    (req, res, next) => {

        try {

            const {
                trader_id,
                lot_id,
                crates,
                pickup_date
            } = req.body || {};

            // ----------------------------------
            // 1. Validate trader ID
            // ----------------------------------

            const traderId = toPositiveId(trader_id);

            if (traderId === null) {
                return res.status(400).json({
                    error: 'A valid trader_id is required'
                });
            }

            // ----------------------------------
            // 2. Validate lot ID
            // ----------------------------------

            const lotId = toPositiveId(lot_id);

            if (lotId === null) {
                return res.status(400).json({
                    error: 'A valid lot_id is required'
                });
            }

            // ----------------------------------
            // 3. Validate crate quantity
            // ----------------------------------

            const crateCount = Number(crates);

            if (
                !Number.isSafeInteger(crateCount) ||
                crateCount <= 0
            ) {
                return res.status(400).json({
                    error: 'Crates must be a whole number above 0'
                });
            }


            // ==================================
            // DATABASE TRANSACTION
            // ==================================

            const savedBill = db.transaction(() => {

                // ----------------------------------
                // 4. Confirm trader exists
                // ----------------------------------

                const trader = db.prepare(
                    'SELECT id FROM traders WHERE id = ?'
                ).get(traderId);

                if (!trader) {
                    throw httpError(
                        404,
                        'Trader not found'
                    );
                }


                // ----------------------------------
                // 5. Retrieve actual lot information
                // ----------------------------------

                const lot = db.prepare(
                    `SELECT
                        l.*,
                        c.name AS crop_name
                     FROM lots l
                     JOIN crops c ON c.id = l.crop_id
                     WHERE l.id = ?`
                ).get(lotId);

                if (!lot) {
                    throw httpError(
                        404,
                        'Lot not found'
                    );
                }


                // ----------------------------------
                // 6. DEF-03: Verify lot ownership
                // ----------------------------------

                if (Number(lot.trader_id) !== traderId) {
                    throw httpError(
                        400,
                        'This lot does not belong to the specified trader'
                    );
                }


                // ----------------------------------
                // 7. Check existing bill and payments
                // ----------------------------------

                const status = getLotBillingStatus(lotId);

                if (status.outstandingCents > 0) {

                    throw httpError(
                        409,
                        'This lot already has an unpaid bill. Record its payment before creating another bill.'
                    );

                }


                // ----------------------------------
                // 8. Prevent duplicate billing
                // ----------------------------------

                if (status.unknownCrateCount) {

                    throw httpError(
                        409,
                        'Cannot verify previously billed crates for this lot. Review its existing bill breakdown first.'
                    );

                }

                const maxCrates = Math.min(
                    lot.crates_remaining,
                    Math.max(
                        0,
                        lot.crates_in - status.billedCrates
                    )
                );

                if (crateCount > maxCrates) {

                    throw httpError(
                        400,
                        `Only ${maxCrates} unbilled crates are available for this lot`
                    );

                }

                if (maxCrates <= 0) {

                    throw httpError(
                        400,
                        'No unbilled crates remain for this lot'
                    );

                }


                // ----------------------------------
                // 9. BACKEND BILLING CALCULATION
                // ----------------------------------

                const bill = calculateBill({

                    cropName: lot.crop_name,

                    crates: crateCount,

                    intakeAt: lot.intake_at,

                    seasonEndDate: lot.season_end_date,

                    pickupDate: pickup_date

                });


                // ----------------------------------
                // 10. Save calculated bill
                // ----------------------------------

                const now = new Date().toISOString();

                const info = db.prepare(
                    `INSERT INTO bills
                    (
                        trader_id,
                        lot_id,
                        amount,
                        breakdown,
                        created_at
                    )
                    VALUES (?, ?, ?, ?, ?)`
                ).run(
                    traderId,
                    lotId,
                    bill.total,
                    JSON.stringify(bill.lines),
                    now
                );


                // ----------------------------------
                // 11. Record permanent history event
                // ----------------------------------

                recordEvent(
                    lotId,
                    'BILL',
                    {
                        bill_id: info.lastInsertRowid,
                        trader_id: traderId,
                        crates: crateCount,
                        pickup_date,
                        amount: bill.total,
                        breakdown: bill.lines
                    },
                    req.user.id
                );


                // Return the authoritative result
                return {
                    id: info.lastInsertRowid,
                    amount: bill.total,
                    breakdown: bill.lines,
                    created_at: now
                };

            })();


            // ----------------------------------
            // 12. Send response to React
            // ----------------------------------

            return res.status(201).json(savedBill);

        } catch (error) {

            if (error.statusCode) {
                return res.status(error.statusCode).json({
                    error: error.message
                });
            }

            next(error);
        }

    }
);


// ============================================
// POST /api/payments
// ============================================

router.post(
    '/payments',
    requireAuth,
    requireRole('clerk', 'owner'),
    (req, res, next) => {

        try {

            const {
                trader_id,
                lot_id,
                amount,
                method
            } = req.body || {};

            const traderId = toPositiveId(trader_id);

            if (traderId === null) {
                return res.status(400).json({
                    error: 'A valid trader_id is required'
                });
            }

            const paymentCents = toCents(amount);

            if (
                paymentCents === null ||
                paymentCents <= 0
            ) {
                return res.status(400).json({
                    error: 'Payment amount must be greater than 0'
                });
            }

            // Lot ID is optional for payments.
            let lotId = null;

            if (
                lot_id !== undefined &&
                lot_id !== null &&
                lot_id !== ''
            ) {

                lotId = toPositiveId(lot_id);

                if (lotId === null) {
                    return res.status(400).json({
                        error: 'A valid lot_id is required'
                    });
                }
            }


            // ----------------------------------
            // Atomic balance check and insertion
            // ----------------------------------

            const result = db.transaction(() => {

                const trader = db.prepare(
                    'SELECT id FROM traders WHERE id = ?'
                ).get(traderId);

                if (!trader) {
                    throw httpError(
                        404,
                        'Trader not found'
                    );
                }


                // Ensure optional lot belongs to this trader.
                if (lotId !== null) {

                    const lot = db.prepare(
                        'SELECT id, trader_id FROM lots WHERE id = ?'
                    ).get(lotId);

                    if (!lot) {
                        throw httpError(
                            404,
                            'Lot not found'
                        );
                    }

                    if (Number(lot.trader_id) !== traderId) {
                        throw httpError(
                            400,
                            'This lot does not belong to the specified trader'
                        );
                    }

                }


                // ----------------------------------
                // DEF-02: Prevent overpayment
                // ----------------------------------

                const balance = getTraderBalance(traderId);

                const unpaidCents = Math.max(
                    0,
                    Math.round(balance.unpaid * 100)
                );

                if (paymentCents > unpaidCents) {

                    return {
                        rejected: true,
                        unpaid_balance: unpaidCents / 100
                    };

                }


                // ----------------------------------
                // Insert payment
                // ----------------------------------

                const now = new Date().toISOString();

                const info = db.prepare(
                    `INSERT INTO payments
                    (
                        trader_id,
                        lot_id,
                        amount,
                        method,
                        recorded_by,
                        created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?)`
                ).run(
                    traderId,
                    lotId,
                    paymentCents / 100,
                    method || null,
                    req.user.id,
                    now
                );


                // Record payment event
                recordEvent(
                    lotId,
                    'PAYMENT',
                    {
                        payment_id: info.lastInsertRowid,
                        trader_id: traderId,
                        amount: paymentCents / 100,
                        method
                    },
                    req.user.id
                );


                return {
                    rejected: false,
                    id: info.lastInsertRowid,
                    balance: getTraderBalance(traderId)
                };

            })();


            if (result.rejected) {

                return res.status(400).json({
                    error: 'Payment cannot exceed the trader unpaid balance',
                    unpaid_balance: result.unpaid_balance
                });

            }


            return res.status(201).json({
                id: result.id,
                balance: result.balance
            });

        } catch (error) {

            if (error.statusCode) {
                return res.status(error.statusCode).json({
                    error: error.message
                });
            }

            next(error);
        }

    }
);


// ============================================
// GET /api/traders/:id/balance
// ============================================

router.get('/traders/:id/balance', requireAuth, (req, res) => {

    const traderId = toPositiveId(req.params.id);

    if (traderId === null) {
        return res.status(400).json({
            error: 'Invalid trader ID'
        });
    }

    if (
        req.user.role === 'trader' &&
        Number(req.user.trader_id) !== traderId
    ) {
        return res.status(403).json({
            error: 'Not your account'
        });
    }

    const trader = db.prepare(
        'SELECT id FROM traders WHERE id = ?'
    ).get(traderId);

    if (!trader) {
        return res.status(404).json({
            error: 'Trader not found'
        });
    }

    return res.json(
        getTraderBalance(traderId)
    );

});


module.exports = router;
