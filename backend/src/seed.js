require('dotenv').config();
const fs = require('fs');
const path = require('path');
const file = process.env.DB_FILE || path.join(__dirname, '..', 'zakhira.db');
if (fs.existsSync(file)) fs.unlinkSync(file);

const db = require('./db');
const bcrypt = require('bcryptjs');
const { recordEvent } = require('./services/events');

// Sample values. Confirm real ranges with Narmeen if the team wants other numbers.
const crop = db.prepare('INSERT INTO crops (name, min_temp, max_temp, tolerance_hours) VALUES (?,?,?,?)');
crop.run('Potato', 4, 8, 48);   // id 1
crop.run('Apple', 0, 4, 36);    // id 2
crop.run('Kinnow', 4, 8, 24);   // id 3

const chamber = db.prepare('INSERT INTO chambers (name, capacity_crates) VALUES (?,?)');
chamber.run('Chamber A', 500);  // id 1
chamber.run('Chamber B', 300);  // id 2
chamber.run('Chamber C', 400);  // id 3
const link = db.prepare('INSERT INTO chamber_crops (chamber_id, crop_id) VALUES (?,?)');
[[1, 1], [1, 3], [2, 2], [3, 1], [3, 2], [3, 3]].forEach(([c, k]) => link.run(c, k));

const trader = db.prepare('INSERT INTO traders (name, phone) VALUES (?,?)');
trader.run('Ali Traders', '0300-1111111');      // id 1
trader.run('Bashir and Sons', '0300-2222222');  // id 2

const user = db.prepare('INSERT INTO users (username, password_hash, role, trader_id) VALUES (?,?,?,?)');
user.run('clerk1', bcrypt.hashSync('clerk123', 10), 'clerk', null);
user.run('owner1', bcrypt.hashSync('owner123', 10), 'owner', null);
user.run('trader1', bcrypt.hashSync('trader123', 10), 'trader', 1);

// Sample lot 1: Ali Traders, 100 crates of Potato in Chamber A, worth 100000, taken in 10 days ago
const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
db.prepare('INSERT INTO lots (trader_id, crop_id, chamber_id, crates_in, crates_remaining, declared_value, intake_at) VALUES (1,1,1,100,100,100000,?)').run(tenDaysAgo);
recordEvent(1, 'LOT_INTAKE', { trader_id: 1, crop_id: 1, chamber_id: 1, crates: 100, declared_value: 100000 }, 1);

// Sample bill of 60000 so the Gate Pass block can be demonstrated
db.prepare('INSERT INTO bills (trader_id, lot_id, amount, breakdown, created_at) VALUES (1,1,60000,?,?)').run('{"note":"sample bill"}', new Date().toISOString());
recordEvent(1, 'BILL', { trader_id: 1, amount: 60000, note: 'sample bill' }, 1);

console.log('Seed complete. Logins: clerk1/clerk123, owner1/owner123, trader1/trader123');