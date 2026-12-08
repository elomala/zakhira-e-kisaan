require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ ok: true }));

// i have commented these so that i can run the server and test. as i keep adding files ill keep uncommenting
app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/lots'));
app.use('/api', require('./routes/readings'));
app.use('/api', require('./routes/billing'));
app.use('/api', require('./routes/gatepass'));
app.use('/api', require('./routes/reports'));

app.use((err, req, res, next) => {
    console.error(err);

    // Foreign-key errors
    if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(400).json({
            error: 'Invalid reference: the requested trader, lot, crop or chamber does not exist'
        });
    }

    // Unique constraint errors
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
            error: 'This record already exists'
        });
    }

    res.status(500).json({
        error: 'Internal server error'
    });

});

module.exports = app;