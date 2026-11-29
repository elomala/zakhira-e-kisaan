const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { recordEvent } = require('../services/events');
const { getTraderBalance } = require('../services/gatepass');

function canSee(req, traderId) {
    return req.user.role !== 'trader' || req.user.trader_id === Number(traderId);
}

// Body: { trader_id, lot_id, amount, breakdown: { ...any JSON showing how the bill was worked out } }
router.post('/bills', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const { trader_id, lot_id, amount, breakdown } = req.body;
    if (!trader_id || !(amount > 0)) return res.status(400).json({ error: 'trader_id and an amount above 0 are required' });
    const info = db.prepare('INSERT INTO bills (trader_id, lot_id, amount, breakdown, created_at) VALUES (?,?,?,?,?)')
        .run(trader_id, lot_id || null, amount, JSON.stringify(breakdown || {}), new Date().toISOString());
    recordEvent(lot_id || null, 'BILL', { bill_id: info.lastInsertRowid, trader_id, amount, breakdown }, req.user.id);
    res.status(201).json({ id: info.lastInsertRowid });
});

// Body: { trader_id, lot_id (optional), amount, method }
router.post('/payments', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const { trader_id, lot_id, amount, method } = req.body;
    if (!trader_id || !(amount > 0)) return res.status(400).json({ error: 'trader_id and an amount above 0 are required' });
    const info = db.prepare('INSERT INTO payments (trader_id, lot_id, amount, method, recorded_by, created_at) VALUES (?,?,?,?,?,?)')
        .run(trader_id, lot_id || null, amount, method || null, req.user.id, new Date().toISOString());
    recordEvent(lot_id || null, 'PAYMENT', { payment_id: info.lastInsertRowid, trader_id, amount, method }, req.user.id);
    res.status(201).json({ id: info.lastInsertRowid, balance: getTraderBalance(trader_id) });
});

router.get('/traders/:id/balance', requireAuth, (req, res) => {
    if (!canSee(req, req.params.id)) return res.status(403).json({ error: 'Not your account' });
    res.json(getTraderBalance(req.params.id));
});

module.exports = router;