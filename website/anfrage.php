<?php
// Kontaktformular: speichert die Anfrage und sendet sie per SMTP (Hostinger) an info@hanna-haus-renovieren.de
declare(strict_types=1);

date_default_timezone_set('Europe/Berlin');
require __DIR__ . '/anfrage-lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Location: ./');
    exit;
}

// Spam-Schutz: verstecktes Feld muss leer sein. Browser füllen es manchmal von selbst aus.
// Mit gültiger Kennung (kommt nur aus dem echten Formular mit JavaScript) zählt die Anfrage deshalb trotzdem.
if (!empty($_POST['website']) && !preg_match('/^[a-f0-9]{32}$/', (string)($_POST['kennung'] ?? ''))) {
    header('Location: danke.html');
    exit;
}

function clean(string $key, int $max = 500): string {
    $v = trim((string)($_POST[$key] ?? ''));
    $v = str_replace(["\r", "\n"], ' ', $v);
    return mb_substr(strip_tags($v), 0, $max);
}

$name      = clean('name', 120);
$telefon   = clean('telefon', 60);
$email     = clean('email', 160);
$ort       = clean('ort', 120);
$leistung  = clean('leistung', 60);
$quelle    = clean('quelle', 80);
$nachricht = mb_substr(strip_tags(trim((string)($_POST['nachricht'] ?? ''))), 0, 3000);

// Optionale Angaben (nur bekannte Werte werden übernommen)
function choice(string $key, array $allowed): string {
    $v = trim((string)($_POST[$key] ?? ''));
    return in_array($v, $allowed, true) ? $v : '';
}
$budgetTags = [
    'unter 7.000 €' => '<7k', '7.000–10.000 €' => '7-10k', '10.000–15.000 €' => '10-15k',
    '15.000–25.000 €' => '15-25k', 'über 25.000 €' => '>25k', 'noch unklar, bitte beraten' => 'unklar',
];
$groesse  = choice('badgroesse', ['bis 5 m²', '5–8 m²', '8–12 m²', 'über 12 m²', 'bis 20 m²', '20–50 m²', '50–100 m²', 'über 100 m²', 'weiß ich nicht']);
$zeitraum = choice('zeitraum', ['so bald wie möglich', 'in 1–3 Monaten', 'in 3–6 Monaten', 'später', 'noch offen']);
$budget   = choice('budget', array_keys($budgetTags));

// Herkunft der Anfrage (von consent.js ausgefüllt)
$gclid   = preg_match('/^[A-Za-z0-9_-]{1,200}$/', (string)($_POST['src_gclid'] ?? '')) ? (string)$_POST['src_gclid'] : '';
$anzeige = ($_POST['src_ad'] ?? '') === 'ja';
$utmS    = clean('src_utm_source', 60);
$utmM    = clean('src_utm_medium', 60);
$utmC    = clean('src_utm_campaign', 80);
$landing = clean('src_landing', 120);
$ref     = clean('src_ref', 120);
if ($anzeige || (strtolower($utmS) === 'google' && in_array(strtolower($utmM), ['cpc', 'ppc'], true))) {
    $kanal = 'GoogleAds';
} elseif (strtolower($utmC) === 'gbp') {
    $kanal = 'GoogleProfil';
} elseif (preg_match('/(^|\.)kleinanzeigen\.de$/i', $ref)) {
    $kanal = 'Kleinanzeigen';
} elseif (preg_match('/(^|\.)(google|bing|duckduckgo|ecosia|yahoo|startpage)\./i', $ref)) {
    $kanal = 'Organisch';
} else {
    $kanal = 'Sonstiges';
}
// ID aus der Einmal-Kennung des Formulars: gleiche Kennung = gleiche Anfrage. Gleiche Angaben mit neuer Kennung erkennt annehmen().
$kennung = (string)($_POST['kennung'] ?? '');
$leadId = substr(hash('sha256', preg_match('/^[a-f0-9]{32}$/', $kennung) ? $kennung : random_bytes(16)), 0, 12);
$consent   = ($_POST['datenschutz'] ?? '') === 'ja';

if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    $email = '';
}
if ($telefon === '' || !$consent) {
    http_response_code(400);
    echo '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Angaben fehlen</title><p style="font:18px/1.6 sans-serif;padding:30px">Bitte geben Sie Ihre Telefonnummer an und bestätigen Sie die Datenschutzerklärung. <a href="javascript:history.back()">Zurück</a></p>';
    exit;
}

/**
 * Nummer der neuen Anfrage für consent.js. Sie steht für jeden Besucher gleich in der Antwort, egal wie er sich bei den Cookies entschieden hat,
 * und nur ein einziges Mal: bei der Absendung, die die Anfrage angelegt hat. Nur mit Einwilligung meldet consent.js sie als Conversion.
 * Der Server erfährt davon nichts und speichert dazu nichts. Es gibt deshalb nach einem Widerruf auch nichts zu löschen.
 */
function nummer_meta(string $id, string $art, bool $danke): string {
    return '<meta name="anfrage-nr" content="' . $id . '" data-art="' . $art . '"' . ($danke ? ' data-seite="danke.html"' : '') . '>';
}

$subject = 'Neue Anfrage: ' . ($leistung ?: 'Website') . ' – ' . ($ort ?: 'Ort ?') . ' (' . ($name ?: $telefon) . ')';
$body  = "Neue Anfrage über die Website\n\n";
$body .= "Name:      " . ($name ?: '-') . "\n";
$body .= "Telefon:   $telefon\n";
$body .= "E-Mail:    " . ($email ?: '-') . "\n";
$body .= "Ort:       " . ($ort ?: '-') . "\n";
$body .= "Leistung:  $leistung\n";
$body .= "Quelle:    $quelle\n";
$body .= "Datum:     " . date('d.m.Y H:i') . "\n\n";
$body .= "Größe:     " . ($groesse ?: '-') . "\n";
$body .= "Zeitraum:  " . ($zeitraum ?: '-') . "\n";
$body .= "Budget:    " . ($budget ?: '-') . "\n\n";
$body .= "Nachricht:\n$nachricht\n\n";
$body .= "--- Herkunft ---\n";
$body .= "Kanal:     $kanal" . ($kanal === 'Sonstiges' ? ' (bitte den Kunden fragen)' : '') . "\n";
$body .= "gclid:     " . ($gclid ?: '-') . "\n";
$body .= "UTM:       " . (trim("$utmS / $utmM / $utmC", ' /') ?: '-') . "\n";
$body .= "Einstieg:  " . ($landing ?: '-') . "\n";
$body .= "Referrer:  " . ($ref ?: '-') . "\n";
$fuss  = "Für die Notizen (Erstkontakt und Gebiet ergänzen):\n";
$fuss .= "[Quelle: $kanal] [Budget: " . ($budgetTags[$budget] ?? 'unklar') . "] [Erstkontakt: TT.MM. HH:MM] [Qualifiziert: offen] [Gebiet: 60km | außerhalb]\n";

$art = substr((string)preg_replace('/[^A-Za-z]/', '', strtr($leistung, ['ü' => 'ue', 'ö' => 'oe', 'ä' => 'ae', 'ß' => 'ss'])), 0, 20);

// Erst speichern, dann senden. Dieselbe Anfrage kommt nie zweimal an.
$angaben = [$name, (string)preg_replace('/[^0-9+]/', '', $telefon), $email, $ort, $leistung, $nachricht, $groesse, $zeitraum, $budget];
[$anfrage, $gespeichert, $neu, $bekannt] = annehmen($leadId, $angaben, fn(string $id): array => [
    'id' => $id, 'status' => 'offen', 'eingang' => date('Y-m-d H:i:s'), 'versuche' => 0, 'alarm' => '', 'unklar' => 0,
    'art' => $art, 'email' => $email, 'betreff' => $subject, 'text' => $body . "Anfrage-ID: $id\n\n" . $fuss,
]);
$leadId = $anfrage['id'];
$art = (string)($anfrage['art'] ?? $art);
$ergebnis = gesperrt($leadId, function () use ($leadId, $anfrage, $gespeichert): string {
    // Unter der Sperre neu lesen: ein zweiter Klick oder der Cron kann inzwischen schon gesendet haben.
    $a = ($gespeichert ? lesen($leadId) : null) ?? $anfrage;
    if ($a['status'] === 'gesendet') return 'gesendet';
    // Vielleicht schon angekommen: nicht gleich noch einmal senden, der Cron übernimmt nach einer Wartezeit.
    if (!empty($a['unklar']) && !faellig($a)) return 'gespeichert';
    $r = verarbeiten($a);
    if ($r === 'fehler') { usleep(500000); $r = verarbeiten(['versuche' => $a['versuche'] + 1] + $a); }
    if ($r === 'ok') return 'gesendet';
    // Hat erst ein späterer Schreibversuch geklappt, liegt die Anfrage trotzdem vollständig bei uns.
    return ($gespeichert || (lesen($leadId)['status'] ?? '') === 'offen') ? 'gespeichert' : 'verloren';
});
if (!$gespeichert) protokoll($leadId . ' | NICHT GESPEICHERT, Versand: ' . ($ergebnis === 'gesendet' ? 'ok' : 'gescheitert'));

// Kopie an das RenoTrack-Dashboard, höchstens einmal je Anfrage, nie für eine erkannte Wiederholung. Ohne Herkunft und Klick-ID.
// Die E-Mail bleibt der Hauptweg: fehlt die Datei oder antwortet das Dashboard nicht, läuft alles andere normal weiter.
ignore_user_abort(true);
$kopie = function () use (&$bekannt, $name, $telefon, $email, $ort, $leistung, $quelle, $groesse, $zeitraum, $budget, $nachricht): bool {
    if ($bekannt || !is_file(__DIR__ . '/renotrack-senden.php')) return false;
    $bekannt = true;
    require_once __DIR__ . '/renotrack-senden.php';
    $angaben = "Größe: " . ($groesse ?: '-') . "\nZeitraum: " . ($zeitraum ?: '-') . "\nBudget: " . ($budget ?: '-');
    return renotrack_senden($name, $telefon, $email, $ort, $leistung, $quelle, $angaben . "\n\n" . $nachricht);
};
// Weder gesendet noch gespeichert, aber im Dashboard angekommen: dann ist sie bei uns.
if ($ergebnis === 'verloren' && $kopie()) $ergebnis = 'gespeichert';

if ($ergebnis === 'gesendet') {
    $seite = $neu ? (string)@file_get_contents(__DIR__ . '/danke.html') : '';
    if (strpos($seite, '</head>') !== false) {
        // Neue, gespeicherte Anfrage: die Danke-Seite kommt direkt als Antwort, mit der Nummer.
        header('Cache-Control: no-store, private');
        echo str_replace('</head>', nummer_meta($leadId, $art, true) . '</head>', $seite);
    } else {
        header('Location: danke.html');
    }
    // Der Mail-Versand geht wieder: ältere offene Anfragen gleich mitschicken (Besucher wartet nicht darauf).
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
    $kopie();
    foreach (array_slice(array_filter(offene(), 'faellig'), 0, 3) as $o) nachsenden($o['id']);
    aufraeumen();
    alarm_schluessel();
    exit;
}
if ($ergebnis === 'gespeichert') {
    http_response_code(202);
    $h = 'Ihre Anfrage ist gespeichert';
    $t = 'Vielen Dank! Ihre Anfrage wurde erfolgreich gespeichert. Sie müssen sie nicht noch einmal senden.</p>'
       . '<p>Nur die Weiterleitung per E-Mail hat gerade nicht geklappt. Wir kümmern uns darum.</p>'
       . '<p>Ist es eilig? Dann rufen Sie uns bitte an: <a href="tel:+4915153202020" style="white-space:nowrap">0151 53202020</a><br>oder schreiben Sie uns per WhatsApp: <a href="https://wa.me/491715816675" style="white-space:nowrap">0171 5816675</a>';
} else {
    http_response_code(500);
    $h = 'Ihre Anfrage konnte nicht gesendet werden';
    $t = 'Leider ist ein Fehler aufgetreten und Ihre Angaben sind nicht bei uns angekommen. Bitte rufen Sie uns an: <a href="tel:+4915153202020">0151 53202020</a> oder schreiben Sie per <a href="https://wa.me/491715816675">WhatsApp</a>.';
}
echo '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
   . ($ergebnis === 'gespeichert' && $neu ? nummer_meta($leadId, $art, false) : '')
   . '<title>' . $h . '</title><link rel="stylesheet" href="style.css?v=20261227d"><main class="wrap" style="max-width:680px;padding-top:60px"><h1 style="font-size:28px">' . $h . '</h1><p>' . $t . '</p><p><a class="btn" href="./">Zur Startseite</a></p>'
   . ($ergebnis === 'gespeichert' ? '<p style="font-size:14px"><a href="datenschutz.html">Datenschutz</a> · <a href="#" class="cc-open">Cookie-Einstellungen</a></p></main><script src="consent.js?v=20261227d"></script></html>' : '</main></html>');
if ($ergebnis === 'gespeichert') {
    // Besucher hat seine Antwort schon. Jetzt uns selbst Bescheid geben, ohne Kundendaten.
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
    alarm();
    $kopie();
    alarm_schluessel();
}
