const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

router.post('/login', (req, res) => {
    const { username, password } = req.body;
    const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!u || !bcrypt.compareSync(password || '', u.password_hash)) {
        return res.status(401).json({ error: 'Wrong username or password' });
    }
    const user = { id: u.id, username: u.username, role: u.role, trader_id: u.trader_id };
    const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '8h' });
    res.json({ token, user });
});

router.get('/me', requireAuth, (req, res) => res.json(req.user));

module.exports = router;