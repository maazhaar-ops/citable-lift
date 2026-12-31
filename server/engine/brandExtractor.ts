import * as cheerio from 'cheerio';
import type {
  BrandProfile,
  BusinessCategory,
  ExtractedImageRef,
  NavLinkItem,
  TestimonialItem,
} from '../../shared/types.js';
import { runWithConcurrency, safeFetchImageBinary, safeFetchText } from './fetcher.js';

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

export function cleanTextWithSpaces(htmlFragment: string): string {
  if (!htmlFragment) return '';
  const spaced = htmlFragment
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|span|strong|em|a|td|th|dt|dd|section|article|header)>/gi, '</$1> ');
  const $ = cheerio.load(`<div>${spaced}</div>`);
  return $('div').text().replace(/\s+/g, ' ').trim();
}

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

export function relativeLuminance(hex: string): number {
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

/** Pick crisp dark or white text on top of any brand background color */
export function idealForegroundFor(bgHex: string): '#111827' | '#ffffff' {
  const darkContrast = contrastRatio(bgHex, '#111827');
  const lightContrast = contrastRatio(bgHex, '#ffffff');
  return darkContrast >= lightContrast ? '#111827' : '#ffffff';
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

/** Preserve vivid brand accent color (e.g. gold, amber, blue, emerald) without turning yellow into mud */
export function normalizeBrandSwatch(hex: string, fallback: string): string {
  const clean = expandHex(hex);
  if (!/^#[0-9a-f]{6}$/i.test(clean)) return fallback;
  const lum = relativeLuminance(clean);
  if (lum > 0.92) return fallback;
  return clean;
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
  const primary = /^#[0-9a-f]{6}$/i.test(params.primaryColor) ? params.primaryColor : '#0f172a';
  const accent = /^#[0-9a-f]{6}$/i.test(params.accentColor) ? params.accentColor : '#f59e0b';
  const accentFg = idealForegroundFor(accent);

  if (params.role === 'logo') {
    const initials = esc(
      params.brandName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase() || 'C'
    );
    return `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" role="img" aria-label="${esc(params.brandName)} emblem">
  <rect width="40" height="40" rx="10" fill="${primary}"/>
  <circle cx="31" cy="9" r="4.5" fill="${accent}"/>
  <text x="20" y="25" text-anchor="middle" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="15" font-weight="800">${initials}</text>
</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600" role="img" aria-label="${esc(params.label)}">
  <defs>
    <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <rect width="960" height="600" rx="24" fill="url(#g1)"/>
  <circle cx="820" cy="110" r="170" fill="${accent}" fill-opacity="0.22"/>
  <circle cx="140" cy="510" r="140" fill="${accent}" fill-opacity="0.14"/>
  <rect x="64" y="64" width="160" height="34" rx="17" fill="${accent}"/>
  <text x="144" y="86" text-anchor="middle" fill="${accentFg}" font-family="system-ui, sans-serif" font-size="14" font-weight="700">VERIFIED SERVICE</text>
  <text x="64" y="220" fill="#ffffff" font-family="Georgia, serif" font-size="44" font-weight="700">${esc(params.brandName.slice(0, 28))}</text>
  <text x="64" y="274" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="22">${esc(params.label.slice(0, 56))}</text>
  <rect x="64" y="340" width="832" height="190" rx="16" fill="#ffffff" fill-opacity="0.08" stroke="#ffffff" stroke-opacity="0.16"/>
  <circle cx="116" cy="404" r="18" fill="${accent}"/>
  <text x="154" y="411" fill="#ffffff" font-family="system-ui, sans-serif" font-size="20" font-weight="600">Clear answers, upfront details, and direct local support</text>
  <circle cx="116" cy="468" r="18" fill="#10b981"/>
  <text x="154" y="475" fill="#e2e8f0" font-family="system-ui, sans-serif" font-size="18">Fast response on desktop &amp; mobile devices</text>
</svg>`;
}

function guessBusinessType(text: string): BusinessCategory {
  const lower = text.toLowerCase();
  if (/\b(locksmith|plumber|electrician|clinic|dentist|salon|restaurant|roofing|repair|towing|handyman|mobile auto|near you|emergency|london|call us|serving|book an appointment)\b/.test(lower)) {
    return 'local_service';
  }
  if (/\b(shop|cart|add to cart|free shipping|store|checkout|catalog)\b/.test(lower)) return 'ecommerce';
  if (/\b(saas|api|dashboard|workspace|integrations|pricing per seat|free trial|software)\b/.test(lower)) return 'saas';
  if (/\b(agency|consulting|studio|clients|case studies|retainer)\b/.test(lower)) return 'agency';
  if (/\b(podcast|newsletter|portfolio|author|coach|creator|blog)\b/.test(lower)) return 'creator';
  return 'organization';
}

function pickPaletteFromCss(cssText: string, themeColor?: string): { primary: string; accent: string } {
  const counts = new Map<string, number>();
  const matches = cssText.match(HEX_COLOR_RE) || [];
  for (const m of matches.slice(0, 1200)) {
    const hex = expandHex(m);
    const lum = relativeLuminance(hex);
    const sat = colorSaturation(hex);
    if (lum > 0.90 || lum < 0.02 || sat < 0.18) continue;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }

  const ranked = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);

  const vividColor = ranked.find((c) => colorSaturation(c) >= 0.45 && relativeLuminance(c) >= 0.12 && relativeLuminance(c) <= 0.78);
  const darkBrandColor = ranked.find((c) => relativeLuminance(c) < 0.22);

  const themeValid =
    themeColor && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(themeColor.trim())
      ? expandHex(themeColor.trim())
      : null;

  // Keep a refined dark primary for headers/links and a vivid authentic brand accent for buttons/highlights
  const primary = darkBrandColor
    ? normalizeBrandSwatch(darkBrandColor, '#0f172a')
    : themeValid && relativeLuminance(themeValid) < 0.35
      ? themeValid
      : '#0f172a';

  const accent = vividColor
    ? normalizeBrandSwatch(vividColor, '#d97706')
    : themeValid && relativeLuminance(themeValid) >= 0.25 && relativeLuminance(themeValid) <= 0.85
      ? themeValid
      : ranked[0]
        ? normalizeBrandSwatch(ranked[0], '#d97706')
        : '#d97706';

  return { primary, accent };
}

function sanitizeImageFilename(index: number, url: string, role: string, mimeType?: string): string {
  const mimeExtMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
  };
  const fromMime = mimeType ? mimeExtMap[mimeType.toLowerCase()] : undefined;
  const extMatch = url.split('?')[0].match(/\.(png|jpe?g|webp|gif|svg|avif)$/i);
  const ext = fromMime || (extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'png');
  return `assets/images/${role}-${index + 1}.${ext}`;
}

export interface VerifiedExtractedImage extends ExtractedImageRef {
  mimeType: string;
  inlineDataBase64?: string;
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
  images: VerifiedExtractedImage[];
}> {
  const { origin, domain, homepageHtml, extraCssText = '', fetchExternalCss = true } = params;
  const $ = cheerio.load(homepageHtml);

  let cssCorpus = extraCssText + '\n';
  $('style').each((_, el) => {
    cssCorpus += ($(el).html() || '').slice(0, 35_000) + '\n';
  });
  $('[style]').each((_, el) => {
    cssCorpus += ($(el).attr('style') || '') + '\n';
  });

  if (fetchExternalCss) {
    const stylesheetUrls: string[] = [];
    $('link[rel="stylesheet"]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!href) return;
      try {
        const resolved = new URL(href, origin);
        if (resolved.origin === origin && stylesheetUrls.length < 3) {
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

  const titleRaw = cleanTextWithSpaces($('title').first().html() || $('title').first().text());
  const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim() || '';
  const h1Text = cleanTextWithSpaces($('h1').first().html() || $('h1').first().text());
  const metaDesc = ($('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();

  const fallbackBrand =
    ogSiteName ||
    params.inferredBrandName ||
    titleRaw.split(/[|\-–—:]/)[0]?.trim() ||
    domain.replace(/^www\./, '').split('.')[0] ||
    domain;

  const brandName = fallbackBrand.slice(0, 80);

  const sameAsSet = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href.startsWith('http')) return;
    try {
      const u = new URL(href);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      if (SOCIAL_DOMAINS.some((sd) => host === sd || host.endsWith(`.${sd}`))) {
        if (!/\/(share|intent|sharer)/i.test(u.pathname)) {
          sameAsSet.add(u.toString().replace(/\/$/, ''));
        }
      }
    } catch {
      // ignore
    }
  });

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

  const bodyText = cleanTextWithSpaces($('body').html() || '');
  const emailMatch = bodyText.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const mailtoHref = $('a[href^="mailto:"]').first().attr('href')?.replace(/^mailto:/i, '').split('?')[0] || '';
  const contactEmail = (mailtoHref || emailMatch?.[0] || '').trim();

  // Support both UK (+44 / 07xxx / 020) and US/international phone numbers
  const telHref = $('a[href^="tel:"]').first().attr('href')?.replace(/^tel:/i, '').trim() || '';
  const phoneMatch = bodyText.match(
    /(?:\+44\s?\d{2,4}|\b0[1237]\d{2,3}|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?|\(\d{3}\))[\s.-]?\d{3,4}[\s.-]?\d{3,4}/
  );
  const contactPhone = (telHref || phoneMatch?.[0] || '').trim();

  const navLinks: NavLinkItem[] = [];
  const seenPaths = new Set<string>();
  $('header nav a[href], nav a[href]').each((_, el) => {
    if (navLinks.length >= 7) return;
    const href = ($(el).attr('href') || '').trim();
    const label = cleanTextWithSpaces($(el).html() || $(el).text());
    if (!href || !label || label.length > 34 || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    if (/privacy|terms|cookie|gdpr|sitemap|login|sign in/i.test(label)) return;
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

  // Discover candidate images (logo + hero + content)
  const rawCandidates: {
    originalUrl: string;
    alt: string;
    width: number;
    height: number;
    role: 'logo' | 'hero' | 'content';
  }[] = [];
  const seenImgUrls = new Set<string>();

  const registerCandidate = (rawSrc: string, alt: string, role: 'logo' | 'hero' | 'content', w = 0, h = 0) => {
    if (!rawSrc || rawSrc.startsWith('data:image/gif') || rawSrc.startsWith('data:image/svg+xml;base64,PHN2ZyB4bWxucz0i')) return;
    if (rawCandidates.length >= 8) return;
    try {
      const resolved = rawSrc.startsWith('data:') ? rawSrc : new URL(rawSrc, origin).toString();
      if (seenImgUrls.has(resolved)) return;
      if (!resolved.startsWith('http://') && !resolved.startsWith('https://')) return;
      if (/pixel|spacer|tracking|analytics|1x1|gravatar|emoji|badge|stars|icon-sm/i.test(resolved)) return;
      seenImgUrls.add(resolved);
      rawCandidates.push({
        originalUrl: resolved,
        alt: alt.trim() || `${brandName} ${role === 'logo' ? 'logo' : 'service photo'}`,
        width: w || (role === 'logo' ? 140 : 960),
        height: h || (role === 'logo' ? 40 : 600),
        role,
      });
    } catch {
      // ignore
    }
  };

  const logoImg = $('header img, nav img, img[class*="logo" i], img[alt*="logo" i]').first();
  if (logoImg.length) {
    registerCandidate(
      logoImg.attr('src') || logoImg.attr('data-src') || '',
      logoImg.attr('alt') || `${brandName} logo`,
      'logo',
      Number(logoImg.attr('width')) || 140,
      Number(logoImg.attr('height')) || 40
    );
  }

  const ogImg = $('meta[property="og:image"]').attr('content')?.trim() || '';
  if (ogImg) {
    registerCandidate(ogImg, `${brandName} featured visual`, 'hero', 1200, 630);
  }

  $('main img, article img, section img, img').each((_, el) => {
    if (rawCandidates.length >= 8) return;
    const src = $(el).attr('src') || $(el).attr('data-src') || '';
    const alt = $(el).attr('alt') || '';
    const w = Number($(el).attr('width')) || 0;
    const h = Number($(el).attr('height')) || 0;
    if ((w > 0 && w < 80) || (h > 0 && h < 60)) return;
    const role: 'hero' | 'content' = rawCandidates.some((i) => i.role === 'hero') ? 'content' : 'hero';
    registerCandidate(src, alt, role, w || 960, h || 600);
  });

  // Pre-verify candidate images during URL crawl so we NEVER ship broken <img> tags!
  const verifiedImages: VerifiedExtractedImage[] = [];
  if (fetchExternalCss && rawCandidates.length > 0) {
    const checked = await runWithConcurrency(rawCandidates.slice(0, 6), 4, async (cand, idx) => {
      const bin = await safeFetchImageBinary(cand.originalUrl, { timeoutMs: 4500, maxBytes: 1_500_000 });
      if (!bin.ok || bin.buffer.byteLength < 250) return null;
      const localPath = sanitizeImageFilename(idx, cand.originalUrl, cand.role, bin.contentType);
      return {
        ...cand,
        localPath,
        mimeType: bin.contentType || 'image/png',
        // Cache compact images (<= 160 KB) inline so preview and ZIP work instantly even across cold starts
        inlineDataBase64: bin.buffer.byteLength <= 160_000 ? bin.buffer.toString('base64') : undefined,
      } satisfies VerifiedExtractedImage;
    });
    for (const item of checked) {
      if (item) verifiedImages.push(item);
    }
  } else {
    rawCandidates.forEach((cand, idx) => {
      verifiedImages.push({
        ...cand,
        localPath: sanitizeImageFilename(idx, cand.originalUrl, cand.role),
        mimeType: cand.originalUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
      });
    });
  }

  // Extract real proof facts & metrics from the page
  const statLines: string[] = [];
  $('p, li, h3, h4, strong').each((_, el) => {
    if (statLines.length >= 6) return;
    const t = cleanTextWithSpaces($(el).html() || $(el).text());
    if (
      t.length >= 14 &&
      t.length <= 140 &&
      /\b(?:\d+(?:\.\d+)?%|[£$€]\d[\d,.]*|\d{1,3}(?:,\d{3})+|\d+\+?\s*(?:mins?|minutes?|hours?|years?|days?|brands?|models?|stars?|reviews?|customers?|miles?)|24\/7)\b/i.test(t)
    ) {
      if (!statLines.some((s) => s.toLowerCase() === t.toLowerCase())) {
        statLines.push(t);
      }
    }
  });

  const testimonials: TestimonialItem[] = [];
  $('blockquote, [class*="review" i] p, [class*="testimonial" i] p').each((_, el) => {
    if (testimonials.length >= 3) return;
    const q = cleanTextWithSpaces($(el).html() || $(el).text());
    if (q.length >= 32 && q.length <= 300 && !testimonials.some((t) => t.quote === q)) {
      testimonials.push({ quote: q, author: 'Verified Customer', role: '' });
    }
  });

  const logoRef = verifiedImages.find((i) => i.role === 'logo') || null;
  const businessType = guessBusinessType(`${titleRaw} ${metaDesc} ${bodyText.slice(0, 3500)}`);

  const brandProfile: BrandProfile = {
    brandName,
    tagline: h1Text.slice(0, 120) || metaDesc.slice(0, 120) || `${brandName} — Trusted ${params.inferredIndustry || 'Services'}`,
    summary: params.inferredSummary || metaDesc || `${brandName} (${domain}) official website.`,
    industry: params.inferredIndustry || (businessType === 'local_service' ? 'Local Specialist Services' : 'Digital Business'),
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

  return { brandProfile, images: verifiedImages };
}
