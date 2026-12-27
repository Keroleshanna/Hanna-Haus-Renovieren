<?php
// Gemeinsame Funktionen für anfrage.php und anfrage-nachsenden.php.
// Jede Anfrage wird ZUERST gespeichert und danach gesendet. So geht bei einem Mail-Fehler nichts verloren.
declare(strict_types=1);

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) { http_response_code(404); exit; }
umask(0077); // alles, was hier angelegt wird, darf nur das eigene Konto lesen

const ANFRAGE_TO   = 'info@hanna-haus-renovieren.de';
const ANFRAGE_FROM = 'info@hanna-haus-renovieren.de';

// Warnung bei Störung: geht über einen anderen Weg (Server-Mail, nicht SMTP) und an ein anderes Postfach. Ohne Kundendaten.
// Die Adresse steht nur auf dem Server, in alarm-config.php (Vorlage: quelle/alarm-config.beispiel.php). Fehlt sie, geht die Warnung an ANFRAGE_TO.
function alarm_an(): string {
    $p = __DIR__ . '/alarm-config.php';
    $c = is_file($p) ? require $p : [];
    return is_array($c) && filter_var($c['an'] ?? '', FILTER_VALIDATE_EMAIL) ? $c['an'] : ANFRAGE_TO;
}
const ANFRAGE_ALARM_ABSTAND = 6 * 3600; // je Anfrage sofort, danach höchstens alle 6 Stunden

// Gleiche Angaben innerhalb dieser Zeit = dieselbe Anfrage. Danach gilt sie als neue Anfrage.
// 23,5 statt 24 Stunden: der Cron räumt alle 10 Minuten auf, so ist der Fingerabdruck vor Ablauf von 24 Stunden gelöscht.
const ANFRAGE_DOPPELT_ZEIT = 23 * 3600 + 1800;

// So lange bleibt eine Anfrage gespeichert, deren E-Mail nie zugestellt wurde. Gerechnet ab dem Eingang, nicht ab dem letzten Versuch.
const ANFRAGE_OFFEN_TAGE = 30;

/** Speicherordner: außerhalb von public_html. Nur wenn das nicht geht: im Webordner, doppelt gesperrt. */
function speicher_ordner(): ?string {
    static $dir = false;
    if ($dir !== false) return $dir;
    $env = getenv('ANFRAGE_SPEICHER');
    $kandidaten = $env ? [$env] : [dirname(__DIR__) . '/anfragen-speicher', __DIR__ . '/anfragen-speicher'];
    foreach ($kandidaten as $d) {
        if (!is_dir($d)) @mkdir($d, 0700, true);
        if (!is_dir($d) || !is_writable($d)) continue;
        @chmod($d, 0700);
        if (!is_file("$d/.htaccess")) @file_put_contents("$d/.htaccess", "Require all denied\n");
        return $dir = $d;
    }
    error_log('ANFRAGE: kein Speicherordner beschreibbar');
    return $dir = null;
}

/** Eigenes Protokoll im Speicherordner (das PHP-Log ist bei Hostinger aus). Nur Zeit, Nummer, Schritt, Antwort-Code. */
function protokoll(string $text): void {
    $d = speicher_ordner();
    $p = "$d/protokoll.php";
    $zeile = date('Y-m-d H:i:s') . ' | ' . str_replace(["\r", "\n"], ' ', $text) . "\n";
    if ($d === null || @file_put_contents($p, (is_file($p) ? '' : SPERRE) . $zeile, FILE_APPEND | LOCK_EX) === false) { error_log('ANFRAGE ' . $text); return; }
    @chmod($p, 0600);
}

// Dateiname endet auf .php und beginnt mit exit: selbst bei direktem Aufruf wird nichts angezeigt.
const SPERRE = "<?php http_response_code(404); exit; ?>\n";
function pfad(string $id): ?string {
    $d = speicher_ordner();
    return ($d !== null && preg_match('/^[a-f0-9]{12}$/', $id)) ? "$d/anfrage-$id.php" : null;
}
function lesen(string $id): ?array {
    $p = pfad($id);
    if ($p === null || !is_file($p)) return null;
    $a = json_decode(substr((string)file_get_contents($p), strlen(SPERRE)), true);
    return is_array($a) ? $a : null;
}
/** Erst in eine Zwischendatei, dann umbenennen: nie eine halb geschriebene Anfrage. */
function schreiben(array $a): bool {
    $p = pfad($a['id']);
    if ($p === null) return false;
    $json = json_encode($a, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json === false) return false;
    $daten = SPERRE . $json . "\n";
    $tmp = $p . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, $daten) !== strlen($daten)) { @unlink($tmp); return false; }
    @chmod($tmp, 0600);
    if (!@rename($tmp, $p)) { @unlink($tmp); return false; }
    return true;
}
/** Führt $f aus, während diese Anfrage für alle anderen Prozesse gesperrt ist. */
function gesperrt(string $id, callable $f) {
    $d = speicher_ordner();
    $h = $d !== null ? @fopen("$d/anfrage-$id.lock", 'c') : false;
    if ($h) flock($h, LOCK_EX);
    try { return $f(); } finally { if ($h) { flock($h, LOCK_UN); fclose($h); } }
}
/** Nummer des Schlüssels, steht vor jedem Fingerabdruck. So ist erkennbar, ob zwei Abdrücke überhaupt vergleichbar sind. Nicht geheim. */
function schluessel_nr(string $k): string { return substr(hash('sha256', 'nr' . $k), 0, 8); }
function abdruck_nr(array $a): string { return (string)strstr((string)($a['abdruck'] ?? ''), '-', true); }
function schluessel_lesen(string $p): string {
    $t = is_file($p) ? substr((string)@file_get_contents($p), strlen(SPERRE)) : '';
    // 64 Zeichen Schlüssel und 8 Zeichen Prüfsumme: auch ein einzelnes falsches Zeichen fällt auf.
    return preg_match('/^([a-f0-9]{64})-([a-f0-9]{8})$/', $t, $m) && substr(hash('sha256', $m[1]), 0, 8) === $m[2] ? $m[1] : '';
}
function schluessel_schreiben(string $p, string $k): bool {
    $daten = SPERRE . $k . '-' . substr(hash('sha256', $k), 0, 8);
    $tmp = $p . '.' . bin2hex(random_bytes(4)) . '.tmp';
    $ok = @file_put_contents($tmp, $daten) === strlen($daten) && @chmod($tmp, 0600) && @rename($tmp, $p);
    if (!$ok) @unlink($tmp);
    return $ok;
}
/**
 * Geheimer Schlüssel für die Fingerabdrücke, doppelt abgelegt. Nur unter der Sperre "eingang" aufrufen. '' = nicht nutzbar.
 * Eine Datei beschädigt: wird aus der anderen wiederhergestellt, alle Abdrücke passen weiter.
 * Beide beschädigt: neuer Schlüssel. Ältere Abdrücke sind dann nicht mehr vergleichbar, annehmen() behandelt das und wir werden gewarnt.
 */
function schluessel(): string {
    $d = speicher_ordner();
    if ($d === null) return '';
    $dateien = ["$d/abdruck-schluessel.php", "$d/abdruck-schluessel-kopie.php"];
    [$a, $b] = array_map('schluessel_lesen', $dateien);
    if ($a !== '' && $a === $b) return $a;
    $betroffen = array_filter(array_map('lesen', alle_ids()), fn($x) => $x && !empty($x['abdruck']) && innerhalb_doppelt_zeit($x));
    $k = $a !== '' ? $a : $b;
    // Beide gültig, aber verschieden: der Schlüssel zählt, zu dem die vorhandenen Abdrücke gehören.
    if ($a !== '' && $b !== '' && in_array(schluessel_nr($b), array_map('abdruck_nr', $betroffen), true)) $k = $b;
    $neu = $k === '';
    if ($neu) $k = bin2hex(random_bytes(32));
    $gespeichert = 0;
    foreach ([$a, $b] as $n => $alt) if ($alt === $k || schluessel_schreiben($dateien[$n], $k)) $gespeichert++;
    if ($gespeichert === 0) {
        schluessel_warnung('Der Schlüssel für die Doppelt-Erkennung kann nicht gespeichert werden. Gleiche Anfragen werden gerade nur über die Formular-Kennung erkannt.');
        return '';
    }
    if (!$neu) { protokoll('Schlüssel für Abdrücke aus der zweiten Datei wiederhergestellt' . ($gespeichert < 2 ? ' (nur eine Datei nutzbar)' : '')); return $k; }
    protokoll('Schlüssel für Abdrücke neu angelegt, nicht mehr vergleichbar: ' . count($betroffen));
    if ($betroffen) schluessel_warnung('Der Schlüssel für die Doppelt-Erkennung war beschädigt oder weg und wurde neu angelegt. ' . count($betroffen) . ' Anfrage(n) der letzten 24 Stunden lassen sich nicht mehr vergleichen.');
    return $k;
}
/** Legt eine Warnung bereit. Verschickt wird sie von alarm_schluessel(), damit der Besucher nicht wartet. */
function schluessel_warnung(string $text): void {
    protokoll('WARNUNG: ' . $text);
    @file_put_contents(speicher_ordner() . '/warnung-schluessel', $text, LOCK_EX);
}
/** Sendet die bereitgelegte Warnung ohne Kundendaten, höchstens alle 6 Stunden. Klappt der Versand nicht, versucht es der nächste Lauf wieder. */
function alarm_schluessel(): void {
    $d = speicher_ordner(); $p = "$d/warnung-schluessel"; $zuletzt = "$d/alarm-schluessel";
    if ($d === null || !is_file($p) || (is_file($zuletzt) && filemtime($zuletzt) > time() - ANFRAGE_ALARM_ABSTAND)) return;
    $text = file_get_contents($p) . "\n\nNeue Anfragen kommen weiter an. Bis zu 24 Stunden lang kann dieselbe Anfrage zweimal kommen. Sie trägt dann [Vielleicht doppelt] im Betreff und wird nicht als Conversion gezählt.\nDiese Warnung enthält absichtlich keine Kundendaten.\n";
    if (!alarm_mail('ACHTUNG: Doppelt-Erkennung der Website gestört', $text)) { protokoll('ALARM Schlüssel konnte nicht gesendet werden'); return; }
    protokoll('ALARM Schlüssel gesendet');
    @touch($zuletzt); @unlink($p);
}
function innerhalb_doppelt_zeit(array $a): bool { return strtotime((string)($a['eingang'] ?? '')) > time() - ANFRAGE_DOPPELT_ZEIT; }
/** Fingerabdruck der Kundenangaben: Schlüsselnummer und HMAC. Erkennt dieselbe Anfrage, ohne die Angaben selbst zu behalten. '' = nicht möglich. */
function abdruck(array $angaben): string {
    $k = schluessel();
    if ($k === '') return '';
    $norm = array_map(fn($v) => mb_strtolower(trim((string)preg_replace('/\s+/u', ' ', $v))), $angaben);
    return schluessel_nr($k) . '-' . substr(hash_hmac('sha256', (string)json_encode($norm, JSON_INVALID_UTF8_SUBSTITUTE), $k), 0, 32);
}
/**
 * Nimmt eine Anfrage an: findet dieselbe Anfrage wieder oder speichert sie neu. Gibt [Anfrage, gespeichert, neu] zurück.
 * neu = diese Absendung hat die Anfrage gerade angelegt. Das ist nur die Antwort auf diese eine Absendung und wird nirgends gespeichert.
 * Dieselbe Anfrage = gleiche Einmal-Kennung oder gleiche Angaben innerhalb von ANFRAGE_DOPPELT_ZEIT.
 * Suchen und Speichern laufen unter einer gemeinsamen Sperre: zwei gleichzeitige Absendungen ergeben nur eine Anfrage.
 */
function annehmen(string $id, array $angaben, callable $neu): array {
    return gesperrt('eingang', function () use ($id, $angaben, $neu): array {
        $ab = abdruck($angaben);
        $nr = abdruck_nr(['abdruck' => $ab]);
        $alt = lesen($id);
        // Gleiche Kennung, aber andere Angaben: das ist eine neue Anfrage und darf nicht verschluckt werden.
        // Nur vergleichbar, wenn beide Abdrücke zum selben Schlüssel gehören. Sonst gilt die Kennung.
        if ($alt && $ab !== '' && abdruck_nr($alt) === $nr && $alt['abdruck'] !== $ab) { $alt = null; $id = bin2hex(random_bytes(6)); }
        $a = $neu($id) + ['abdruck' => $ab];
        $vielleicht = null;
        if (!$alt) {
            foreach (alle_ids() as $x) {
                $b = lesen($x);
                if (!$b || !innerhalb_doppelt_zeit($b)) continue;
                if ($ab !== '' && ($b['abdruck'] ?? '') === $ab) { $alt = $b; break; }
                // Nicht vergleichbar (anderer oder kein Schlüssel) und gleiche Leistung: könnte dieselbe Anfrage sein.
                if (isset($b['abdruck']) && ($ab === '' || abdruck_nr($b) !== $nr) && ($b['art'] ?? '') === $a['art']) $vielleicht = $x;
            }
        }
        if ($alt) { protokoll($alt['id'] . ' | dieselbe Anfrage noch einmal abgeschickt'); return [$alt, true, false, true]; }
        if ($vielleicht !== null) {
            // Nie abweisen: der Kunde könnte neu sein. Aber deutlich markieren und nicht als neu melden.
            $a['betreff'] = '[Vielleicht doppelt] ' . $a['betreff'];
            $a['text'] = "Die Doppelt-Erkennung war gestört. Vielleicht ist das dieselbe Anfrage wie Nummer $vielleicht. Bitte Name und Telefon vergleichen.\n\n" . $a['text'];
            protokoll("$id | vielleicht doppelt zu $vielleicht");
        }
        $gespeichert = schreiben($a) || schreiben($a);
        return [$a, $gespeichert, $gespeichert && $vielleicht === null, false];
    });
}
function alle_ids(): array {
    $d = speicher_ordner(); $ids = [];
    foreach ($d !== null ? (glob("$d/anfrage-*.php") ?: []) : [] as $p) {
        if (preg_match('/anfrage-([a-f0-9]{12})\.php$/', $p, $m)) $ids[] = $m[1];
    }
    return $ids;
}
/** Dateien, die es gibt, die sich aber nicht lesen lassen. Dürfen nie still verschwinden. */
function unlesbare(): array {
    return array_values(array_filter(alle_ids(), function ($id) { $a = lesen($id); return !$a || !isset($a['status'], $a['eingang']) || !strtotime((string)$a['eingang']) || ($a['status'] === 'offen' && !isset($a['text'], $a['betreff'])); }));
}
function offene(): array {
    $o = array_filter(array_map('lesen', alle_ids()), fn($a) => $a !== null && ($a['status'] ?? '') === 'offen' && isset($a['eingang'], $a['text'], $a['betreff']));
    usort($o, fn($x, $y) => strcmp($x['eingang'], $y['eingang']));
    return $o;
}

/**
 * Minimaler SMTP-Versand über SSL (Port 465) mit Anmeldung.
 * 'ok'     = Server hat die Nachricht mit 250 angenommen
 * 'fehler' = sicher nicht angenommen
 * 'unklar' = Nachricht vollständig übergeben, aber keine Antwort: kann angekommen sein oder nicht
 */
function smtp_send(array $c, string $from, string $to, string $replyTo, string $subject, string $body, string $msgId): string {
    $fp = @stream_socket_client('ssl://' . $c['host'] . ':' . ($c['port'] ?? 465), $errno, $errstr, 10);
    if (!$fp) { protokoll("SMTP Verbindung: nicht erreichbar ($errno)"); return 'fehler'; }
    stream_set_timeout($fp, 10);
    $read = function () use ($fp): string {
        $data = '';
        while (($line = fgets($fp, 515)) !== false) {
            $data .= $line;
            if (isset($line[3]) && $line[3] === ' ') break;
        }
        return $data;
    };
    // Nur die Bezeichnung wird protokolliert, nie Zugangsdaten oder Kundendaten.
    $cmd = function (string $c, string $expect, string $name) use ($fp, $read): bool {
        if (@fwrite($fp, $c . "\r\n") === false) { protokoll("SMTP $name: Verbindung weg"); return false; }
        $r = $read();
        if (strpos($r, $expect) !== 0) { protokoll("SMTP $name: " . (preg_match('/^\d{3}( \d\.\d+\.\d+)?/', $r, $m) ? $m[0] : 'keine Antwort')); return false; }
        return true;
    };
    $ok = strpos($read(), '220') === 0
       && $cmd('EHLO hanna-haus-renovieren.de', '250', 'EHLO')
       && $cmd('AUTH LOGIN', '334', 'AUTH')
       && $cmd(base64_encode($c['user']), '334', 'AUTH user')
       && $cmd(base64_encode($c['pass']), '235', 'AUTH pass')
       && $cmd("MAIL FROM:<$from>", '250', 'MAIL FROM')
       && $cmd("RCPT TO:<$to>", '250', 'RCPT TO')
       && $cmd('DATA', '354', 'DATA');
    if ($ok) {
        $headers  = "From: Hanna Haus Renovieren Website <$from>\r\n";
        $headers .= "To: <$to>\r\n";
        if ($replyTo !== '') $headers .= "Reply-To: <$replyTo>\r\n";
        $headers .= 'Subject: =?UTF-8?B?' . base64_encode($subject) . "?=\r\n";
        $headers .= 'Date: ' . date('r') . "\r\n";
        $headers .= "Message-ID: <$msgId>\r\n";
        $headers .= "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n";
        $daten = $headers . "\r\n" . chunk_split(base64_encode($body)) . "\r\n.\r\n";
        stream_set_timeout($fp, 60); // Prüfung beim Mailserver darf dauern, sonst gilt eine angenommene Mail als gescheitert
        if (@fwrite($fp, $daten) !== strlen($daten)) { protokoll('SMTP Nachricht: nicht vollständig übergeben'); fclose($fp); return 'fehler'; }
        $r = $read();
        if (!preg_match('/^\d{3}/', $r)) { protokoll('SMTP Nachricht: übergeben, aber keine Antwort'); @fclose($fp); return 'unklar'; }
        $ok = strpos($r, '250') === 0;
        if (!$ok) protokoll('SMTP Nachricht: ' . substr($r, 0, 3));
    }
    @fwrite($fp, "QUIT\r\n");
    fclose($fp);
    return $ok ? 'ok' : 'fehler';
}
function mail_senden(array $a, bool $vielleichtDoppelt): string {
    $cfgFile = getenv('ANFRAGE_MAILCONFIG') ?: __DIR__ . '/mail-config.php';
    $cfg = is_file($cfgFile) ? require $cfgFile : [];
    $subject = $a['betreff'];
    $body = $a['text'];
    if (strtotime($a['eingang']) < time() - 300) {
        $subject = '[Nachgesendet] ' . $subject;
        $body = 'Diese Anfrage kam am ' . $a['eingang'] . " an. Der erste Versand ist fehlgeschlagen, bitte schnell melden.\n\n" . $body;
    }
    if ($vielleichtDoppelt) {
        $subject = '[Vielleicht doppelt] ' . $subject;
        $body = "Diese Anfrage wurde schon einmal übergeben, aber der Mailserver hat nicht geantwortet. Bitte die Anfrage-ID vergleichen.\n\n" . $body;
    }
    // Kein Ersatzweg über mail(): dessen Rückmeldung beweist keine Zustellung. Ohne Zugangsdaten bleibt die Anfrage gespeichert.
    if (!is_array($cfg) || empty($cfg['host']) || empty($cfg['user']) || empty($cfg['pass'])) { protokoll('mail-config.php fehlt oder ist unvollständig'); return 'fehler'; }
    return smtp_send($cfg, ANFRAGE_FROM, ANFRAGE_TO, $a['email'], $subject, $body, 'anfrage-' . $a['id'] . '@hanna-haus-renovieren.de');
}
/** Sendet eine Anfrage. Nach Erfolg werden die Kundendaten gelöscht, nur die ID bleibt gegen Doppelversand. */
function verarbeiten(array $a, bool $nurMitSpeicher = false): string {
    $a['versuche'] = ($a['versuche'] ?? 0) + 1;
    $a['letzter_versuch'] = date('Y-m-d H:i:s');
    // Vor dem Senden als "unklar" merken: bricht der Vorgang mittendrin ab, weiß der nächste Lauf, dass die Mail schon draußen sein kann.
    $vorher = (int)($a['unklar'] ?? 0);
    $a['unklar'] = $vorher + 1;
    // Beim Nachsenden gilt: kann der Stand nicht gespeichert werden, wird nicht gesendet. Sonst käme dieselbe Mail bei jedem Lauf.
    if (!schreiben($a) && $nurMitSpeicher) { protokoll($a['id'] . ' | Stand nicht speicherbar, nicht gesendet'); return 'fehler'; }
    $r = mail_senden($a, $vorher > 0);
    if ($r !== 'ok') {
        if ($r === 'fehler') { $a['unklar'] = $vorher; schreiben($a); }
        protokoll($a['id'] . ' | ' . ($r === 'unklar' ? 'UNKLAR' : 'FEHLER') . ' | Versuch ' . $a['versuche']);
        return $r;
    }
    // Erst jetzt, nach der Annahme mit 250, werden die Kundendaten entfernt.
    protokoll($a['id'] . ' | gesendet | Versuch ' . $a['versuche']);
    schreiben(['id' => $a['id'], 'status' => 'gesendet', 'eingang' => $a['eingang'], 'gesendet' => date('Y-m-d H:i:s'), 'versuche' => $a['versuche'], 'art' => $a['art']] + array_intersect_key($a, ['abdruck' => 1]));
    return 'ok';
}
/** Sendet eine offene Anfrage nach. true = gesendet, false = Fehler, null = nichts zu tun. Unter der Sperre neu gelesen: nie doppelt. */
function nachsenden(string $id): ?bool {
    return gesperrt($id, function () use ($id) {
        $a = lesen($id);
        return ($a && ($a['status'] ?? '') === 'offen') ? verarbeiten($a, true) === 'ok' : null;
    });
}
/** Nach 6 Fehlversuchen nur noch einmal pro Stunde, damit das Postfach nicht wegen vieler Anmeldungen gesperrt wird.
 *  Unklare Zustellung: erst nach 9 Minuten wieder, danach höchstens stündlich. So entstehen keine schnellen Doppel. */
function faellig(array $a): bool {
    if (!empty($a['unklar'])) return strtotime((string)($a['letzter_versuch'] ?? '')) <= time() - ($a['unklar'] > 1 ? 3300 : 540);
    return ($a['versuche'] ?? 0) <= 6 || strtotime((string)($a['letzter_versuch'] ?? '')) <= time() - 3300;
}
function alarm_mail(string $betreff, string $text): bool {
    $kopf = 'From: Hanna Haus Renovieren Website <' . ANFRAGE_FROM . ">\r\nContent-Type: text/plain; charset=UTF-8\r\n";
    return @mail(alarm_an(), '=?UTF-8?B?' . base64_encode($betreff) . '?=', $text, $kopf, '-f' . ANFRAGE_FROM);
}
/** Beschädigte Dateien melden, höchstens alle 6 Stunden. */
function alarm_unlesbar(): void {
    $u = unlesbare(); $merker = speicher_ordner() . '/alarm-unlesbar';
    if (!$u || (is_file($merker) && filemtime($merker) > time() - ANFRAGE_ALARM_ABSTAND)) return;
    $ok = alarm_mail('ACHTUNG: Website-Anfrage nicht lesbar', "Diese gespeicherten Anfragen sind beschädigt und müssen von Hand geprüft werden: " . implode(', ', $u) . "\nHostinger > Dateimanager > anfragen-speicher\n");
    protokoll('ALARM unlesbar: ' . implode(', ', $u) . ($ok ? '' : ' (konnte nicht gesendet werden)'));
    if ($ok) @touch($merker);
}
/** Warnt uns, wenn Anfragen offen sind. */
function alarm(): void {
    $offen = offene();
    alarm_unlesbar();
    $neu = array_filter($offen, fn($a) => empty($a['alarm']) || strtotime($a['alarm']) <= time() - ANFRAGE_ALARM_ABSTAND);
    if (!$neu) return;
    $text = count($offen) . " Anfrage(n) von der Website sind gespeichert, aber noch nicht per E-Mail angekommen.\n\n";
    foreach ($offen as $a) $text .= '- Nummer ' . $a['id'] . ', eingegangen ' . $a['eingang'] . ', Versuche: ' . $a['versuche'] . ', wird gelöscht ab ' . date('d.m.Y H:i', (int)strtotime($a['eingang']) + ANFRAGE_OFFEN_TAGE * 86400) . "\n";
    $text .= "\nBitte gleich ansehen: Hostinger > Dateimanager > Ordner \"anfragen-speicher\" (neben public_html) > Datei anfrage-NUMMER.php. Dort stehen Name und Telefon.\nDiese Warnung enthält absichtlich keine Kundendaten.\n";
    if (!alarm_mail('ACHTUNG: ' . count($offen) . ' Website-Anfrage(n) nicht zugestellt', $text)) {
        protokoll('ALARM konnte nicht gesendet werden'); return;
    }
    protokoll('ALARM gesendet, offen: ' . count($offen));
    foreach ($neu as $n) gesperrt($n['id'], function () use ($n) {
        $a = lesen($n['id']);
        if ($a && $a['status'] === 'offen') { $a['alarm'] = date('Y-m-d H:i:s'); schreiben($a); }
    });
}
/** Ist eine nicht zugestellte Anfrage 30 Tage alt? Bei beschädigten Dateien zählt das Datum im Rest der Datei, sonst das Dateidatum. */
function abgelaufen(string $id, ?array $a): bool {
    $p = (string)pfad($id);
    $e = (string)($a['eingang'] ?? '');
    if ($e === '' && preg_match('/"eingang": ?"([0-9: -]{19})"/', (string)@file_get_contents($p), $m)) $e = $m[1];
    $t = strtotime($e) ?: (int)@filemtime($p);
    return $t > 0 && $t <= time() - ANFRAGE_OFFEN_TAGE * 86400;
}
/** Löscht erledigte Einträge (ohne Kundendaten) 30 Tage nach dem Versand und nicht zugestellte Anfragen 30 Tage nach dem Eingang. */
function aufraeumen(): void {
    // Reste eines abgebrochenen Schreibvorgangs (können Kundendaten enthalten): fehlt die richtige Datei, wird der Rest gerettet, sonst gelöscht.
    foreach (glob(speicher_ordner() . '/anfrage-*.tmp') ?: [] as $t) {
        if (filemtime($t) > time() - 3600 || !preg_match('/anfrage-([a-f0-9]{12})\.php\.[a-f0-9]{8}\.tmp$/', $t, $m)) continue;
        $a = json_decode(substr((string)file_get_contents($t), strlen(SPERRE)), true);
        if (!is_file((string)pfad($m[1])) && is_array($a) && isset($a['status'])) { @rename($t, (string)pfad($m[1])); protokoll($m[1] . ' | nach Abbruch gerettet'); }
        else @unlink($t);
    }
    foreach (alle_ids() as $id) {
        $a = lesen($id);
        if (isset($a['gezaehlt'])) {
            // Feld aus dem lokalen Stand v3.4 (Zeitpunkt der Zählung): wird nicht mehr gespeichert, vorhandene Werte weg.
            gesperrt($id, function () use ($id) { $b = lesen($id); if ($b) { unset($b['gezaehlt']); schreiben($b); } });
            $a = lesen($id);
        }
        if ($a && ($a['status'] ?? '') === 'gesendet' && strtotime((string)$a['gesendet']) < time() - 30 * 86400) {
            @unlink(pfad($id)); @unlink(speicher_ordner() . "/anfrage-$id.lock");
        } elseif (($a['status'] ?? '') !== 'gesendet' && abgelaufen($id, $a)) {
            // Unter der Sperre neu lesen: ein gleichzeitiger Versand kann gerade geklappt haben.
            $weg = gesperrt($id, function () use ($id): bool { $b = lesen($id); return ($b['status'] ?? '') !== 'gesendet' && abgelaufen($id, $b) && @unlink((string)pfad($id)); });
            if ($weg) { @unlink(speicher_ordner() . "/anfrage-$id.lock"); protokoll("$id | nach " . ANFRAGE_OFFEN_TAGE . ' Tagen gelöscht, E-Mail nie zugestellt'); }
        } elseif ($a && !empty($a['abdruck']) && strtotime((string)($a['eingang'] ?? '')) < time() - ANFRAGE_DOPPELT_ZEIT) {
            // Der Fingerabdruck wird dann nicht mehr gebraucht, auch wenn die E-Mail noch offen ist.
            gesperrt($id, function () use ($id) { $b = lesen($id); if ($b) { $b['abdruck'] = ''; schreiben($b); } });
        }
    }
    // Protokoll kürzen. Lesen und Schreiben unter derselben Sperre wie protokoll(): so geht keine gleichzeitig geschriebene Zeile verloren.
    $p = speicher_ordner() . '/protokoll.php'; $grenze = date('Y-m-d H:i:s', time() - 30 * 86400);
    $h = is_file($p) ? @fopen($p, 'r+') : false;
    if (!$h) return;
    if (flock($h, LOCK_EX)) {
        $zeilen = preg_split('/(?<=\n)/', (string)stream_get_contents($h), -1, PREG_SPLIT_NO_EMPTY);
        $rest = array_filter($zeilen, fn($z) => preg_match('/^\d{4}-/', $z) && $z >= $grenze);
        // Mehr als die Kopfzeile fällt weg: neu schreiben.
        if (count($zeilen) - count($rest) > 1) { ftruncate($h, 0); rewind($h); fwrite($h, SPERRE . implode('', $rest)); fflush($h); }
        flock($h, LOCK_UN);
    }
    fclose($h);
}
