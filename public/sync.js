/**
 * omngoen - Offline-First Sync Engine (IndexedDB + Direct Supabase REST API)
 * Works on Vercel, GitHub Pages, AND VS Code Live Server!
 */

const SUPABASE_REST_URL = 'https://kzajilltmfbpojfnqhdl.supabase.co/rest/v1';
const SUPABASE_KEY = 'sb_publishable_CQiv5kYvNYuMOlrlNDL2xw_80lUZ1rN';

const DB_NAME = 'omngoen_offline_db';
const DB_VERSION = 3;
let db = null;
let isSyncing = false;
window.plannerTableMissing = false;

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

function mapPlannerFromSupabase(row) {
    return {
        id: row.id,
        type: row.type || 'homework',
        subject: row.subject || '',
        title: row.title || '',
        date: row.date || '',
        time: row.time || (row.type === 'homework' ? '23:59' : '09:00'),
        priority: row.priority || 'normal',
        note: row.note || '',
        done: Boolean(row.done),
        createdAt: Number(row.created_at || row.updated_at || 0),
        updatedAt: Number(row.updated_at || 0),
        deleted: Boolean(row.deleted),
        syncStatus: 'synced'
    };
}

function mapPlannerToSupabase(p) {
    return {
        id: p.id,
        type: p.type || 'homework',
        subject: (p.subject || '').slice(0, 60),
        title: (p.title || '').slice(0, 120),
        date: p.date || '',
        time: p.time || '23:59',
        priority: p.priority || 'normal',
        note: p.note || '',
        done: Boolean(p.done),
        created_at: Number(p.createdAt || p.updatedAt || Date.now()),
        updated_at: Number(p.updatedAt || Date.now()),
        deleted: Boolean(p.deleted)
    };
}

function mapCategoryFromSupabase(row) {
    return {
        code: row.code,
        name: row.name || row.code,
        icon: row.icon || 'ðŸ·ï¸',
        type: row.type === 'income' ? 'income' : 'expense',
        builtin: Boolean(row.builtin),
        updatedAt: Number(row.updated_at || 0),
        deleted: Boolean(row.deleted),
        syncStatus: 'synced'
    };
}

function mapCategoryToSupabase(c) {
    return {
        code: c.code,
        name: (c.name || '').slice(0, 40),
        icon: (c.icon || 'ðŸ·ï¸').slice(0, 8),
        type: c.type === 'income' ? 'income' : 'expense',
        builtin: Boolean(c.builtin),
        updated_at: Number(c.updatedAt || Date.now()),
        deleted: Boolean(c.deleted)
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
            if (!d.objectStoreNames.contains('planner_items')) {
                const plStore = d.createObjectStore('planner_items', { keyPath: 'id' });
                plStore.createIndex('syncStatus', 'syncStatus', { unique: false });
            }
            if (!d.objectStoreNames.contains('categories')) {
                const catStore = d.createObjectStore('categories', { keyPath: 'code' });
                catStore.createIndex('syncStatus', 'syncStatus', { unique: false });
            }
            if (!d.objectStoreNames.contains('meta')) {
                d.createObjectStore('meta', { keyPath: 'key' });
            }
        };
        req.onsuccess = (e) => {
            db = e.target.result;
            db.onversionchange = () => {
                db.close();
                db = null;
            };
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

let plannerMigrationPromise = null;
async function migratePlannerFromLocalStorage() {
    if (plannerMigrationPromise) return plannerMigrationPromise;
    plannerMigrationPromise = (async () => {
        try {
            const raw = localStorage.getItem('hengheng_planner_items');
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed) || parsed.length === 0) {
                localStorage.removeItem('hengheng_planner_items');
                return;
            }
            const database = await openLocalDB();
            await new Promise((resolve, reject) => {
                const tx = database.transaction('planner_items', 'readwrite');
                const store = tx.objectStore('planner_items');
                for (const it of parsed) {
                    if (!it || !it.id) continue;
                    store.put({
                        ...it,
                        syncStatus: 'pending',
                        deleted: Boolean(it.deleted),
                        updatedAt: Number(it.updatedAt || Date.now())
                    });
                }
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            localStorage.removeItem('hengheng_planner_items');
        } catch (_) {}
    })();
    return plannerMigrationPromise;
}

async function getAllLocalPlannerItems() {
    await migratePlannerFromLocalStorage();
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('planner_items', 'readonly');
        const req = tx.objectStore('planner_items').getAll();
        req.onsuccess = () => {
            const list = (req.result || []).filter(p => !p.deleted);
            resolve(list);
        };
        req.onerror = () => resolve([]);
    });
}

async function saveLocalPlannerItem(itemData) {
    const database = await openLocalDB();
    if (!itemData.id) {
        itemData.id = crypto.randomUUID
            ? crypto.randomUUID()
            : 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
    }
    itemData.createdAt = Number(itemData.createdAt || Date.now());
    itemData.updatedAt = Date.now();
    itemData.syncStatus = 'pending';
    itemData.deleted = Boolean(itemData.deleted);

    return new Promise((resolve, reject) => {
        const tx = database.transaction('planner_items', 'readwrite');
        tx.objectStore('planner_items').put(itemData);
        tx.oncomplete = () => {
            triggerSync();
            resolve(itemData);
        };
        tx.onerror = () => reject(tx.error);
    });
}


async function saveLocalPlannerItemsBatch(itemList) {
    const database = await openLocalDB();
    const now = Date.now();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('planner_items', 'readwrite');
        const store = tx.objectStore('planner_items');
        for (const it of itemList) {
            if (!it || !it.title || !it.date) continue;
            store.put({
                id: it.id || ('pl_' + now + '_' + Math.random().toString(36).slice(2, 7)),
                type: it.type || 'homework',
                subject: it.subject || '',
                title: it.title,
                date: it.date,
                time: it.time || (it.type === 'homework' ? '23:59' : '09:00'),
                priority: it.priority || 'normal',
                note: it.note || '',
                done: Boolean(it.done),
                createdAt: Number(it.createdAt || now),
                updatedAt: now,
                deleted: false,
                syncStatus: 'pending'
            });
        }
        tx.oncomplete = () => {
            triggerSync();
            resolve();
        };
        tx.onerror = () => reject(tx.error);
    });
}


async function deleteLocalPlannerItem(id) {
    return deleteLocalPlannerItemsBatch([id]);
}

async function deleteLocalPlannerItemsBatch(ids) {
    if (!ids || ids.length === 0) return;
    const database = await openLocalDB();
    const now = Date.now();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('planner_items', 'readwrite');
        const store = tx.objectStore('planner_items');
        for (const id of ids) {
            const req = store.get(id);
            req.onsuccess = () => {
                const item = req.result;
                if (item) {
                    item.deleted = true;
                    item.syncStatus = 'pending';
                    item.updatedAt = now;
                    store.put(item);
                }
            };
        }
        tx.oncomplete = () => {
            triggerSync();
            resolve();
        };
        tx.onerror = () => reject(tx.error);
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
    return deleteLocalTransactionsBatch([id]);
}

async function deleteLocalTransactionsBatch(ids) {
    if (!ids || ids.length === 0) return;
    const database = await openLocalDB();
    const now = Date.now();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('transactions', 'readwrite');
        const store = tx.objectStore('transactions');
        for (const id of ids) {
            const req = store.get(id);
            req.onsuccess = () => {
                const item = req.result;
                if (item) {
                    item.deleted = true;
                    item.syncStatus = 'pending';
                    item.updatedAt = now;
                    store.put(item);
                }
            };
        }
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

async function refreshCategoriesLocalStorageMirror() {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction('categories', 'readonly');
        const req = tx.objectStore('categories').getAll();
        req.onsuccess = () => {
            const list = (req.result || []).filter(c => !c.deleted);
            if (list.length > 0) {
                localStorage.setItem('hengheng_categories', JSON.stringify(list));
            }
            resolve(list);
        };
        req.onerror = () => resolve([]);
    });
}

let catMigrationDone = false;
async function migrateCategoriesFromLocalStorage() {
    if (catMigrationDone) return;
    catMigrationDone = true;
    try {
        const raw = localStorage.getItem('hengheng_categories');
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        const database = await openLocalDB();
        const existing = await new Promise((resolve) => {
            const tx = database.transaction('categories', 'readonly');
            const req = tx.objectStore('categories').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        });
        if (existing.length > 0) return;
        await new Promise((resolve, reject) => {
            const tx = database.transaction('categories', 'readwrite');
            const store = tx.objectStore('categories');
            const now = Date.now();
            for (const c of parsed) {
                if (!c || !c.code) continue;
                store.put({
                    code: c.code,
                    name: c.name || c.code,
                    icon: c.icon || 'ðŸ·ï¸',
                    type: c.type === 'income' ? 'income' : 'expense',
                    builtin: Boolean(c.builtin),
                    updatedAt: Number(c.updatedAt || now),
                    deleted: false,
                    syncStatus: 'pending'
                });
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (_) {}
}

async function saveLocalCategory(catData) {
    const database = await openLocalDB();
    const row = {
        code: catData.code,
        name: catData.name,
        icon: catData.icon || 'ðŸ·ï¸',
        type: catData.type === 'income' ? 'income' : 'expense',
        builtin: Boolean(catData.builtin),
        updatedAt: Date.now(),
        deleted: Boolean(catData.deleted),
        syncStatus: 'pending'
    };
    return new Promise((resolve, reject) => {
        const tx = database.transaction('categories', 'readwrite');
        tx.objectStore('categories').put(row);
        tx.oncomplete = async () => {
            await refreshCategoriesLocalStorageMirror();
            triggerSync();
            resolve(row);
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function deleteLocalCategory(code) {
    const database = await openLocalDB();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('categories', 'readwrite');
        const store = tx.objectStore('categories');
        const req = store.get(code);
        req.onsuccess = () => {
            const item = req.result;
            if (item) {
                item.deleted = true;
                item.syncStatus = 'pending';
                item.updatedAt = Date.now();
                store.put(item);
            } else {
                store.put({
                    code,
                    name: code,
                    icon: 'ðŸ·ï¸',
                    type: 'expense',
                    builtin: false,
                    deleted: true,
                    syncStatus: 'pending',
                    updatedAt: Date.now()
                });
            }
        };
        tx.oncomplete = async () => {
            await refreshCategoriesLocalStorageMirror();
            triggerSync();
            resolve();
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function saveLocalCategoriesBatch(catList) {
    const database = await openLocalDB();
    const now = Date.now();
    return new Promise((resolve, reject) => {
        const tx = database.transaction('categories', 'readwrite');
        const store = tx.objectStore('categories');
        for (const c of catList) {
            if (!c || !c.code) continue;
            store.put({
                code: c.code,
                name: c.name || c.code,
                icon: c.icon || 'ðŸ·ï¸',
                type: c.type === 'income' ? 'income' : 'expense',
                builtin: Boolean(c.builtin),
                updatedAt: now,
                deleted: Boolean(c.deleted),
                syncStatus: 'pending'
            });
        }
        tx.oncomplete = async () => {
            await refreshCategoriesLocalStorageMirror();
            triggerSync();
            resolve();
        };
        tx.onerror = () => reject(tx.error);
    });
}

async function getPendingItems() {
    const database = await openLocalDB();
    return new Promise((resolve) => {
        const tx = database.transaction(['transactions', 'budgets', 'planner_items', 'categories'], 'readonly');
        const txStore = tx.objectStore('transactions');
        const budgetStore = tx.objectStore('budgets');
        const plannerStore = tx.objectStore('planner_items');
        const catStore = tx.objectStore('categories');
        const pendingTx = [];
        const pendingBudgets = [];
        const pendingPlanner = [];
        const pendingCategories = [];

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

        plannerStore.openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                if (cursor.value.syncStatus === 'pending') {
                    pendingPlanner.push(cursor.value);
                }
                cursor.continue();
            }
        };

        catStore.openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                if (cursor.value.syncStatus === 'pending') {
                    pendingCategories.push(cursor.value);
                }
                cursor.continue();
            }
        };

        tx.oncomplete = () => resolve({
            transactions: pendingTx,
            budgets: pendingBudgets,
            plannerItems: pendingPlanner,
            categories: pendingCategories
        });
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

        // 3. Save transactions & budgets to IndexedDB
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

        // 4. Sync planner_items gracefully (so missing Supabase table won't break main sync)
        try {
            await migratePlannerFromLocalStorage();
            const lastPlannerSyncTime = Number((await getMeta('lastPlannerSyncTime')) || 0);
            if (pending.plannerItems.length > 0) {
                await upsertToSupabase('planner_items', 'id', pending.plannerItems.map(mapPlannerToSupabase));
            }
            const plannerQuery = lastPlannerSyncTime === 0
                ? 'select=id,type,subject,title,date,time,priority,note,done,created_at,updated_at,deleted&deleted=eq.false'
                : `select=id,type,subject,title,date,time,priority,note,done,created_at,updated_at,deleted&updated_at=gt.${lastPlannerSyncTime}`;
            const remotePlannerRows = await fetchAllRowsFromSupabase('planner_items', plannerQuery);

            const pTx = database.transaction('planner_items', 'readwrite');
            const pStore = pTx.objectStore('planner_items');
            pending.plannerItems.forEach(p => {
                p.syncStatus = 'synced';
                pStore.put(p);
            });
            remotePlannerRows.forEach(row => pStore.put(mapPlannerFromSupabase(row)));
            await new Promise(r => { pTx.oncomplete = r; });
            await setMeta('lastPlannerSyncTime', syncStartTime);
            window.plannerTableMissing = false;
        } catch (plannerErr) {
            console.warn('Planner cloud sync skipped:', plannerErr.message);
            if (String(plannerErr.message || '').includes('404') || String(plannerErr.message || '').includes('PGRST205')) {
                window.plannerTableMissing = true;
            }
        }

        // 5. Sync categories gracefully
        try {
            await migrateCategoriesFromLocalStorage();
            const lastCategorySyncTime = Number((await getMeta('lastCategorySyncTime')) || 0);
            if (pending.categories && pending.categories.length > 0) {
                await upsertToSupabase('categories', 'code', pending.categories.map(mapCategoryToSupabase));
            }
            const catQuery = lastCategorySyncTime === 0
                ? 'select=code,name,icon,type,builtin,updated_at,deleted&deleted=eq.false'
                : `select=code,name,icon,type,builtin,updated_at,deleted&updated_at=gt.${lastCategorySyncTime}`;
            const remoteCatRows = await fetchAllRowsFromSupabase('categories', catQuery);

            const cTx = database.transaction('categories', 'readwrite');
            const cStore = cTx.objectStore('categories');
            (pending.categories || []).forEach(c => {
                c.syncStatus = 'synced';
                cStore.put(c);
            });
            remoteCatRows.forEach(row => cStore.put(mapCategoryFromSupabase(row)));
            await new Promise(r => { cTx.oncomplete = r; });
            await refreshCategoriesLocalStorageMirror();
            await setMeta('lastCategorySyncTime', syncStartTime);
        } catch (catErr) {
            console.warn('Category cloud sync skipped:', catErr.message);
        }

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
        badge.innerHTML = '<span class="sync-dot dot-online"></span> <span class="sync-text">à¸­à¸­à¸™à¹„à¸¥à¸™à¹Œ (à¸‹à¸´à¸‡à¸„à¹Œà¹à¸¥à¹‰à¸§)</span>';
    } else if (status === 'syncing') {
        badge.className = 'sync-badge sync-syncing';
        badge.innerHTML = '<span class="sync-dot dot-syncing"></span> <span class="sync-text">à¸à¸³à¸¥à¸±à¸‡à¸‹à¸´à¸‡à¸„à¹Œ...</span>';
    } else {
        badge.className = 'sync-badge sync-offline';
        badge.innerHTML = '<span class="sync-dot dot-offline"></span> <span class="sync-text">à¸­à¸­à¸Ÿà¹„à¸¥à¸™à¹Œ (à¹€à¸‹à¸Ÿà¹ƒà¸™à¹€à¸„à¸£à¸·à¹ˆà¸­à¸‡)</span>';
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
