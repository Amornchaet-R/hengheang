/**
 * omngoen - Offline-First Sync Engine (IndexedDB + Direct Supabase REST API)
 * Works on Vercel, GitHub Pages, AND VS Code Live Server!
 */

const SUPABASE_REST_URL = 'https://kzajilltmfbpojfnqhdl.supabase.co/rest/v1';
const SUPABASE_KEY = 'sb_publishable_CQiv5kYvNYuMOlrlNDL2xw_80lUZ1rN';

const DB_NAME = 'omngoen_offline_db';
const DB_VERSION = 1;
let db = null;
let isSyncing = false;

function supabaseHeaders(extra = {}) {
    return {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        ...extra
    };
}

function mapTxFromSupabase(row) {
    return {
        id: row.id,
        date: row.date,
        category: row.category,
        amount: Number(row.amount),
        note: row.note || '',
        updatedAt: Number(row.updated_at || 0),
        deleted: Boolean(row.deleted),
        syncStatus: 'synced'
    };
}

function mapTxToSupabase(t) {
    return {
        id: t.id,
        date: t.date,
        category: t.category,
        amount: Number(t.amount),
        note: (t.note || '').slice(0, 50),
        updated_at: Number(t.updatedAt || Date.now()),
        deleted: Boolean(t.deleted)
    };
}

function mapBudgetFromSupabase(row) {
    return {
        category: row.category,
        amountLimit: Number(row.amount_limit || 0),
        updatedAt: Number(row.updated_at || 0),
        syncStatus: 'synced'
    };
}

function mapBudgetToSupabase(b) {
    return {
        category: b.category,
        amount_limit: Number(b.amountLimit || 0),
        updated_at: Number(b.updatedAt || Date.now())
    };
}

function openLocalDB() {
    return new Promise((resolve, reject) => {
        if (db) return resolve(db);
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const d = e.target.result;
            if (!d.objectStoreNames.contains('transactions')) {
                const txStore = d.createObjectStore('transactions', { keyPath: 'id' });
                txStore.createIndex('syncStatus', 'syncStatus', { unique: false });
                txStore.createIndex('date', 'date', { unique: false });
            }
            if (!d.objectStoreNames.contains('budgets')) {
                d.createObjectStore('budgets', { keyPath: 'category' });
            }
            if (!d.objectStoreNames.contains('meta')) {
                d.createObjectStore('meta', { keyPath: 'key' });
            }
        };
        req.onsuccess = (e) => {
            db = e.target.result;
            resolve(db);
        };
        req.onerror = (e) => reject(e.target.error);
    });
}

async function getMeta(key) {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('meta', 'readonly');
        const req = tx.objectStore('meta').get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => resolve(null);
    });
}

async function setMeta(key, value) {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ key, value });
        tx.oncomplete = () => resolve();
    });
}

async function getAllLocalTransactions() {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('transactions', 'readonly');
        const req = tx.objectStore('transactions').getAll();
        req.onsuccess = () => {
            const list = (req.result || []).filter(t => !t.deleted);
            resolve(list);
        };
        req.onerror = () => resolve([]);
    });
}

async function getAllLocalBudgets() {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('budgets', 'readonly');
        const req = tx.objectStore('budgets').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
    });
}

async function saveLocalTransaction(txData) {
    const database = await openLocalDB();
    if (!txData.id) {
        txData.id = crypto.randomUUID
            ? crypto.randomUUID()
            : 'tx_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    txData.updatedAt = Date.now();
    txData.syncStatus = 'pending';
    txData.deleted = Boolean(txData.deleted);

    return new Promise((resolve, reject) => {
        const tx = database.transaction('transactions', 'readwrite');
        tx.objectStore('transactions').put(txData);
        tx.oncomplete = () => {
            triggerSync();
            resolve(txData);
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function saveLocalTransactionsBatch(txList) {
    const database = await openLocalDB();
    const now = Date.now();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('transactions', 'readwrite');
        const store = tx.objectStore('transactions');
        for (const item of txList) {
            if (!item.id) {
                item.id = crypto.randomUUID
                    ? crypto.randomUUID()
                    : 'tx_' + now + '_' + Math.random().toString(36).substr(2, 9);
            }
            item.updatedAt = now;
            item.syncStatus = 'pending';
            item.deleted = false;
            store.put(item);
        }
        tx.oncomplete = () => {
            triggerSync();
            resolve(txList.length);
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function deleteLocalTransaction(id) {
    const database = await openLocalDB();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('transactions', 'readwrite');
        const store = tx.objectStore('transactions');
        const req = store.get(id);
        req.onsuccess = () => {
            const item = req.result;
            if (item) {
                item.deleted = true;
                item.syncStatus = 'pending';
                item.updatedAt = Date.now();
                store.put(item);
            }
        };
        tx.oncomplete = () => {
            triggerSync();
            resolve();
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function saveLocalBudget(category, amountLimit) {
    const database = await openLocalDB();
    const budgetData = {
        category,
        amountLimit: Number(amountLimit),
        updatedAt: Date.now(),
        syncStatus: 'pending'
    };
    return new Promise((resolve, reject) => {
        const tx = database.transaction('budgets', 'readwrite');
        tx.objectStore('budgets').put(budgetData);
        tx.oncomplete = () => {
            triggerSync();
            resolve(budgetData);
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function getPendingItems() {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction(['transactions', 'budgets'], 'readonly');
        const txStore = tx.objectStore('transactions');
        const budgetStore = tx.objectStore('budgets');
        const pendingTx = [];
        const pendingBudgets = [];

        txStore.openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                if (cursor.value.syncStatus === 'pending') {
                    pendingTx.push(cursor.value);
                }
                cursor.continue();
            }
        };

        budgetStore.openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                if (cursor.value.syncStatus === 'pending') {
                    pendingBudgets.push(cursor.value);
                }
                cursor.continue();
            }
        };

        tx.oncomplete = () => resolve({ transactions: pendingTx, budgets: pendingBudgets });
    });
}

async function fetchAllRowsFromSupabase(table, filterQuery) {
    const pageSize = 1000;
    let offset = 0;
    const allRows = [];

    while (true) {
        const url = `${SUPABASE_REST_URL}/${table}?${filterQuery}&limit=${pageSize}&offset=${offset}`;
        const res = await fetch(url, {
            method: 'GET',
            headers: supabaseHeaders()
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`Supabase GET ${table} failed (${res.status}): ${text}`);
        }
        const rows = await res.json();
        allRows.push(...rows);
        if (rows.length < pageSize) break;
        offset += pageSize;
    }
    return allRows;
}

async function upsertToSupabase(table, conflictCol, rows) {
    if (!rows || rows.length === 0) return;
    const batchSize = 100;
    for (let i = 0; i < rows.length; i += batchSize) {
        const chunk = rows.slice(i, i + batchSize);
        const url = `${SUPABASE_REST_URL}/${table}?on_conflict=${conflictCol}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: supabaseHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify(chunk)
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`Supabase UPSERT ${table} failed (${res.status}): ${text}`);
        }
    }
}

async function syncWithServer() {
    if (isSyncing) return;
    if (!navigator.onLine) {
        updateSyncBadge('offline');
        return;
    }

    isSyncing = true;
    updateSyncBadge('syncing');

    try {
        const database = await openLocalDB();
        const lastSyncTime = Number((await getMeta('lastSyncTime')) || 0);
        const pending = await getPendingItems();
        const syncStartTime = Date.now();

        // 1. Push pending local changes to Supabase
        if (pending.transactions.length > 0) {
            await upsertToSupabase('transactions', 'id', pending.transactions.map(mapTxToSupabase));
        }
        if (pending.budgets.length > 0) {
            await upsertToSupabase('budgets', 'category', pending.budgets.map(mapBudgetToSupabase));
        }

        // 2. Pull updates from Supabase
        const txQuery = lastSyncTime === 0
            ? 'select=id,date,category,amount,note,updated_at,deleted&deleted=eq.false&order=date.desc,id.desc'
            : `select=id,date,category,amount,note,updated_at,deleted&updated_at=gt.${lastSyncTime}`;
        const budgetQuery = lastSyncTime === 0
            ? 'select=category,amount_limit,updated_at'
            : `select=category,amount_limit,updated_at&updated_at=gt.${lastSyncTime}`;

        const [remoteTxRows, remoteBudgetRows] = await Promise.all([
            fetchAllRowsFromSupabase('transactions', txQuery),
            fetchAllRowsFromSupabase('budgets', budgetQuery)
        ]);

        // 3. Save to IndexedDB
        const tx = database.transaction(['transactions', 'budgets'], 'readwrite');
        const txStore = tx.objectStore('transactions');
        const budgetStore = tx.objectStore('budgets');

        pending.transactions.forEach(t => {
            t.syncStatus = 'synced';
            txStore.put(t);
        });
        pending.budgets.forEach(b => {
            b.syncStatus = 'synced';
            budgetStore.put(b);
        });

        remoteTxRows.forEach(row => txStore.put(mapTxFromSupabase(row)));
        remoteBudgetRows.forEach(row => budgetStore.put(mapBudgetFromSupabase(row)));

        await new Promise(r => { tx.oncomplete = r; });
        await setMeta('lastSyncTime', syncStartTime);

        updateSyncBadge('online');
        window.dispatchEvent(new CustomEvent('omngoen:synced'));
    } catch (err) {
        console.warn('Sync failed (will retry):', err);
        updateSyncBadge('offline');
    } finally {
        isSyncing = false;
    }
}

function triggerSync() {
    if (navigator.onLine) {
        syncWithServer();
    } else {
        updateSyncBadge('offline');
    }
}

function updateSyncBadge(status) {
    const badge = document.getElementById('sync-status-badge');
    if (!badge) return;
    if (status === 'online') {
        badge.className = 'sync-badge sync-online';
        badge.innerHTML = '<span class="sync-dot dot-online"></span> <span class="sync-text">ออนไลน์ (ซิงค์แล้ว)</span>';
    } else if (status === 'syncing') {
        badge.className = 'sync-badge sync-syncing';
        badge.innerHTML = '<span class="sync-dot dot-syncing"></span> <span class="sync-text">กำลังซิงค์...</span>';
    } else {
        badge.className = 'sync-badge sync-offline';
        badge.innerHTML = '<span class="sync-dot dot-offline"></span> <span class="sync-text">ออฟไลน์ (เซฟในเครื่อง)</span>';
    }
}

window.addEventListener('online', () => {
    updateSyncBadge('syncing');
    syncWithServer();
});

window.addEventListener('offline', () => {
    updateSyncBadge('offline');
});

function isAutoSyncEnabled() {
    try {
        const raw = localStorage.getItem('hengheng_settings');
        if (!raw) return true;
        const parsed = JSON.parse(raw);
        return parsed.autoSync !== false;
    } catch (_) {
        return true;
    }
}

setInterval(() => {
    if (navigator.onLine && isAutoSyncEnabled()) syncWithServer();
}, 25000);

openLocalDB().then(() => {
    if (navigator.onLine) {
        syncWithServer();
    } else {
        updateSyncBadge('offline');
    }
});

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').then(reg => {
            console.log('OmNgoen PWA ServiceWorker registered:', reg.scope);
        }).catch(err => {
            console.log('SW registration error:', err);
        });
    });
}
