// Runs on Netlify's edge in front of every page request (not static files or /api).
// 1. Turns away security scanners probing for files that don't exist here (.env, .git, WordPress...).
// 2. Blocks scraping tools and crawlers that ignore robots.txt.
// 3. Rate-limits each visitor (IP + domain) so floods get HTTP 429 before reaching Next.js.
// Search engines, link previews (WhatsApp, Facebook...) and AI assistants are always let through.
// Anything unexpected fails open: the request simply continues to the site.
import type { Config, Context } from "@netlify/edge-functions";

const PROBE_PATH =
  /^\/(?:\.env|\.git|\.svn|\.hg|\.aws|\.ssh|\.docker|\.vscode|\.idea|\.ds_store|\.htaccess|\.htpasswd|wp-admin|wp-login|wp-content|wp-includes|wp-json|xmlrpc\.php|phpmyadmin|pma\/|myadmin|cgi-bin|vendor\/|server-status|actuator|config\.(?:json|ya?ml|php|js)|web\.config|backup|dump\.sql|database\.sql|debug\/|telescope|_profiler|\.well-known\/(?:openid-configuration|passkey-endpoints))|\.(?:php\d?|aspx?|jsp|cgi|sql|bak|old|swp|env|ini|log)$/i;

const ALLOWED_BOTS =
  /googlebot|google-inspectiontool|googleother|adsbot-google|mediapartners-google|bingbot|duckduckbot|yandex|applebot|baiduspider|facebookexternalhit|meta-externalagent|whatsapp|linkedinbot|twitterbot|slackbot|telegrambot|discordbot|pinterest|chrome-lighthouse|pagespeed|uptimerobot|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-user|perplexitybot/i;

const BLOCKED_AGENTS =
  /python-requests|python-urllib|aiohttp|httpx|go-http-client|java\/|okhttp|libwww-perl|scrapy|headlesschrome|phantomjs|zgrab|masscan|nmap|nikto|sqlmap|nuclei|wpscan|dirbuster|gobuster|ffuf|feroxbuster|censysinspect|internet-measurement|bytespider|mj12bot|dotbot|petalbot|blexbot|dataforseobot|serpstatbot|barkrowler|megaindex|imagesiftbot/i;

const deny = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

export default async (request: Request, _context: Context) => {
  try {
    const { pathname } = new URL(request.url);
    if (PROBE_PATH.test(pathname)) return deny(404, "Not found");

    const ua = request.headers.get("user-agent") ?? "";
    if (!ua.trim()) return deny(403, "Forbidden");
    if (ALLOWED_BOTS.test(ua)) return;
    if (BLOCKED_AGENTS.test(ua)) return deny(403, "Forbidden");
  } catch {
    // fail open
  }
  return;
};

export const config: Config = {
  path: "/*",
  excludedPath: [
    "/_next/static/*",
    "/_next/image*",
    "/.netlify/*",
    "/api/*",
    "/img/*",
    "/logos/*",
    "/snapshots/*",
    "/sky/*",
    "/favicon.ico",
  ],
  rateLimit: {
    // A person browsing (including Next.js link prefetches) stays far below this.
    windowLimit: 120,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};
