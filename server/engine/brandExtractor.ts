import * as cheerio from 'cheerio';
import type {
  BrandProfile,
  BusinessCategory,
  ExtractedImageRef,
  NavLinkItem,
  TestimonialItem,
} from '../../shared/types.js';
import { safeFetchText } from './fetcher.js';

const SOCIAL_DOMAINS = [
  'linkedin.com',
  'x.com',
  'twitter.com',
  'github.com',
  'youtube.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'threads.net',
  'g.page',
  'crunchbase.com',
  'yelp.com',
  'trustpilot.com',
];

const HEX_COLOR_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;

function expandHex(hex: string): string {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

function hexToRgb(hex: string): [number, number, number] {
  const full = expandHex(hex);
  const r = Number.parseInt(full.slice(1, 3), 16) || 0;
  const g = Number.parseInt(full.slice(3, 5), 16) || 0;
  const b = Number.parseInt(full.slice(5, 7), 16) || 0;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function colorSaturation(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const l = (max + min) / 2;
  const d = max - min;
  return l > 0.5 ? d / (2 - max - min) : d / (max + min);
}

function darkenHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const nr = Math.max(0, Math.round(r * factor));
  const ng = Math.max(0, Math.round(g * factor));
  const nb = Math.max(0, Math.round(b * factor));
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

export function ensureAccessiblePrimary(hex: string, background = '#ffffff'): string {
  let candidate = expandHex(hex);
  if (!/^#[0-9a-f]{6}$/i.test(candidate)) return '#1e3a5f';
  let guard = 0;
  while (contrastRatio(candidate, background) < 4.5 && guard < 8) {
    candidate = darkenHex(candidate, 0.78);
    guard += 1;
  }
  return contrastRatio(candidate, background) >= 4.5 ? candidate : '#1c1917';
}

export function createBrandFallbackSvg(params: {
  brandName: string;
  label: string;
  primaryColor: string;
  accentColor: string;
  role: 'logo' | 'hero' | 'content';
}): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const primary = /^#[0-9a-f]{6}$/i.test(params.primaryColor) ? params.primaryColor : '#1c1917';
  const accent = /^#[0-9a-f]{6}$/i.test(params.accentColor) ? params.accentColor : '#b45309';

  if (params.role === 'logo') {
    const initial = esc((params.brandName.trim()[0] || 'C').toUpperCase());
    return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="44" viewBox="0 0 160 44" role="img" aria-label="${esc(params.brandName)} logo">
  <rect x="2" y="4" width="36" height="36" rx="10" fill="${primary}"/>
  <circle cx="29" cy="13" r="5" fill="${accent}"/>
  <text x="20" y="28" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="18" font-weight="700">${initial}</text>
  <text x="48" y="28" fill="${primary}" font-family="Georgia, serif" font-size="16" font-weight="700">${esc(params.brandName.slice(0, 14))}</text>
</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" role="img" aria-label="${esc(params.label)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${primary}" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.18"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" rx="24" fill="#f8f6f2"/>
  <rect width="960" height="540" rx="24" fill="url(#bg)"/>
  <circle cx="780" cy="120" r="140" fill="${accent}" fill-opacity="0.14"/>
  <circle cx="170" cy="430" r="110" fill="${primary}" fill-opacity="0.1"/>
  <rect x="88" y="130" width="784" height="280" rx="18" fill="#ffffff" fill-opacity="0.92" stroke="${primary}" stroke-opacity="0.15"/>
  <rect x="128" y="176" width="140" height="14" rx="7" fill="${accent}"/>
  <text x="128" y="246" fill="${primary}" font-family="Georgia, serif" font-size="34" font-weight="700">${esc(params.brandName.slice(0, 32))}</text>
  <text x="128" y="294" fill="#57534e" font-family="system-ui, sans-serif" font-size="20">${esc(params.label.slice(0, 58))}</text>
  <rect x="128" y="330" width="180" height="36" rx="10" fill="${primary}"/>
</svg>`;
}

function guessBusinessType(text: string): BusinessCategory {
  const lower = text.toLowerCase();
  if (/\b(shop|cart|add to cart|free shipping|store|checkout|catalog)\b/.test(lower)) return 'ecommerce';
  if (/\b(saas|api|dashboard|workspace|integrations|pricing per seat|free trial|software)\b/.test(lower)) return 'saas';
  if (/\b(plumber|clinic|dentist|salon|restaurant|roofing|repair|local|near you|emergency|book an appointment|serving)\b/.test(lower)) {
    return 'local_service';
  }
  if (/\b(agency|consulting|studio|clients|case studies|retainer)\b/.test(lower)) return 'agency';
  if (/\b(podcast|newsletter|portfolio|author|coach|creator|blog)\b/.test(lower)) return 'creator';
  return 'organization';
}

function pickPaletteFromCss(cssText: string, themeColor?: string): { primary: string; accent: string } {
  const counts = new Map<string, number>();
  const matches = cssText.match(HEX_COLOR_RE) || [];
  for (const m of matches.slice(0, 800)) {
    const hex = expandHex(m);
    const lum = relativeLuminance(hex);
    const sat = colorSaturation(hex);
    // Filter out near-white, near-black, and pure neutral grays
    if (lum > 0.88 || lum < 0.03 || sat < 0.16) continue;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }

  const ranked = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);

  const rawPrimary =
    themeColor && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(themeColor.trim())
      ? expandHex(themeColor.trim())
      : ranked[0] || '#1f3a52';

  const rawAccent =
    ranked.find((c) => c !== rawPrimary && contrastRatio(c, rawPrimary) > 1.35) || '#b45309';

  return {
    primary: ensureAccessiblePrimary(rawPrimary, '#ffffff'),
    accent: ensureAccessiblePrimary(rawAccent, '#ffffff'),
  };
}

function sanitizeImageFilename(index: number, url: string, role: string): string {
  const extMatch = url.split('?')[0].match(/\.(png|jpe?g|webp|gif|svg|avif)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'png';
  return `assets/images/${role}-${index + 1}.${ext}`;
}

export async function extractBrandAndAssets(params: {
  origin: string;
  domain: string;
  homepageHtml: string;
  extraCssText?: string;
  inferredBrandName?: string;
  inferredIndustry?: string;
  inferredSummary?: string;
  fetchExternalCss?: boolean;
}): Promise<{
  brandProfile: BrandProfile;
  images: ExtractedImageRef[];
}> {
  const { origin, domain, homepageHtml, extraCssText = '', fetchExternalCss = true } = params;
  const $ = cheerio.load(homepageHtml);

  let cssCorpus = extraCssText + '\n';
  $('style').each((_, el) => {
    cssCorpus += ($(el).html() || '').slice(0, 30_000) + '\n';
  });
  $('[style]').each((_, el) => {
    cssCorpus += ($(el).attr('style') || '') + '\n';
  });

  // Optionally fetch up to 2 same-origin external stylesheets for accurate palette/font detection
  if (fetchExternalCss) {
    const stylesheetUrls: string[] = [];
    $('link[rel="stylesheet"]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!href) return;
      try {
        const resolved = new URL(href, origin);
        if (resolved.origin === origin && stylesheetUrls.length < 2) {
          stylesheetUrls.push(resolved.toString());
        }
      } catch {
        // ignore
      }
    });

    const fetched = await Promise.all(
      stylesheetUrls.map((u) => safeFetchText(u, { timeoutMs: 4500, maxBytes: 180_000, accept: 'text/css,*/*' }))
    );
    for (const res of fetched) {
      if (res.ok && res.text) {
        cssCorpus += res.text.slice(0, 80_000) + '\n';
      }
    }
  }

  const themeColor = $('meta[name="theme-color"]').attr('content')?.trim();
  const palette = pickPaletteFromCss(cssCorpus, themeColor);

  // Detect Google Fonts or font families
  let headingFont = 'Fraunces';
  let bodyFont = 'Plus Jakarta Sans';
  $('link[href*="fonts.googleapis.com"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const families = Array.from(href.matchAll(/family=([A-Za-z0-9+ ]+)/g)).map((m) =>
      decodeURIComponent(m[1].replace(/\+/g, ' ')).split(':')[0].trim()
    );
    if (families[0]) headingFont = families[0];
    if (families[1]) bodyFont = families[1];
    else if (families[0]) bodyFont = families[0];
  });

  const titleRaw = $('title').first().text().replace(/\s+/g, ' ').trim();
  const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim() || '';
  const h1Text = $('h1').first().text().replace(/\s+/g, ' ').trim();
  const metaDesc = $('meta[name="description"]').attr('content')?.trim() || '';

  const fallbackBrand =
    ogSiteName ||
    params.inferredBrandName ||
    titleRaw.split(/[|\-–—:]/)[0]?.trim() ||
    domain.replace(/^www\./, '').split('.')[0] ||
    domain;

  const brandName = fallbackBrand.slice(0, 80);

  // Extract social sameAs URLs
  const sameAsSet = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href.startsWith('http')) return;
    try {
      const u = new URL(href);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      if (SOCIAL_DOMAINS.some((sd) => host === sd || host.endsWith(`.${sd}`))) {
        // Avoid generic share intents
        if (!/\/(share|intent|sharer)/i.test(u.pathname)) {
          sameAsSet.add(u.toString().replace(/\/$/, ''));
        }
      }
    } catch {
      // ignore
    }
  });

  // Extract existing JSON-LD sameAs if present
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).html() || '{}');
      const inspect = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(inspect);
          return;
        }
        const o = node as Record<string, unknown>;
        if (typeof o.sameAs === 'string' && o.sameAs.startsWith('http')) sameAsSet.add(o.sameAs);
        if (Array.isArray(o.sameAs)) {
          for (const item of o.sameAs) {
            if (typeof item === 'string' && item.startsWith('http')) sameAsSet.add(item);
          }
        }
        if (o['@graph']) inspect(o['@graph']);
      };
      inspect(parsed);
    } catch {
      // ignore
    }
  });

  // Extract contact details
  const bodyText = $('body').text().replace(/\s+/g, ' ');
  const emailMatch = bodyText.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const mailtoHref = $('a[href^="mailto:"]').first().attr('href')?.replace(/^mailto:/i, '').split('?')[0] || '';
  const contactEmail = (mailtoHref || emailMatch?.[0] || '').trim();

  const telHref = $('a[href^="tel:"]').first().attr('href')?.replace(/^tel:/i, '') || '';
  const phoneMatch = bodyText.match(/(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/);
  const contactPhone = (telHref || phoneMatch?.[0] || '').trim();

  // Extract nav links
  const navLinks: NavLinkItem[] = [];
  const seenPaths = new Set<string>();
  $('header nav a[href], nav a[href]').each((_, el) => {
    if (navLinks.length >= 7) return;
    const href = ($(el).attr('href') || '').trim();
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!href || !label || label.length > 32 || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    try {
      const u = new URL(href, origin);
      if (u.origin !== origin) return;
      const p = u.pathname.replace(/\/$/, '') || '/';
      if (seenPaths.has(p)) return;
      seenPaths.add(p);
      navLinks.push({ label, path: p });
    } catch {
      // ignore
    }
  });

  // Extract images (logo + hero + content)
  const images: ExtractedImageRef[] = [];
  const seenImgUrls = new Set<string>();

  const registerImage = (rawSrc: string, alt: string, role: 'logo' | 'hero' | 'content', w = 0, h = 0) => {
    if (!rawSrc || rawSrc.startsWith('data:image/gif') || images.length >= 10) return;
    try {
      const resolved = rawSrc.startsWith('data:') ? rawSrc : new URL(rawSrc, origin).toString();
      if (seenImgUrls.has(resolved)) return;
      if (!resolved.startsWith('http://') && !resolved.startsWith('https://') && !resolved.startsWith('data:')) return;
      if (/pixel|spacer|tracking|analytics|1x1/i.test(resolved)) return;
      seenImgUrls.add(resolved);
      images.push({
        originalUrl: resolved,
        localPath: sanitizeImageFilename(images.length, resolved, role),
        alt: alt.trim() || `${brandName} ${role === 'logo' ? 'brand logo' : 'website visual'}`,
        width: w || (role === 'logo' ? 160 : 960),
        height: h || (role === 'logo' ? 44 : 540),
        role,
      });
    } catch {
      // ignore
    }
  };

  // Logo candidate
  const logoImg = $('header img, nav img, img[class*="logo" i], img[alt*="logo" i]').first();
  if (logoImg.length) {
    registerImage(
      logoImg.attr('src') || logoImg.attr('data-src') || '',
      logoImg.attr('alt') || `${brandName} logo`,
      'logo',
      Number(logoImg.attr('width')) || 160,
      Number(logoImg.attr('height')) || 44
    );
  }

  // Hero candidate (og:image or first large main img)
  const ogImg = $('meta[property="og:image"]').attr('content')?.trim() || '';
  if (ogImg) {
    registerImage(ogImg, `${brandName} featured overview`, 'hero', 1200, 630);
  }

  $('main img, article img, section img, img').each((_, el) => {
    if (images.length >= 8) return;
    const src = $(el).attr('src') || $(el).attr('data-src') || '';
    const alt = $(el).attr('alt') || '';
    const w = Number($(el).attr('width')) || 0;
    const h = Number($(el).attr('height')) || 0;
    if (w > 0 && w < 40 && h > 0 && h < 40) return;
    const role: 'hero' | 'content' = images.some((i) => i.role === 'hero') ? 'content' : 'hero';
    registerImage(src, alt, role, w || 960, h || 540);
  });

  // Harvest existing proof stats & quotes if present
  const statLines: string[] = [];
  $('p, li').each((_, el) => {
    if (statLines.length >= 4) return;
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t.length >= 20 && t.length <= 160 && /\b\d+(?:\.\d+)?%|\$\d[\d,.]*|\b\d{1,3}(?:,\d{3})+\b|\b\d+x\b/i.test(t)) {
      statLines.push(t);
    }
  });

  const testimonials: TestimonialItem[] = [];
  $('blockquote').each((_, el) => {
    if (testimonials.length >= 2) return;
    const q = $(el).text().replace(/\s+/g, ' ').trim();
    if (q.length >= 28 && q.length <= 320) {
      testimonials.push({ quote: q, author: 'Verified Customer', role: '' });
    }
  });

  const logoRef = images.find((i) => i.role === 'logo') || null;
  const businessType = guessBusinessType(`${titleRaw} ${metaDesc} ${bodyText.slice(0, 3000)}`);

  const brandProfile: BrandProfile = {
    brandName,
    tagline: h1Text.slice(0, 120) || metaDesc.slice(0, 120) || `${brandName} — Trusted ${params.inferredIndustry || 'Solutions'}`,
    summary: params.inferredSummary || metaDesc || `${brandName} (${domain}) website.`,
    industry: params.inferredIndustry || 'Digital Business',
    businessType,
    primaryColor: palette.primary,
    accentColor: palette.accent,
    backgroundColor: '#faf8f5',
    textColor: '#1c1917',
    headingFont,
    bodyFont,
    logoAssetPath: logoRef?.localPath || null,
    logoOriginalUrl: logoRef?.originalUrl || null,
    contactEmail,
    contactPhone,
    location: '',
    sameAsUrls: Array.from(sameAsSet).slice(0, 8),
    proofPoints: statLines,
    testimonials,
    navLinks,
  };

  return { brandProfile, images };
}
