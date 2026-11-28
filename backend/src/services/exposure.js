const db = require('../db');
const { recordEvent } = require('./events');

const MAX_GAP_HOURS = 24;

function validateReading(r) {
    const chamber = db.prepare('SELECT id FROM chambers WHERE id = ?').get(r.chamber_id);
    if (!chamber) return 'Unknown chamber';
    const t = Number(r.temperature);
    if (r.temperature === '' || r.temperature == null || Number.isNaN(t)) return 'Temperature is not a number';
    if (t < -30 || t > 60) return 'Temperature outside possible range (-30 to 60)';
    const d = new Date(r.recorded_at);
    if (Number.isNaN(d.getTime())) return 'Invalid date or time';
    if (d.getTime() > Date.now() + 3600000) return 'Date is in the future';
    const iso = d.toISOString();
    const dup = db.prepare('SELECT id FROM readings WHERE chamber_id = ? AND recorded_at = ?').get(r.chamber_id, iso);
    if (dup) return 'Duplicate reading for this chamber and time';
    const latest = db.prepare('SELECT recorded_at FROM readings WHERE chamber_id = ? ORDER BY recorded_at DESC LIMIT 1').get(r.chamber_id);
    if (latest && latest.recorded_at > iso) return 'Older than the latest saved reading of this chamber';
    return null;
}

function levelFor(ratio) {
    if (ratio >= 1) return 'CRITICAL';
    if (ratio >= 0.5) return 'WARNING';
    return 'NORMAL';
}
const RANK = { NORMAL: 0, WARNING: 1, CRITICAL: 2 };

// Returns { ok: true, affected: [...] } or { ok: false, reason: '...' }
const applyReading = db.transaction((r, source, userId) => {
    const error = validateReading(r);
    if (error) return { ok: false, reason: error };

    const time = new Date(r.recorded_at);
    const iso = time.toISOString();
    const temp = Number(r.temperature);

    const prev = db.prepare('SELECT recorded_at FROM readings WHERE chamber_id = ? ORDER BY recorded_at DESC LIMIT 1').get(r.chamber_id);
    db.prepare('INSERT INTO readings (chamber_id, recorded_at, temperature, source) VALUES (?,?,?,?)')
        .run(r.chamber_id, iso, temp, source);

    const lots = db.prepare(
        'SELECT l.*, c.min_temp, c.max_temp, c.tolerance_hours FROM lots l JOIN crops c ON c.id = l.crop_id WHERE l.chamber_id = ? AND l.crates_remaining > 0 AND l.intake_at <= ?'
    ).all(r.chamber_id, iso);

    const affected = [];
    for (const lot of lots) {
        const start = prev && prev.recorded_at > lot.intake_at ? prev.recorded_at : lot.intake_at;
        let gap = (time.getTime() - new Date(start).getTime()) / 3600000;
        gap = Math.max(0, Math.min(gap, MAX_GAP_HOURS));

        const outOfRange = temp < lot.min_temp || temp > lot.max_temp;
        const added = outOfRange ? gap : 0;
        const exposure = lot.exposure_hours + added;
        const level = levelFor(exposure / lot.tolerance_hours);

        db.prepare('UPDATE lots SET exposure_hours = ?, alert_level = ? WHERE id = ?').run(exposure, level, lot.id);
        recordEvent(lot.id, 'READING', { chamber_id: r.chamber_id, temperature: temp, recorded_at: iso, out_of_range: outOfRange, hours_added: added, exposure_hours: exposure }, userId);
        if (RANK[level] > RANK[lot.alert_level]) {
            recordEvent(lot.id, 'ALERT', { level, exposure_hours: exposure, tolerance_hours: lot.tolerance_hours }, userId);
        }
        affected.push({ lot_id: lot.id, exposure_hours: exposure, level });
    }
    return { ok: true, affected };
});

module.exports = { applyReading };