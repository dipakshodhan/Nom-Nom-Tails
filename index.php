<?php
/*
 * Nom Nom Tails: page tags for search engines and link previews.
 *
 * The site is a single-page app. WhatsApp, Facebook and X don't run JavaScript when they build a
 * link preview, so every page address comes through here first: we ask the API for that page's
 * tags (title, description, share photo, Google data) and write them into index.html before it is
 * sent. If the API is slow or down, the last good copy is used, or else the page is sent as built.
 * People get exactly the same app either way.
 */
const API_ORIGIN = 'https://api.nomnomtails.in';
const CACHE_SECONDS = 300;

$html = @file_get_contents(__DIR__ . '/index.html');
if ($html === false) {
    http_response_code(500);
    exit('Site files are missing.');
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if (!is_string($path) || $path === '') $path = '/';
$path = substr($path, 0, 300);

function nnt_fetch(string $url): ?string {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT => 3,
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        $body = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ($body !== false && $code === 200) ? $body : null;
    }
    $ctx = stream_context_create(['http' => ['timeout' => 3, 'header' => "Accept: application/json\r\n"]]);
    $body = @file_get_contents($url, false, $ctx);
    return $body === false ? null : $body;
}

$cacheFile = sys_get_temp_dir() . '/nnt-seo-' . md5(API_ORIGIN . $path) . '.json';
$fresh = is_file($cacheFile) && (time() - filemtime($cacheFile)) < CACHE_SECONDS;
$json = $fresh ? @file_get_contents($cacheFile) : null;
if (!$json) {
    $json = nnt_fetch(API_ORIGIN . '/api/seo/page?path=' . rawurlencode($path));
    if ($json) {
        // Only a page's own address is cached (its canonical link, e.g. /dish/easybase). Anything else
        // (/profile/<made up>, /DISH/EasyBase, unknown pages) is answered live and never written to
        // disk, so nobody can fill the server with cache files by inventing addresses.
        $fetched = json_decode($json, true);
        $canonical = is_array($fetched) && isset($fetched['data']['canonical']) && is_string($fetched['data']['canonical'])
            ? parse_url($fetched['data']['canonical'], PHP_URL_PATH) : null;
        if ($canonical === '') $canonical = '/';
        if ($canonical !== null && $canonical === $path && strpos($json, '"status":404') === false) {
            @file_put_contents($cacheFile, $json, LOCK_EX);
        } elseif (is_file($cacheFile)) {
            @unlink($cacheFile); // a page that is gone now (dish switched off) drops its old copy
        }
    } elseif (is_file($cacheFile)) {
        $json = @file_get_contents($cacheFile); // API down: last good copy
    }
}

$status = 200;
$data = $json ? json_decode($json, true) : null;
$page = is_array($data) && isset($data['data']) && is_array($data['data']) ? $data['data'] : null;
if ($page && isset($page['head']) && is_string($page['head']) && $page['head'] !== '') {
    $head = $page['head'];
    $html = preg_replace_callback('#<!--seo-->.*?<!--/seo-->#s', function () use ($head) {
        return $head;
    }, $html, 1);
    // Tells the app these tags already match this page.
    $html = preg_replace('#<html lang="en"#', '<html lang="en" data-seo-path="' . htmlspecialchars($path, ENT_QUOTES) . '"', $html, 1);
    if (isset($page['status']) && (int)$page['status'] === 404) $status = 404;
}

// WhatsApp used the page title and app icon and ignored every og: tag (2026-12-24). The likely cause is
// our data-seo marker sitting before property/name, so it goes last, where simple tag readers don't trip.
$html = preg_replace('#<meta data-seo ([^>]*?)\s*/?>#', '<meta $1 data-seo>', $html);

http_response_code($status);
header_remove('X-Powered-By');
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, no-store, must-revalidate');
header('CDN-Cache-Control: no-store');
echo $html;
