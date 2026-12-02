const { getPool, getCategoryName, escapeCsv } = require('./_db');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).end('Method not allowed');

    const now = new Date();
    const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);
    const year = parseInt(req.query.year, 10) || now.getFullYear();

    try {
        const pool = getPool();
        const result = await pool.query(
            `SELECT TO_CHAR(date, 'YYYY-MM-DD') AS date, category, amount, note
             FROM transactions
             WHERE deleted = false
               AND EXTRACT(MONTH FROM date) = $1
               AND EXTRACT(YEAR FROM date) = $2
             ORDER BY date DESC, id DESC`,
            [month, year]
        );

        const lines = ['\uFEFFวันที่,หมวดหมู่,จำนวนเงิน,บันทึก'];
        for (const row of result.rows) {
            lines.push(
                escapeCsv(row.date || '') + ',' +
                escapeCsv(getCategoryName(row.category)) + ',' +
                Number(row.amount) + ',' +
                escapeCsv(row.note || '')
            );
        }

        res.setHeader('Content-Type', 'text/csv; charset=UTF-8');
        res.setHeader('Content-Disposition', `attachment; filename=finance_${year}_${month}.csv`);
        return res.status(200).send(lines.join('\r\n'));
    } catch (err) {
        console.error('GET /api/export-csv error:', err);
        return res.status(500).send('Export CSV failed: ' + err.message);
    }
};
