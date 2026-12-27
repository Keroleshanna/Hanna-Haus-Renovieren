<?php
// Lebenszeichen des Cron-Jobs für eine Überwachung von außen. Zeigt nur OK oder STOERUNG, keine Zahlen und keine Kundendaten.
//   200 OK       = Cron lief in den letzten 25 Minuten und keine Anfrage hängt länger als 30 Minuten
//   503 STOERUNG = Cron steht oder eine Anfrage hängt
// Startet nichts und sendet nichts.
declare(strict_types=1);
date_default_timezone_set('Europe/Berlin');
require __DIR__ . '/anfrage-lib.php';
$d = speicher_ordner();
$lauf = $d !== null ? (int)@file_get_contents("$d/letzter-lauf") : 0;
$haengt = $d === null || unlesbare() || array_filter(offene(), fn($a) => strtotime($a['eingang']) < time() - 1800);
$gut = $lauf > time() - 1500 && !$haengt;
http_response_code($gut ? 200 : 503);
header('Content-Type: text/plain; charset=UTF-8');
header('Cache-Control: no-store, private');
header('X-LiteSpeed-Cache-Control: no-cache');
header('X-Robots-Tag: noindex');
echo $gut ? 'OK' : 'STOERUNG';
