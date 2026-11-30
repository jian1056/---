/* 轻账 · 本地图片库
   图片不进入 localStorage，只存 IndexedDB。
   同一张图按内容哈希只保存一份原图 + 一份缩略图。
*/
(function () {
  const QZ = (window.QZ = window.QZ || {});
  const DB_NAME = "qz_media_v1";
  const STORE = "assets";
  let dbPromise = null;
  const urlCache = new Map();
  const urlPromises = new Map();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) { reject(new Error("当前浏览器不支持本地图片库")); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("图片库打开失败"));
    });
    return dbPromise;
  }
  async function tx(mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      try { result = fn(store); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error || new Error("图片库存取失败"));
    });
  }
  async function hashBuffer(buffer) {
    if (window.crypto && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", buffer);
      return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
    }
    const bytes = new Uint8Array(buffer);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
    return "fnv_" + (h >>> 0).toString(16);
  }
  function loadImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).catch(() => loadImageElement(file));
    }
    return loadImageElement(file);
  }
  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("图片无法读取")); };
      img.src = url;
    });
  }
  function canvasBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }
  async function makeBlob(img, max, quality) {
    const w = img.width || img.naturalWidth;
    const h = img.height || img.naturalHeight;
    const scale = Math.min(1, max / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fffdf7"; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    const blob = await canvasBlob(canvas, "image/jpeg", quality);
    return { blob, width: cw, height: ch };
  }
  async function putFile(file) {
    if (!file || !/^image\//i.test(file.type || "")) throw new Error("请选择图片文件");
    const src = await file.arrayBuffer();
    const id = await hashBuffer(src);
    const existing = await getAsset(id);
    if (existing) return existing;
    const img = await loadImage(file);
    const full = await makeBlob(img, 1600, 0.82);
    const thumb = await makeBlob(img, 320, 0.78);
    if (!full.blob || !thumb.blob) throw new Error("图片压缩失败");
    const asset = {
      id,
      full: full.blob,
      thumb: thumb.blob,
      width: full.width,
      height: full.height,
      originalName: file.name || "凭证",
      originalSize: file.size || src.byteLength,
      createdAt: new Date().toISOString()
    };
    await tx("readwrite", store => store.put(asset));
    return asset;
  }
  async function getAsset(id) {
    if (!id) return null;
    return new Promise((resolve, reject) => {
      openDB().then(db => {
        const t = db.transaction(STORE, "readonly");
        const req = t.objectStore(STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      }).catch(reject);
    });
  }
  async function deleteAsset(id) {
    if (!id) return;
    const urls = urlCache.get(id);
    if (urls) {
      Object.values(urls).forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
      urlCache.delete(id);
    }
    await tx("readwrite", store => store.delete(id));
  }
  async function clearAll() {
    for (const [id, urls] of urlCache.entries()) {
      Object.values(urls).forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    }
    urlCache.clear();
    await tx("readwrite", store => store.clear());
  }
  async function getURL(id, thumb) {
    const key = id + (thumb ? ":t" : ":f");
    if (urlPromises.has(key)) return urlPromises.get(key);
    const p = (async () => {
      const asset = await getAsset(id);
      if (!asset) return "";
      const urls = urlCache.get(id) || {};
      const which = thumb ? "thumb" : "full";
      if (!urls[which]) urls[which] = URL.createObjectURL(asset[which]);
      urlCache.set(id, urls);
      return urls[which];
    })();
    urlPromises.set(key, p);
    return p;
  }
  async function hydrate(root) {
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll("[data-asset-id]"));
    for (const el of nodes) {
      const id = el.getAttribute("data-asset-id");
      try {
        const url = await getURL(id, el.getAttribute("data-asset-thumb") !== "0");
        if (url) {
          if (el.tagName === "IMG") el.src = url;
          else el.style.backgroundImage = 'url("' + url + '")';
        }
      } catch (e) {}
    }
  }
  async function cleanup(imageIds) {
    const ids = Array.from(new Set((imageIds || []).filter(Boolean)));
    for (const id of ids) {
      const asset = await getAsset(id);
      if (asset) await deleteAsset(id);
    }
  }

  QZ.media = {
    supported: "indexedDB" in window,
    putFile, getAsset, deleteAsset, clearAll, getURL, hydrate, cleanup
  };
})();
