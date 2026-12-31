import * as cheerio from 'cheerio';
import type { CrawledPageSummary, HeadingNode, JsonLdSummary } from '../../shared/types.js';
import { estimateReadingGrade } from '../../shared/contentScoring.js';

const QUESTION_HEADING_RE = /^(what|why|how|when|where|who|which|can|does|do|is|are|should|will|best|top|vs\.?)\b|\?$/i;
const STAT_RE = /\b\d+(?:\.\d+)?%|\$\d[\d,.]*[kmb]?|\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?x\b/gi;
const QUOTE_RE = /"[^"]{24,}"|“[^”]{24,}”/g;

function collectSchemaTypes(node: unknown, types: Set<string>, flags: { sameAs: boolean; authorOrOrg: boolean; dateModified: boolean }): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectSchemaTypes(item, types, flags);
    return;
  }
  const obj = node as Record<string, unknown>;
  const rawType = obj['@type'];
  if (typeof rawType === 'string') {
    types.add(rawType);
    if (['Organization', 'Person', 'LocalBusiness', 'Corporation'].includes(rawType)) {
      flags.authorOrOrg = true;
    }
  } else if (Array.isArray(rawType)) {
    for (const t of rawType) {
      if (typeof t === 'string') {
        types.add(t);
        if (['Organization', 'Person', 'LocalBusiness', 'Corporation'].includes(t)) {
          flags.authorOrOrg = true;
        }
      }
    }
  }

  if (obj.sameAs) flags.sameAs = true;
  if (obj.author || obj.publisher) flags.authorOrOrg = true;
  if (obj.dateModified || obj.datePublished) flags.dateModified = true;

  if (obj['@graph']) {
    collectSchemaTypes(obj['@graph'], types, flags);
  }
}

export function extractInternalLinks(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  let origin: string;
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    return [];
  }

  const found = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      return;
    }
    try {
      const resolved = new URL(href, pageUrl);
      if (resolved.origin !== origin) return;
      if (/\.(pdf|png|jpe?g|gif|svg|webp|ico|zip|mp4|mp3|css|js|xml|json)$/i.test(resolved.pathname)) {
        return;
      }
      resolved.hash = '';
      resolved.search = '';
      found.add(resolved.toString().replace(/\/$/, '') || origin);
    } catch {
      // ignore invalid URLs
    }
  });
  return Array.from(found);
}

export function analyzeHtmlPage(params: {
  url: string;
  html: string;
  status: number;
  fetchMs: number;
  llmsTxtFound?: boolean;
  aiSearchBotsRatio?: number;
}): CrawledPageSummary {
  const { url, html, status, fetchMs } = params;
  const parsedUrl = new URL(url);
  const $ = cheerio.load(html);

  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const metaDescription = ($('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();
  const canonicalRaw = ($('link[rel="canonical"]').attr('href') || '').trim() || null;
  let canonical: string | null = null;
  let canonicalMatchesSelf = false;
  if (canonicalRaw) {
    try {
      const cUrl = new URL(canonicalRaw, url);
      canonical = cUrl.toString();
      const norm = (u: string) => u.replace(/\/$/, '').toLowerCase();
      canonicalMatchesSelf = norm(canonical) === norm(url);
    } catch {
      canonical = canonicalRaw;
    }
  }

  const robotsMeta = ($('meta[name="robots"]').attr('content') || '').toLowerCase().trim();
  const isIndexable = !robotsMeta.includes('noindex') && status >= 200 && status < 300;
  const hasOgTags = Boolean($('meta[property="og:title"]').attr('content') && $('meta[property="og:description"]').attr('content'));
  const hasTwitterCard = Boolean($('meta[name="twitter:card"]').attr('content'));

  const schemaTypes = new Set<string>();
  const schemaFlags = { sameAs: false, authorOrOrg: false, dateModified: false };
  const schemaErrors: string[] = [];
  const rawBlocks: string[] = [];
  let validCount = 0;
  let invalidCount = 0;

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html()?.trim() || '';
    if (!raw) return;
    if (rawBlocks.length < 4) rawBlocks.push(raw.slice(0, 2000));
    try {
      const parsed = JSON.parse(raw);
      validCount += 1;
      collectSchemaTypes(parsed, schemaTypes, schemaFlags);
    } catch (err) {
      invalidCount += 1;
      schemaErrors.push(err instanceof Error ? err.message : 'Invalid JSON-LD syntax');
    }
  });

  const jsonLd: JsonLdSummary = {
    types: Array.from(schemaTypes),
    validCount,
    invalidCount,
    errors: schemaErrors,
    hasSameAs: schemaFlags.sameAs,
    hasAuthorOrOrg: schemaFlags.authorOrOrg,
    hasDateModified: schemaFlags.dateModified,
    rawBlocks,
  };

  const headings: HeadingNode[] = [];
  $('h1, h2, h3, h4').each((_, el) => {
    const tag = el.tagName.toLowerCase();
    const level = Number(tag.slice(1));
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text) headings.push({ level, text: text.slice(0, 180) });
  });

  const h1Nodes = headings.filter((h) => h.level === 1);
  const h1Count = h1Nodes.length;
  const h1Text = h1Nodes[0]?.text || '';
  let headingHierarchyValid = h1Count === 1;
  for (let i = 1; i < headings.length; i += 1) {
    if (headings[i].level > headings[i - 1].level + 1) {
      headingHierarchyValid = false;
      break;
    }
  }
  const questionHeadingCount = headings.filter((h) => h.level >= 2 && QUESTION_HEADING_RE.test(h.text)).length;

  let internalLinkCount = 0;
  let outboundCitationCount = 0;
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
    try {
      const target = new URL(href, url);
      if (target.origin === parsedUrl.origin) {
        internalLinkCount += 1;
      } else if (target.protocol === 'http:' || target.protocol === 'https:') {
        outboundCitationCount += 1;
      }
    } catch {
      // ignore
    }
  });

  let imageCount = 0;
  let imagesWithAlt = 0;
  $('img').each((_, el) => {
    imageCount += 1;
    const alt = ($(el).attr('alt') || '').trim();
    if (alt.length > 0) imagesWithAlt += 1;
  });

  const hasMainOrArticleLandmark = $('main, article').length > 0;
  const hasFreshnessSignal =
    jsonLd.hasDateModified ||
    $('time[datetime]').length > 0 ||
    Boolean($('meta[property="article:modified_time"]').attr('content')) ||
    /\b(updated|last updated|published)\s+(on\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|202\d)/i.test(
      $('body').text().slice(0, 4000)
    );

  const $content = cheerio.load(html);
  $content('script, style, noscript, svg, iframe, nav, footer, header').remove();
  const rootEl = $content('main, article').first();
  const bodyEl = rootEl.length > 0 ? rootEl : $content('body');

  const listCount = bodyEl.find('ul, ol, dl').length;
  const tableCount = bodyEl.find('table').length;

  const paragraphs: string[] = [];
  bodyEl.find('p').each((_, el) => {
    const t = $content(el).text().replace(/\s+/g, ' ').trim();
    if (t.length >= 35) paragraphs.push(t);
  });

  const cleanText = bodyEl.text().replace(/\s+/g, ' ').trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingGrade = estimateReadingGrade(cleanText.slice(0, 8000));

  const openingSnippet = (paragraphs[0] || cleanText.slice(0, 320)).slice(0, 320);
  const openingWords = openingSnippet ? openingSnippet.split(/\s+/).filter(Boolean).length : 0;
  const answerFirstDetected =
    openingWords >= 18 &&
    openingWords <= 110 &&
    !/^(welcome to|cookie|we use cookies|accept all)/i.test(openingSnippet);

  const statCount = (cleanText.match(STAT_RE) || []).length;
  const quoteCount = (cleanText.match(QUOTE_RE) || []).length + bodyEl.find('blockquote').length;
  const contentToHtmlRatio = html.length > 0 ? Math.min(1, Math.round((cleanText.length / html.length) * 100) / 100) : 0;

  let seo = 0;
  if (parsedUrl.protocol === 'https:') seo += 10;
  if (isIndexable) seo += 15;
  if (title.length >= 25 && title.length <= 65) seo += 15;
  else if (title.length > 0) seo += 8;
  if (metaDescription.length >= 100 && metaDescription.length <= 165) seo += 13;
  else if (metaDescription.length > 0) seo += 6;
  if (canonical) seo += canonicalMatchesSelf ? 12 : 6;
  if (h1Count === 1) seo += 10;
  if (headingHierarchyValid) seo += 5;
  if (hasOgTags) seo += 5;
  if (hasTwitterCard) seo += 3;
  if (imageCount === 0 || imagesWithAlt / imageCount >= 0.85) seo += 7;
  else if (imagesWithAlt / imageCount >= 0.5) seo += 4;
  if (internalLinkCount >= 3) seo += 5;

  let aeo = 0;
  if (answerFirstDetected) aeo += 24;
  else if (openingWords >= 12) aeo += 10;
  if (questionHeadingCount >= 2) aeo += 20;
  else if (questionHeadingCount === 1) aeo += 11;
  if (listCount >= 2 || tableCount >= 1) aeo += 18;
  else if (listCount >= 1) aeo += 9;
  const aeoSchemaTypes = ['FAQPage', 'HowTo', 'QAPage', 'SpeakableSpecification', 'Product', 'SoftwareApplication', 'Article', 'BreadcrumbList'];
  const hasAeoSchema = jsonLd.types.some((t) => aeoSchemaTypes.includes(t));
  if (hasAeoSchema && jsonLd.invalidCount === 0) aeo += 22;
  else if (jsonLd.validCount > 0) aeo += 11;
  if (readingGrade >= 5 && readingGrade <= 11 && wordCount >= 150) aeo += 16;
  else if (wordCount >= 120) aeo += 8;

  let geo = 0;
  const botBonus = params.aiSearchBotsRatio !== undefined ? Math.round(params.aiSearchBotsRatio * 18) : 14;
  geo += botBonus;
  if (params.llmsTxtFound) geo += 10;
  if (jsonLd.hasAuthorOrOrg && jsonLd.hasSameAs) geo += 18;
  else if (jsonLd.hasAuthorOrOrg) geo += 10;
  if (hasFreshnessSignal) geo += 10;
  if (statCount >= 4) geo += 16;
  else if (statCount >= 2) geo += 10;
  else if (statCount >= 1) geo += 5;
  if (quoteCount >= 1 || outboundCitationCount >= 2) geo += 12;
  else if (outboundCitationCount >= 1) geo += 6;
  if (hasMainOrArticleLandmark) geo += 8;
  if (contentToHtmlRatio >= 0.08 && wordCount >= 250) geo += 8;
  else if (wordCount >= 150) geo += 4;

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const seoScore = clamp(seo);
  const aeoScore = clamp(aeo);
  const geoScore = clamp(geo);
  const overallScore = clamp(seoScore * 0.35 + aeoScore * 0.30 + geoScore * 0.35);

  return {
    url,
    path: parsedUrl.pathname || '/',
    status,
    fetchMs,
    isHttps: parsedUrl.protocol === 'https:',
    title,
    titleLength: title.length,
    metaDescription,
    metaDescriptionLength: metaDescription.length,
    canonical,
    canonicalMatchesSelf,
    robotsMeta,
    isIndexable,
    hasOgTags,
    hasTwitterCard,
    h1Count,
    h1Text,
    headings: headings.slice(0, 24),
    headingHierarchyValid,
    wordCount,
    readingGrade,
    answerFirstDetected,
    openingSnippet,
    questionHeadingCount,
    listCount,
    tableCount,
    statCount,
    quoteCount,
    outboundCitationCount,
    internalLinkCount,
    imageCount,
    imagesWithAlt,
    hasMainOrArticleLandmark,
    hasFreshnessSignal,
    contentToHtmlRatio,
    jsonLd,
    seoScore,
    aeoScore,
    geoScore,
    overallScore,
    textExcerpt: cleanText.slice(0, 1600),
  };
}
