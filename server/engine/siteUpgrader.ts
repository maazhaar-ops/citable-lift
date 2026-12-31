import * as cheerio from 'cheerio';
import type {
  AuditBundle,
  BrandProfile,
  DesignPreset,
  HostPlatform,
  SseProgressEvent,
  UpgradeChangelogItem,
  UpgradedPageBlueprint,
} from '../../shared/types.js';
import { generateDeployReadme } from '../../shared/deployGuides.js';
import { extractJsonFromText, GEMINI_MODEL, getGeminiClient } from '../lib/gemini.js';
import { auditInMemoryStaticSite } from './auditScorer.js';
import { pathToOutputFilePath } from './crawler.js';
import { generateSiteStylesheet } from './designSystem.js';
import { runWithConcurrency } from './fetcher.js';
import {
  canonicalUrlForPath,
  clampAnswerFirstParagraph,
  clampMetaDescription,
  clampSeoTitle,
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateRobotsTxt,
  generateSitemapXml,
  renderUpgradedPageHtml,
} from './htmlRenderer.js';
import { countPlaceholders } from './refiner.js';

export interface GeneratedBundleFile {
  filePath: string;
  kind: 'html' | 'css' | 'root' | 'doc';
  pageUrl: string;
  pageTitle: string;
  content: string;
}

export interface FullUpgradeOutput {
  files: GeneratedBundleFile[];
  afterAudit: AuditBundle;
  changelog: UpgradeChangelogItem[];
  autoRepairApplied: boolean;
  autoRepairNotes: string[];
  placeholderCount: number;
}

function extractReadablePageContext(html: string): {
  title: string;
  metaDescription: string;
  h1: string;
  headings: string[];
  paragraphs: string[];
  lists: string[];
  plainExcerpt: string;
} {
  const $ = cheerio.load(html);
  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const metaDescription = ($('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();
  const h1 = $('h1').first().text().replace(/\s+/g, ' ').trim();

  const headings: string[] = [];
  $('h1, h2, h3').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t && headings.length < 14) headings.push(t.slice(0, 140));
  });

  $('script, style, noscript, svg, iframe').remove();
  const paragraphs: string[] = [];
  $('p').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t.length >= 25 && paragraphs.length < 14) paragraphs.push(t.slice(0, 420));
  });

  const lists: string[] = [];
  $('li').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t.length >= 10 && t.length <= 180 && lists.length < 16) lists.push(t);
  });

  const plainExcerpt = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 4500);
  return { title, metaDescription, h1, headings, paragraphs, lists, plainExcerpt };
}

function deriveNavLabel(path: string, title: string): string {
  if (path === '/') return 'Home';
  const seg = path.split('/').filter(Boolean)[0] || '';
  if (seg && seg.length <= 20) {
    return seg
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return title.split(/[|\-–—:]/)[0]?.trim().slice(0, 22) || 'Page';
}

function pickPrimarySchemaType(brand: BrandProfile, path: string): UpgradedPageBlueprint['schemaPrimaryType'] {
  const lower = path.toLowerCase();
  if (/blog|article|guide|learn|resources/.test(lower)) return 'Article';
  if (brand.businessType === 'saas') return 'SoftwareApplication';
  if (brand.businessType === 'local_service') return 'LocalBusiness';
  if (brand.businessType === 'ecommerce') return 'Product';
  if (brand.businessType === 'agency') return 'Service';
  return 'Article';
}

function buildFallbackBlueprint(params: {
  path: string;
  filePath: string;
  brand: BrandProfile;
  rawHtml: string;
  navPages: { label: string; path: string }[];
}): UpgradedPageBlueprint {
  const { path, filePath, brand, rawHtml, navPages } = params;
  const ctx = extractReadablePageContext(rawHtml);
  const navLabel = deriveNavLabel(path, ctx.title);
  const topicLabel = path === '/' ? brand.brandName : `${brand.brandName} ${navLabel}`;

  const firstProof = brand.proofPoints[0] || '[Insert your key result metric, e.g. 98% satisfaction]';
  const secondProof = brand.proofPoints[1] || '[Insert your customer count or speed benchmark]';
  const quoteItem = brand.testimonials[0] || {
    quote: `[Insert verified customer quote highlighting how ${brand.brandName} solved their problem]`,
    author: '[Insert Customer Name]',
    role: '[Insert Role or City]',
  };

  const secondaryPath = navPages.find((n) => n.path !== path)?.path || '#faq';

  return {
    path,
    filePath,
    navLabel,
    title: clampSeoTitle(ctx.title || `${topicLabel} — ${brand.industry}`, brand.brandName),
    metaDescription: clampMetaDescription(
      ctx.metaDescription || brand.summary,
      brand.brandName,
      `${brand.brandName} delivers clear, reliable ${brand.industry} solutions.`
    ),
    h1: ctx.h1 || `${topicLabel}: Clear Solutions Built for Real Results`,
    heroEyebrow: brand.industry,
    heroSubtitle: ctx.paragraphs[0]?.slice(0, 180) || brand.summary,
    primaryCtaLabel: 'See Direct Summary',
    primaryCtaHref: '#answer-summary',
    secondaryCtaLabel: navPages.length > 1 ? 'Explore More Pages' : 'Read FAQs',
    secondaryCtaHref: secondaryPath,
    answerFirstHeading: `What does ${topicLabel} offer?`,
    answerFirstParagraph: clampAnswerFirstParagraph(
      `${brand.brandName} provides ${brand.industry} solutions designed to help customers get faster, clearer outcomes without complexity. ${brand.summary}`,
      brand.brandName,
      ctx.paragraphs[0] || brand.summary
    ),
    keyTakeaways: [
      ctx.lists[0] || `Clear overview of how ${brand.brandName} helps ${brand.industry} customers.`,
      ctx.lists[1] || 'Transparent next steps, structured comparison details, and direct answers.',
      ctx.lists[2] || 'Accessible, fast-loading experience designed for both people and AI search.',
    ],
    sections: [
      {
        questionHeading: `How does ${topicLabel} work step by step?`,
        introParagraph:
          ctx.paragraphs[1] ||
          `${brand.brandName} keeps the workflow straightforward so you know what to expect from day one.`,
        bullets: [
          ctx.lists[3] || 'Review core capabilities and confirm fit for your goals.',
          ctx.lists[4] || 'Start with clear scope, transparent milestones, and direct communication.',
          ctx.lists[5] || 'Track measurable progress with ongoing guidance and support.',
        ],
        calloutStat: firstProof,
      },
      {
        questionHeading: `Why do buyers choose ${brand.brandName} for ${brand.industry}?`,
        introParagraph:
          ctx.paragraphs[2] ||
          `Customers look for clarity, reliability, and verifiable proof before making a decision.`,
        bullets: [
          'Plain-English explanations backed by structured details instead of vague promises.',
          'Responsive experience across desktop and mobile devices with fast page speed.',
          `Direct access to ${brand.brandName} guidance and answers to common buyer questions.`,
        ],
        calloutStat: secondProof,
      },
    ],
    comparisonTable: {
      heading: `How does ${brand.brandName} compare at a glance?`,
      caption: `Side-by-side summary of ${brand.brandName} capabilities and buyer expectations.`,
      columns: ['Evaluation Area', brand.brandName, 'What to Check'],
      rows: [
        ['Core Focus', brand.industry, 'Direct alignment with your use case'],
        ['Transparency', 'Clear scope & upfront answers', 'Verify timelines and deliverables'],
        ['Support & Trust', brand.contactEmail || '[Insert support response SLA]', 'Confirm direct human contact'],
        ['Key Proof', firstProof, 'Ask for verifiable customer results'],
      ],
    },
    proofMetrics: [
      { value: '100%', label: 'Mobile & AI-Search Ready', context: 'Clean semantic HTML, schema, and fast loading' },
      { value: '[Insert metric]', label: 'Customer Outcome', context: firstProof },
      { value: '[Insert metric]', label: 'Track Record', context: secondProof },
    ],
    quote: {
      text: quoteItem.quote,
      author: quoteItem.author,
      role: quoteItem.role,
    },
    citations: [
      {
        label: 'Schema.org Structured Data Vocabulary',
        url: 'https://schema.org/',
        note: 'Open standard used for machine-readable entity and FAQ markup.',
      },
      {
        label: 'Google Search Central SEO Starter Guide',
        url: 'https://developers.google.com/search/docs/fundamentals/seo-starter-guide',
        note: 'Official search indexing, canonical, and structured content guidance.',
      },
    ],
    faqs: [
      {
        question: `What does ${brand.brandName} specialize in?`,
        answer: `${brand.brandName} specializes in ${brand.industry}. ${brand.summary}`,
      },
      {
        question: `Who is ${topicLabel} best suited for?`,
        answer: `It is designed for customers and teams looking for dependable ${brand.industry} outcomes backed by clear communication.`,
      },
      {
        question: `How can I get started with ${brand.brandName}?`,
        answer: brand.contactEmail
          ? `Reach out directly at ${brand.contactEmail}${brand.contactPhone ? ` or call ${brand.contactPhone}` : ''} to discuss your needs.`
          : `Use the contact details on this site or explore the navigation links to take the next step with ${brand.brandName}.`,
      },
    ],
    schemaPrimaryType: pickPrimarySchemaType(brand, path),
    heroImageAlt: `${brand.brandName} — ${navLabel} overview`,
  };
}

async function generatePageBlueprintWithAi(params: {
  path: string;
  filePath: string;
  brand: BrandProfile;
  rawHtml: string;
  navPages: { label: string; path: string }[];
  geminiApiKey?: string;
}): Promise<UpgradedPageBlueprint> {
  const fallback = buildFallbackBlueprint(params);
  const client = getGeminiClient(params.geminiApiKey);
  if (!client) return fallback;

  const ctx = extractReadablePageContext(params.rawHtml);

  const prompt = `You are a senior web strategist and SEO + AEO + GEO architect rebuilding a website page into a modern, ultra-clear, citation-ready page.
STRICT TRUTHFULNESS RULES:
- Base EVERY product, service, pricing, and brand claim strictly on the Original Page Content and Brand Facts provided below.
- NEVER fabricate fake customer counts, fake revenue, fake awards, fake testimonials, or fake prices.
- Whenever concrete proof metrics or customer quotes are missing from the source, use an honest, clearly formatted placeholder like "[Insert your metric, e.g. 98% on-time delivery]" or "[Insert customer quote]" so the site owner can fill in real numbers.
- Write at a clear Grade 7-10 reading level (short sentences, active voice, zero fluff).

Brand Facts:
- Brand Name: ${params.brand.brandName}
- Industry: ${params.brand.industry}
- Business Type: ${params.brand.businessType}
- Summary: ${params.brand.summary}
- Contact Email: ${params.brand.contactEmail || 'Not provided'}
- Contact Phone: ${params.brand.contactPhone || 'Not provided'}
- Verified Proof Points: ${JSON.stringify(params.brand.proofPoints)}
- Verified Testimonials: ${JSON.stringify(params.brand.testimonials)}
- Site Navigation Pages: ${JSON.stringify(params.navPages)}

Target Page Path: ${params.path}
Original Page Content:
- Title: ${ctx.title}
- Meta Description: ${ctx.metaDescription}
- H1: ${ctx.h1}
- Headings: ${JSON.stringify(ctx.headings)}
- Key Paragraphs: ${JSON.stringify(ctx.paragraphs.slice(0, 8))}
- Bullet Items: ${JSON.stringify(ctx.lists.slice(0, 12))}
- Text Excerpt: ${ctx.plainExcerpt.slice(0, 2600)}

Return ONLY valid JSON matching this exact schema:
{
  "navLabel": string (short 1-2 word nav label),
  "title": string (STRICTLY 45-60 characters, compelling SEO title),
  "metaDescription": string (STRICTLY 130-155 characters, crisp meta description),
  "h1": string (single clear H1 headline, 5-12 words),
  "heroEyebrow": string (2-4 word category badge),
  "heroSubtitle": string (1-2 clear sentences expanding the H1),
  "primaryCtaLabel": string (2-4 word CTA),
  "primaryCtaHref": string (one of the Site Navigation Pages paths or "#answer-summary" or "#faq"),
  "secondaryCtaLabel": string (2-4 word secondary CTA),
  "secondaryCtaHref": string (one of the Site Navigation Pages paths or "#comparison" or "#faq"),
  "answerFirstHeading": string (a direct buyer question starting with What/How/Why),
  "answerFirstParagraph": string (STRICTLY 42-60 words direct, plain-English answer — NEVER start with "Welcome to"),
  "keyTakeaways": [string, string, string] (3 crisp, specific bullet takeaways),
  "sections": [
    {
      "questionHeading": string (MUST be phrased as a real buyer question ending in ?),
      "introParagraph": string (2-3 clear plain-English sentences),
      "bullets": [string, string, string] (3 concrete scannable items),
      "calloutStat": string (real fact/number from source OR honest "[Insert your metric]" placeholder)
    },
    {
      "questionHeading": string (MUST be phrased as a real buyer question ending in ?),
      "introParagraph": string,
      "bullets": [string, string, string],
      "calloutStat": string
    }
  ],
  "comparisonTable": {
    "heading": string (question or comparison heading),
    "caption": string (1 short sentence describing the table),
    "columns": [string, string, string] (3 column headers),
    "rows": [[string, string, string], [string, string, string], [string, string, string], [string, string, string]] (4 concise rows grounded in source)
  },
  "proofMetrics": [
    { "value": string, "label": string, "context": string },
    { "value": string, "label": string, "context": string },
    { "value": string, "label": string, "context": string }
  ],
  "quote": {
    "text": string (real quote from source/Brand Facts OR "[Insert verified customer quote]" placeholder),
    "author": string,
    "role": string
  },
  "citations": [
    { "label": string, "url": string (real authoritative https URL relevant to the industry, e.g. official docs/standards), "note": string },
    { "label": string, "url": string, "note": string }
  ],
  "faqs": [
    { "question": string, "answer": string },
    { "question": string, "answer": string },
    { "question": string, "answer": string },
    { "question": string, "answer": string }
  ],
  "schemaPrimaryType": "Product" | "SoftwareApplication" | "LocalBusiness" | "Service" | "Article" | "WebPage",
  "heroImageAlt": string (descriptive 6-14 word SEO alt text for the hero visual)
}`;

  try {
    const res = await client.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        temperature: 0.25,
        responseMimeType: 'application/json',
      },
    });
    const parsed = extractJsonFromText<Partial<UpgradedPageBlueprint>>(res.text || '');
    if (!parsed || !parsed.h1 || !parsed.answerFirstParagraph) {
      return fallback;
    }

    const validSections =
      Array.isArray(parsed.sections) && parsed.sections.length >= 2
        ? parsed.sections.slice(0, 3).map((s, idx) => ({
            questionHeading:
              s?.questionHeading && /\?$|^(what|why|how|who|when|which|can|does|is|are)\b/i.test(s.questionHeading)
                ? s.questionHeading
                : `${s?.questionHeading || fallback.sections[idx % fallback.sections.length].questionHeading}?`,
            introParagraph: s?.introParagraph || fallback.sections[idx % fallback.sections.length].introParagraph,
            bullets:
              Array.isArray(s?.bullets) && s.bullets.length >= 2
                ? s.bullets.slice(0, 5).map(String)
                : fallback.sections[idx % fallback.sections.length].bullets,
            calloutStat: s?.calloutStat || fallback.sections[idx % fallback.sections.length].calloutStat,
          }))
        : fallback.sections;

    const validFaqs =
      Array.isArray(parsed.faqs) && parsed.faqs.length >= 3
        ? parsed.faqs.slice(0, 6).map((f) => ({
            question: String(f?.question || '').trim() || `What does ${params.brand.brandName} do?`,
            answer: String(f?.answer || '').trim() || params.brand.summary,
          }))
        : fallback.faqs;

    const validCitations =
      Array.isArray(parsed.citations) && parsed.citations.length >= 1
        ? parsed.citations
            .filter((c) => c?.url && /^https:\/\//i.test(c.url))
            .slice(0, 3)
            .map((c) => ({
              label: String(c.label || c.url),
              url: String(c.url),
              note: String(c.note || 'Supporting authoritative reference.'),
            }))
        : fallback.citations;

    return {
      path: params.path,
      filePath: params.filePath,
      navLabel: (parsed.navLabel || fallback.navLabel).slice(0, 24),
      title: clampSeoTitle(parsed.title || fallback.title, params.brand.brandName),
      metaDescription: clampMetaDescription(
        parsed.metaDescription || fallback.metaDescription,
        params.brand.brandName,
        params.brand.summary
      ),
      h1: String(parsed.h1).slice(0, 120),
      heroEyebrow: String(parsed.heroEyebrow || fallback.heroEyebrow).slice(0, 48),
      heroSubtitle: String(parsed.heroSubtitle || fallback.heroSubtitle).slice(0, 260),
      primaryCtaLabel: String(parsed.primaryCtaLabel || fallback.primaryCtaLabel).slice(0, 36),
      primaryCtaHref: String(parsed.primaryCtaHref || fallback.primaryCtaHref),
      secondaryCtaLabel: String(parsed.secondaryCtaLabel || fallback.secondaryCtaLabel).slice(0, 36),
      secondaryCtaHref: String(parsed.secondaryCtaHref || fallback.secondaryCtaHref),
      answerFirstHeading:
        parsed.answerFirstHeading && /\?$|^(what|why|how|who|when)\b/i.test(parsed.answerFirstHeading)
          ? parsed.answerFirstHeading
          : fallback.answerFirstHeading,
      answerFirstParagraph: clampAnswerFirstParagraph(
        parsed.answerFirstParagraph,
        params.brand.brandName,
        params.brand.summary
      ),
      keyTakeaways:
        Array.isArray(parsed.keyTakeaways) && parsed.keyTakeaways.length >= 2
          ? parsed.keyTakeaways.slice(0, 4).map(String)
          : fallback.keyTakeaways,
      sections: validSections,
      comparisonTable:
        parsed.comparisonTable &&
        Array.isArray(parsed.comparisonTable.columns) &&
        parsed.comparisonTable.columns.length >= 2 &&
        Array.isArray(parsed.comparisonTable.rows) &&
        parsed.comparisonTable.rows.length >= 2
          ? {
              heading: String(parsed.comparisonTable.heading || fallback.comparisonTable.heading),
              caption: String(parsed.comparisonTable.caption || fallback.comparisonTable.caption),
              columns: parsed.comparisonTable.columns.slice(0, 4).map(String),
              rows: parsed.comparisonTable.rows.slice(0, 6).map((r) => (Array.isArray(r) ? r.map(String) : [])),
            }
          : fallback.comparisonTable,
      proofMetrics:
        Array.isArray(parsed.proofMetrics) && parsed.proofMetrics.length >= 2
          ? parsed.proofMetrics.slice(0, 4).map((m) => ({
              value: String(m?.value || '[Insert metric]'),
              label: String(m?.label || 'Key Metric'),
              context: String(m?.context || ''),
            }))
          : fallback.proofMetrics,
      quote: parsed.quote?.text
        ? {
            text: String(parsed.quote.text),
            author: String(parsed.quote.author || '[Insert Customer Name]'),
            role: String(parsed.quote.role || ''),
          }
        : fallback.quote,
      citations: validCitations.length > 0 ? validCitations : fallback.citations,
      faqs: validFaqs,
      schemaPrimaryType: parsed.schemaPrimaryType || fallback.schemaPrimaryType,
      heroImageAlt: String(parsed.heroImageAlt || fallback.heroImageAlt).slice(0, 140),
    };
  } catch {
    return fallback;
  }
}

function repairHtmlDeterministically(params: {
  html: string;
  url: string;
  brand: BrandProfile;
}): { html: string; notes: string[] } {
  const { html, url, brand } = params;
  const $ = cheerio.load(html);
  const notes: string[] = [];

  // 1. Enforce title length 25-65
  const titleEl = $('title').first();
  const curTitle = titleEl.text().replace(/\s+/g, ' ').trim();
  if (curTitle.length < 25 || curTitle.length > 65) {
    const fixed = clampSeoTitle(curTitle, brand.brandName);
    if (titleEl.length) titleEl.text(fixed);
    else $('head').prepend(`<title>${fixed}</title>`);
    $('meta[property="og:title"]').attr('content', fixed);
    $('meta[name="twitter:title"]').attr('content', fixed);
    notes.push(`Normalized <title> length to ${fixed.length} characters.`);
  }

  // 2. Enforce meta description length 100-165
  const metaDesc = $('meta[name="description"]').first();
  const curDesc = (metaDesc.attr('content') || '').replace(/\s+/g, ' ').trim();
  if (curDesc.length < 100 || curDesc.length > 165) {
    const fixed = clampMetaDescription(curDesc, brand.brandName, brand.summary);
    if (metaDesc.length) metaDesc.attr('content', fixed);
    else $('head').append(`<meta name="description" content="${fixed.replace(/"/g, '&quot;')}" />`);
    $('meta[property="og:description"]').attr('content', fixed);
    $('meta[name="twitter:description"]').attr('content', fixed);
    notes.push(`Normalized meta description length to ${fixed.length} characters.`);
  }

  // 3. Enforce canonical
  if (!$('link[rel="canonical"]').length) {
    $('head').append(`<link rel="canonical" href="${url}" />`);
    notes.push('Added missing self-referencing canonical tag.');
  }

  // 4. Enforce single H1
  const h1s = $('h1');
  if (h1s.length > 1) {
    h1s.slice(1).each((_, el) => {
      const inner = $(el).html() || '';
      $(el).replaceWith(`<h2>${inner}</h2>`);
    });
    notes.push('Demoted duplicate H1 tags to H2 for clean heading hierarchy.');
  }

  // 5. Enforce image alt text
  let altFixed = 0;
  $('img').each((idx, el) => {
    const alt = ($(el).attr('alt') || '').trim();
    if (!alt) {
      $(el).attr('alt', `${brand.brandName} visual ${idx + 1}`);
      altFixed += 1;
    }
  });
  if (altFixed > 0) {
    notes.push(`Added descriptive alt text to ${altFixed} image(s).`);
  }

  // 6. Enforce Answer-First opening paragraph length
  const firstMainP = $('main p, article p').first();
  if (firstMainP.length) {
    const txt = firstMainP.text().replace(/\s+/g, ' ').trim();
    const wCount = txt.split(/\s+/).filter(Boolean).length;
    if (wCount < 20 || wCount > 105) {
      firstMainP.text(clampAnswerFirstParagraph(txt, brand.brandName, brand.summary));
      notes.push('Tightened Answer-First opening paragraph into the 40–65 word extraction window.');
    }
  }

  return { html: $.html(), notes };
}

function buildChangelog(beforeAudit: AuditBundle | null, afterAudit: AuditBundle): UpgradeChangelogItem[] {
  const items: UpgradeChangelogItem[] = [];
  const beforeMap = new Map((beforeAudit?.checks || []).map((c) => [c.id, c]));

  for (const afterCheck of afterAudit.checks) {
    const beforeCheck = beforeMap.get(afterCheck.id);
    const beforePts = beforeCheck?.pointsEarned ?? 0;
    const improved = afterCheck.pointsEarned > beforePts || (beforeCheck && beforeCheck.status !== 'pass' && afterCheck.status === 'pass');
    if (improved) {
      items.push({
        id: afterCheck.id,
        pillar: afterCheck.pillar,
        title: afterCheck.title,
        detail: afterCheck.evidence,
        beforeValue: beforeCheck ? `${beforeCheck.pointsEarned}/${beforeCheck.pointsPossible} (${beforeCheck.status})` : undefined,
        afterValue: `${afterCheck.pointsEarned}/${afterCheck.pointsPossible} (${afterCheck.status})`,
      });
    }
  }

  if (items.length === 0) {
    items.push({
      id: 'modern-rebuild',
      pillar: 'seo',
      title: 'Modern Semantic Rebuild & Root Infrastructure',
      detail: 'Rebuilt pages with lightweight responsive CSS, valid JSON-LD graphs, /llms.txt, /llms-full.txt, /sitemap.xml, and AI-ready /robots.txt.',
    });
  }
  return items;
}

export async function runFullWebsiteUpgrade(params: {
  origin: string;
  domain: string;
  detectedPlatform: HostPlatform;
  brandProfile: BrandProfile;
  designPreset: DesignPreset;
  allowTrainingBots: boolean;
  selectedPages: { path: string; url: string; html: string }[];
  heroAssetLocalPath: string | null;
  logoAssetLocalPath: string | null;
  beforeAudit: AuditBundle | null;
  geminiApiKey?: string;
  onProgress?: (ev: SseProgressEvent) => void;
}): Promise<FullUpgradeOutput> {
  const {
    origin,
    domain,
    detectedPlatform,
    brandProfile,
    designPreset,
    allowTrainingBots,
    selectedPages,
    heroAssetLocalPath,
    logoAssetLocalPath,
    beforeAudit,
    geminiApiKey,
    onProgress,
  } = params;

  const emit = (stage: string, percent: number, message: string, detail?: string) => {
    onProgress?.({ stage, percent, message, detail });
  };

  if (selectedPages.length === 0) {
    throw new Error('Select at least one page to upgrade.');
  }

  const updatedDateIso = new Date().toISOString();

  // Sort so `/` is always first
  const orderedPages = [...selectedPages].sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)));

  const navMeta = orderedPages.map((p) => {
    const filePath = pathToOutputFilePath(p.path);
    const $ = cheerio.load(p.html);
    const rawTitle = $('title').first().text().trim();
    return {
      path: p.path,
      filePath,
      label: deriveNavLabel(p.path, rawTitle),
    };
  });

  emit('design', 12, 'Synthesizing brand-preserving responsive design system...', designPreset);
  const stylesheet = generateSiteStylesheet(brandProfile, designPreset);

  let builtCount = 0;
  emit('pages', 22, `Rebuilding ${orderedPages.length} page${orderedPages.length > 1 ? 's' : ''} with SEO, AEO & GEO upgrades...`);

  const blueprints = await runWithConcurrency(orderedPages, 3, async (page) => {
    const filePath = pathToOutputFilePath(page.path);
    const bp = await generatePageBlueprintWithAi({
      path: page.path,
      filePath,
      brand: brandProfile,
      rawHtml: page.html,
      navPages: navMeta.map((n) => ({ label: n.label, path: n.path })),
      geminiApiKey,
    });
    builtCount += 1;
    const pct = 22 + Math.round((builtCount / orderedPages.length) * 44);
    emit('pages', pct, `Upgraded ${builtCount}/${orderedPages.length} pages`, page.path);
    return bp;
  });

  // Sync nav labels from blueprints
  const finalNavPages = blueprints.map((bp) => ({
    label: bp.navLabel,
    path: bp.path,
    filePath: bp.filePath,
  }));

  emit('render', 70, 'Assembling semantic HTML5, JSON-LD graphs, robots.txt, sitemap.xml & llms.txt...');

  const htmlEntries = blueprints.map((bp) => {
    const html = renderUpgradedPageHtml({
      origin,
      domain,
      brand: brandProfile,
      blueprint: bp,
      navPages: finalNavPages,
      heroAssetLocalPath,
      logoAssetLocalPath,
      updatedDateIso,
    });
    return {
      bp,
      url: canonicalUrlForPath(origin, bp.path),
      html,
    };
  });

  const robotsTxt = generateRobotsTxt(origin, domain, allowTrainingBots);
  const sitemapXml = generateSitemapXml(origin, blueprints, updatedDateIso);
  const llmsTxt = generateLlmsTxt({ origin, brand: brandProfile, blueprints, updatedDateIso });
  const llmsFullTxt = generateLlmsFullTxt({ origin, brand: brandProfile, blueprints, updatedDateIso });

  emit('verify', 80, 'Running Citable deterministic auditor on generated website...');

  let auditResult = await auditInMemoryStaticSite({
    origin,
    domain,
    htmlPages: htmlEntries.map((e) => ({ url: e.url, html: e.html })),
    robotsTxt,
    sitemapXml,
    llmsTxt,
    llmsFullTxt,
    runAiRubric: false,
  });

  let autoRepairApplied = false;
  const autoRepairNotes: string[] = [];

  const nonPassingChecks = auditResult.checks.filter((c) => c.status !== 'pass' && c.id !== 'geo-citation-density');
  if (nonPassingChecks.length > 0) {
    emit('repair', 86, `Running automatic repair pass on ${nonPassingChecks.length} check(s)...`);
    for (const entry of htmlEntries) {
      const repaired = repairHtmlDeterministically({
        html: entry.html,
        url: entry.url,
        brand: brandProfile,
      });
      if (repaired.notes.length > 0) {
        entry.html = repaired.html;
        autoRepairApplied = true;
        autoRepairNotes.push(...repaired.notes.map((n) => `${entry.bp.path}: ${n}`));
      }
    }
  }

  emit('final_audit', 92, 'Running final verified SEO, AEO, GEO & AI Rubric scorecard...');

  auditResult = await auditInMemoryStaticSite({
    origin,
    domain,
    htmlPages: htmlEntries.map((e) => ({ url: e.url, html: e.html })),
    robotsTxt,
    sitemapXml,
    llmsTxt,
    llmsFullTxt,
    runAiRubric: true,
    geminiApiKey,
  });

  const deployReadme = generateDeployReadme({
    brandName: brandProfile.brandName,
    domain,
    origin,
    platform: detectedPlatform,
    pagePaths: htmlEntries.map((e) => e.bp.filePath),
    beforeOverall: beforeAudit?.scores.overall ?? 0,
    afterOverall: auditResult.scores.overall,
  });

  const files: GeneratedBundleFile[] = [
    ...htmlEntries.map((e) => ({
      filePath: e.bp.filePath,
      kind: 'html' as const,
      pageUrl: e.url,
      pageTitle: e.bp.navLabel,
      content: e.html,
    })),
    {
      filePath: 'assets/styles.css',
      kind: 'css',
      pageUrl: `${origin.replace(/\/$/, '')}/assets/styles.css`,
      pageTitle: 'Site Stylesheet',
      content: stylesheet,
    },
    {
      filePath: 'robots.txt',
      kind: 'root',
      pageUrl: `${origin.replace(/\/$/, '')}/robots.txt`,
      pageTitle: 'robots.txt',
      content: robotsTxt,
    },
    {
      filePath: 'sitemap.xml',
      kind: 'root',
      pageUrl: `${origin.replace(/\/$/, '')}/sitemap.xml`,
      pageTitle: 'sitemap.xml',
      content: sitemapXml,
    },
    {
      filePath: 'llms.txt',
      kind: 'root',
      pageUrl: `${origin.replace(/\/$/, '')}/llms.txt`,
      pageTitle: 'llms.txt',
      content: llmsTxt,
    },
    {
      filePath: 'llms-full.txt',
      kind: 'root',
      pageUrl: `${origin.replace(/\/$/, '')}/llms-full.txt`,
      pageTitle: 'llms-full.txt',
      content: llmsFullTxt,
    },
    {
      filePath: 'README-DEPLOY.md',
      kind: 'doc',
      pageUrl: '',
      pageTitle: 'Deployment Guide',
      content: deployReadme,
    },
  ];

  const changelog = buildChangelog(beforeAudit, auditResult);
  const placeholderCount = countPlaceholders(files);

  return {
    files,
    afterAudit: auditResult,
    changelog,
    autoRepairApplied,
    autoRepairNotes,
    placeholderCount,
  };
}
