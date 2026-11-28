const router = require('express').Router();
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { applyReading } = require('../services/exposure');

const upload = multer({ storage: multer.memoryStorage() });

// Manual entry. Body: { chamber_id, recorded_at, temperature }
router.post('/readings', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const result = applyReading(req.body, 'MANUAL', req.user.id);
    if (!result.ok) return res.status(400).json({ error: result.reason });
    res.status(201).json(result);
});

// CSV upload. Form field name: file. Columns: chamber_id,recorded_at,temperature
router.post('/readings/csv', requireAuth, requireRole('clerk', 'owner'), upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Please upload a CSV file in the field named file' });
    let rows;
    try {
        rows = parse(req.file.buffer.toString('utf8'), { columns: true, skip_empty_lines: true, trim: true });
    } catch (e) {
        return res.status(400).json({ error: 'The file is not a valid CSV' });
    }
    const accepted = [];
    const rejected = [];
    rows.forEach((row, i) => {
        const rowNumber = i + 2; // row 1 is the header
        const result = applyReading(row, 'CSV', req.user.id);
        if (result.ok) accepted.push({ row: rowNumber, affected: result.affected });
        else rejected.push({ row: rowNumber, reason: result.reason });
    });
    res.json({ total: rows.length, accepted_count: accepted.length, rejected_count: rejected.length, accepted, rejected });
});

router.get('/readings', requireAuth, requireRole('clerk', 'owner'), (req, res) => {
    const rows = db.prepare('SELECT * FROM readings WHERE chamber_id = ? ORDER BY recorded_at DESC LIMIT 100').all(req.query.chamber_id);
    res.json(rows);
});

router.get('/lots/:id/exposure', requireAuth, (req, res) => {
    const lot = db.prepare('SELECT l.exposure_hours, l.alert_level, l.trader_id, c.tolerance_hours FROM lots l JOIN crops c ON c.id = l.crop_id WHERE l.id = ?').get(req.params.id);
    if (!lot) return res.status(404).json({ error: 'Lot not found' });
    if (req.user.role === 'trader' && lot.trader_id !== req.user.trader_id) return res.status(403).json({ error: 'Not your lot' });
    res.json({
        exposure_hours: lot.exposure_hours,
        tolerance_hours: lot.tolerance_hours,
        percent: Math.round((lot.exposure_hours / lot.tolerance_hours) * 100),
        level: lot.alert_level
    });
});

module.exports = router;