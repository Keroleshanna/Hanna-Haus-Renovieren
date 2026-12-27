<?php
// Kopie jeder Anfrage an das RenoTrack-Dashboard (Server zu Server). Die E-Mail bleibt der Hauptweg.
declare(strict_types=1);

/** Ins eigene Protokoll der Website, denn das PHP-Log ist dort aus. */
function renotrack_log(string $text): void {
    function_exists('protokoll') ? protokoll('RenoTrack: ' . $text) : error_log('RenoTrack: ' . $text);
}

/** Kürzt auf die Länge, wie RenoTrack sie zählt (UTF-16). */
function rt_kurz(string $text, int $max): string {
    while (strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')) > $max * 2) {
        $text = mb_substr($text, 0, mb_strlen($text) - 1);
    }
    return $text;
}

/**
 * Legt die Anfrage im Dashboard an. true nur, wenn sie sicher angelegt ist.
 * Nie automatisch wiederholen: nach einer Zeitüberschreitung kann sie schon angelegt sein.
 */
function renotrack_senden(string $name, string $telefon, string $email, string $ort, string $leistung, string $quelle, string $nachricht): bool {
    $datei = __DIR__ . '/renotrack-config.php';
    $cfg = is_file($datei) ? require $datei : [];
    if (!is_array($cfg) || empty($cfg['url']) || empty($cfg['key']) || !function_exists('curl_init')) {
        renotrack_log('nicht eingerichtet');
        return false;
    }
    $notiz = "Über die Website\nLeistung: " . ($leistung ?: '-') . "\nQuelle: " . ($quelle ?: '-') . "\n" . $nachricht;
    $daten = [
        'name'    => rt_kurz($name !== '' ? $name : 'Ohne Namen (' . $telefon . ')', 200),
        'phone'   => rt_kurz($telefon, 50),
        'email'   => $email !== '' ? $email : null,
        'address' => $ort !== '' ? $ort : null,
        'notes'   => rt_kurz(trim($notiz), 2000),
    ];
    $kopf = ['Content-Type: application/json', 'X-RenoTrack-Intake-Key: ' . $cfg['key']];
    // Nur die Adresse der Verbindung, nie ein Kopf, den der Besucher selbst schicken kann.
    if (filter_var($_SERVER['REMOTE_ADDR'] ?? '', FILTER_VALIDATE_IP)) {
        $kopf[] = 'X-RenoTrack-Visitor-IP: ' . $_SERVER['REMOTE_ADDR'];
    }
    $c = curl_init($cfg['url']);
    curl_setopt_array($c, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($daten, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
        CURLOPT_HTTPHEADER => $kopf,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 30,
    ]);
    curl_exec($c);
    $status = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE);
    // Ohne Kundendaten und ohne Schlüssel.
    if ($status !== 201) renotrack_log("nicht angelegt, Antwort $status, Fehler " . curl_errno($c));
    return $status === 201;
}
