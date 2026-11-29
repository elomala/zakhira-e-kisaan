const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { verifyChain } = require('../services/events');
const { getTraderBalance } = require('../services/gatepass');

function lotFor(req, res) {
    const lot = db.prepare('SELECT l.*, c.name AS crop_name, c.min_temp, c.max_temp, c.tolerance_hours, t.name AS trader_name FROM lots l JOIN crops c ON c.id = l.crop_id JOIN traders t ON t.id = l.trader_id WHERE l.id = ?').get(req.params.lotId || req.params.id);
    if (!lot) { res.status(404).json({ error: 'Lot not found' }); return null; }
    if (req.user.role === 'trader' && lot.trader_id !== req.user.trader_id) { res.status(403).json({ error: 'Not your lot' }); return null; }
    return lot;
}
const events = lotId => db.prepare('SELECT id, event_type, payload, created_at, hash FROM events WHERE lot_id = ? ORDER BY id').all(lotId)
    .map(e => ({ ...e, payload: JSON.parse(e.payload) }));

// Full permanent history of one lot
router.get('/lots/:id/history', requireAuth, (req, res) => {
    const lot = lotFor(req, res); if (!lot) return;
    res.json({ lot, events: events(lot.id) });
});

// Spoilage report: evidence about temperature and exposure for one lot
router.get('/reports/spoilage/:lotId', requireAuth, (req, res) => {
    const lot = lotFor(req, res); if (!lot) return;
    const ev = events(lot.id);
    res.json({
        lot,
        safe_range: { min: lot.min_temp, max: lot.max_temp },
        exposure_hours: lot.exposure_hours,
        tolerance_hours: lot.tolerance_hours,
        alert_level: lot.alert_level,
        out_of_range_readings: ev.filter(e => e.event_type === 'READING' && e.payload.out_of_range),
        alerts: ev.filter(e => e.event_type === 'ALERT')
    });
});

// Settlement report for one trader
router.get('/reports/settlement/:traderId', requireAuth, (req, res) => {
    const id = Number(req.params.traderId);
    if (req.user.role === 'trader' && req.user.trader_id !== id) return res.status(403).json({ error: 'Not your account' });
    const trader = db.prepare('SELECT * FROM traders WHERE id = ?').get(id);
    if (!trader) return res.status(404).json({ error: 'Trader not found' });
    res.json({
        trader,
        lots: db.prepare('SELECT * FROM lots WHERE trader_id = ?').all(id),
        bills: db.prepare('SELECT * FROM bills WHERE trader_id = ?').all(id),
        payments: db.prepare('SELECT * FROM payments WHERE trader_id = ?').all(id),
        gate_passes: db.prepare('SELECT g.* FROM gate_passes g JOIN lots l ON l.id = g.lot_id WHERE l.trader_id = ?').all(id),
        balance: getTraderBalance(id)
    });
});

// Owner can check that history was never tampered with
router.get('/events/verify', requireAuth, requireRole('owner'), (req, res) => res.json(verifyChain()));

module.exports = router;