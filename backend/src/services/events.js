const crypto = require('crypto');
const db = require('../db');

function hashOf(prev, lotId, type, payload, createdAt) {
    return crypto.createHash('sha256')
        .update(prev + String(lotId ?? '') + type + payload + createdAt)
        .digest('hex');
}

// Call this from every feature. lotId can be null for events not tied to one lot.
function recordEvent(lotId, type, data, userId) {
    const last = db.prepare('SELECT hash FROM events ORDER BY id DESC LIMIT 1').get();
    const prev = last ? last.hash : 'GENESIS';
    const createdAt = new Date().toISOString();
    const payload = JSON.stringify(data || {});
    const hash = hashOf(prev, lotId, type, payload, createdAt);
    db.prepare(
        'INSERT INTO events (lot_id, event_type, payload, created_by, created_at, prev_hash, hash) VALUES (?,?,?,?,?,?,?)'
    ).run(lotId ?? null, type, payload, userId ?? null, createdAt, prev, hash);
}

function verifyChain() {
    const rows = db.prepare('SELECT * FROM events ORDER BY id').all();
    let prev = 'GENESIS';
    for (const e of rows) {
        const expected = hashOf(prev, e.lot_id, e.event_type, e.payload, e.created_at);
        if (e.prev_hash !== prev || e.hash !== expected) return { valid: false, broken_at: e.id };
        prev = e.hash;
    }
    return { valid: true, count: rows.length };
}

module.exports = { recordEvent, verifyChain };