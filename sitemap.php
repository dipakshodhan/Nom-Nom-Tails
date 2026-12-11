<?php
/* Nom Nom Tails: the sitemap for search engines, made by the API from the live menu (cached 10 minutes). */
const API_ORIGIN = 'https://api.nomnomtails.in';
$cacheFile = sys_get_temp_dir() . '/nnt-sitemap-' . md5(API_ORIGIN) . '.xml';
$xml = (is_file($cacheFile) && (time() - filemtime($cacheFile)) < 600) ? @file_get_contents($cacheFile) : null;
if (!$xml) {
    $ctx = stream_context_create(['http' => ['timeout' => 5]]);
    $body = function_exists('curl_init') ? null : @file_get_contents(API_ORIGIN . '/api/seo/sitemap.xml', false, $ctx);
    if (function_exists('curl_init')) {
        $ch = curl_init(API_ORIGIN . '/api/seo/sitemap.xml');
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 5]);
        $body = curl_exec($ch);
        if (curl_getinfo($ch, CURLINFO_HTTP_CODE) !== 200) $body = false;
        curl_close($ch);
    }
    if ($body && strpos($body, '<urlset') !== false) {
        $xml = $body;
        @file_put_contents($cacheFile, $xml, LOCK_EX);
    } elseif (is_file($cacheFile)) {
        $xml = @file_get_contents($cacheFile);
    }
}
if (!$xml) {
    // API unreachable and nothing cached: the main pages at least.
    $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n"
        . "  <url><loc>https://nomnomtails.in/</loc></url>\n  <url><loc>https://nomnomtails.in/premium</loc></url>\n</urlset>\n";
}
header_remove('X-Powered-By');
header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=600');
echo $xml;
