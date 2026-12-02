const { getPool, THAI_MONTHS, escapeCsv } = require('./_db');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).end('Method not allowed');

    const year = parseInt(req.query.year, 10) || new Date().getFullYear();

    try {
        const pool = getPool();
        const result = await pool.query(
            `SELECT EXTRACT(MONTH FROM date)::int AS m, category, SUM(amount) AS total
             FROM transactions
             WHERE deleted = false
               AND EXTRACT(YEAR FROM date) = $1
             GROUP BY m, category`,
            [year]
        );

        const byMonth = Array.from({ length: 12 }, () => ({ inc: 0, exp: 0, inv: 0 }));
        for (const row of result.rows) {
            const idx = row.m - 1;
            if (idx < 0 || idx > 11) continue;
            const total = Number(row.total || 0);
            if (row.category === 'INCOME' || row.category === 'INCOME_LINEMAN') {
                byMonth[idx].inc += total;
            } else {
                byMonth[idx].exp += total;
                if (row.category === 'INVESTMENT') {
                    byMonth[idx].inv += total;
                }
            }
        }

        const lines = ['\uFEFFเดือน,รายรับ,รายจ่าย,การลงทุน,คงเหลือ'];
        let totalInc = 0, totalExp = 0, totalInv = 0;

        for (let m = 0; m < 12; m++) {
            const { inc, exp, inv } = byMonth[m];
            const bal = inc - exp;
            lines.push(`${escapeCsv(THAI_MONTHS[m])},${inc},${exp},${inv},${bal}`);
            totalInc += inc;
            totalExp += exp;
            totalInv += inv;
        }
        lines.push(`รวมทั้งปี,${totalInc},${totalExp},${totalInv},${totalInc - totalExp}`);

        res.setHeader('Content-Type', 'text/csv; charset=UTF-8');
        res.setHeader('Content-Disposition', `attachment; filename=finance_yearly_${year}.csv`);
        return res.status(200).send(lines.join('\r\n'));
    } catch (err) {
        console.error('GET /api/export-csv-yearly error:', err);
        return res.status(500).send('Export CSV yearly failed: ' + err.message);
    }
};
