/* ------------------------------------------------------------------ */
/*  PRÜFUNG - status.aerodart.de                                       */
/*  Läuft alle paar Minuten bei GitHub (.github/workflows/status.yml), */
/*  also unabhängig von Vercel und Supabase. Schreibt daten.json:      */
/*  aktueller Stand, 90 Tage Verlauf, Ausfälle und die Meldungen der   */
/*  Anbieter. Aufruf: node pruefung/pruefen.mjs <Ordner für die Daten> */
/* ------------------------------------------------------------------ */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { Resolver, resolve4, resolveNs } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { ANBIETER, vorfall, zusammen } from "./anbieter.mjs";

const TAGE = 90;
const LANGSAM_MS = 5000;
const DOMAIN = "aerodart.de";
export const DIENSTE = ["seite", "app", "admin", "login", "daten", "strato"];

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const holen = (url, ms = 12_000) => fetch(url, { redirect: "follow", signal: AbortSignal.timeout(ms), headers: { "User-Agent": "AeroDart-Status (+https://status.aerodart.de)", "Cache-Control": "no-cache" } });

/** Eine Seite aufrufen: { zustand, ms, grund } */
export async function seite(url, muss) {
  const start = Date.now();
  try {
    const r = await holen(url);
    const text = await r.text();
    const ms = Date.now() - start;
    // Vercel hält Rechner manchmal für Angreifer. Das ist kein Ausfall.
    if (r.headers.get("x-vercel-mitigated") || r.status === 429) return { zustand: "unbekannt", ms, grund: "Prüfung wurde abgewiesen" };
    if (!r.ok) return { zustand: "down", ms, grund: `Antwort ${r.status}` };
    if (muss && !muss.test(text)) return { zustand: "down", ms, grund: "Unerwarteter Inhalt" };
    if (text.includes("data-wartung")) return { zustand: "wartung", ms, grund: "Wartungsseite ist an" };
    return ms > LANGSAM_MS ? { zustand: "warn", ms, grund: "Antwortet langsam" } : { zustand: "ok", ms };
  } catch (e) {
    // Die Admin-Adresse gibt es vielleicht noch nicht
    if (e?.cause?.code === "ENOTFOUND" && url.includes("control.")) return { zustand: "unbekannt", ms: Date.now() - start, grund: "Adresse ist nicht eingerichtet" };
    return { zustand: "down", ms: Date.now() - start, grund: e?.name === "TimeoutError" ? "Keine Antwort" : "Nicht erreichbar" };
  }
}

/** Datenbank und Anmeldung, die App fragt beide selbst ab */
export async function innen(url) {
  try {
    const r = await holen(url);
    const d = r.ok ? await r.json() : null;
    if (!d?.db || !d?.auth) return null;
    const one = (x) => (!x.ok ? { zustand: "down", ms: x.ms, grund: "Antwortet nicht" } : x.ms > 2500 ? { zustand: "warn", ms: x.ms, grund: "Antwortet langsam" } : { zustand: "ok", ms: x.ms });
    return { daten: one(d.db), login: one(d.auth) };
  } catch {
    return null;
  }
}

/** Fragt die Nameserver der Domain direkt, ohne Zwischenspeicher */
export async function dns() {
  const start = Date.now();
  try {
    const names = await resolveNs(DOMAIN);
    const oks = await Promise.all(
      names.slice(0, 4).map(async (n) => {
        try {
          const r = new Resolver({ timeout: 4000, tries: 2 });
          r.setServers(await resolve4(n));
          return (await r.resolve4(DOMAIN)).length > 0;
        } catch {
          return false;
        }
      }),
    );
    const ms = Date.now() - start;
    const good = oks.filter(Boolean).length;
    if (good === oks.length) return { zustand: "ok", ms };
    return good ? { zustand: "warn", ms, grund: "Ein Nameserver antwortet nicht" } : { zustand: "down", ms, grund: "Nameserver antworten nicht" };
  } catch {
    return { zustand: "unbekannt", ms: Date.now() - start, grund: "Prüfung nicht möglich" };
  }
}

/** Ein einzelner Aussetzer zählt nicht: erst beim zweiten Mal */
export async function sicher(f, warte = 8000) {
  const a = await f();
  if (a && a.zustand !== "down") return a;
  await pause(warte);
  return f();
}

const json = async (url) => {
  const r = await holen(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};

export async function anbieter(key, warte = 4000) {
  const base = `${ANBIETER[key].url}/api/v2`;
  const versuch = async (url) => {
    try {
      return await json(url);
    } catch {
      await pause(warte);
      return json(url).catch(() => null);
    }
  };
  const [s, i] = await Promise.all([versuch(`${base}/summary.json`), versuch(`${base}/incidents.json`)]);
  if (!s) return { jetzt: { zustand: "unbekannt", teile: [], offen: [], wartungen: [] }, frueher: [] };
  return { jetzt: zusammen(key, s), frueher: (i?.incidents || []).map((x) => vorfall(key, x)) };
}

const RANG = { unbekannt: 0, ok: 1, wartung: 2, warn: 3, down: 4 };
/** Neuen Stand in die bisherigen Daten einrechnen */
export function einrechnen(alt, dienste, anb, now = Date.now()) {
  const am = new Date(now).toISOString();
  // Der Tag gilt nach deutscher Zeit
  const tag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(now);
  const grenze = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(now - (TAGE - 1) * 86_400_000);
  const d = { seit: alt?.seit || am, am, dienste, anbieter: {}, tage: { ...(alt?.tage || {}) }, ausfaelle: [...(alt?.ausfaelle || [])], vorfaelle: {} };
  // Wie lange stand der vorige Stand? Lücken über eine halbe Stunde zählen nicht mit.
  const min = alt?.am ? Math.min(30, Math.max(0, (now - Date.parse(alt.am)) / 60_000)) : 0;

  const alle = { ...dienste, ...Object.fromEntries(Object.entries(anb).map(([k, a]) => [k, a.jetzt])) };
  for (const [k, x] of Object.entries(alle)) {
    const tage = Object.fromEntries(Object.entries(d.tage[k] || {}).filter(([t]) => t >= grenze));
    const t = { gut: 0, schlecht: 0, langsam: 0, wartung: 0, ...(tage[tag] || {}) };
    const feld = { ok: "gut", warn: "langsam", down: "schlecht", wartung: "wartung" }[x.zustand];
    if (feld) t[feld] = Math.round((t[feld] + (min || 5)) * 10) / 10;
    tage[tag] = t;
    d.tage[k] = tage;
  }
  // Eigene Ausfälle: auf, solange er dauert, zu beim ersten guten Stand
  for (const [k, x] of Object.entries(dienste)) {
    const offen = d.ausfaelle.find((a) => a.dienst === k && !a.bis);
    if (x.zustand === "unbekannt") continue;
    if (x.zustand === "ok") {
      if (offen) offen.bis = am;
    } else if (offen) {
      if (RANG[x.zustand] > RANG[offen.zustand]) Object.assign(offen, { zustand: x.zustand, grund: x.grund });
    } else d.ausfaelle.push({ id: `${k}-${now}`, dienst: k, zustand: x.zustand, grund: x.grund, von: am, bis: null });
  }
  d.ausfaelle = d.ausfaelle.filter((a) => !a.bis || Date.parse(a.bis) > now - TAGE * 86_400_000).slice(-300);
  // Meldungen der Anbieter: neue und geänderte ersetzen die alten
  for (const [k, a] of Object.entries(anb)) {
    d.anbieter[k] = { ...a.jetzt, am: a.jetzt.zustand === "unbekannt" ? alt?.anbieter?.[k]?.am || null : am };
    const mix = new Map((alt?.vorfaelle?.[k] || []).map((v) => [v.id, v]));
    for (const v of [...a.frueher, ...a.jetzt.offen, ...a.jetzt.wartungen]) mix.set(v.id, v);
    d.vorfaelle[k] = [...mix.values()].filter((v) => Date.parse(v.bis || v.von) > now - TAGE * 86_400_000).sort((x, y) => Date.parse(y.von) - Date.parse(x.von)).slice(0, 80);
  }
  return d;
}

async function main(dir) {
  // Keine Datei: erster Lauf. Eine kaputte Datei bricht hier ab, statt den Verlauf zu überschreiben.
  const roh = await readFile(`${dir}/daten.json`, "utf8").catch(() => "");
  const alt = roh ? JSON.parse(roh) : null;
  const [web, app, admin, strato, ...anb] = await Promise.all([
    sicher(() => seite(`https://${DOMAIN}/`, /AeroDart/)),
    sicher(() => seite(`https://play.${DOMAIN}/login`, /AeroDart/i)),
    sicher(() => seite(`https://control.${DOMAIN}/admin`, /AeroDart/i)),
    sicher(dns),
    ...Object.keys(ANBIETER).map((k) => anbieter(k)),
  ]);
  const drin = (await innen(`https://play.${DOMAIN}/api/status`)) || (await pause(5000), await innen(`https://play.${DOMAIN}/api/status`));
  const fehlt = { zustand: "unbekannt", grund: "Über die App gerade nicht prüfbar" };
  const dienste = { seite: web, app, admin, login: drin?.login || fehlt, daten: drin?.daten || fehlt, strato };
  const neu = einrechnen(alt, dienste, Object.fromEntries(Object.keys(ANBIETER).map((k, i) => [k, anb[i]])));
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/daten.json`, JSON.stringify(neu));
  console.log(Object.entries({ ...dienste, ...neu.anbieter }).map(([k, x]) => `${k}: ${x.zustand}${x.grund ? ` (${x.grund})` : ""}`).join("\n"));
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main(process.argv[2] || "daten");
