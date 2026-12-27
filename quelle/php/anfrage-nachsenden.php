<?php
// Sendet gespeicherte Anfragen nach, deren E-Mail nicht zugestellt wurde. Nur auf dem Server (Cron oder SSH), nie im Browser.
//   php anfrage-nachsenden.php              fällige offene Anfragen senden (so läuft es im Cron)
//   php anfrage-nachsenden.php --jetzt      alle offenen sofort senden, ohne Wartezeit
//   php anfrage-nachsenden.php --pruefen    Ordner, Rechte und Einstellungen prüfen (sendet nichts)
//   php anfrage-nachsenden.php --testfehler legt EINE Testanfrage an, deren erster Versand absichtlich scheitert
//   php anfrage-nachsenden.php --liste      offene Anfragen anzeigen
//   php anfrage-nachsenden.php --zeigen ID  eine offene Anfrage vollständig anzeigen
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('Europe/Berlin');
require __DIR__ . '/anfrage-lib.php';
if (speicher_ordner() === null) { fwrite(STDERR, "Speicherordner nicht gefunden.\n"); exit(2); }
$befehl = $argv[1] ?? '';
if ($befehl === '--liste') {
    foreach (offene() as $a) echo $a['id'], ' | ', $a['eingang'], ' | Versuche: ', $a['versuche'], ' | ', $a['art'], "\n"; // ohne Kundendaten, die Ausgabe kann bei Hostinger stehen bleiben
    echo count(offene()), " offen\n";
    exit(0);
}
if ($befehl === '--zeigen') {
    $a = lesen((string)($argv[2] ?? ''));
    if (!$a) { fwrite(STDERR, "Nicht gefunden.\n"); exit(1); }
    echo $a['text'] ?? "Bereits gesendet, Kundendaten gelöscht.\n";
    exit(0);
}
if ($befehl === '--pruefen') {
    $d = (string)speicher_ordner(); $web = basename(__DIR__) === 'public_html' ? __DIR__ : (string)realpath(__DIR__);
    // Dateisperre: hält eine Sperre, darf ein zweiter Zugriff sie nicht auch bekommen.
    $s1 = @fopen("$d/pruefung.lock", 'c'); $s2 = @fopen("$d/pruefung.lock", 'c');
    $sperre = $s1 && $s2 && flock($s1, LOCK_EX | LOCK_NB) && !flock($s2, LOCK_EX | LOCK_NB);
    if ($s1) { flock($s1, LOCK_UN); fclose($s1); } if ($s2) fclose($s2);
    @unlink("$d/pruefung.lock");
    $schl = array_filter(["$d/abdruck-schluessel.php", "$d/abdruck-schluessel-kopie.php"], 'is_file');
    $alle = array_filter(array_map('lesen', alle_ids())); $spiel = 1500; // 25 Minuten, zwei Cron-Läufe Reserve
    $test = "$d/pruefung.tmp"; $cfg = getenv('ANFRAGE_MAILCONFIG') ?: __DIR__ . '/mail-config.php';
    $punkte = [
        'PHP ' . PHP_VERSION . ' (mindestens 8.0)' => PHP_VERSION_ID >= 80000 && extension_loaded('mbstring') && extension_loaded('openssl'),
        "Speicherordner: $d" => true,
        'Ordner liegt außerhalb von ' . $web => strpos($d . '/', rtrim($web, '/') . '/') !== 0,
        'Ordnerrechte 700 (ist: ' . substr(sprintf('%o', fileperms($d)), -3) . ')' => (fileperms($d) & 0777) === 0700,
        'Ordner beschreibbar' => @file_put_contents($test, 'x') === 1 && @unlink($test),
        'mail-config.php mit host, user und pass' => is_file($cfg) && is_array($c = require $cfg) && !empty($c['host']) && !empty($c['user']) && !empty($c['pass']),
        'Keine beschädigten Anfragen (' . count(unlesbare()) . ')' => !unlesbare(),
        'Dateisperre (flock) wirkt' => $sperre,
        'Schlüsseldateien: ' . count($schl) . ' (2 erwartet, 0 vor der ersten Anfrage oder dem ersten Cron-Lauf)' => in_array(count($schl), [0, 2], true),
        'Schlüsseldateien unbeschädigt und gleich' => !$schl || (count($schl) === 2 && schluessel_lesen("$d/abdruck-schluessel.php") !== '' && schluessel_lesen("$d/abdruck-schluessel.php") === schluessel_lesen("$d/abdruck-schluessel-kopie.php")),
        'Dateirechte der Schlüsseldateien 600' => !array_filter($schl, fn($f) => (fileperms($f) & 0777) !== 0600),
        'Keine nicht zugestellte Anfrage älter als 30 Tage' => !array_filter($alle, fn($a) => ($a['status'] ?? '') === 'offen' && strtotime($a['eingang']) < time() - ANFRAGE_OFFEN_TAGE * 86400 - $spiel),
        'Kein Fingerabdruck älter als 24 Stunden' => !array_filter($alle, fn($a) => !empty($a['abdruck']) && strtotime($a['eingang']) < time() - ANFRAGE_DOPPELT_ZEIT - $spiel),
        'Dateirechte der Anfragen 600' => !array_filter(glob("$d/anfrage-*.php") ?: [], fn($f) => (fileperms($f) & 0777) !== 0600),
    ];
    foreach ($punkte as $text => $gut) echo $gut ? 'OK      ' : 'FEHLER  ', $text, "\n";
    echo 'Offen: ', count(offene()), "\n";
    exit(in_array(false, $punkte, true) ? 1 : 0);
}
if ($befehl === '--testfehler') {
    // Höchstens eine Testanfrage pro Tag, auch wenn der Befehl mehrmals läuft.
    $id = substr(hash('sha256', 'testfehler-' . date('Y-m-d')), 0, 12);
    if (lesen($id)) { echo "Testanfrage $id gibt es heute schon.\n"; exit(0); }
    $jetzt = date('Y-m-d H:i:s');
    $t = "INTERNER TEST, kein Kunde, bitte nicht anrufen.\nGeprüft wird: erster Versand scheitert, danach kommt die Anfrage nachträglich an.\nAnfrage-ID: $id\n";
    $a = ['id' => $id, 'status' => 'offen', 'eingang' => $jetzt, 'versuche' => 1, 'letzter_versuch' => $jetzt, 'alarm' => '', 'art' => 'Test', 'email' => '', 'betreff' => 'INTERNER TEST, kein Kunde', 'text' => $t];
    // Absichtlich falscher Server auf dem eigenen Rechner: berührt weder Postfach noch echte Anfragen.
    $gesendet = smtp_send(['host' => '127.0.0.1', 'port' => 1, 'user' => '-', 'pass' => '-'], ANFRAGE_FROM, ANFRAGE_TO, '', $a['betreff'], $t, "test-$id@hanna-haus-renovieren.de");
    if ($gesendet !== 'fehler' || !schreiben($a)) { fwrite(STDERR, "Test nicht möglich.\n"); exit(2); }
    alarm();
    echo "Testanfrage $id gespeichert, erster Versand wie geplant gescheitert. Der nächste Lauf muss sie senden.\n";
    exit(0);
}
if ($befehl !== '' && $befehl !== '--jetzt') { fwrite(STDERR, "Unbekannter Befehl.\n"); exit(2); }

// Nur ein Lauf zur selben Zeit
$lauf = @fopen(speicher_ordner() . '/lauf.lock', 'c');
if ($lauf && !flock($lauf, LOCK_EX | LOCK_NB)) { echo "Ein anderer Lauf ist noch aktiv.\n"; exit(0); }
aufraeumen(); // zuerst: Gerettetes geht gleich mit raus
gesperrt('eingang', 'schluessel'); // beschädigten Schlüssel gleich bemerken, nicht erst bei der nächsten Anfrage
alarm_schluessel();
$ok = 0; $fehler = 0;
foreach (offene() as $o) {
    if ($befehl !== '--jetzt' && !faellig($o)) { $fehler++; continue; }
    $r = nachsenden($o['id']);
    if ($r === true) $ok++; elseif ($r === false) $fehler++;
}
if ($fehler || unlesbare()) alarm();
@file_put_contents(speicher_ordner() . '/letzter-lauf', (string)time()); // Lebenszeichen für cron-status.php
echo date('d.m.Y H:i'), " | nachgesendet: $ok | weiter offen: $fehler\n";
exit($fehler ? 1 : 0);
