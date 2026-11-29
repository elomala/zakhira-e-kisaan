const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { recordEvent } = require('../services/events');
const { evaluate } = require('../services/gatepass');

// Body: { lot_id, crates }. Changes nothing, just answers.
router.post('/gatepass/check', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    try {
        const r = evaluate(req.body.lot_id, req.body.crates);
        res.json({ allowed: !r.blocked, unpaid_bill: r.unpaid_bill, remaining_value: r.remaining_value, min_payment: r.min_payment });
    } catch (e) { res.status(400).json({ error: e.message }); }
});

// Body: { lot_id, crates, override_reason (optional, owner only) }
router.post('/gatepass/issue', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const { lot_id, crates, override_reason } = req.body;
    let r;
    try { r = evaluate(lot_id, crates); } catch (e) { return res.status(400).json({ error: e.message }); }

    const now = new Date().toISOString();
    const insertPass = (status, reason) => db.prepare(
        'INSERT INTO gate_passes (lot_id, crates, status, unpaid_bill, remaining_value, min_payment, override_reason, issued_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).run(lot_id, crates, status, r.unpaid_bill, r.remaining_value, r.min_payment, reason || null, req.user.id, now);

    let overridden = false;
    if (r.blocked) {
        if (!override_reason) {
            insertPass('BLOCKED');
            recordEvent(lot_id, 'GATE_PASS_BLOCKED', { crates, unpaid_bill: r.unpaid_bill, remaining_value: r.remaining_value, min_payment: r.min_payment }, req.user.id);
            return res.status(403).json({ allowed: false, unpaid_bill: r.unpaid_bill, remaining_value: r.remaining_value, min_payment: r.min_payment });
        }
        if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can override a block' });
        if (override_reason.trim().length < 5) return res.status(400).json({ error: 'Please give a proper reason for the override' });
        overridden = true;
    }

    const release = db.transaction(() => {
        db.prepare('UPDATE lots SET crates_remaining = crates_remaining - ? WHERE id = ?').run(crates, lot_id);
        const pass = insertPass('ALLOWED', overridden ? override_reason : null);
        recordEvent(lot_id, 'WITHDRAWAL', { crates }, req.user.id);
        if (overridden) recordEvent(lot_id, 'OWNER_OVERRIDE', { reason: override_reason, unpaid_bill: r.unpaid_bill, remaining_value: r.remaining_value }, req.user.id);
        recordEvent(lot_id, 'GATE_PASS_ALLOWED', { crates, gate_pass_id: pass.lastInsertRowid, overridden }, req.user.id);
        return pass.lastInsertRowid;
    });
    const passId = release();
    res.status(201).json({ allowed: true, overridden, gate_pass_id: passId });
});

module.exports = router;