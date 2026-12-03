'use strict';

const LTB_DB_NAME = 'ltb-sammlung';
const LTB_DB_VER = 1;
const LTB_STORE = 'baende';
const LTB_MAX_PHOTO_BYTES = 300 * 1024;
const LTB_PHOTO_TARGET = 200 * 1024;
const LTB_PHOTO_MAX_KANTE = 1200;

function ltbOpenDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LTB_DB_NAME, LTB_DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LTB_STORE)) {
        const st = db.createObjectStore(LTB_STORE, { keyPath: 'id' });
        st.createIndex('schluessel', 'schluessel', { unique: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function ltbTx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LTB_STORE, mode);
    const st = tx.objectStore(LTB_STORE);
    const out = fn(st);
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('abgebrochen'));
  });
}

async function ltbAlle() {
  const db = await ltbOpenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LTB_STORE, 'readonly');
    const req = tx.objectStore(LTB_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function ltbSpeichern(band) {
  const db = await ltbOpenDb();
  await ltbTx(db, 'readwrite', st => st.put(band));
  return band;
}

async function ltbLoeschen(id) {
  const db = await ltbOpenDb();
  await ltbTx(db, 'readwrite', st => st.delete(id));
}

async function ltbLeeren() {
  const db = await ltbOpenDb();
  await ltbTx(db, 'readwrite', st => st.clear());
}

function ltbNormNummer(n) {
  const s = String(n || '').trim();
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  return s;
}

function ltbSchluessel(reiheCode, nummer) {
  return reiheCode + '::' + ltbNormNummer(nummer);
}

async function ltbFinden(reiheCode, nummer) {
  const alle = await ltbAlle();
  const key = ltbSchluessel(reiheCode, nummer);
  return alle.find(b => b.schluessel === key) || null;
}

function ltbId() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function ltbBlobZuDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function ltbDataUrlZuBlob(dataUrl) {
  const [kopf, data] = String(dataUrl).split(',');
  const mime = (kopf.match(/data:([^;]+)/) || [, 'application/octet-stream'])[1];
  const bin = atob(data);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function ltbFotoBegrenzen(datei) {
  const raw = datei instanceof Blob ? datei : new Blob([datei]);
  const bmp = await createImageBitmap(raw);
  const kante = Math.max(bmp.width, bmp.height);
  const skala = kante > LTB_PHOTO_MAX_KANTE ? LTB_PHOTO_MAX_KANTE / kante : 1;
  const w = Math.max(1, Math.round(bmp.width * skala));
  const h = Math.max(1, Math.round(bmp.height * skala));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close && bmp.close();

  async function alsJpeg(q) {
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', q));
    return blob;
  }
  let q = 0.82;
  let out = await alsJpeg(q);
  while (out && out.size > LTB_PHOTO_TARGET && q > 0.45) {
    q -= 0.12;
    out = await alsJpeg(q);
  }
  if (out && out.size > LTB_MAX_PHOTO_BYTES) {
    // Letzter Versuch: kleinere Kante
    const faktor = Math.sqrt(LTB_PHOTO_TARGET / out.size);
    const w2 = Math.max(1, Math.round(w * Math.min(1, faktor)));
    const h2 = Math.max(1, Math.round(h * Math.min(1, faktor)));
    canvas.width = w2;
    canvas.height = h2;
    const bmp2 = await createImageBitmap(raw);
    ctx.drawImage(bmp2, 0, 0, w2, h2);
    bmp2.close && bmp2.close();
    out = await alsJpeg(0.7);
  }
  if (!out) throw new Error('Foto konnte nicht verarbeitet werden.');
  if (out.size > LTB_MAX_PHOTO_BYTES) {
    // extrem: nochmals stärker komprimieren
    out = await alsJpeg(0.4);
  }
  return out;
}

async function ltbExportObjekt(baende) {
  const liste = [];
  for (const b of baende) {
    const kopie = { ...b };
    if (b.coverBlob instanceof Blob) {
      kopie.coverDataUrl = await ltbBlobZuDataUrl(b.coverBlob);
    }
    delete kopie.coverBlob;
    delete kopie.coverObjectUrl;
    liste.push(kopie);
  }
  return {
    typ: 'ltb-sicherung',
    version: 2, // v4: zusätzliche Felder zustand, notiz, kaufdatum, preis, kaufort, anzahl, bewertung
    app: 'v4',
    exportiertAm: new Date().toISOString(),
    baende: liste
  };
}

async function ltbImportObjekt(obj, ersetzen) {
  if (!obj || obj.typ !== 'ltb-sicherung' || !Array.isArray(obj.baende)) {
    throw new Error('Das ist keine gültige LTB-Sicherungsdatei.');
  }
  if (ersetzen) await ltbLeeren();
  const vorhandene = ersetzen ? [] : await ltbAlle();
  const keys = new Set(vorhandene.map(b => b.schluessel));
  let dazu = 0;
  for (const roh of obj.baende) {
    const band = { ...roh };
    if (band.coverDataUrl && !band.coverBlob) {
      try { band.coverBlob = ltbDataUrlZuBlob(band.coverDataUrl); } catch (_) { /* ignorieren */ }
    }
    delete band.coverDataUrl;
    delete band.coverObjectUrl;
    if (!band.id) band.id = ltbId();
    if (!band.schluessel) band.schluessel = ltbSchluessel(band.reiheCode, band.nummer);
    if (keys.has(band.schluessel)) continue;
    await ltbSpeichern(band);
    keys.add(band.schluessel);
    dazu += 1;
  }
  return dazu;
}
