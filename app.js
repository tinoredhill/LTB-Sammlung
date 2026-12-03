'use strict';

const SORT_LABEL = {
  'nummer-auf': 'Nr. ↑',
  'nummer-ab': 'Nr. ↓',
  'jahr-auf': 'Jahr ↑',
  'jahr-ab': 'Jahr ↓',
  'titel-auf': 'Titel ↑',
  'titel-ab': 'Titel ↓'
};

const GRUPPE_LABEL = {
  kern: 'Kernreihen',
  sonderband: 'Sonderbände',
  neuauflage: 'Neuauflagen',
  ecomic: 'eComics',
  weitere: 'Weitere'
};

let INDEX = { reihen: [], baende: [], coverBasis: '' };
let SAMMLUNG = [];
let SORT = 'nummer-auf';
let SUCHE = '';
let VIEW = 'galerie';
let manuellOffen = false;
let coverDatei = null;
let indexBereit = Promise.resolve();

function $(id) { return document.getElementById(id); }

function coverUrl(pfad) {
  if (!pfad) return '';
  if (/^https?:/i.test(pfad)) return pfad;
  return (INDEX.coverBasis || '') + pfad;
}

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function reiheVonCode(code) {
  return INDEX.reihen.find(r => r.code === code) || { code, name: code, anzahl: 0 };
}

function nummerSortWert(n) {
  const s = String(n || '');
  if (s.includes('-') && /^\d+/.test(s)) {
    const [a, b = ''] = s.split('-', 2);
    const bz = parseInt((b.match(/\d+/) || ['0'])[0], 10);
    return [parseInt(a, 10) || 0, bz, b];
  }
  const z = parseInt((s.match(/\d+/) || ['0'])[0], 10) || 0;
  const suf = s.replace(/[0-9]/g, '');
  return [z, 0, suf];
}

function vergleichNummer(a, b) {
  const va = nummerSortWert(a.nummer);
  const vb = nummerSortWert(b.nummer);
  if (va[0] !== vb[0]) return va[0] - vb[0];
  if (va[1] !== vb[1]) return va[1] - vb[1];
  return String(va[2]).localeCompare(String(vb[2]), 'de') || String(a.nummer).localeCompare(String(b.nummer), 'de');
}

function sortiere(liste) {
  const arr = liste.slice();
  const [feld, richtung] = SORT.split('-');
  const dir = richtung === 'ab' ? -1 : 1;
  arr.sort((a, b) => {
    let c = 0;
    if (feld === 'nummer') c = vergleichNummer(a, b);
    else if (feld === 'jahr') c = (a.jahr || 0) - (b.jahr || 0) || vergleichNummer(a, b);
    else {
      const ta = (a.titel || '').toLocaleLowerCase('de');
      const tb = (b.titel || '').toLocaleLowerCase('de');
      c = ta.localeCompare(tb, 'de') || vergleichNummer(a, b);
    }
    return c * dir;
  });
  return arr;
}

function filtere(liste) {
  const q = SUCHE.trim().toLocaleLowerCase('de');
  if (!q) return liste;
  return liste.filter(b => {
    return String(b.nummer).toLocaleLowerCase('de').includes(q)
      || (b.titel || '').toLocaleLowerCase('de').includes(q)
      || String(b.jahr || '').includes(q)
      || (b.reiheName || '').toLocaleLowerCase('de').includes(q);
  });
}

function sucheIndex(reiheCode, nummer) {
  const roh = String(nummer || '').trim();
  if (!reiheCode || !roh) return [];
  const norm = ltbNormNummer(roh);
  const treffer = INDEX.baende.filter(b => b.r === reiheCode && (b.n === roh || ltbNormNummer(b.n) === norm));
  // Exakte Nummer zuerst
  treffer.sort((a, b) => (a.n === roh ? 0 : 1) - (b.n === roh ? 0 : 1));
  return treffer;
}

function karteHtml(band) {
  const nr = 'Nr. ' + band.nummer;
  const jahr = band.jahr ? String(band.jahr) : '';
  let bild = '';
  if (band.coverObjectUrl) {
    bild = `<img alt="" src="${esc(band.coverObjectUrl)}">`;
  } else if (band.coverUrl) {
    bild = `<img alt="" src="${esc(band.coverUrl)}" loading="lazy" referrerpolicy="no-referrer">`;
  } else {
    const tt = esc(band.titel || band.reiheName || '');
    bild = `<div class="platz-cover">${tt}</div>`;
  }
  return `<article class="karte" data-testid="band-karte" data-reihe="${esc(band.reiheCode)}" data-nummer="${esc(band.nummer)}" data-id="${esc(band.id)}">
    <div class="cover">${bild}</div>
    <span class="badge-nr">${esc(nr)}</span>
    ${jahr ? `<span class="badge-jahr">${esc(jahr)}</span>` : ''}
  </article>`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function objektUrlsFreigeben() {
  for (const b of SAMMLUNG) {
    if (b.coverObjectUrl) {
      try { URL.revokeObjectURL(b.coverObjectUrl); } catch (_) { /* */ }
      b.coverObjectUrl = '';
    }
  }
}

const _galerieUrls = [];
function baendeMitUrls(liste) {
  while (_galerieUrls.length) {
    try { URL.revokeObjectURL(_galerieUrls.pop()); } catch (_) { /* */ }
  }
  return liste.map(b => {
    const kopie = { ...b };
    if (b.coverBlob instanceof Blob) {
      kopie.coverObjectUrl = URL.createObjectURL(b.coverBlob);
      _galerieUrls.push(kopie.coverObjectUrl);
    }
    return kopie;
  });
}

function maleGalerie() {
  const leer = $('galerieLeer');
  const leerText = $('galerieLeerText');
  const grid = $('galerieGrid');
  const sichtbar = sortiere(filtere(SAMMLUNG));
  const mitUrl = baendeMitUrls(sichtbar);
  if (SAMMLUNG.length === 0) {
    leer.hidden = false;
    leerText.textContent = 'Noch keine Bände. Tippe auf Plus, um den ersten Band zu erfassen.';
    $('leerTipp').hidden = false;
    grid.innerHTML = '';
  } else if (sichtbar.length === 0) {
    leer.hidden = false;
    leerText.textContent = 'Kein Treffer für diese Suche.';
    $('leerTipp').hidden = true;
    grid.innerHTML = '';
  } else {
    leer.hidden = true;
    grid.innerHTML = mitUrl.map(karteHtml).join('');
  }
  maleFortschritt();
}

function prozentText(p) {
  if (p <= 0) return '0 %';
  const r = p < 10 ? Math.round(p * 10) / 10 : Math.round(p);
  return String(r).replace('.', ',').replace(/^0,0$/, '0') + ' %';
}

function maleFortschritt() {
  const n = SAMMLUNG.length;
  $('bandZahl').textContent = n === 1 ? '1 Band' : n + ' Bände';
  const ltbKatalog = INDEX.reihen.find(r => r.code === 'de/LTB');
  const total = ltbKatalog ? ltbKatalog.anzahl : 0;
  const owned = SAMMLUNG.filter(b => b.reiheCode === 'de/LTB').length;
  const pct = total ? Math.min(100, owned * 100 / total) : 0;
  $('fortschrittPct').textContent = prozentText(pct);
  $('fortschrittFill').style.width = (owned && pct < 2 ? 2 : pct) + '%';
  $('fortschrittBar').setAttribute('aria-valuenow', String(Math.round(pct)));
}

function fuelleReihen() {
  const sel = $('feldReihe');
  sel.innerHTML = '';
  let letzte = '';
  for (const r of INDEX.reihen) {
    if (r.gruppe !== letzte) {
      const g = document.createElement('optgroup');
      g.label = GRUPPE_LABEL[r.gruppe] || r.gruppe;
      sel.appendChild(g);
      letzte = r.gruppe;
    }
    const o = document.createElement('option');
    o.value = r.code;
    o.textContent = r.name;
    (sel.lastElementChild || sel).appendChild(o);
  }
  sel.value = 'de/LTB';
}

function setView(name) {
  VIEW = name;
  document.querySelectorAll('.view').forEach(v => {
    v.hidden = v.dataset.view !== name;
  });
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('aktiv', t.dataset.tab === name);
  });
}

function oeffneSheet(welche) {
  $('sheet-' + welche).hidden = false;
}
function schliesseSheet(welche) {
  $('sheet-' + welche).hidden = true;
}

function resetErfassen() {
  $('formErfassen').reset();
  if ($('feldReihe').querySelector('option[value="de/LTB"]')) $('feldReihe').value = 'de/LTB';
  $('indexTreffer').hidden = true;
  $('indexTreffer').innerHTML = '';
  $('doppelWarnung').hidden = true;
  $('keinTreffer').hidden = true;
  $('manuellFelder').hidden = true;
  $('coverVorschau').hidden = true;
  $('coverVorschau').removeAttribute('src');
  $('btnSpeichern').disabled = false;
  manuellOffen = false;
  coverDatei = null;
  nummerModus(false);
}

function nummerModus(buchstaben) {
  const f = $('feldNummer');
  if (buchstaben) {
    f.setAttribute('inputmode', 'text');
    f.removeAttribute('pattern');
    f.setAttribute('autocapitalize', 'characters');
    $('btnBuchstaben').textContent = 'Nur Ziffern (Zahlentastatur)';
  } else {
    f.setAttribute('inputmode', 'numeric');
    f.setAttribute('pattern', '[0-9]*');
    f.setAttribute('autocapitalize', 'off');
    $('btnBuchstaben').textContent = 'Nummer mit Buchstaben oder Bindestrich (z. B. 598A)';
  }
}

async function pruefeEingabe() {
  const reihe = $('feldReihe').value;
  const nummer = $('feldNummer').value.trim();
  const trefferBox = $('indexTreffer');
  const warn = $('doppelWarnung');
  const kein = $('keinTreffer');
  warn.hidden = true;
  trefferBox.hidden = true;
  trefferBox.innerHTML = '';
  kein.hidden = true;
  $('btnSpeichern').disabled = false;
  if (!reihe || !nummer) return;

  const vorhanden = await ltbFinden(reihe, nummer);
  if (vorhanden) {
    warn.hidden = false;
    $('btnSpeichern').disabled = true;
  }

  const treffer = sucheIndex(reihe, nummer);
  if (treffer.length) {
    const t = treffer[0];
    const url = coverUrl(t.c);
    const img = url
      ? `<img alt="" src="${esc(url)}" referrerpolicy="no-referrer">`
      : `<div class="mini-platz">Kein Cover</div>`;
    const titel = t.t || '(kein Titel im Katalog)';
    const jahr = t.j ? String(t.j) : '';
    trefferBox.innerHTML = `${img}<div><p class="t" data-testid="treffer-titel">${esc(titel)}</p>
      <p data-testid="treffer-jahr">${jahr ? esc(jahr) : 'Jahr unbekannt'}</p>
      <p>${esc(reiheVonCode(reihe).name)} ${esc(t.n)}</p></div>`;
    trefferBox.hidden = false;
    trefferBox.dataset.cover = t.c || '';
    trefferBox.dataset.titel = t.t || '';
    trefferBox.dataset.jahr = t.j ? String(t.j) : '';
    trefferBox.dataset.datum = t.d || '';
    trefferBox.dataset.nummer = t.n;
    if (!manuellOffen) {
      if (t.t) $('feldTitel').value = t.t;
      if (t.j) $('feldJahr').value = String(t.j);
    }
  } else {
    kein.hidden = false;
    trefferBox.removeAttribute('data-cover');
    trefferBox.removeAttribute('data-titel');
  }
}

async function speichernErfassen(ev) {
  ev.preventDefault();
  const reiheCode = $('feldReihe').value;
  const nummerEingabe = $('feldNummer').value.trim();
  if (!reiheCode || !nummerEingabe) return;
  const vorhanden = await ltbFinden(reiheCode, nummerEingabe);
  if (vorhanden) {
    $('doppelWarnung').hidden = false;
    $('btnSpeichern').disabled = true;
    return;
  }
  const treffer = sucheIndex(reiheCode, nummerEingabe);
  const t = treffer[0];
  const reihe = reiheVonCode(reiheCode);
  let titel = $('feldTitel').value.trim();
  let jahrRoh = $('feldJahr').value.trim();
  let jahr = jahrRoh && /^\d{4}$/.test(jahrRoh) ? parseInt(jahrRoh, 10) : null;
  let datum = '';
  let cUrl = '';
  let nummer = nummerEingabe;
  let quelle = 'manuell';
  if (t && !manuellOffen) {
    titel = t.t || titel;
    jahr = t.j || jahr;
    datum = t.d || '';
    cUrl = coverUrl(t.c);
    nummer = t.n || nummer;
    quelle = 'index';
  } else if (t) {
    if (!titel) titel = t.t || '';
    if (!jahr) jahr = t.j || null;
    datum = t.d || '';
    if (!cUrl) cUrl = coverUrl(t.c);
    nummer = t.n || nummer;
    quelle = coverDatei ? 'manuell' : 'index';
  }
  const band = {
    id: ltbId(),
    schluessel: ltbSchluessel(reiheCode, nummer),
    reiheCode,
    reiheName: reihe.name,
    nummer,
    titel: titel || '',
    jahr: jahr || null,
    datum,
    coverUrl: cUrl,
    coverBlob: null,
    quelle,
    erfasstAm: new Date().toISOString()
  };
  if (coverDatei) {
    try {
      band.coverBlob = await ltbFotoBegrenzen(coverDatei);
    } catch (err) {
      toast('Das Foto konnte nicht gespeichert werden.');
      return;
    }
  }
  await ltbSpeichern(band);
  await ladenSammlung();
  schliesseSheet('erfassen');
  resetErfassen();
  setView('galerie');
  toast('Band gespeichert.');
}

async function ladenSammlung() {
  objektUrlsFreigeben();
  SAMMLUNG = await ltbAlle();
  maleGalerie();
}

async function exportieren() {
  const obj = await ltbExportObjekt(SAMMLUNG);
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const tag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = 'ltb-sicherung-' + tag + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Sicherung exportiert.');
}

async function importieren(datei) {
  let obj;
  try {
    obj = JSON.parse(await datei.text());
  } catch {
    toast('Die Datei ist kein gültiges JSON.');
    return;
  }
  try {
    const n = await ltbImportObjekt(obj, true);
    await ladenSammlung();
    toast('Sicherung geladen (' + SAMMLUNG.length + ' Bände).');
    schliesseSheet('sicherung');
    setView('galerie');
    return n;
  } catch (err) {
    toast(err.message || 'Import fehlgeschlagen.');
  }
}

let swNeuLaden = false;
function registerSW() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  const hatteController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hatteController || swNeuLaden) return;
    swNeuLaden = true;
    location.reload();
  });
  return navigator.serviceWorker.register('sw.js', { scope: '/LTB-Sammlung/' });
}

async function ladeIndex() {
  const res = await fetch('data/ltb_index.json', { cache: 'reload' });
  if (!res.ok) throw new Error('Index nicht ladbar');
  INDEX = await res.json();
}

function bind() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.tab));
  });
  $('plus').addEventListener('click', () => {
    resetErfassen();
    oeffneSheet('erfassen');
    $('feldNummer').focus();
  });
  $('btnSicherung').addEventListener('click', () => oeffneSheet('sicherung'));
  document.querySelectorAll('[data-close]').forEach(el => {
    el.addEventListener('click', () => schliesseSheet(el.getAttribute('data-close')));
  });
  $('suche').addEventListener('input', ev => {
    SUCHE = ev.target.value;
    maleGalerie();
  });
  $('btnSort').addEventListener('click', () => {
    const m = $('sortMenu');
    m.hidden = !m.hidden;
    $('btnSort').setAttribute('aria-expanded', String(!m.hidden));
  });
  $('sortMenu').addEventListener('click', ev => {
    const btn = ev.target.closest('[data-sort]');
    if (!btn) return;
    SORT = btn.dataset.sort;
    $('btnSort').textContent = SORT_LABEL[SORT] || SORT;
    $('sortMenu').hidden = true;
    $('btnSort').setAttribute('aria-expanded', 'false');
    maleGalerie();
  });
  $('btnBuchstaben').addEventListener('click', () => {
    nummerModus($('feldNummer').getAttribute('inputmode') !== 'text');
    $('feldNummer').focus();
  });
  $('feldReihe').addEventListener('change', pruefeEingabe);
  $('feldNummer').addEventListener('input', () => { pruefeEingabe(); });
  $('btnManuell').addEventListener('click', () => {
    manuellOffen = true;
    $('manuellFelder').hidden = false;
  });
  $('feldCover').addEventListener('change', ev => {
    const f = ev.target.files && ev.target.files[0];
    coverDatei = f || null;
    if (!f) {
      $('coverVorschau').hidden = true;
      return;
    }
    const url = URL.createObjectURL(f);
    const img = $('coverVorschau');
    img.src = url;
    img.hidden = false;
    manuellOffen = true;
    $('manuellFelder').hidden = false;
  });
  $('formErfassen').addEventListener('submit', speichernErfassen);
  $('btnExport').addEventListener('click', exportieren);
  $('btnImport').addEventListener('change', ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (f) importieren(f);
  });
}

async function start() {
  bind();
  indexBereit = ladeIndex()
    .then(() => { fuelleReihen(); })
    .catch(() => { toast('Katalogindex konnte nicht geladen werden.'); });
  await indexBereit;
  await ladenSammlung();
  try { await registerSW(); } catch (_) { /* lokal ohne SW ist ok */ }
  window.__ltbTest = {
    version: 'v3',
    ready: Promise.resolve(true),
    baende: () => SAMMLUNG.slice(),
    sort: () => SORT,
    setSort: (s) => { SORT = s; $('btnSort').textContent = SORT_LABEL[SORT] || SORT; maleGalerie(); },
    sucheIndex,
    coverUrl,
    exportObjekt: () => ltbExportObjekt(SAMMLUNG),
    importObjekt: async (obj) => { const n = await ltbImportObjekt(obj, true); await ladenSammlung(); return n; },
    leeren: async () => { await ltbLeeren(); await ladenSammlung(); },
    maxPhotoBytes: LTB_MAX_PHOTO_BYTES,
    photoMaxKante: LTB_PHOTO_MAX_KANTE,
    index: () => INDEX
  };
}

start();
