#!/bin/bash
# Läuft auf dem Webserver (vorübergehender Cron-Job bei Hostinger), nicht auf dem eigenen Computer.
#   veroeffentlichen.sh sichern              Sicherung von public_html anlegen und den Stand zeigen. Ändert nichts an der Website
#   veroeffentlichen.sh hoch <Commit>        genau diesen Stand aus GitHub veröffentlichen. Verlangt eine Sicherung vom selben Tag
#   veroeffentlichen.sh zurueck              letzte Sicherung wieder einspielen
# Zugangsdaten, Kundenanfragen, img/ und die Google-Bestätigung werden nie angefasst. Die Ausgabe enthält keine Geheimnisse.
set -euo pipefail
export TZ=Europe/Berlin
BASIS=${BASIS:-$HOME/domains/hanna-haus-renovieren.de}
WEB=$BASIS/public_html; SICH=$BASIS/sicherungen; REPO=Keroleshanna/Hanna-Haus-Renovieren
NUR_SERVER="mail-config.php renotrack-config.php renotrack-senden.php cron-status.php googlea6079b7788d19939.html"
[ -f "$WEB/index.html" ] || { echo "FEHLER: $WEB nicht gefunden"; exit 1; }
summen(){ (cd "$WEB"; for f in $NUR_SERVER; do [ -f "$f" ] && sha256sum "$f"; done; find img -type f 2>/dev/null | sort | xargs -r -d '\n' sha256sum) | sha256sum | cut -c1-16; }
neueste(){ ls -1t "$SICH"/website-*.tar.gz 2>/dev/null | head -1; }

case "${1:-}" in
sichern)
  mkdir -p "$SICH"; chmod 700 "$SICH"; Z=$SICH/website-$(date +%Y%m%d-%H%M%S).tar.gz
  (umask 077; tar -czf "$Z" -C "$BASIS" public_html); tar -tzf "$Z" >/dev/null
  echo "OK Sicherung: $(basename "$Z"), $(du -h "$Z" | cut -f1), $(tar -tzf "$Z" | grep -vc '/$') Dateien"
  echo "--- Dateien"; (cd "$WEB"; ls -A)
  echo "--- .htaccess"; cat "$WEB/.htaccess" 2>/dev/null || echo "(keine)"
  echo "--- Kontrollsumme der unveränderlichen Dateien: $(summen)" ;;
hoch)
  C=${2:-}; [[ $C =~ ^[a-f0-9]{40}$ ]] || { echo "FEHLER: vollständige Commit-Nummer fehlt"; exit 1; }
  S=$(neueste); case "$S" in *website-$(date +%Y%m%d)-*) ;; *) echo "FEHLER: keine Sicherung von heute"; exit 1;; esac
  T=$(mktemp -d "$BASIS/neu.XXXXXX"); trap 'rm -rf "$T"' EXIT
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$C" | tar -xz -C "$T" --strip-components=1
  N=$T/website; [ -f "$N/index.html" ] && [ -f "$N/anfrage.php" ] || { echo "FEHLER: Paket unvollständig"; exit 1; }
  if grep -lE "ENTWURF|KLÄREN" "$N"/*.html; then echo "FEHLER: Entwurf im Paket"; exit 1; fi
  for f in $NUR_SERVER; do rm -f "$N/$f"; done; rm -rf "$N/img"
  for f in "$N"/*.php; do php -l "$f" >/dev/null || { echo "FEHLER: $f"; exit 1; }; done
  VOR=$(summen)
  if [ ! -f "$WEB/alarm-config.php" ]; then
    A=$(sed -n "s/^const ANFRAGE_ALARM_AN *= *'\([^']*@[^']*\)'.*/\1/p" "$WEB/anfrage-lib.php" | head -1)
    if [ -n "$A" ]; then printf "<?php\nreturn ['an' => '%s'];\n" "$A" > "$WEB/alarm-config.php"; chmod 600 "$WEB/alarm-config.php"; echo "OK Empfänger der Warnungen übernommen"
    else echo "HINWEIS: kein Empfänger gefunden, Warnungen gehen an info@"; fi
  fi
  # Erst Bilder, Stile und Skripte, dann PHP und Seiten dicht hintereinander. Jede Datei wird erst fertig geschrieben und dann umbenannt.
  leg(){ install -D -m 644 "$N/$1" "$WEB/$1.neu"; mv -f "$WEB/$1.neu" "$WEB/$1"; }
  (cd "$N"; find . -type f | sed 's|^\./||' | sort) > "$T/liste"; mapfile -t ALLE < "$T/liste" # kein <(…): der Cron bei Hostinger hat kein /dev/fd
  for f in "${ALLE[@]}"; do case "$f" in *.php|*.html) ;; *) leg "$f";; esac; done
  for f in anfrage-lib.php anfrage.php anfrage-nachsenden.php; do leg "$f"; done
  for f in "${ALLE[@]}"; do case "$f" in *.html) leg "$f";; esac; done
  if ! grep -q "ErrorDocument 404" "$WEB/.htaccess" 2>/dev/null; then printf '\nErrorDocument 404 /404.html\n' >> "$WEB/.htaccess"; echo "OK Fehlerseite 404 eingetragen"; fi
  # Ohne www auf mit www leiten. Antwortet die Website danach nicht normal, wird die Änderung sofort zurückgenommen.
  if ! grep -q "ohne www auf mit www" "$WEB/.htaccess"; then
    cp -p "$WEB/.htaccess" "$T/htaccess-alt"
    printf '\n# ohne www auf mit www\nRewriteEngine On\nRewriteCond %%{HTTP_HOST} ^hanna-haus-renovieren\\.de$ [NC]\nRewriteRule ^(.*)$ https://www.hanna-haus-renovieren.de/$1 [R=301,L]\n' >> "$WEB/.htaccess"
    sleep 2; W1=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "https://www.hanna-haus-renovieren.de/?t=$$" || true); W2=$(curl -s -o /dev/null -m 20 -w '%{http_code} %{redirect_url}' "https://hanna-haus-renovieren.de/anfrage.html?t=$$" || true)
    if [ "$W1" = 200 ]; then echo "OK Umleitung auf www: $W1, $W2"; else cat "$T/htaccess-alt" > "$WEB/.htaccess"; echo "HINWEIS: Umleitung zurückgenommen, Antwort war $W1"; fi
  fi
  F=0; for f in "${ALLE[@]}"; do cmp -s "$N/$f" "$WEB/$f" || { echo "FEHLER: $f weicht ab"; F=1; }; done
  [ "$VOR" = "$(summen)" ] && echo "OK geschützte Dateien unverändert" || { echo "FEHLER: geschützte Dateien verändert"; F=1; }
  [ $F = 0 ] && echo "OK veröffentlicht: ${#ALLE[@]} Dateien, Stand $C"
  php "$WEB/anfrage-nachsenden.php" --pruefen || true ;;
zurueck)
  S=$(neueste); [ -n "$S" ] || { echo "FEHLER: keine Sicherung"; exit 1; }
  tar -xzf "$S" -C "$BASIS"; echo "OK zurückgespielt: $(basename "$S")" ;;
*) echo "Aufruf: sichern | hoch <Commit> | zurueck"; exit 1 ;;
esac
