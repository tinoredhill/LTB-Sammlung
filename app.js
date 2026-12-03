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
  const el = $('sheet-' + welche);
  const a = document.activeElement;
  if (a && el.contains(a) && a.blur) a.blur();
  el.hidden = true;
  layoutNachTastatur();
}

/* ---------- v4: festes App-Layout, kein Body-Scroll ----------
   Ursache des Springens: iOS lässt nach dem Schliessen der Tastatur den Body verschoben bzw. die Layout-Höhe
   auf dem Stand mit Tastatur. Darum: Body scrollt nie (CSS), nach Blur/Blatt-Schliessen scrollTo(0,0)
   und Höhe neu setzen; visualViewport-resize hält die Höhe aktuell. */
function eingabeAktiv() {
  const a = document.activeElement;
  return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file');
}
function setzeAppHoehe() {
  const h = document.documentElement.clientHeight || window.innerHeight;
  if (h > 0) document.documentElement.style.setProperty('--app-h', h + 'px');
}
function bodyZurueck() {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
  if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0;
  if (document.body.scrollTop) document.body.scrollTop = 0;
}
function layoutZuruecksetzen() {
  bodyZurueck();
  if (!eingabeAktiv()) setzeAppHoehe();
}
function layoutNachTastatur() {
  layoutZuruecksetzen();
  // iOS schliesst die Tastatur animiert: nochmals nach dem Ende der Animation
  clearTimeout(layoutNachTastatur._t1);
  clearTimeout(layoutNachTastatur._t2);
  layoutNachTastatur._t1 = setTimeout(layoutZuruecksetzen, 120);
  layoutNachTastatur._t2 = setTimeout(layoutZuruecksetzen, 450);
}
function bindLayout() {
  setzeAppHoehe();
  // Solange ein Feld den Fokus hat (Tastatur offen), darf iOS das Feld ins Bild schieben: nichts zurücksetzen.
  window.addEventListener('resize', () => { if (!eingabeAktiv()) layoutZuruecksetzen(); });
  window.addEventListener('orientationchange', layoutNachTastatur);
  window.addEventListener('pageshow', layoutNachTastatur);
  window.addEventListener('scroll', () => { if (!eingabeAktiv()) bodyZurueck(); }, { passive: true });
  document.addEventListener('focusout', () => { setTimeout(() => { if (!eingabeAktiv()) layoutNachTastatur(); }, 30); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => { if (!eingabeAktiv()) layoutNachTastatur(); });
  }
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

/* ---------- v4: Detailseite ---------- */
const ZUSTAND_TEXT = {
  'neuwertig': 'Neuwertig: wie neu, ungelesen oder kaum geöffnet, keine Knicke.',
  'sehr-gut': 'Sehr gut: sorgfältig gelesen, höchstens kleine Spuren am Rücken oder an den Ecken.',
  'gut': 'Gut: normale Lesespuren, Rückenknicke oder leichte Abnutzung, vollständig.',
  'gelesen': 'Gelesen: deutliche Gebrauchsspuren, z. B. lose Seiten, Flecken oder Risse.'
};
let DETAIL_ID = null;
let detailUrl = '';
let detailTimer = null;
let detailOffen = {};
let galerieScroll = 0;
let galerieVeraltet = false;
const INHALT_CACHE = new Map();
let bearbFoto = undefined; // undefined = unverändert, null = entfernen, Blob/File = neu

function sichtbareListe() { return sortiere(filtere(SAMMLUNG)); }
function bandVonId(id) { return SAMMLUNG.find(b => b.id === id) || null; }
function indexEintrag(band) {
  const t = sucheIndex(band.reiheCode, band.nummer);
  return t[0] || null;
}
function preisText(p) {
  if (p === null || p === undefined || p === '' || isNaN(Number(p))) return '';
  return Number(p).toFixed(2);
}
function preisLesen(roh) {
  const s = String(roh || '').trim().replace(/^CHF\s*/i, '').replace(/[’'\s]/g, '').replace(',', '.');
  if (!s) return { ok: true, wert: null };
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return { ok: false };
  return { ok: true, wert: Math.round(parseFloat(s) * 100) / 100 };
}

function oeffneDetail(id) {
  const band = bandVonId(id);
  if (!band) return;
  if ($('detail').hidden) galerieScroll = $('scroller').scrollTop;
  DETAIL_ID = id;
  $('detail').hidden = false;
  maleDetail();
  $('detailScroll').scrollTop = 0;
}

async function schliesseDetail() {
  await detailSpeichernJetzt();
  $('detail').hidden = true;
  DETAIL_ID = null;
  if (detailUrl) { try { URL.revokeObjectURL(detailUrl); } catch (_) { /* */ } detailUrl = ''; }
  if (galerieVeraltet) { galerieVeraltet = false; maleGalerie(); }
  $('scroller').scrollTop = galerieScroll;
  layoutNachTastatur();
}

function nachbarn() {
  const liste = sichtbareListe();
  const i = liste.findIndex(b => b.id === DETAIL_ID);
  return { liste, i, vor: i > 0 ? liste[i - 1] : null, nach: i >= 0 && i < liste.length - 1 ? liste[i + 1] : null };
}

async function blaettern(richtung) {
  const n = nachbarn();
  const ziel = richtung < 0 ? n.vor : n.nach;
  if (!ziel) return;
  await detailSpeichernJetzt();
  DETAIL_ID = ziel.id;
  maleDetail();
  $('detailScroll').scrollTop = 0;
}

function maleDetail() {
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  const n = nachbarn();
  $('detailPos').textContent = n.i >= 0 ? (n.i + 1) + ' / ' + n.liste.length : '';
  $('detailVor').disabled = !n.vor;
  $('detailNach').disabled = !n.nach;
  if (detailUrl) { try { URL.revokeObjectURL(detailUrl); } catch (_) { /* */ } detailUrl = ''; }
  let bild;
  if (band.coverBlob instanceof Blob) {
    detailUrl = URL.createObjectURL(band.coverBlob);
    bild = `<img alt="Cover" src="${esc(detailUrl)}">`;
  } else if (band.coverUrl) {
    bild = `<img alt="Cover" src="${esc(band.coverUrl)}" referrerpolicy="no-referrer">`;
  } else {
    bild = `<div class="platz-cover">${esc(band.titel || band.reiheName || '')}</div>`;
  }
  $('detailCover').innerHTML = `<div class="cover">${bild}</div><span class="badge-nr">Nr. ${esc(band.nummer)}</span>${band.jahr ? `<span class="badge-jahr">${esc(band.jahr)}</span>` : ''}`;
  $('detailTitel').textContent = band.titel || 'Titel: keine Angaben';
  const reihe = band.reiheName || reiheVonCode(band.reiheCode).name;
  $('detailMeta').textContent = [reihe, 'Nr. ' + band.nummer, band.jahr ? String(band.jahr) : 'Jahr: keine Angaben'].join(' · ');
  maleSterne(band.bewertung || 0);
  maleZustand(band.zustand || '');
  $('feldNotiz').value = band.notiz || '';
  $('feldKaufdatum').value = band.kaufdatum || '';
  $('feldPreis').value = preisText(band.preis);
  $('feldOrt').value = band.kaufort || '';
  $('feldAnzahl').value = String(band.anzahl || 1);
  $('detailGespeichert').textContent = '';
  maleInhalt(band);
}

function maleSterne(wert) {
  document.querySelectorAll('#detailSterne [data-stern]').forEach(b => {
    const n = parseInt(b.dataset.stern, 10);
    b.classList.toggle('an', n <= wert);
    b.setAttribute('aria-checked', String(n === wert));
  });
  $('detailSterne').dataset.wert = String(wert);
}
function maleZustand(z) {
  document.querySelectorAll('#detailZustand [data-zustand]').forEach(b => {
    b.classList.toggle('an', b.dataset.zustand === z);
    b.setAttribute('aria-checked', String(b.dataset.zustand === z));
  });
  $('zustandText').textContent = ZUSTAND_TEXT[z] || 'Noch kein Zustand gewählt.';
}

async function ladeInhaltTeil(teil) {
  if (INHALT_CACHE.has(teil)) return INHALT_CACHE.get(teil);
  const res = await fetch('data/inhalt/' + teil + '.json');
  if (!res.ok) throw new Error('nicht ladbar');
  const data = await res.json();
  INHALT_CACHE.set(teil, data);
  return data;
}

async function maleInhalt(band) {
  const box = $('detailInhalt');
  const id = band.id;
  const t = indexEintrag(band);
  if (!t || !t.ih) {
    box.dataset.status = 'keine';
    box.innerHTML = '<p class="inhalt-leer" data-testid="inhalt-keine">Inhalt: keine Angaben (Band nicht im Katalog).</p>';
    return;
  }
  const bandLink = `<a class="band-link" data-testid="inducks-band" href="https://inducks.org/issue.php?c=${encodeURIComponent(t.ic)}" target="_blank" rel="noopener noreferrer">Band bei Inducks ansehen ↗</a>`;
  box.dataset.status = 'laedt';
  box.innerHTML = '<p class="inhalt-leer">Wird geladen …</p>';
  let data;
  try {
    data = await ladeInhaltTeil(t.ih);
  } catch (_) {
    if (DETAIL_ID !== id) return;
    box.dataset.status = 'offline';
    box.innerHTML = '<p class="inhalt-leer" data-testid="inhalt-offline">Inhalt gerade nicht verfügbar (offline). Einmal mit Internet öffnen, dann geht es auch offline.</p>' + bandLink;
    return;
  }
  if (DETAIL_ID !== id) return;
  const liste = (data.baende && data.baende[t.ic]) || [];
  if (!liste.length) {
    box.dataset.status = 'leer';
    box.innerHTML = '<p class="inhalt-leer" data-testid="inhalt-keine">Geschichten: keine Angaben.</p>' + bandLink;
    return;
  }
  const li = liste.map((g, i) => {
    const [, titel, code, seiten, art] = g;
    const name = titel ? esc(titel) : 'keine Angaben';
    const zusatz = [];
    if (art === 'o') zusatz.push('Originaltitel');
    if (art === 'a') zusatz.push('Titel aus anderer deutscher Ausgabe');
    if (seiten) zusatz.push(seiten + ' S.');
    zusatz.push(esc(code));
    return `<li data-testid="geschichte"><span class="nr">${i + 1}.</span><span class="gt"><a href="https://inducks.org/story.php?c=${encodeURIComponent(code)}" target="_blank" rel="noopener noreferrer">${name}</a><span class="kl">${zusatz.join(' · ')}</span></span></li>`;
  }).join('');
  box.dataset.status = 'ok';
  box.innerHTML = `<ol>${li}</ol>${bandLink}`;
}

function detailAenderung(teil, sofort) {
  Object.assign(detailOffen, teil);
  clearTimeout(detailTimer);
  if (sofort) return detailSpeichernJetzt();
  detailTimer = setTimeout(detailSpeichernJetzt, 500);
  return Promise.resolve();
}

async function detailSpeichernJetzt() {
  clearTimeout(detailTimer);
  const teil = detailOffen;
  detailOffen = {};
  if (!DETAIL_ID || !Object.keys(teil).length) return;
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  Object.assign(band, teil, { geaendertAm: new Date().toISOString() });
  const { coverObjectUrl, ...rein } = band;
  await ltbSpeichern(rein);
  galerieVeraltet = true;
  $('detailGespeichert').textContent = 'Gespeichert.';
}

function anzahlSetzen(n) {
  const z = Math.max(1, Math.min(999, n || 1));
  $('feldAnzahl').value = String(z);
  detailAenderung({ anzahl: z }, true);
}

/* Bearbeiten: Nummer, Titel, Jahr, eigenes Foto */
function oeffneBearbeiten() {
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  bearbFoto = undefined;
  $('bearbReihe').textContent = band.reiheName || reiheVonCode(band.reiheCode).name;
  $('bearbNummer').value = band.nummer;
  $('bearbTitel').value = band.titel || '';
  $('bearbJahr').value = band.jahr ? String(band.jahr) : '';
  $('bearbDoppel').hidden = true;
  $('bearbKatalog').hidden = true;
  $('bearbSpeichern').disabled = false;
  $('bearbCover').value = '';
  zeigeBearbFoto(band.coverBlob instanceof Blob ? band.coverBlob : null);
  oeffneSheet('bearbeiten');
}
function zeigeBearbFoto(blob) {
  const img = $('bearbVorschau');
  if (img.dataset.url) { try { URL.revokeObjectURL(img.dataset.url); } catch (_) { /* */ } delete img.dataset.url; }
  if (blob) {
    const u = URL.createObjectURL(blob);
    img.dataset.url = u;
    img.src = u;
    img.hidden = false;
    $('bearbFotoWeg').hidden = false;
  } else {
    img.removeAttribute('src');
    img.hidden = true;
    $('bearbFotoWeg').hidden = true;
  }
}
function pruefeBearbNummer() {
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  const neu = $('bearbNummer').value.trim();
  const key = ltbSchluessel(band.reiheCode, neu);
  const doppel = !!neu && key !== band.schluessel && SAMMLUNG.some(b => b.schluessel === key && b.id !== band.id);
  $('bearbDoppel').hidden = !doppel;
  $('bearbSpeichern').disabled = doppel || !neu;
  const kat = $('bearbKatalog');
  if (neu && key !== band.schluessel) {
    const t = sucheIndex(band.reiheCode, neu)[0];
    if (t) {
      kat.textContent = 'Im Katalog: «' + (t.t || 'ohne Titel') + '»' + (t.j ? ' (' + t.j + ')' : '') + '. Titel, Jahr und Cover werden übernommen.';
      kat.hidden = false;
      $('bearbTitel').value = t.t || '';
      $('bearbJahr').value = t.j ? String(t.j) : '';
    } else {
      kat.textContent = 'Diese Nummer steht nicht im Katalog. Titel und Jahr bitte selbst prüfen.';
      kat.hidden = false;
    }
  } else {
    kat.hidden = true;
  }
}
async function speichernBearbeiten(ev) {
  ev.preventDefault();
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  await detailSpeichernJetzt();
  pruefeBearbNummer();
  if ($('bearbSpeichern').disabled) return;
  const nummerNeu = $('bearbNummer').value.trim();
  const keyNeu = ltbSchluessel(band.reiheCode, nummerNeu);
  const kopie = { ...band };
  delete kopie.coverObjectUrl;
  if (keyNeu !== band.schluessel) {
    const t = sucheIndex(band.reiheCode, nummerNeu)[0];
    kopie.nummer = t ? t.n : nummerNeu;
    kopie.schluessel = ltbSchluessel(band.reiheCode, kopie.nummer);
    kopie.datum = t ? (t.d || '') : '';
    kopie.coverUrl = t ? coverUrl(t.c) : '';
  }
  kopie.titel = $('bearbTitel').value.trim();
  const j = $('bearbJahr').value.trim();
  kopie.jahr = /^\d{4}$/.test(j) ? parseInt(j, 10) : null;
  if (bearbFoto === null) kopie.coverBlob = null;
  else if (bearbFoto) {
    try { kopie.coverBlob = await ltbFotoBegrenzen(bearbFoto); } catch (_) { toast('Das Foto konnte nicht gespeichert werden.'); return; }
  }
  kopie.geaendertAm = new Date().toISOString();
  try {
    await ltbSpeichern(kopie);
  } catch (err) {
    if (err && err.name === 'ConstraintError') {
      $('bearbDoppel').hidden = false;
      $('bearbSpeichern').disabled = true;
    } else {
      console.warn('Speichern fehlgeschlagen', err);
      toast('Speichern fehlgeschlagen.');
    }
    return;
  }
  await ladenSammlungStill();
  schliesseSheet('bearbeiten');
  maleDetail();
  toast('Änderungen gespeichert.');
}

function oeffneLoeschen() {
  const band = bandVonId(DETAIL_ID);
  if (!band) return;
  $('loeschenText').textContent = (band.reiheName || '') + ' Nr. ' + band.nummer + (band.titel ? ' «' + band.titel + '»' : '') + ' wird aus der Sammlung entfernt. Das lässt sich nicht rückgängig machen.';
  oeffneSheet('loeschen');
}
async function loeschenBestaetigt() {
  const id = DETAIL_ID;
  if (!id) return;
  detailOffen = {};
  await ltbLoeschen(id);
  schliesseSheet('loeschen');
  schliesseSheet('bearbeiten');
  galerieVeraltet = true;
  SAMMLUNG = SAMMLUNG.filter(b => b.id !== id);
  await schliesseDetail();
  await ladenSammlung();
  $('scroller').scrollTop = galerieScroll;
  toast('Band gelöscht.');
}

async function ladenSammlungStill() {
  SAMMLUNG = await ltbAlle();
  galerieVeraltet = true;
}

function bindDetail() {
  $('galerieGrid').addEventListener('click', ev => {
    const k = ev.target.closest('.karte');
    if (k && k.dataset.id) oeffneDetail(k.dataset.id);
  });
  $('detailZurueck').addEventListener('click', schliesseDetail);
  $('detailVor').addEventListener('click', () => blaettern(-1));
  $('detailNach').addEventListener('click', () => blaettern(1));
  $('detailBearbeiten').addEventListener('click', oeffneBearbeiten);
  $('detailSterne').addEventListener('click', ev => {
    const b = ev.target.closest('[data-stern]');
    if (!b) return;
    let w = parseInt(b.dataset.stern, 10);
    if (w === parseInt($('detailSterne').dataset.wert || '0', 10)) w = 0; // nochmals tippen = zurücksetzen
    maleSterne(w);
    detailAenderung({ bewertung: w }, true);
  });
  $('detailZustand').addEventListener('click', ev => {
    const b = ev.target.closest('[data-zustand]');
    if (!b) return;
    const band = bandVonId(DETAIL_ID);
    const z = band && band.zustand === b.dataset.zustand ? '' : b.dataset.zustand;
    maleZustand(z);
    detailAenderung({ zustand: z }, true);
  });
  $('feldNotiz').addEventListener('input', ev => detailAenderung({ notiz: ev.target.value }));
  $('feldNotiz').addEventListener('change', ev => detailAenderung({ notiz: ev.target.value }, true));
  $('feldOrt').addEventListener('input', ev => detailAenderung({ kaufort: ev.target.value.trim() }));
  $('feldOrt').addEventListener('change', ev => detailAenderung({ kaufort: ev.target.value.trim() }, true));
  $('feldKaufdatum').addEventListener('change', ev => detailAenderung({ kaufdatum: ev.target.value || '' }, true));
  const preis = (sofort) => {
    const r = preisLesen($('feldPreis').value);
    if (!r.ok) { $('detailGespeichert').textContent = 'Preis bitte als Zahl, z. B. 4.50'; return; }
    detailAenderung({ preis: r.wert }, sofort);
  };
  $('feldPreis').addEventListener('input', () => preis(false));
  $('feldPreis').addEventListener('change', () => { preis(true); const r = preisLesen($('feldPreis').value); if (r.ok) $('feldPreis').value = preisText(r.wert); });
  $('feldAnzahl').addEventListener('change', ev => anzahlSetzen(parseInt(ev.target.value, 10)));
  $('anzahlMinus').addEventListener('click', () => anzahlSetzen((parseInt($('feldAnzahl').value, 10) || 1) - 1));
  $('anzahlPlus').addEventListener('click', () => anzahlSetzen((parseInt($('feldAnzahl').value, 10) || 1) + 1));
  // Wischen links/rechts
  let sx = 0, sy = 0, st = 0, aktiv = false;
  const flaeche = $('detailScroll');
  flaeche.addEventListener('touchstart', ev => {
    if (ev.touches.length !== 1 || ev.target.closest('input,textarea')) { aktiv = false; return; }
    aktiv = true; sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; st = Date.now();
  }, { passive: true });
  flaeche.addEventListener('touchend', ev => {
    if (!aktiv) return;
    aktiv = false;
    const t = ev.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dy) < Math.abs(dx) * 0.6 && Date.now() - st < 800) blaettern(dx < 0 ? 1 : -1);
  }, { passive: true });
  document.addEventListener('keydown', ev => {
    if ($('detail').hidden || eingabeAktiv() || document.querySelector('.sheet:not([hidden])')) return;
    if (ev.key === 'ArrowLeft') blaettern(-1);
    else if (ev.key === 'ArrowRight') blaettern(1);
    else if (ev.key === 'Escape') schliesseDetail();
  });
  // Bearbeiten
  $('bearbNummer').addEventListener('input', pruefeBearbNummer);
  $('bearbCover').addEventListener('change', ev => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    bearbFoto = f;
    zeigeBearbFoto(f);
  });
  $('bearbFotoWeg').addEventListener('click', () => { bearbFoto = null; $('bearbCover').value = ''; zeigeBearbFoto(null); });
  $('formBearbeiten').addEventListener('submit', speichernBearbeiten);
  $('bearbLoeschen').addEventListener('click', oeffneLoeschen);
  $('loeschenJa').addEventListener('click', loeschenBestaetigt);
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
  bindLayout();
  bind();
  bindDetail();
  indexBereit = ladeIndex()
    .then(() => { fuelleReihen(); })
    .catch(() => { toast('Katalogindex konnte nicht geladen werden.'); });
  await indexBereit;
  await ladenSammlung();
  try { await registerSW(); } catch (_) { /* lokal ohne SW ist ok */ }
  window.__ltbTest = {
    version: 'v4',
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
    index: () => INDEX,
    oeffneDetail,
    detailId: () => DETAIL_ID,
    detailSpeichernJetzt,
    neuLaden: ladenSammlung
  };
}

start();
