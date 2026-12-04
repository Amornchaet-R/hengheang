const { getPool, setCors } = require('./_db');

module.exports = async function handler(req, res) {
    setCors(res);
    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        const pool = getPool();
        const result = await pool.query('SELECT id FROM transactions LIMIT 1');
        return res.status(200).json({
            ok: true,
            checkedAt: new Date().toISOString(),
            rows: result.rowCount
        });
    } catch (err) {
        console.error('Keepalive error:', err);
        return res.status(500).json({ ok: false, error: err.message });
    }
};
