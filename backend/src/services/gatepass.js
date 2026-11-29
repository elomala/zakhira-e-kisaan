const db = require('../db');

function getTraderBalance(traderId) {
    const billed = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM bills WHERE trader_id = ?').get(traderId).s;
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE trader_id = ?').get(traderId).s;
    const lots = db.prepare('SELECT crates_in, crates_remaining, declared_value FROM lots WHERE trader_id = ?').all(traderId);
    const stock = lots.reduce((sum, l) => sum + (l.crates_remaining / l.crates_in) * l.declared_value, 0);
    return { billed, paid, unpaid: billed - paid, stock_value: Math.round(stock * 100) / 100 };
}

// Decides allow or block. Does NOT change anything in the database.
function evaluate(lotId, crates) {
    const lot = db.prepare('SELECT * FROM lots WHERE id = ?').get(lotId);
    if (!lot) throw new Error('Lot not found');
    if (!Number.isInteger(crates) || crates <= 0) throw new Error('Crates must be a whole number above 0');
    if (crates > lot.crates_remaining) throw new Error('Only ' + lot.crates_remaining + ' crates remain in this lot');

    const U = getTraderBalance(lot.trader_id).unpaid;
    const lots = db.prepare('SELECT id, crates_in, crates_remaining, declared_value FROM lots WHERE trader_id = ?').all(lot.trader_id);
    let V = 0;
    for (const l of lots) {
        const remaining = l.id === lot.id ? l.crates_remaining - crates : l.crates_remaining;
        V += (remaining / l.crates_in) * l.declared_value;
    }
    V = Math.round(V * 100) / 100;

    const blocked = U > V;
    return { lot, unpaid_bill: U, remaining_value: V, blocked, min_payment: blocked ? Math.ceil(U - V) : 0 };
}

module.exports = { getTraderBalance, evaluate };