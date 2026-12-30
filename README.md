# status.aerodart.de

Zeigt, ob AeroDart läuft und was die Anbieter dahinter melden. Die Seite liegt bei GitHub Pages, also getrennt von Vercel und Supabase. Fällt dort etwas aus, ist sie trotzdem erreichbar.

- `seite/` ist die Seite selbst, ohne Baukasten: HTML, CSS, JavaScript.
- `pruefung/` läuft alle paar Minuten über GitHub Actions. Sie ruft App, Webseite und Admin-Portal auf, fragt die Nameserver und liest die Status-Seiten von Vercel, Supabase, GitHub und Upstash.
- Das Ergebnis liegt im Zweig `daten`. Den legt die Prüfung selbst an, bitte nicht löschen: Darin steht der Verlauf der letzten 90 Tage.

Den genauen Stand von Datenbank und Anmeldung liefert `play.aerodart.de/api/status`.

## Einrichten

1. Öffentliches Repo `aerodart-status` anlegen, Zweig `main`.
2. Settings > Pages > Source: **GitHub Actions**.
3. Alle Dateien hochladen, auch `.github/workflows/status.yml`.
4. Settings > Pages > Custom domain: `status.aerodart.de`.
5. Beim Domain-Anbieter einen CNAME anlegen: `status` zeigt auf `DEIN-GITHUB-NAME.github.io`.
6. Sobald GitHub das Zertifikat hat: **Enforce HTTPS** einschalten.

Von Hand starten: Actions > Status > Run workflow.
