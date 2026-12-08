const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { recordEvent } = require('../services/events');

function freeCapacity(chamberId) {
    const c = db.prepare('SELECT capacity_crates FROM chambers WHERE id = ?').get(chamberId);
    const used = db.prepare(
        'SELECT COALESCE(SUM(crates_remaining),0) AS used FROM lots WHERE chamber_id = ?'
    ).get(chamberId).used;
    return c.capacity_crates - used;
}

router.get('/crops', requireAuth, (req, res) => {
    res.json(db.prepare('SELECT * FROM crops').all());
});

router.get('/traders', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    res.json(db.prepare('SELECT * FROM traders').all());
});

router.post('/traders', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const { name, phone } = req.body;
    if (!name) return res.status(400).json({ error: 'Trader name is required' });
    const info = db.prepare('INSERT INTO traders (name, phone) VALUES (?,?)').run(name, phone || null);
    res.status(201).json({ id: info.lastInsertRowid, name, phone: phone || null });
});

// All chambers with free space and the crop ids each one accepts
router.get('/chambers', requireAuth, (req, res) => {
    const list = db.prepare('SELECT * FROM chambers').all().map(c => ({
        ...c,
        free_crates: freeCapacity(c.id),
        crop_ids: db.prepare('SELECT crop_id FROM chamber_crops WHERE chamber_id = ?')
            .all(c.id).map(r => r.crop_id)
    }));
    res.json(list);
});

// Only chambers that accept the crop AND have enough free space
// Example: GET /api/chambers/compatible?crop_id=1&crates=80
router.get('/chambers/compatible', requireAuth, (req, res) => {
    const cropId = Number(req.query.crop_id);
    const crates = Number(req.query.crates);
    const list = db.prepare(
        'SELECT c.* FROM chambers c JOIN chamber_crops cc ON cc.chamber_id = c.id WHERE cc.crop_id = ?'
    ).all(cropId)
        .map(c => ({ ...c, free_crates: freeCapacity(c.id) }))
        .filter(c => c.free_crates >= crates);
    res.json(list);
});

router.post('/lots', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const {
        trader_id,
        crop_id,
        chamber_id,
        crates,
        declared_value,
        season_end_date
    } = req.body;

    const traderId = Number(trader_id);

    if (!Number.isSafeInteger(traderId) || traderId <= 0) {
        return res.status(400).json({
            error: 'A valid trader_id is required'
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

    if (!crop_id || !chamber_id) {
        return res.status(400).json({
            error: 'Crop and chamber are required'
        });
    }
    if (!Number.isInteger(crates) || crates <= 0) return res.status(400).json({ error: 'Crates must be a whole number above 0' });
    if (!(declared_value > 0)) return res.status(400).json({ error: 'Declared value must be above 0' });

    const ok = db.prepare('SELECT 1 FROM chamber_crops WHERE chamber_id = ? AND crop_id = ?').get(chamber_id, crop_id);
    if (!ok) return res.status(400).json({ error: 'This chamber does not accept this crop' });

    const free = freeCapacity(chamber_id);
    if (crates > free) return res.status(400).json({ error: 'Not enough space. Free crates: ' + free });

    const now = new Date().toISOString();
    const info = db.prepare(
        'INSERT INTO lots (trader_id, crop_id, chamber_id, crates_in, crates_remaining, declared_value, intake_at, season_end_date) VALUES (?,?,?,?,?,?,?,?)'
    ).run(traderId, crop_id, chamber_id, crates, crates, declared_value, now, season_end_date || null);
    const lotId = info.lastInsertRowid;
    recordEvent(lotId, 'LOT_INTAKE', {trader_id: traderId, crop_id, chamber_id, crates, declared_value}, req.user.id);
    res.status(201).json({ id: lotId });
});

router.get('/lots', requireAuth, (req, res) => {
    const sql = 'SELECT l.*, cr.name AS crop_name, t.name AS trader_name FROM lots l JOIN crops cr ON cr.id = l.crop_id JOIN traders t ON t.id = l.trader_id';
    const rows = req.user.role === 'trader'
        ? db.prepare(sql + ' WHERE l.trader_id = ?').all(req.user.trader_id)
        : db.prepare(sql).all();
    res.json(rows);
});

router.get('/lots/:id', requireAuth, (req, res) => {
    const lot = db.prepare('SELECT * FROM lots WHERE id = ?').get(req.params.id);
    if (!lot) return res.status(404).json({ error: 'Lot not found' });
    if (req.user.role === 'trader' && lot.trader_id !== req.user.trader_id) return res.status(403).json({ error: 'Not your lot' });
    res.json(lot);
});

module.exports = router;