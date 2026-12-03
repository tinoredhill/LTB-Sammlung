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
let WUNSCH = new Map();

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
  // Ziffernsuche: exakte Nummer zuerst, übrige Reihenfolge bleibt (stabil)
  const q = SUCHE.trim();
  if (/^\d+$/.test(q)) {
    arr.sort((a, b) => (String(a.nummer) === q ? 0 : 1) - (String(b.nummer) === q ? 0 : 1));
  }
  return arr;
}

function filtere(liste) {
  const roh = SUCHE.trim();
  if (!roh) return liste;
  if (/^\d+$/.test(roh)) {
    return liste.filter(b => String(b.nummer).startsWith(roh));
  }
  const q = ss(roh).toLocaleLowerCase('de');
  return liste.filter(b =>
    ss(b.titel || '').toLocaleLowerCase('de').includes(q)
    || ss(b.reiheName || '').toLocaleLowerCase('de').includes(q)
  );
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
    ${band.bewertung > 0 ? `<span class="badge-stern" data-testid="badge-stern" aria-label="Bewertung ${esc(band.bewertung)} von 5">★ ${esc(band.bewertung)}</span>` : ''}
    ${jahr ? `<span class="badge-jahr">${esc(jahr)}</span>` : ''}
  </article>`;
}

/* Schweizer Schreibweise: «ss» statt Eszett, auch bei Inducks-Texten und alten Daten (v5) */
function ss(s) {
  return String(s ?? '').replace(/ß/g, 'ss').replace(/ẞ/g, 'SS');
}

function esc(s) {
  return ss(s).replace(/[&<>"']/g, ch => ({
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
  fuelleReihenSelect($('feldReihe'));
  fuelleReihenSelect($('flReihe'));
  fuelleReihenSelect($('flohReihe'));
}

function fuelleReihenSelect(sel) {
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

const VIEW_SCROLL = {};
function setView(name) {
  const sc = $('scroller');
  if (VIEW !== name) VIEW_SCROLL[VIEW] = sc.scrollTop;
  const wechsel = VIEW !== name;
  VIEW = name;
  $('app').dataset.view = name;
  document.querySelectorAll('.view').forEach(v => {
    v.hidden = v.dataset.view !== name;
  });
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('aktiv', t.dataset.tab === name);
  });
  maleAktiveView();
  if (wechsel) sc.scrollTop = VIEW_SCROLL[name] || 0;
}

function maleAktiveView() {
  if (VIEW === 'fehlliste') maleFehlliste();
  else if (VIEW === 'statistik') maleStatistik();
  else if (VIEW === 'flohmarkt') flohAuswerten();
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
  await ltbWunschSetzen(reiheCode, nummer, false);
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
  $('detailTitel').textContent = ss(band.titel) || 'Titel: keine Angaben';
  const reihe = band.reiheName || reiheVonCode(band.reiheCode).name;
  $('detailMeta').textContent = [ss(reihe), 'Nr. ' + band.nummer, band.jahr ? String(band.jahr) : 'Jahr: keine Angaben'].join(' · ');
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
  $('bearbTitel').value = ss(band.titel);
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
  $('loeschenText').textContent = ss(band.reiheName) + ' Nr. ' + band.nummer + (band.titel ? ' «' + ss(band.titel) + '»' : '') + ' wird aus der Sammlung entfernt. Das lässt sich nicht rückgängig machen.';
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
  try { WUNSCH = new Map((await ltbWunschAlle()).map(w => [w.schluessel, w])); } catch (_) { WUNSCH = new Map(); }
  maleGalerie();
  maleAktiveView();
}

async function exportieren() {
  const obj = await ltbExportObjekt(SAMMLUNG, [...WUNSCH.values()]);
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

/* ---------- v5: Register Fehlliste, Statistik, Flohmarkt ---------- */
let FL_FILTER = 'fehlt';
const FL_OFFEN = new Set();
let FEHLT = null;

function reiheName(code) { return ss(reiheVonCode(code).name || code); }
function besitzMap() { return new Map(SAMMLUNG.map(b => [b.schluessel, b])); }
function katalogVon(reihe) { return INDEX.baende.filter(b => b.r === reihe); }
function zahlTeil(n) { const m = String(n).match(/\d+/); return m ? parseInt(m[0], 10) : NaN; }
function chf(x) { return 'CHF ' + Number(x).toFixed(2); }
function dezimal(x, st) { return Number(x).toFixed(st).replace('.', ','); }
function blockVon(n) {
  const z = zahlTeil(n);
  if (isNaN(z)) return { start: 1e9, label: 'Weitere' };
  if (z <= 0) return { start: 0, label: '0' };
  const start = Math.floor((z - 1) / 100) * 100 + 1;
  return { start, label: start + '–' + (start + 99) };
}
function miniCover(url, alt) {
  return url
    ? `<img alt="${esc(alt || '')}" src="${esc(url)}" loading="lazy" referrerpolicy="no-referrer">`
    : `<div class="mini-platz">Kein Cover</div>`;
}

function maleFehlliste() {
  const box = $('flBloecke');
  document.querySelectorAll('#view-fehlliste [data-filter]').forEach(b => {
    b.classList.toggle('an', b.dataset.filter === FL_FILTER);
    b.setAttribute('aria-selected', String(b.dataset.filter === FL_FILTER));
  });
  $('flReiheFeld').hidden = FL_FILTER === 'wunsch';
  const besitz = besitzMap();
  if (FL_FILTER === 'wunsch') {
    const liste = [...WUNSCH.values()].filter(w => !besitz.has(w.schluessel));
    liste.sort((a, b) => a.reiheCode.localeCompare(b.reiheCode) || vergleichNummer(a, b));
    $('flZusammenfassung').textContent = liste.length === 1 ? '1 Band auf der Wunschliste' : liste.length + ' Bände auf der Wunschliste';
    if (!liste.length) {
      box.innerHTML = '<div class="kasten leer-kasten" data-testid="fl-wunsch-leer"><p>Deine Wunschliste ist noch leer.</p><p class="klein">Tippe bei «Alle fehlenden» auf eine Nummer und dann auf «Auf die Wunschliste».</p></div>';
      return;
    }
    box.innerHTML = '<div class="kasten liste-kasten">' + liste.map(w => {
      const t = sucheIndex(w.reiheCode, w.nummer)[0];
      return `<button type="button" class="wunsch-zeile" data-reihe="${esc(w.reiheCode)}" data-nummer="${esc(w.nummer)}" data-testid="fl-wunsch-eintrag">
        <span class="wz-cover">${miniCover(t ? coverUrl(t.c) : '', '')}</span>
        <span class="wz-text"><span class="wz-nr">${esc(reiheName(w.reiheCode))} Nr. ${esc(w.nummer)} <span class="herz">♥</span></span>
        <span class="wz-titel">${t && t.t ? esc(t.t) : 'Titel: keine Angaben'}</span>${t && t.j ? `<span class="wz-jahr">${esc(t.j)}</span>` : ''}</span></button>`;
    }).join('') + '</div>';
    return;
  }
  const reihe = $('flReihe').value || 'de/LTB';
  const kat = katalogVon(reihe);
  const fehlend = kat.filter(b => !besitz.has(ltbSchluessel(reihe, b.n)));
  const name = reiheName(reihe);
  if (!kat.length) {
    $('flZusammenfassung').textContent = name + ': keine Bände im Katalog.';
    box.innerHTML = '';
    return;
  }
  $('flZusammenfassung').textContent = fehlend.length
    ? `${name}: ${fehlend.length} von ${kat.length} fehlen, ${kat.length - fehlend.length} vorhanden`
    : `${name}: komplett, alle ${kat.length} Bände vorhanden!`;
  const gruppen = new Map();
  for (const b of fehlend) {
    const bl = blockVon(b.n);
    if (!gruppen.has(bl.label)) gruppen.set(bl.label, { start: bl.start, label: bl.label, liste: [] });
    gruppen.get(bl.label).liste.push(b);
  }
  const bloecke = [...gruppen.values()].sort((a, b) => a.start - b.start);
  const keinerOffen = !bloecke.some(g => FL_OFFEN.has(reihe + '|' + g.label));
  box.innerHTML = bloecke.map((g, i) => {
    const offen = FL_OFFEN.has(reihe + '|' + g.label) || (keinerOffen && i === 0);
    const wuensche = g.liste.filter(b => WUNSCH.has(ltbSchluessel(reihe, b.n))).length;
    const chips = g.liste.map(b => {
      const w = WUNSCH.has(ltbSchluessel(reihe, b.n));
      return `<button type="button" class="nr-chip${w ? ' wunsch' : ''}" data-nummer="${esc(b.n)}" data-testid="fl-nummer" aria-label="Nummer ${esc(b.n)} fehlt${w ? ', auf der Wunschliste' : ''}">${esc(b.n)}${w ? '<span class="herz" aria-hidden="true">♥</span>' : ''}</button>`;
    }).join('');
    return `<details class="kasten fl-block" data-block="${esc(g.label)}" data-testid="fl-block"${offen ? ' open' : ''}>
      <summary><span class="fl-bereich">${esc(g.label)}</span><span class="fl-zahl">${g.liste.length} fehlen${wuensche ? ` · ${wuensche} <span class="herz">♥</span>` : ''}</span></summary>
      <div class="nummern">${chips}</div></details>`;
  }).join('');
}

function oeffneFehlt(reihe, nummer) {
  const t = sucheIndex(reihe, nummer)[0];
  FEHLT = { reihe, nummer: t ? t.n : String(nummer) };
  const key = ltbSchluessel(reihe, FEHLT.nummer);
  $('fehltTitel').textContent = reiheName(reihe) + ' Nr. ' + FEHLT.nummer;
  $('fehltCover').innerHTML = miniCover(t ? coverUrl(t.c) : '', 'Cover');
  $('fehltName').textContent = t && t.t ? ss(t.t) : 'Titel: keine Angaben';
  $('fehltJahr').textContent = t && t.j ? String(t.j) : 'Jahr: keine Angaben';
  maleFehltStatus(key);
  oeffneSheet('fehlt');
}
function maleFehltStatus(key) {
  const w = WUNSCH.has(key);
  $('fehltStatus').textContent = w ? '♥ Auf deiner Wunschliste' : 'Fehlt in deiner Sammlung';
  $('fehltStatus').classList.toggle('wunsch', w);
  $('fehltWunsch').textContent = w ? 'Von der Wunschliste nehmen' : '♥ Auf die Wunschliste';
}
async function fehltWunschUmschalten() {
  if (!FEHLT) return;
  const key = ltbSchluessel(FEHLT.reihe, FEHLT.nummer);
  const an = !WUNSCH.has(key);
  await ltbWunschSetzen(FEHLT.reihe, FEHLT.nummer, an);
  await ladenSammlung();
  maleFehltStatus(key);
  toast(an ? 'Auf die Wunschliste gesetzt.' : 'Von der Wunschliste genommen.');
}

async function bandErfassenAusKatalog(reihe, nummer) {
  const t = sucheIndex(reihe, nummer)[0];
  const n = t ? t.n : String(nummer).trim();
  const key = ltbSchluessel(reihe, n);
  const da = SAMMLUNG.find(b => b.schluessel === key);
  if (da) return da;
  const band = {
    id: ltbId(),
    schluessel: key,
    reiheCode: reihe,
    reiheName: reiheVonCode(reihe).name,
    nummer: n,
    titel: t && t.t ? t.t : '',
    jahr: t && t.j ? t.j : null,
    datum: t && t.d ? t.d : '',
    coverUrl: t ? coverUrl(t.c) : '',
    coverBlob: null,
    quelle: t ? 'index' : 'manuell',
    erfasstAm: new Date().toISOString(),
    anzahl: 1
  };
  await ltbSpeichern(band);
  await ltbWunschSetzen(reihe, n, false);
  return band;
}
async function fehltErfassen() {
  if (!FEHLT) return;
  const { reihe, nummer } = FEHLT;
  await bandErfassenAusKatalog(reihe, nummer);
  schliesseSheet('fehlt');
  await ladenSammlung();
  toast(reiheName(reihe) + ' Nr. ' + nummer + ' erfasst.');
}

/* Statistik */
function balken(label, wert, max, testid) {
  const pct = max ? Math.max(wert ? 3 : 0, Math.round(wert * 100 / max)) : 0;
  return `<div class="balken-zeile"${testid ? ` data-testid="${testid}"` : ''}><span class="bl">${esc(label)}</span><span class="balken"><span style="width:${pct}%"></span></span><span class="bz">${esc(wert)}</span></div>`;
}
function statZeile(b, rechts) {
  return `<button type="button" class="stat-zeile" data-id="${esc(b.id)}"><span class="sz-nr">${esc(reiheName(b.reiheCode))} Nr. ${esc(b.nummer)}</span><span class="sz-titel">${esc(b.titel || 'Titel: keine Angaben')}</span><span class="sz-rechts">${rechts}</span></button>`;
}
function maleStatistik() {
  const box = $('statInhalt');
  const B = SAMMLUNG;
  const kopf = '<div class="kasten register-kopf"><h2 class="register-titel">Statistik</h2>';
  if (!B.length) {
    box.innerHTML = kopf + '<p class="zusammenfassung" data-testid="stat-leer">Noch keine Bände erfasst. Tippe unten auf Plus, dann füllt sich die Statistik von selbst.</p></div>';
    return;
  }
  const exemplare = B.reduce((s, b) => s + (b.anzahl || 1), 0);
  const reihen = new Set(B.map(b => b.reiheCode));
  let h = kopf + `<div class="kennzahlen" data-testid="stat-kennzahlen">
    <div><b data-testid="stat-baende">${B.length}</b><span>${B.length === 1 ? 'Band' : 'Bände'}</span></div>
    <div><b data-testid="stat-exemplare">${exemplare}</b><span>Exemplare</span></div>
    <div><b>${reihen.size}</b><span>${reihen.size === 1 ? 'Reihe' : 'Reihen'}</span></div></div></div>`;
  // Fortschritt pro Reihe
  const proReihe = [...reihen].map(code => {
    const r = reiheVonCode(code);
    const owned = B.filter(b => b.reiheCode === code).length;
    return { code, name: ss(r.name || code), owned, total: r.anzahl || 0 };
  }).sort((a, b) => b.owned - a.owned || a.name.localeCompare(b.name, 'de'));
  h += '<section class="kasten" data-testid="stat-reihen"><h3>Fortschritt pro Reihe</h3>' + proReihe.map(r => {
    const pct = r.total ? Math.min(100, r.owned * 100 / r.total) : 0;
    return `<div class="reihe-fortschritt"><div class="rf-kopf"><span>${esc(r.name)}</span><span>${r.owned}${r.total ? ' von ' + r.total + ' · ' + prozentText(pct) : ''}</span></div>
      <div class="fortschritt-leiste klein"><span style="width:${r.owned && pct < 2 ? 2 : pct}%"></span></div></div>`;
  }).join('') + '</section>';
  // Jahrzehnte
  const jz = new Map(); let ohneJahr = 0;
  for (const b of B) { if (b.jahr) { const d = Math.floor(b.jahr / 10) * 10; jz.set(d, (jz.get(d) || 0) + 1); } else ohneJahr++; }
  const jl = [...jz.entries()].sort((a, b) => a[0] - b[0]);
  const jmax = Math.max(1, ...jl.map(x => x[1]));
  h += '<section class="kasten" data-testid="stat-jahrzehnte"><h3>Bände pro Jahrzehnt</h3>' + jl.map(([d, n]) => balken(d + 'er', n, jmax, 'stat-jahrzehnt')).join('')
    + (ohneJahr ? `<p class="klein">${ohneJahr} ohne Jahr</p>` : '') + '</section>';
  // Bewertung
  const bew = B.filter(b => b.bewertung > 0);
  h += '<section class="kasten" data-testid="stat-bewertung"><h3>Bewertung</h3>';
  if (!bew.length) {
    h += '<p class="leer-satz">Noch keine Sterne vergeben. Tippe in der Galerie auf einen Band und bewerte ihn.</p>';
  } else {
    const avg = bew.reduce((s, b) => s + b.bewertung, 0) / bew.length;
    const vmax = Math.max(...[1, 2, 3, 4, 5].map(k => bew.filter(b => b.bewertung === k).length));
    h += `<p class="gross-zahl" data-testid="stat-durchschnitt">Ø ${dezimal(avg, 1)} von 5 <span class="klein">(${bew.length} bewertet)</span></p>`;
    h += [5, 4, 3, 2, 1].map(k => balken('★'.repeat(k), bew.filter(b => b.bewertung === k).length, vmax)).join('');
    const top = Math.max(...bew.map(b => b.bewertung));
    const lieb = sortiere(bew.filter(b => b.bewertung === top)).slice(0, 8);
    h += `<h4>Lieblinge (${'★'.repeat(top)})</h4><div data-testid="stat-lieblinge">` + lieb.map(b => statZeile(b, '★ ' + b.bewertung)).join('') + '</div>';
  }
  h += '</section>';
  // Zustand
  const zst = ['neuwertig', 'sehr-gut', 'gut', 'gelesen'];
  const znamen = { 'neuwertig': 'neuwertig', 'sehr-gut': 'sehr gut', 'gut': 'gut', 'gelesen': 'gelesen' };
  const zmit = B.filter(b => zst.includes(b.zustand));
  h += '<section class="kasten" data-testid="stat-zustand"><h3>Zustand</h3>';
  if (!zmit.length) h += '<p class="leer-satz">Noch bei keinem Band ein Zustand erfasst. Das geht in der Detailseite.</p>';
  else {
    const zmax = Math.max(...zst.map(z => B.filter(b => b.zustand === z).length), B.length - zmit.length);
    h += zst.map(z => balken(znamen[z], B.filter(b => b.zustand === z).length, zmax)).join('');
    if (B.length - zmit.length) h += balken('ohne Angabe', B.length - zmit.length, zmax);
  }
  h += '</section>';
  // Ausgaben
  const mitPreis = B.filter(b => b.preis !== null && b.preis !== undefined && b.preis !== '' && !isNaN(Number(b.preis)));
  h += '<section class="kasten" data-testid="stat-ausgaben"><h3>Ausgaben</h3>';
  if (!mitPreis.length) h += '<p class="leer-satz">Noch keine Preise erfasst. Trag beim Band unter «Kauf» ein, was er gekostet hat.</p>';
  else {
    const summe = mitPreis.reduce((s, b) => s + Number(b.preis), 0);
    const teuer = mitPreis.slice().sort((a, b) => Number(b.preis) - Number(a.preis))[0];
    h += `<div class="kennzahlen"><div><b data-testid="stat-summe">${chf(summe)}</b><span>Summe</span></div><div><b data-testid="stat-schnitt">${chf(summe / mitPreis.length)}</b><span>Durchschnitt</span></div></div>
      <p class="klein">${mitPreis.length} von ${B.length} Bänden mit Preis.</p><h4>Teuerster Band</h4><div data-testid="stat-teuerster">${statZeile(teuer, chf(teuer.preis))}</div>`;
  }
  h += '</section>';
  // Doppelte
  const dop = sortiere(B.filter(b => (b.anzahl || 1) > 1));
  h += '<section class="kasten" data-testid="stat-doppelte"><h3>Doppelte</h3>';
  if (!dop.length) h += '<p class="leer-satz">Keine doppelten Bände. Mehrere Exemplare trägst du in der Detailseite bei «Anzahl Exemplare» ein.</p>';
  else {
    const extra = dop.reduce((s, b) => s + (b.anzahl - 1), 0);
    h += `<p class="gross-zahl" data-testid="stat-doppelt-zahl">${dop.length} ${dop.length === 1 ? 'Band' : 'Bände'} doppelt <span class="klein">(${extra} ${extra === 1 ? 'Exemplar' : 'Exemplare'} zum Tauschen)</span></p><div data-testid="stat-doppelt-liste">`
      + dop.map(b => statZeile(b, b.anzahl + ' Exemplare')).join('') + '</div>';
  }
  h += '</section>';
  box.innerHTML = h;
}

/* Flohmarkt */
let flohUrl = '';
function flohDaten() {
  const reihe = $('flohReihe').value || 'de/LTB';
  const roh = $('flohNummer').value.trim();
  if (!roh) return null;
  const t = sucheIndex(reihe, roh)[0];
  const nummer = t ? t.n : roh;
  const key = ltbSchluessel(reihe, nummer);
  const band = SAMMLUNG.find(b => b.schluessel === key) || null;
  return { reihe, nummer, t, key, band, wunsch: WUNSCH.has(key) };
}
function flohAuswerten() {
  const d = flohDaten();
  const erg = $('flohErgebnis');
  if (flohUrl) { try { URL.revokeObjectURL(flohUrl); } catch (_) { /* */ } flohUrl = ''; }
  if (!d) { erg.hidden = true; $('flohTipp').hidden = false; return; }
  $('flohTipp').hidden = true;
  erg.hidden = false;
  let status, text;
  const anz = d.band ? (d.band.anzahl || 1) : 0;
  if (d.band && anz > 1) { status = 'doppelt'; text = `Doppelt (${anz} Exemplare)`; }
  else if (d.band) { status = 'hast'; text = 'Hast du schon'; }
  else if (d.wunsch) { status = 'wunsch'; text = 'Auf der Wunschliste!'; }
  else if (d.t) { status = 'fehlt'; text = 'Fehlt noch'; }
  else { status = 'unbekannt'; text = 'Nicht im Katalog'; }
  erg.dataset.status = status;
  $('flohStatus').textContent = text;
  let url = '';
  if (d.band && d.band.coverBlob instanceof Blob) { flohUrl = URL.createObjectURL(d.band.coverBlob); url = flohUrl; }
  else if (d.band && d.band.coverUrl) url = d.band.coverUrl;
  else if (d.t) url = coverUrl(d.t.c);
  $('flohCover').innerHTML = miniCover(url, 'Cover');
  const titel = (d.band && d.band.titel) || (d.t && d.t.t) || '';
  $('flohTitel').textContent = titel ? ss(titel) : 'Titel: keine Angaben';
  const jahr = (d.band && d.band.jahr) || (d.t && d.t.j) || '';
  $('flohMeta').textContent = reiheName(d.reihe) + ' Nr. ' + d.nummer + (jahr ? ' · ' + jahr : '');
  $('flohGekauft').textContent = d.band ? 'Gekauft: Exemplar +1' : 'Gekauft: erfassen';
}
async function flohGekauft() {
  const d = flohDaten();
  if (!d) return;
  if (d.band) {
    const neu = (d.band.anzahl || 1) + 1;
    const { coverObjectUrl, ...rein } = d.band;
    await ltbSpeichern({ ...rein, anzahl: neu, geaendertAm: new Date().toISOString() });
    await ladenSammlung();
    toast('Jetzt ' + neu + ' Exemplare.');
  } else {
    await bandErfassenAusKatalog(d.reihe, d.nummer);
    await ladenSammlung();
    toast(reiheName(d.reihe) + ' Nr. ' + d.nummer + ' erfasst.');
  }
  flohAuswerten();
}
let flohFokusTimer = 0;
function flohSichtbar() {
  // Eingabekarte nach oben, damit das Ergebnis über der Tastatur sichtbar bleibt.
  // Solange das Feld den Fokus hat, gibt ein Polster unten genug Scrollweg.
  clearTimeout(flohFokusTimer);
  $('app').classList.add('floh-fokus');
  const sc = $('scroller');
  const k = $('flohKarte').getBoundingClientRect();
  const s = sc.getBoundingClientRect();
  const vvTop = window.visualViewport ? window.visualViewport.offsetTop : 0;
  sc.scrollTop += k.top - Math.max(s.top, vvTop) - 6;
}
function flohFokusWeg() {
  clearTimeout(flohFokusTimer);
  flohFokusTimer = setTimeout(() => {
    if (document.activeElement === $('flohNummer')) return;
    $('app').classList.remove('floh-fokus');
  }, 800);
}

/* Fokussiertes Feld über der Tastatur halten (nur den eigenen Scroll-Container bewegen, nie den Body) */
function feldSichtbar(el) {
  if (!el || !el.closest || document.activeElement !== el) return;
  if (el.id === 'flohNummer') { flohSichtbar(); return; }
  const box = el.closest('.detail-scroll, .scroller, .sheet-box');
  if (!box) return;
  const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const unten = Math.min(vvH, b.bottom) - 16;
  if (r.bottom > unten) box.scrollTop += r.bottom - unten + Math.min(60, Math.max(0, (unten - b.top - r.height) / 3));
  else if (r.top < b.top + 8) box.scrollTop -= (b.top + 8 - r.top);
}

function bindRegister() {
  document.querySelectorAll('#view-fehlliste [data-filter]').forEach(b => b.addEventListener('click', () => {
    FL_FILTER = b.dataset.filter;
    maleFehlliste();
  }));
  $('flReihe').addEventListener('change', maleFehlliste);
  $('flBloecke').addEventListener('click', ev => {
    const c = ev.target.closest('.nr-chip');
    if (c) { oeffneFehlt($('flReihe').value, c.dataset.nummer); return; }
    const w = ev.target.closest('.wunsch-zeile');
    if (w) oeffneFehlt(w.dataset.reihe, w.dataset.nummer);
  });
  $('flBloecke').addEventListener('toggle', ev => {
    const d = ev.target;
    if (!d.matches || !d.matches('details')) return;
    const key = $('flReihe').value + '|' + d.dataset.block;
    if (d.open) FL_OFFEN.add(key); else FL_OFFEN.delete(key);
  }, true);
  $('fehltWunsch').addEventListener('click', fehltWunschUmschalten);
  $('fehltErfassen').addEventListener('click', fehltErfassen);
  $('statInhalt').addEventListener('click', ev => {
    const z = ev.target.closest('.stat-zeile');
    if (z && z.dataset.id) oeffneDetail(z.dataset.id);
  });
  $('flohNummer').addEventListener('input', flohAuswerten);
  $('flohReihe').addEventListener('change', flohAuswerten);
  $('flohNummer').addEventListener('focus', () => { flohSichtbar(); setTimeout(() => { if (document.activeElement === $('flohNummer')) flohSichtbar(); }, 350); });
  $('flohGekauft').addEventListener('click', flohGekauft);
  $('flohNummer').addEventListener('blur', flohFokusWeg);
  document.addEventListener('focusin', ev => {
    const el = ev.target;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.type === 'file') return;
    setTimeout(() => feldSichtbar(el), 320);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => { if (eingabeAktiv()) feldSichtbar(document.activeElement); });
  }
  window.addEventListener('resize', () => { if (eingabeAktiv()) feldSichtbar(document.activeElement); });
}

async function start() {
  bindLayout();
  bind();
  bindDetail();
  bindRegister();
  indexBereit = ladeIndex()
    .then(() => { fuelleReihen(); })
    .catch(() => { toast('Katalogindex konnte nicht geladen werden.'); });
  await indexBereit;
  await ladenSammlung();
  try { await registerSW(); } catch (_) { /* lokal ohne SW ist ok */ }
  window.__ltbTest = {
    version: 'v5',
    ready: Promise.resolve(true),
    baende: () => SAMMLUNG.slice(),
    sort: () => SORT,
    setSort: (s) => { SORT = s; $('btnSort').textContent = SORT_LABEL[SORT] || SORT; maleGalerie(); },
    sucheIndex,
    coverUrl,
    exportObjekt: () => ltbExportObjekt(SAMMLUNG, [...WUNSCH.values()]),
    wunsch: () => [...WUNSCH.keys()],
    setView,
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
