(() => {
  'use strict';
  const saveKey = 'lv-logistics-save';
  const storeName = 'saves';
  let database;

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage can be restricted for private or local-file sessions.
    }
  }

  function open() {
    database ??= new Promise(resolve => {
      const request = indexedDB.open('locovizor', 1);
      const timeout = setTimeout(() => resolve(null), 1000);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        clearTimeout(timeout);
        resolve(db);
      };
      request.onerror = request.onblocked = () => {
        clearTimeout(timeout);
        resolve(null);
      };
    }).catch(() => null);
    return database;
  }

  async function loadGame(accept) {
    const local = read(saveKey);
    const backup = accept(local) ? local : null;
    try {
      const db = await open();
      if (!db) return backup;
      const primary = await new Promise(resolve => {
        const request = db.transaction(storeName).objectStore(storeName).get(saveKey);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
      return accept(primary) && primary.savedAt >= (backup?.savedAt ?? 0) ? primary : backup;
    } catch {
      return backup;
    }
  }

  function saveGame(data) {
    const backup = read(saveKey);
    if (!(backup?.savedAt > data.savedAt)) write(saveKey, data);
    // The synchronous backup also covers a tab closed before the IDB transaction commits.
    void open().then(db => {
      if (!db) return;
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      const request = store.get(saveKey);
      request.onsuccess = () => {
        if (!(request.result?.savedAt > data.savedAt)) store.put(data, saveKey);
      };
    }).catch(() => {});
  }

  window.LVStorage = {read, write, loadGame, saveGame};
})();
