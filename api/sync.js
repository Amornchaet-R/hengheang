const { getPool, setCors, mapTransactionRow, mapBudgetRow } = require('./_db');

module.exports = async function handler(req, res) {
    setCors(res);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const body = req.body || {};
    const now = Date.now();
    const since = Number(body.lastSyncTime || 0);
    const clientTransactions = Array.isArray(body.transactions) ? body.transactions : [];
    const clientBudgets = Array.isArray(body.budgets) ? body.budgets : [];

    const pool = getPool();
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // 1. Upsert client transactions (Last-Write-Wins via updated_at)
        for (const dto of clientTransactions) {
            if (!dto || !dto.id || typeof dto.id !== 'string') continue;

            const updatedAt = Number(dto.updatedAt || now);
            const deleted = Boolean(dto.deleted);
            const amount = Number(dto.amount);
            const dateStr = dto.date ? String(dto.date).trim() : null;
            const category = dto.category ? String(dto.category).trim() : 'OTHER';
            let note = dto.note ? String(dto.note).trim() : '';
            if (note.length > 50) note = note.substring(0, 50);

            const existingRes = await client.query(
                'SELECT id, updated_at FROM transactions WHERE id = $1',
                [dto.id]
            );

            if (existingRes.rows.length === 0) {
                if (!deleted && amount > 0 && dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                    await client.query(
                        `INSERT INTO transactions (id, date, category, amount, note, updated_at, deleted)
                         VALUES ($1, $2::date, $3, $4, $5, $6, false)`,
                        [dto.id, dateStr, category, amount, note, updatedAt]
                    );
                }
            } else {
                const existingUpdatedAt = Number(existingRes.rows[0].updated_at || 0);
                if (updatedAt >= existingUpdatedAt && amount > 0 && dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                    await client.query(
                        `UPDATE transactions
                         SET date = $2::date,
                             category = $3,
                             amount = $4,
                             note = $5,
                             updated_at = $6,
                             deleted = $7
                         WHERE id = $1`,
                        [dto.id, dateStr, category, amount, note, updatedAt, deleted]
                    );
                }
            }
        }

        // 2. Upsert client budgets
        for (const bDto of clientBudgets) {
            if (!bDto || !bDto.category) continue;
            const category = String(bDto.category).trim();
            const amountLimit = Math.max(0, Number(bDto.amountLimit || 0));
            const updatedAt = Number(bDto.updatedAt || now);

            const existingRes = await client.query(
                'SELECT category, updated_at FROM budgets WHERE category = $1',
                [category]
            );

            if (existingRes.rows.length === 0) {
                await client.query(
                    `INSERT INTO budgets (category, amount_limit, updated_at)
                     VALUES ($1, $2, $3)`,
                    [category, amountLimit, updatedAt]
                );
            } else {
                const existingUpdatedAt = Number(existingRes.rows[0].updated_at || 0);
                if (updatedAt >= existingUpdatedAt) {
                    await client.query(
                        `UPDATE budgets
                         SET amount_limit = $2, updated_at = $3
                         WHERE category = $1`,
                        [category, amountLimit, updatedAt]
                    );
                }
            }
        }

        await client.query('COMMIT');

        // 3. Return updates from server since lastSyncTime
        const [updatedTxRes, updatedBudgetsRes] = await Promise.all([
            pool.query(
                `SELECT id,
                        TO_CHAR(date, 'YYYY-MM-DD') AS date,
                        category,
                        amount,
                        note,
                        updated_at AS "updatedAt",
                        deleted
                 FROM transactions
                 WHERE updated_at > $1
                 ORDER BY date DESC, id DESC`,
                [since]
            ),
            pool.query(
                `SELECT category,
                        amount_limit AS "amountLimit",
                        updated_at AS "updatedAt"
                 FROM budgets
                 WHERE updated_at > $1`,
                [since]
            )
        ]);

        return res.status(200).json({
            serverTime: now,
            transactions: updatedTxRes.rows.map(mapTransactionRow),
            budgets: updatedBudgetsRes.rows.map(mapBudgetRow)
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('POST /api/sync error:', err);
        return res.status(500).json({ error: 'Sync failed', detail: err.message });
    } finally {
        client.release();
    }
};
