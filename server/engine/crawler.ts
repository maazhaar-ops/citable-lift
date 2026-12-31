import type {
  AuditBundle,
  BrandProfile,
  CrawledPageSummary,
  DiscoveredPage,
  HostPlatform,
  SseProgressEvent,
} from '../../shared/types.js';
import { runAiRubricEvaluation } from './aiRubric.js';
import { buildChecksAndQuickWins } from './auditScorer.js';
import { extractBrandAndAssets, type VerifiedExtractedImage } from './brandExtractor.js';
import { runWithConcurrency, safeFetchText } from './fetcher.js';
import { detectHostPlatform } from './hostDetector.js';
import { analyzeHtmlPage, extractInternalLinks } from './pageAnalyzer.js';
import { inspectRootInfrastructure } from './rootChecks.js';
import { assertSafeUrl } from './ssrfGuard.js';

const PRIORITY_PATH_BOOSTS: { pattern: RegExp; weight: number }[] = [
  { pattern: /^\/?$/, weight: 100 },
  { pattern: /^\/(pricing|plans|features|product|services|solutions|platform)/i, weight: 88 },
  { pattern: /^\/(about|company|team|mission|story)/i, weight: 80 },
  { pattern: /^\/(faq|help|docs|documentation|guides?|how-it-works)/i, weight: 76 },
  { pattern: /^\/(blog|resources|learn|articles|case-studies|customers|compare|vs)/i, weight: 68 },
  { pattern: /^\/(contact|demo|book|quote|security|integrations)/i, weight: 64 },
];

export const LEGAL_PATH_RE = /\/(privacy|privacy-policy|terms|terms-of-service|terms-and-conditions|cookie|cookies|cookie-policy|gdpr|legal|disclaimer)/i;

export function scoreCandidatePath(pathname: string): number {
  const p = pathname || '/';
  if (LEGAL_PATH_RE.test(p)) {
    return 2;
  }
  if (/\/(login|signin|sign-in|signup|sign-up|cart|checkout|account|wp-admin|tag|author|page\/\d+)/i.test(p)) {
    return 5;
  }
  let score = 46;
  for (const rule of PRIORITY_PATH_BOOSTS) {
    if (rule.pattern.test(p)) {
      score = Math.max(score, rule.weight);
    }
  }
  const depth = p.split('/').filter(Boolean).length;
  score -= Math.min(25, depth * 6);
  return Math.max(1, score);
}

export function pathToSlug(pathname: string): string {
  const clean = (pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!clean) return 'index';
  return clean
    .replace(/[^a-z0-9/-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/^-|-$/g, '') || 'page';
}

export function pathToOutputFilePath(pathname: string): string {
  const slug = pathToSlug(pathname);
  return slug === 'index' ? 'index.html' : `${slug}/index.html`;
}

export function sanitizeSnapshotHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .slice(0, 260_000);
}

export interface IngestedWebsiteResult {
  sourceUrl: string;
  origin: string;
  domain: string;
  detectedPlatform: HostPlatform;
  brandProfile: BrandProfile;
  images: VerifiedExtractedImage[];
  discoveredPages: DiscoveredPage[];
  recommendedPagePaths: string[];
  snapshots: { path: string; url: string; title: string; html: string }[];
  beforeAudit: AuditBundle;
}

export async function crawlWebsiteForUpgrade(params: {
  rawUrl: string;
  geminiApiKey?: string;
  onProgress?: (ev: SseProgressEvent) => void;
}): Promise<IngestedWebsiteResult> {
  const emit = (stage: string, percent: number, message: string, detail?: string) => {
    params.onProgress?.({ stage, percent, message, detail });
  };

  emit('init', 6, 'Validating URL and checking root SEO/GEO files...', params.rawUrl);
  const safeUrl = await assertSafeUrl(params.rawUrl);
  const origin = safeUrl.origin;

  const [rootChecks, homeRes] = await Promise.all([
    inspectRootInfrastructure(origin),
    safeFetchText(safeUrl.toString(), { timeoutMs: 11000 }),
  ]);

  if (!homeRes.ok || !homeRes.text) {
    throw new Error(homeRes.error || `Could not load ${safeUrl.toString()} (HTTP ${homeRes.status || 'network error'}).`);
  }

  emit('discover', 22, 'Homepage crawled. Discovering internal and sitemap pages...', `${rootChecks.sitemapXml.urlCount} sitemap URLs`);

  const aiBotRatio =
    rootChecks.robotsTxt.aiSearchBotsAllowedCount / Math.max(1, rootChecks.robotsTxt.aiSearchBotsTotal);

  const homepageSummary = analyzeHtmlPage({
    url: homeRes.finalUrl,
    html: homeRes.text,
    status: homeRes.status,
    fetchMs: homeRes.fetchMs,
    llmsTxtFound: rootChecks.llmsTxt.found,
    aiSearchBotsRatio: aiBotRatio,
  });

  const navLinks = extractInternalLinks(homeRes.text, homeRes.finalUrl);
  const norm = (u: string) => u.replace(/\/$/, '').toLowerCase();
  const candidates = Array.from(new Set([...navLinks, ...rootChecks.sitemapXml.discoveredUrls])).filter(
    (u) => norm(u) !== norm(homeRes.finalUrl)
  );

  const ranked = candidates
    .map((u) => {
      try {
        const parsed = new URL(u);
        if (parsed.origin !== origin) return null;
        return { url: u, score: scoreCandidatePath(parsed.pathname) };
      } catch {
        return null;
      }
    })
    .filter((x): x is { url: string; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score)
    .slice(0, 11)
    .map((x) => x.url);

  let crawledCount = 1;
  const totalTarget = 1 + ranked.length;
  emit('crawl', 32, `Crawling ${totalTarget} pages to map content and baseline scores...`);

  const secondaryResults = await runWithConcurrency(ranked, 4, async (pageUrl) => {
    const res = await safeFetchText(pageUrl, { timeoutMs: 8000 });
    crawledCount += 1;
    const pct = 32 + Math.round((crawledCount / totalTarget) * 38);
    let pName = pageUrl;
    try {
      pName = new URL(pageUrl).pathname;
    } catch {
      // ignore
    }
    emit('crawl', pct, `Scanned ${crawledCount}/${totalTarget} pages`, pName);
    if (!res.ok || !res.text || !res.contentType.toLowerCase().includes('html')) {
      return null;
    }
    const summary = analyzeHtmlPage({
      url: res.finalUrl,
      html: res.text,
      status: res.status,
      fetchMs: res.fetchMs,
      llmsTxtFound: rootChecks.llmsTxt.found,
      aiSearchBotsRatio: aiBotRatio,
    });
    return { summary, rawHtml: res.text };
  });

  const validSecondaries = secondaryResults.filter(
    (r): r is { summary: CrawledPageSummary; rawHtml: string } => r !== null
  );

  const pages: CrawledPageSummary[] = [homepageSummary, ...validSecondaries.map((v) => v.summary)];
  const rawHtmlMap = new Map<string, string>();
  rawHtmlMap.set(homepageSummary.path, homeRes.text);
  for (const v of validSecondaries) {
    if (!rawHtmlMap.has(v.summary.path)) {
      rawHtmlMap.set(v.summary.path, v.rawHtml);
    }
  }

  emit('analyze', 76, 'Extracting brand palette, fonts, logos, photos, and AI rubric...');

  const [aiRubricSummary, detectedPlatform] = await Promise.all([
    runAiRubricEvaluation({
      domain: safeUrl.hostname,
      pages,
      rootChecks,
      geminiApiKey: params.geminiApiKey,
    }),
    Promise.resolve(detectHostPlatform(homeRes.text, homeRes.headers, safeUrl.hostname)),
  ]);

  const { brandProfile, images } = await extractBrandAndAssets({
    origin,
    domain: safeUrl.hostname,
    homepageHtml: homeRes.text,
    inferredBrandName: aiRubricSummary.inferredBrandName,
    inferredIndustry: aiRubricSummary.inferredIndustry,
    inferredSummary: aiRubricSummary.inferredSummary,
    fetchExternalCss: true,
  });

  emit('score', 92, 'Computing baseline Citable SEO, AEO & GEO scorecard...');

  const { checks, quickWins, scores } = buildChecksAndQuickWins({
    origin,
    pages,
    rootChecks,
    aiRubric: aiRubricSummary,
  });

  const seenPaths = new Set<string>();
  const discoveredPages: DiscoveredPage[] = [];
  for (const page of pages) {
    const cleanPath = page.path === '' ? '/' : page.path;
    if (seenPaths.has(cleanPath)) continue;
    seenPaths.add(cleanPath);
    const priority = scoreCandidatePath(cleanPath);
    discoveredPages.push({
      url: page.url,
      path: cleanPath,
      slug: pathToSlug(cleanPath),
      title: page.title || page.h1Text || cleanPath,
      h1Text: page.h1Text,
      wordCount: page.wordCount,
      overallScore: page.overallScore,
      seoScore: page.seoScore,
      aeoScore: page.aeoScore,
      geoScore: page.geoScore,
      priority,
      recommended: false,
    });
  }

  discoveredPages.sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : b.priority - a.priority));
  let recCount = 0;
  discoveredPages.forEach((p) => {
    // Never auto-recommend legal/privacy boilerplate pages into primary rebuild
    if (p.path === '/' || (!LEGAL_PATH_RE.test(p.path) && recCount < 5)) {
      p.recommended = true;
      recCount += 1;
    }
  });

  const recommendedPagePaths = discoveredPages.filter((p) => p.recommended).map((p) => p.path);

  const snapshots = discoveredPages.map((p) => ({
    path: p.path,
    url: p.url,
    title: p.title,
    html: sanitizeSnapshotHtml(rawHtmlMap.get(p.path) || ''),
  }));

  return {
    sourceUrl: homeRes.finalUrl,
    origin,
    domain: safeUrl.hostname,
    detectedPlatform,
    brandProfile,
    images,
    discoveredPages,
    recommendedPagePaths,
    snapshots,
    beforeAudit: {
      scores,
      rootChecks,
      pages,
      checks,
      quickWins,
      aiRubricSummary,
      auditedAt: new Date().toISOString(),
    },
  };
}
