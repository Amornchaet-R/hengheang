const { getPool, setCors, mapTransactionRow, mapBudgetRow } = require('./_db');

module.exports = async function handler(req, res) {
    setCors(res);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    try {
        const pool = getPool();
        const [txResult, budgetResult] = await Promise.all([
            pool.query(`
                SELECT id,
                       TO_CHAR(date, 'YYYY-MM-DD') AS date,
                       category,
                       amount,
                       note,
                       updated_at AS "updatedAt",
                       deleted
                FROM transactions
                WHERE deleted = false
                ORDER BY date DESC, id DESC
            `),
            pool.query(`
                SELECT category,
                       amount_limit AS "amountLimit",
                       updated_at AS "updatedAt"
                FROM budgets
            `)
        ]);

        return res.status(200).json({
            serverTime: Date.now(),
            transactions: txResult.rows.map(mapTransactionRow),
            budgets: budgetResult.rows.map(mapBudgetRow)
        });
    } catch (err) {
        console.error('GET /api/data error:', err);
        return res.status(500).json({ error: 'Database error', detail: err.message });
    }
};
