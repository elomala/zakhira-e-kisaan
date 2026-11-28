const jwt = require('jsonwebtoken');

function requireAuth(req, res, next) {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Login required' });
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch (e) {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
}

function requireRole(...roles) {
    return (req, res, next) =>
        roles.includes(req.user.role)
            ? next()
            : res.status(403).json({ error: 'You are not allowed to do this' });
}

module.exports = { requireAuth, requireRole };