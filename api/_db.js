const { Pool } = require('pg');

let pool;

/**
 * Return a shared PostgreSQL connection pool for Supabase.
 * Reused across warm Vercel serverless invocations.
 */
function getPool() {
    if (!pool) {
        const rawUrl = process.env.DATABASE_URL;
        if (!rawUrl) {
            throw new Error('Missing DATABASE_URL environment variable');
        }
        // Strip sslmode from URL so pg does not override ssl: { rejectUnauthorized: false }
        const cleanUrl = rawUrl.replace(/([?&])sslmode=[^&]*&?/i, '$1').replace(/[?&]$/, '');
        pool = new Pool({
            connectionString: cleanUrl,
            ssl: { rejectUnauthorized: false },
            max: 5,
            idleTimeoutMillis: 10000,
            connectionTimeoutMillis: 10000
        });
    }
    return pool;
}

const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const CATEGORY_NAMES = {
    INCOME: 'รายรับทั่วไป',
    INCOME_LINEMAN: 'รายรับ - ไลน์แมน',
    FUEL: 'ค่าน้ำมัน',
    LUXURY: 'ฟุ่มเฟือย',
    NECESSARY: 'รายจ่ายจำเป็น',
    FOOD: 'ค่าอาหาร',
    INVESTMENT: 'การลงทุน',
    OTHER: 'อื่นๆ'
};

function getCategoryName(category) {
    return CATEGORY_NAMES[category] || 'อื่นๆ';
}

function escapeCsv(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
}

function setCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function mapTransactionRow(row) {
    return {
        id: row.id,
        date: row.date,
        category: row.category,
        categoryName: getCategoryName(row.category),
        amount: Number(row.amount),
        note: row.note || '',
        updatedAt: Number(row.updatedAt || 0),
        deleted: Boolean(row.deleted)
    };
}

function mapBudgetRow(row) {
    return {
        category: row.category,
        amountLimit: Number(row.amountLimit),
        updatedAt: Number(row.updatedAt || 0)
    };
}

module.exports = {
    getPool,
    THAI_MONTHS,
    CATEGORY_NAMES,
    getCategoryName,
    escapeCsv,
    setCors,
    mapTransactionRow,
    mapBudgetRow
};
