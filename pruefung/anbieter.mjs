/* ------------------------------------------------------------------ */
/*  ANBIETER - status.aerodart.de                                      */
/*  Macht aus den Status-Seiten von Vercel, Supabase, GitHub und       */
/*  Upstash (alle Atlassian Statuspage) eine gemeinsame, kleine Form.  */
/*  Dieselben Regeln stehen in play-aerodart/lib/anbieter.ts.          */
/* ------------------------------------------------------------------ */

/** uses: die Bausteine, von denen AeroDart abhängt. regions: Rechenzentren, die uns betreffen. */
export const ANBIETER = {
  vercel: { url: "https://www.vercel-status.com", uses: /^(cdn|functions|serverless functions|dns|routing middleware|edge middleware|data cache|image optimization|cron jobs|builds?|.*\b(fra1|iad1)\b.*)$/i, regions: ["fra1", "iad1"] },
  supabase: { url: "https://status.supabase.com", uses: /^(api gateway|auth|database|realtime|connection pooler|.*\beu-west-2\b.*)$/i, regions: ["eu-west-2"] },
  github: { url: "https://www.githubstatus.com", uses: /^(git operations|api requests|webhooks|actions|pages)$/i, regions: [] },
  upstash: { url: "https://status.upstash.com", uses: /^(redis global|redis regional|.*\beu-central-1\b.*)$/i, regions: ["eu-central-1"] },
};

const COMPONENT = { operational: "ok", degraded_performance: "warn", partial_outage: "warn", major_outage: "down", under_maintenance: "wartung" };
const INDICATOR = { none: "ok", minor: "warn", major: "warn", critical: "down", maintenance: "wartung" };
const RANG = { unbekannt: 0, ok: 1, wartung: 2, warn: 3, down: 4 };
export const schlimmer = (a, b) => (RANG[b] > RANG[a] ? b : a);

/** Nennt die Meldung nur Rechenzentren, die wir nicht benutzen? */
export function woanders(key, text) {
  const { regions } = ANBIETER[key];
  if (!regions.length || /\ball (?:\w+ )?regions\b/i.test(text)) return false;
  const found = (text.match(/\b(?:[a-z]{3}1|(?:us|eu|ap|sa|ca|me|af|il|mx)-[a-z]+-?\d)\b/gi) || []).map((r) => r.toLowerCase());
  return found.length > 0 && !found.some((r) => regions.includes(r));
}

const cut = (s, n) => {
  const t = String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Ein Vorfall oder eine Wartung */
export function vorfall(key, i) {
  const parts = (i.components || []).map((c) => c.name);
  const wartung = i.impact === "maintenance" || Boolean(i.scheduled_for);
  return {
    id: `${key}-${i.id}`,
    bei: key,
    art: wartung ? "wartung" : "stoerung",
    titel: cut(i.name, 200),
    stufe: i.impact || "none",
    stand: i.status,
    von: (wartung && i.scheduled_for) || i.started_at || i.created_at,
    bis: i.resolved_at || (wartung ? i.scheduled_until : null) || null,
    link: i.shortlink || ANBIETER[key].url,
    teile: parts.slice(0, 8),
    ...(woanders(key, `${i.name} ${parts.join(" ")}`) ? { woanders: true } : {}),
    verlauf: (i.incident_updates || []).slice(0, 8).map((u) => ({ am: u.display_at || u.created_at, stand: u.status, text: cut(u.body, 700) })),
  };
}

/** Antwort von /api/v2/summary.json */
export function zusammen(key, s) {
  const { uses } = ANBIETER[key];
  const teile = (s?.components || []).filter((c) => !c.group && uses.test(c.name.trim())).map((c) => ({ name: c.name, zustand: COMPONENT[c.status] || "unbekannt" }));
  const offen = (s?.incidents || []).filter((i) => !["resolved", "postmortem"].includes(i.status)).map((i) => vorfall(key, i));
  let zustand = teile.length ? teile.reduce((a, t) => schlimmer(a, t.zustand), "ok") : INDICATOR[s?.status?.indicator] || "unbekannt";
  for (const o of offen) if (!o.woanders && o.stufe !== "none") zustand = schlimmer(zustand, INDICATOR[o.stufe] || "warn");
  const wartungen = (s?.scheduled_maintenances || []).filter((i) => i.status !== "completed").map((i) => vorfall(key, i));
  return { zustand, teile, offen, wartungen };
}
