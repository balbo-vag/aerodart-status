/* ------------------------------------------------------------------ */
/*  status.aerodart.de                                                 */
/*  Zwei Quellen: daten.json schreibt GitHub alle paar Minuten, mit    */
/*  Verlauf und Meldungen (pruefung/). Dazu fragt diese Seite selbst   */
/*  bei play.aerodart.de nach, das ist sekundengenau. Fällt eine       */
/*  Quelle aus, reicht die andere.                                     */
/* ------------------------------------------------------------------ */

const APP = "https://play.aerodart.de/api/status";
const FRISCH_MS = 20 * 60_000;
const NEU_MS = 60_000;
const TAGE = 90;

const DIENSTE = [
  { id: "app", name: "App", was: "play.aerodart.de" },
  { id: "login", name: "Anmeldung", was: "Konten und Einloggen" },
  { id: "daten", name: "Datenbank", was: "Spiele, Statistik, Freunde" },
  { id: "seite", name: "Webseite", was: "aerodart.de" },
];
const ANBIETER = [
  { id: "vercel", name: "Vercel", was: "Hier laufen App und Webseite", link: "https://www.vercel-status.com" },
  { id: "supabase", name: "Supabase", was: "Datenbank, Anmeldung, Live-Verbindung", link: "https://status.supabase.com" },
  { id: "github", name: "GitHub", was: "AeroFLY-Downloads und diese Seite", link: "https://www.githubstatus.com" },
  { id: "upstash", name: "Upstash", was: "Schutz vor zu vielen Aufrufen", link: "https://status.upstash.com" },
];
const ALLE = [...DIENSTE, ...ANBIETER];
const NAME = Object.fromEntries(ALLE.map((x) => [x.id, x.name]));

const WORT = { ok: "Läuft", warn: "Eingeschränkt", down: "Ausgefallen", wartung: "Wartung", unbekannt: "Unbekannt" };
const FARBE = { ok: "#35d29a", warn: "#ffc21a", down: "#ff5d63", wartung: "#6fb6ff", unbekannt: "#55687f" };
const RANG = { unbekannt: 0, ok: 1, wartung: 2, warn: 3, down: 4 };
const STAND = { investigating: "Wird untersucht", identified: "Ursache gefunden", monitoring: "Wird beobachtet", resolved: "Behoben", postmortem: "Bericht", scheduled: "Geplant", in_progress: "Läuft gerade", verifying: "Wird geprüft", completed: "Abgeschlossen", update: "Neuer Stand" };

const $ = (id) => document.getElementById(id);
/** Element bauen. Texte kommen immer als Text hinein, nie als HTML: Sie stammen zum Teil von fremden Seiten. */
const el = (tag, props = {}, ...kids) => {
  const n = tag.startsWith("svg:") ? document.createElementNS("http://www.w3.org/2000/svg", tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null && v !== false) k.startsWith("on") ? n.addEventListener(k.slice(2), v) : n.setAttribute(k, v === true ? "" : v);
  n.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false && k !== ""));
  return n;
};
const mal = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
const uhr = (t) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const datum = (t, o = { day: "numeric", month: "long" }) => new Date(t).toLocaleDateString("de-DE", o);
const tagKey = (t) => new Intl.DateTimeFormat("sv-SE").format(new Date(t));
const dauer = (ms) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} Min.`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} Std. ${m % 60} Min.` : `${h} Std.`;
  return mal(Math.round(h / 24), "Tag", "Tage");
};

/* ---------- Daten holen ---------- */
let D = null;
let L = null;
let appWeg = false;
let am = 0;

async function hole(url, ms = 9000) {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
async function laden() {
  $("neu").disabled = true;
  const [d, l] = await Promise.allSettled([hole(window.QUELLE || "daten.json"), hole(APP)]);
  if (d.status === "fulfilled" && d.value?.dienste) D = d.value;
  L = l.status === "fulfilled" && l.value?.db ? l.value : null;
  appWeg = !L;
  am = Date.now();
  $("neu").disabled = false;
  zeigen();
}

/* ---------- Beide Quellen zusammenführen ---------- */
const frisch = () => Boolean(D && Date.now() - Date.parse(D.am) < FRISCH_MS);
const messung = (x) => (!x.ok ? { zustand: "down", grund: "Antwortet nicht" } : x.ms > 2500 ? { zustand: "warn", grund: "Antwortet langsam" } : { zustand: "ok" });

function lage() {
  const alt = D?.dienste || {};
  const leer = { zustand: "unbekannt", grund: "Noch nicht geprüft" };
  const z = {};
  for (const { id } of ALLE) z[id] = (frisch() && (alt[id] || D.anbieter?.[id])) || { ...leer, ...(D ? { grund: `Zuletzt geprüft um ${uhr(D.am)}` } : {}) };
  if (L) {
    z.app = L.wartung ? { zustand: "wartung", grund: "Wartungsseite ist an" } : alt.app?.zustand === "warn" && frisch() ? alt.app : { zustand: "ok" };
    z.login = messung(L.auth);
    z.daten = messung(L.db);
    for (const [k, a] of Object.entries(L.anbieter || {})) if (a && z[k]) z[k] = a;
  } else if (appWeg && z.app.zustand === "ok") z.app = { zustand: "warn", grund: "Von deinem Gerät aus gerade nicht erreichbar" };
  else if (appWeg && z.app.zustand === "unbekannt") z.app = { zustand: "down", grund: "Antwortet nicht" };
  return z;
}

/* ---------- Kopf ---------- */
function kopf(z) {
  const eigen = DIENSTE.filter((d) => RANG[z[d.id].zustand] >= 2);
  const fremd = ANBIETER.filter((d) => RANG[z[d.id].zustand] >= 3);
  const weg = eigen.filter((d) => z[d.id].zustand === "down");
  const wer = fremd.map((d) => d.name).join(" und ");
  if (!navigator.onLine) return ["Du bist offline", "Sobald du wieder Internet hast, steht hier der aktuelle Stand."];
  if (z.app.zustand === "wartung") return ["Wartung läuft", "Wir arbeiten gerade an der App. Sie kommt von selbst zurück."];
  if (z.app.zustand === "down" && !frisch()) return ["Die App antwortet nicht", "Unsere eigene Prüfung ist gerade auch nicht abrufbar. Läuft dein Internet?"];
  if (z.app.zustand === "down") return ["Die App ist ausgefallen", fremd.length ? `${wer} meldet Probleme, daran liegt es vermutlich.` : "Wir sehen das auch. Hier steht, sobald sie wieder läuft."];
  if (weg.length) return [`${weg[0].name} ausgefallen`, fremd.length ? `${wer} meldet Probleme, daran liegt es vermutlich.` : "Der Rest von AeroDart läuft."];
  if (eigen.length) return ["Läuft nicht ganz rund", eigen.map((d) => `${d.name}: ${z[d.id].grund || WORT[z[d.id].zustand]}`).join(". ") + "."];
  if (fremd.length) return ["AeroDart läuft", `${wer} meldet eine Störung. Bei uns ist davon noch nichts zu sehen, es kann aber ruckeln.`];
  if (DIENSTE.every((d) => z[d.id].zustand === "unbekannt")) return ["Stand unbekannt", "Gerade antwortet keine unserer Prüfungen. Versuch es gleich noch einmal."];
  return ["Alles läuft", "Spielen, einloggen, Statistik: alles da. Auch die Anbieter dahinter melden nichts."];
}

/* ---------- Scheibe: 20 Segmente, je eigener Dienst drei, je Anbieter zwei ---------- */
const at = (r, deg) => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
const feld = (r0, r1, a, b) => `M${at(r0, a)}L${at(r1, a)}A${r1} ${r1} 0 0 1 ${at(r1, b)}L${at(r0, b)}A${r0} ${r0} 0 0 0 ${at(r0, a)}Z`;
function scheibe(z) {
  const svg = $("scheibe");
  const mitte = ALLE.reduce((a, d) => (RANG[z[d.id].zustand] > RANG[a] ? z[d.id].zustand : a), "unbekannt");
  const name = el("svg:text", { y: 214, "font-size": 17, "aria-hidden": "true" });
  let platz = 0;
  const kids = ALLE.map((d) => {
    const s = z[d.id].zustand;
    const ab = platz;
    const zahl = DIENSTE.includes(d) ? 3 : 2;
    platz += zahl;
    const a = ab * 18 - 27;
    const paths = Array.from({ length: zahl }, (_, k) => k).flatMap((k) => {
      const von = a + k * 18 + 0.9;
      const bis = a + (k + 1) * 18 - 0.9;
      const hell = (ab + k) % 2 ? 0.5 : 0.34;
      return [
        [30, 98, hell],
        [101, 112, 0.95],
        [115, 163, hell],
        [166, 180, 0.95],
      ].map(([r0, r1, o]) => el("svg:path", { d: feld(r0, r1, von, bis), fill: FARBE[s], "fill-opacity": s === "unbekannt" ? o * 0.5 : o, class: s === "down" ? "puls" : undefined }));
    });
    const zeig = () => (name.textContent = `${d.name}: ${WORT[s]}`);
    const ruhe = () => (name.textContent = "");
    return el("svg:a", { href: `#d-${d.id}`, "aria-label": `${d.name}: ${WORT[s]}`, onmouseenter: zeig, onfocus: zeig, onmouseleave: ruhe, onblur: ruhe }, paths);
  });
  svg.replaceChildren(el("svg:circle", { r: 190, fill: "#050b14" }), ...kids, el("svg:circle", { r: 26, fill: "#050b14" }), el("svg:circle", { r: 22, fill: FARBE[mitte], "fill-opacity": 0.45 }), el("svg:circle", { r: 10, fill: FARBE[mitte] }), name);
}

/* ---------- 90 Tage ---------- */
const HEUTE = () => {
  const t = new Date();
  t.setHours(12, 0, 0, 0);
  return t.getTime();
};
function streifen(id, fremd) {
  const heute = HEUTE();
  const min = {};
  const liste = (D?.vorfaelle?.[id] || []).filter((v) => !v.woanders && v.art === "stoerung" && v.stufe !== "none");
  // GitHub & Co. liefern die letzten 50 Meldungen. Reichen die nicht 90 Tage zurück, bleibt der Anfang leer.
  const alleV = D?.vorfaelle?.[id] || [];
  const ab = fremd && alleV.length >= 45 ? tagKey(Math.min(...alleV.map((v) => Date.parse(v.von)))) : "";
  const tage = Array.from({ length: TAGE }, (_, i) => {
    const t = heute - (TAGE - 1 - i) * 86_400_000;
    const k = tagKey(t);
    let s = "leer";
    let text = "keine Daten";
    if (fremd && D?.vorfaelle?.[id] && k >= ab) {
      const da = liste.filter((v) => tagKey(v.von) <= k && tagKey(v.bis || Date.now()) >= k);
      s = da.length ? (da.some((v) => v.stufe === "critical") ? "down" : "warn") : "ok";
      text = da.length ? da.map((v) => v.titel).join(" / ") : "nichts gemeldet";
    } else if (!fremd) {
      const x = D?.tage?.[id]?.[k];
      if (x) {
        min.gut = (min.gut || 0) + x.gut + x.langsam;
        min.weg = (min.weg || 0) + x.schlecht;
        s = x.schlecht >= 15 ? "down" : x.schlecht > 0 || x.langsam >= 15 ? "warn" : x.wartung > 0 ? "wartung" : x.gut > 0 ? "ok" : "leer";
        text = x.schlecht ? `${Math.round(x.schlecht)} Min. ausgefallen` : x.wartung ? `${Math.round(x.wartung)} Min. Wartung` : s === "leer" ? text : s === "warn" ? "zeitweise langsam" : "ohne Ausfall";
      }
    }
    return { t, s, text };
  });
  const farbe = { ...FARBE, leer: "#1b2b44" };
  const svg = el(
    "svg:svg",
    { viewBox: "0 0 540 28", preserveAspectRatio: "none", role: "img", "aria-label": `${NAME[id]}: Verlauf der letzten 90 Tage` },
    tage.map((x, i) => el("svg:rect", { x: i * 6, width: 4, height: 28, rx: 1, fill: farbe[x.s], "fill-opacity": x.s === "ok" ? 0.75 : 1 }, el("svg:title", {}, `${datum(x.t)}: ${x.text}`))),
  );
  const da = tage.filter((x) => x.s !== "leer");
  let summe = "Der Verlauf füllt sich ab jetzt";
  if (da.length && fremd) {
    const n = da.filter((x) => x.s !== "ok").length;
    summe = n ? `An ${mal(n, "Tag", "Tagen")} etwas gemeldet` : "Nichts gemeldet";
  } else if (min.gut || min.weg) {
    const p = (100 * min.gut) / (min.gut + min.weg);
    summe = `${(p === 100 ? 100 : Math.min(99.99, p)).toLocaleString("de-DE", { maximumFractionDigits: 2 })} % erreichbar`;
  }
  const seit = da.length && da.length < TAGE ? `Seit ${datum(da[0].t)}` : "Letzte 90 Tage";
  return el("div", { class: "tage" }, svg, el("p", {}, el("span", {}, seit), el("span", {}, summe)));
}

function zeile(d, z, fremd) {
  const s = z[d.id];
  const teile = (s.teile || []).filter((t) => t.zustand !== "ok" && t.zustand !== "unbekannt").map((t) => t.name);
  const grund = s.grund || (teile.length ? teile.slice(0, 3).join(", ") : "");
  return el(
    "li",
    { id: `d-${d.id}` },
    el("div", {}, el("h3", {}, d.name), el("p", { class: "was" }, s.zustand === "ok" || !grund ? d.was : grund)),
    el("span", { class: "zustand", "data-z": s.zustand }, WORT[s.zustand]),
    streifen(d.id, fremd),
  );
}

/* ---------- Meldungen ---------- */
function meldung(v) {
  const eigen = !v.bei;
  const von = Date.parse(v.von);
  const offen = v.art !== "wartung" && !v.bis;
  const z = v.art === "wartung" ? "wartung" : eigen ? v.zustand : v.stufe === "critical" ? "down" : v.stufe === "none" ? "unbekannt" : "warn";
  const wer = eigen ? "Von uns gemessen" : [NAME[v.bei], v.woanders && "betrifft andere Regionen", v.teile?.slice(0, 3).join(", ")].filter(Boolean).join(", ");
  const zeit = v.art === "wartung" && von > Date.now() ? `${datum(von)}, ${uhr(von)}` : offen ? "läuft noch" : v.bis ? `${uhr(von)}, ${dauer(Date.parse(v.bis) - von)}` : uhr(von);
  const mehr = eigen
    ? [el("p", {}, `${v.grund || "Ausfall"}. ${v.bis ? `Von ${datum(von)}, ${uhr(von)} bis ${tagKey(von) === tagKey(v.bis) ? "" : `${datum(v.bis)}, `}${uhr(v.bis)}.` : `Seit ${datum(von)}, ${uhr(von)}.`}`)]
    : [
        ...(v.verlauf || []).map((u) => el("p", {}, el("small", {}, `${STAND[u.stand] || u.stand || "Neuer Stand"}, ${datum(u.am)}, ${uhr(u.am)}`), el("span", { lang: "en" }, u.text))),
        el("p", {}, el("a", { href: /^https:\/\//.test(v.link || "") ? v.link : "#", rel: "noopener", target: "_blank" }, `Original bei ${NAME[v.bei]}`)),
      ];
  return el(
    "li",
    {},
    el("details", {}, el("summary", { "data-z": z }, el("span", {}, el("span", { class: "kopfzeile", lang: eigen ? undefined : "en" }, eigen ? `${NAME[v.dienst]}: ${v.zustand === "down" ? "ausgefallen" : v.zustand === "wartung" ? "Wartung" : "eingeschränkt"}` : v.titel), el("span", { class: "wer" }, wer)), el("span", { class: "dauer" }, zeit)), el("div", { class: "mehr" }, mehr)),
  );
}

let nur = "alle";
let fern = false;
let anzahl = 8;
function verlauf() {
  // Nur Dienste, die hier auch stehen
  const alle = [...(D?.ausfaelle || []).filter((a) => DIENSTE.some((d) => d.id === a.dienst)).map((a) => ({ ...a, art: a.zustand === "wartung" ? "wartung" : "stoerung" })), ...Object.values(D?.vorfaelle || {}).flat()].filter((v) => Date.parse(v.von) <= Date.now()).sort((a, b) => Date.parse(b.von) - Date.parse(a.von));
  const von = (v) => v.bei || "eigen";
  const passt = alle.filter((v) => nur === "alle" || von(v) === nur);
  const weit = passt.filter((v) => v.woanders).length;
  const zu = passt.filter((v) => fern || !v.woanders);

  $("filter").replaceChildren(
    ...[["alle", "Alles"], ["eigen", "AeroDart"], ...ANBIETER.map((x) => [x.id, x.name])].map(([k, t]) =>
      el("button", { type: "button", "aria-pressed": String(nur === k), onclick: () => ((nur = k), (anzahl = 8), verlauf()) }, t),
    ),
  );
  const tage = new Map();
  for (const v of zu) {
    const k = tagKey(v.von);
    tage.set(k, [...(tage.get(k) || []), v]);
  }
  const liste = [...tage.entries()];
  const raus = [];
  if (!liste.length) raus.push(el("p", { class: "leer" }, D ? "In den letzten 90 Tagen nichts Besonderes." : "Der Verlauf ist gerade nicht abrufbar."));
  for (const [k, vs] of liste.slice(0, anzahl)) {
    const t = `${k}T12:00:00`;
    raus.push(el("div", { class: "tag" }, el("h3", {}, k === tagKey(Date.now()) ? "Heute" : datum(t, { weekday: "long", day: "numeric", month: "long" })), el("ul", { class: "meldungen" }, vs.map(meldung))));
  }
  const knopf = [];
  if (liste.length > anzahl) knopf.push(el("button", { type: "button", class: "knopf weiter", onclick: () => ((anzahl += 14), verlauf()) }, "Ältere zeigen"));
  if (weit) knopf.push(el("button", { type: "button", class: "knopf weiter", onclick: () => ((fern = !fern), verlauf()) }, fern ? "Andere Regionen ausblenden" : `${mal(weit, "Meldung", "Meldungen")} aus anderen Regionen zeigen`));
  if (knopf.length) raus.push(el("div", { class: "filter" }, knopf));
  $("verlauf").replaceChildren(...raus);
}

/* ---------- Alles zeichnen ---------- */
let sah = "";
function zeigen() {
  const z = lage();
  const [t, s] = kopf(z);
  $("titel").textContent = t;
  $("satz").textContent = s;
  document.title = t === "Alles läuft" ? "AeroDart Status" : `${t} | AeroDart Status`;
  $("stand").textContent = `Stand ${uhr(am)}${L?.version ? `, AeroDart ${L.version}` : ""}`;
  // Nur neu zeichnen, wenn sich etwas geändert hat: Aufgeklappte Meldungen bleiben offen
  const jetzt = JSON.stringify([z, D?.am, L?.modi, L?.turniere]);
  if (jetzt === sah) return;
  sah = jetzt;
  scheibe(z);

  const hin = [];
  const offen = ANBIETER.flatMap((a) => (L?.anbieter?.[a.id]?.offen || (frisch() && D.anbieter?.[a.id]?.offen) || []).filter((v) => !v.woanders && v.stufe !== "none"));
  for (const v of offen)
    hin.push(el("div", { class: "hinweis", "data-z": v.stufe === "critical" ? "down" : "warn" }, el("strong", {}, `${NAME[v.bei]}: `, el("span", { lang: "en" }, v.titel)), el("p", {}, `${STAND[v.stand] || v.stand}, seit ${datum(v.von)}, ${uhr(v.von)}.`)));
  if (L?.modi?.length)
    hin.push(el("div", { class: "hinweis", "data-z": "wartung" }, el("strong", {}, "Gerade nicht spielbar"), el("p", {}, L.modi.map((m) => (m.bis ? `${m.titel} (wieder da am ${datum(m.bis)}, ${uhr(m.bis)})` : m.titel)).join(", "))));
  $("hinweise").replaceChildren(...hin);

  $("eigen").replaceChildren(...DIENSTE.map((d) => zeile(d, z)));
  $("anbieter").replaceChildren(...ANBIETER.map((d) => zeile(d, z, true)));

  const plan = ANBIETER.flatMap((a) => L?.anbieter?.[a.id]?.wartungen || D?.anbieter?.[a.id]?.wartungen || [])
    .filter((v) => !v.woanders && Date.parse(v.bis || v.von) > Date.now())
    .sort((a, b) => Date.parse(a.von) - Date.parse(b.von));
  $("geplant").hidden = !plan.length;
  $("wartungen").replaceChildren(...plan.map(meldung));
  verlauf();
}

$("neu").addEventListener("click", laden);
addEventListener("online", laden);
addEventListener("offline", zeigen);
document.addEventListener("visibilitychange", () => !document.hidden && Date.now() - am > NEU_MS && laden());
setInterval(() => !document.hidden && laden(), NEU_MS);
laden();
