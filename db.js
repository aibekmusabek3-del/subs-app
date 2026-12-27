/* Хранилище подписок: IndexedDB с резервным сохранением в localStorage */
(() => {
  const DB_NAME = 'subs-app-db';
  const DB_VER = 1;
  const STORE = 'subs';
  const META_KEY = 'subs-app-meta-v1';
  const LS_FALLBACK_KEY = 'subs-app-items-v1';

  const DEFAULT_META = {
    surface: 'matte',
    seeded: false,
    notifyEnabled: false
  };

  const DEFAULT_SUBS = [
    {
      name: 'Spotify',
      date: '',
      leadDays: 0,
      cycle: 'monthly',
      price: '',
      currency: '₸',
      note: 'Музыка — укажи дату напоминания',
      active: true
    },
    {
      name: 'Antigravity',
      date: '',
      leadDays: 0,
      cycle: 'monthly',
      price: '',
      currency: '$',
      note: 'ИИ-инструмент — укажи дату напоминания',
      active: true
    },
    {
      name: 'Tele2',
      date: '',
      leadDays: 0,
      cycle: 'monthly',
      price: '',
      currency: '₸',
      note: 'Связь — укажи дату списания тарифа',
      active: true
    }
  ];

  let dbPromise = null;

  function makeId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'sub-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function normalizeSub(raw) {
    const now = Date.now();
    const validCycles = ['none', 'monthly', 'yearly'];
    const validCurr = ['₸', '$', '₽', '€'];
    const lead = [0, 1, 3, 7].includes(Number(raw.leadDays)) ? Number(raw.leadDays) : 0;
    const dateStr = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : makeId(),
      name: String(raw.name || '').trim().slice(0, 80) || 'Без названия',
      date: dateStr,
      leadDays: lead,
      cycle: validCycles.includes(raw.cycle) ? raw.cycle : 'monthly',
      price: raw.price === '' || raw.price == null || isNaN(Number(raw.price)) ? '' : String(Math.max(0, Number(raw.price))),
      currency: validCurr.includes(raw.currency) ? raw.currency : '₸',
      note: String(raw.note || '').trim().slice(0, 300),
      active: raw.active !== false,
      lastNotified: typeof raw.lastNotified === 'string' ? raw.lastNotified : '',
      createdAt: Number(raw.createdAt) || now,
      updatedAt: Number(raw.updatedAt) || now
    };
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function getMeta() {
    try {
      const parsed = JSON.parse(localStorage.getItem(META_KEY) || '{}');
      return { ...DEFAULT_META, ...parsed };
    } catch {
      return { ...DEFAULT_META };
    }
  }

  function saveMeta(patch) {
    const next = { ...getMeta(), ...patch };
    try { localStorage.setItem(META_KEY, JSON.stringify(next)); } catch {}
    return next;
  }

  async function getAll() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => resolve((req.result || []).map(normalizeSub));
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        const arr = JSON.parse(localStorage.getItem(LS_FALLBACK_KEY) || '[]');
        return Array.isArray(arr) ? arr.map(normalizeSub) : [];
      } catch {
        return [];
      }
    }
  }

  async function put(item) {
    const clean = normalizeSub({ ...item, updatedAt: Date.now() });
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(clean);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      const list = await getAll();
      const idx = list.findIndex((x) => x.id === clean.id);
      if (idx >= 0) list[idx] = clean; else list.push(clean);
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(list));
    }
    return clean;
  }

  async function remove(id) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      const list = (await getAll()).filter((x) => x.id !== id);
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(list));
    }
  }

  async function replaceAll(items) {
    const clean = items.map(normalizeSub);
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        store.clear();
        for (const it of clean) store.put(it);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(clean));
    }
    return clean;
  }

  async function ensureSeeded() {
    const meta = getMeta();
    let list = await getAll();
    if (!meta.seeded && list.length === 0) {
      const now = Date.now();
      for (let i = 0; i < DEFAULT_SUBS.length; i++) {
        await put({ ...DEFAULT_SUBS[i], createdAt: now + i });
      }
      saveMeta({ seeded: true });
      list = await getAll();
    } else if (!meta.seeded) {
      saveMeta({ seeded: true });
    }
    return list;
  }

  window.SubsDB = {
    DEFAULT_SUBS,
    normalizeSub,
    getMeta,
    saveMeta,
    getAll,
    put,
    remove,
    replaceAll,
    ensureSeeded
  };
})();
