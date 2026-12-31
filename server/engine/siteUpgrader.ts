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
import { cleanTextWithSpaces, formatPhoneDisplay, trimToCompleteSentence } from './brandExtractor.js';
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

interface ExtractedSection {
  heading: string;
  paragraphs: string[];
  bullets: string[];
}

interface ExtractedFaq {
  question: string;
  answer: string;
}

function stripLeadingStepNumber(text: string): string {
  return text.replace(/^\s*0?\d+[.):\-\s]+\s*/, '').trim();
}

function extractReadablePageContext(html: string): {
  title: string;
  metaDescription: string;
  h1: string;
  headings: string[];
  paragraphs: string[];
  lists: string[];
  sections: ExtractedSection[];
  faqs: ExtractedFaq[];
  plainExcerpt: string;
} {
  const $ = cheerio.load(html);
  const title = cleanTextWithSpaces($('title').first().html() || $('title').first().text());
  const metaDescription = ($('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();
  const h1 = cleanTextWithSpaces($('h1').first().html() || $('h1').first().text());

  // Extract existing FAQs from <details> before stripping chrome
  const faqs: ExtractedFaq[] = [];
  $('details').each((_, el) => {
    if (faqs.length >= 6) return;
    const rawQ = cleanTextWithSpaces($(el).find('summary').first().html() || '');
    const q = stripLeadingStepNumber(rawQ);
    const clone = $(el).clone();
    clone.find('summary').remove();
    const a = cleanTextWithSpaces(clone.html() || '');
    if (q.length >= 10 && a.length >= 20) {
      faqs.push({ question: q, answer: trimToCompleteSentence(a, 340) });
    }
  });

  // Remove site chrome INCLUDING <header> so subpages never inherit the site header tagline as hero subtitle!
  $('script, style, noscript, svg, iframe, header, nav, footer').remove();

  const $root = $('main').first().length ? $('main').first() : $('body');

  const headings: string[] = [];
  $root.find('h1, h2, h3').each((_, el) => {
    const t = stripLeadingStepNumber(cleanTextWithSpaces($(el).html() || $(el).text()));
    if (t && headings.length < 20) headings.push(t.slice(0, 140));
  });

  // Deep section extractor: walks <section> containers to capture H2 + intro + nested H3 card grids + lists + FAQs
  const sections: ExtractedSection[] = [];
  const seenSectionHeadings = new Set<string>();

  $root.find('section').each((_, secEl) => {
    if (sections.length >= 5) return;
    const $sec = $(secEl);
    const h2Text = stripLeadingStepNumber(cleanTextWithSpaces($sec.find('h2').first().html() || ''));
    if (!h2Text || h2Text.length < 6 || h2Text.length > 110) return;
    if (/^(services|other ways|one call gets|contact)$/i.test(h2Text.replace(/\.$/, ''))) return;
    if (seenSectionHeadings.has(h2Text.toLowerCase())) return;

    // Detect FAQ section with H3/dt question blocks
    if (/faq|frequently asked/i.test(h2Text)) {
      $sec.find('h3, dt').each((__, qEl) => {
        if (faqs.length >= 6) return;
        const q = stripLeadingStepNumber(cleanTextWithSpaces($(qEl).html() || ''));
        const ans = cleanTextWithSpaces($(qEl).next('p, dd, div').html() || '');
        if (q.length >= 10 && ans.length >= 20 && !faqs.some((f) => f.question.toLowerCase() === q.toLowerCase())) {
          faqs.push({ question: q.endsWith('?') ? q : `${q}?`, answer: trimToCompleteSentence(ans, 340) });
        }
      });
      return;
    }

    const secParagraphs: string[] = [];
    const secBullets: string[] = [];

    // Direct or introductory paragraphs inside the section (exclude paragraphs inside H3 cards)
    $sec.find('p').each((__, pEl) => {
      if (secParagraphs.length >= 2) return;
      if ($(pEl).closest('li').find('h3').length > 0) return;
      if ($(pEl).siblings('h3').length > 0 || $(pEl).parent().find('h3').length > 0) return;
      const t = cleanTextWithSpaces($(pEl).html() || '');
      if (t.length >= 30 && t.length <= 340 && !secParagraphs.includes(t)) {
        secParagraphs.push(t);
      }
    });

    // Capture nested H3 cards (e.g. "All keys lost: No spare at home? ...") as structured section bullets
    $sec.find('h3').each((__, h3El) => {
      if (secBullets.length >= 4) return;
      const cardTitle = stripLeadingStepNumber(cleanTextWithSpaces($(h3El).html() || ''));
      const cardDesc = cleanTextWithSpaces($(h3El).next('p').html() || $(h3El).parent().find('p').first().html() || '');
      if (cardTitle && cardDesc && cardDesc !== cardTitle) {
        const line = trimToCompleteSentence(`${cardTitle}: ${cardDesc}`, 240);
        if (!secBullets.some((b) => b.toLowerCase() === line.toLowerCase())) {
          secBullets.push(line);
        }
      } else if (cardTitle && cardTitle.length >= 5) {
        if (!secBullets.some((b) => b.toLowerCase() === cardTitle.toLowerCase())) {
          secBullets.push(cardTitle);
        }
      }
    });

    // Only capture explicit <li> items that don't wrap H3 cards we already extracted
    if (secBullets.length < 3) {
      $sec.find('li').each((__, liEl) => {
        if (secBullets.length >= 5) return;
        if ($(liEl).find('h3, h4').length > 0) return;
        const t = stripLeadingStepNumber(cleanTextWithSpaces($(liEl).html() || ''));
        const norm = t.toLowerCase();
        if (
          t.length >= 12 &&
          t.length <= 200 &&
          !secBullets.some((b) => b.toLowerCase().includes(norm.slice(0, 28)) || norm.includes(b.toLowerCase().slice(0, 28)))
        ) {
          secBullets.push(trimToCompleteSentence(t, 200));
        }
      });
    }

    if (secParagraphs.length > 0 || secBullets.length >= 2) {
      seenSectionHeadings.add(h2Text.toLowerCase());
      sections.push({
        heading: h2Text.replace(/\.$/, ''),
        paragraphs: secParagraphs,
        bullets: secBullets,
      });
    }
  });

  // Fallback flat H2/H3 scan for pages without <section> wrappers
  if (sections.length < 2) {
    $root.find('h2, h3').each((_, el) => {
      if (sections.length >= 4) return;
      const heading = stripLeadingStepNumber(cleanTextWithSpaces($(el).html() || $(el).text()));
      if (!heading || heading.length < 6 || heading.length > 110) return;
      if (seenSectionHeadings.has(heading.toLowerCase())) return;

      const sectionParagraphs: string[] = [];
      const sectionBullets: string[] = [];
      let sibling = $(el).next();
      let steps = 0;
      while (sibling.length && steps < 8) {
        const tag = sibling.prop('tagName')?.toLowerCase() || '';
        if (tag === 'h1' || tag === 'h2') break;
        if (tag === 'p') {
          const t = cleanTextWithSpaces(sibling.html() || '');
          if (t.length >= 25) sectionParagraphs.push(trimToCompleteSentence(t, 320));
        } else if (tag === 'ul' || tag === 'ol') {
          sibling.find('li').each((__, li) => {
            const t = stripLeadingStepNumber(cleanTextWithSpaces($(li).html() || ''));
            if (t.length >= 8 && t.length <= 180 && sectionBullets.length < 5) {
              sectionBullets.push(trimToCompleteSentence(t, 180));
            }
          });
        }
        sibling = sibling.next();
        steps += 1;
      }

      if (heading.endsWith('?') && sectionParagraphs[0] && faqs.length < 6) {
        faqs.push({ question: heading, answer: sectionParagraphs[0] });
      } else if (sectionParagraphs.length > 0 || sectionBullets.length > 0) {
        seenSectionHeadings.add(heading.toLowerCase());
        sections.push({ heading: heading.replace(/\.$/, ''), paragraphs: sectionParagraphs, bullets: sectionBullets });
      }
    });
  }

  const paragraphs: string[] = [];
  $root.find('p').each((_, el) => {
    const t = cleanTextWithSpaces($(el).html() || '');
    if (t.length >= 32 && !paragraphs.includes(t) && paragraphs.length < 16) {
      paragraphs.push(trimToCompleteSentence(t, 420));
    }
  });

  const lists: string[] = [];
  $root.find('li').each((_, el) => {
    if ($(el).find('h3, h4').length > 0) return;
    const t = stripLeadingStepNumber(cleanTextWithSpaces($(el).html() || ''));
    if (t.length >= 8 && t.length <= 160 && !lists.includes(t) && lists.length < 18) {
      lists.push(t);
    }
  });

  const plainExcerpt = cleanTextWithSpaces($root.html() || '').slice(0, 4500);
  return { title, metaDescription, h1, headings, paragraphs, lists, sections, faqs, plainExcerpt };
}

const TRAILING_STOP_WORDS = new Set(['of', 'the', 'a', 'an', 'to', 'for', 'in', 'on', 'at', 'with', 'your', 'our', 'my', 'and', 'or']);

/** Build crisp, word-boundary-safe navigation labels — never chopping mid-word or ending on a preposition */
export function deriveCleanNavLabel(path: string, title: string, brandName = ''): string {
  if (path === '/') return 'Home';

  const rawSeg = path.split('/').filter(Boolean).pop() || '';
  if (/locked[-_ ]?out/i.test(rawSeg)) return 'Car Lockout';
  if (/broken.*key.*extract/i.test(rawSeg)) return 'Broken Keys';
  if (/lost.*car.*key/i.test(rawSeg)) return 'Lost Car Keys';
  if (/key.*program/i.test(rawSeg)) return 'Key Programming';
  if (/key.*replace/i.test(rawSeg)) return 'Key Replacement';

  const cleanedFromSlug = rawSeg
    .replace(/\.html?$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(london|uk|near me|service|services|page|guide|your)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let candidate = cleanedFromSlug
    ? cleanedFromSlug.replace(/\b\w/g, (c) => c.toUpperCase())
    : title.split(/[|\-–—:]/)[0]?.trim() || 'Services';

  if (brandName) {
    const brandEsc = brandName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    candidate = candidate.replace(new RegExp(`^${brandEsc}\\s*[-:|]?\\s*`, 'i'), '').trim() || candidate;
  }

  const words = candidate.split(/\s+/).filter(Boolean);
  const picked: string[] = [];
  for (const w of words.slice(0, 3)) {
    const next = [...picked, w].join(' ');
    if (next.length > 22 && picked.length > 0) break;
    picked.push(w);
  }
  while (picked.length > 1 && TRAILING_STOP_WORDS.has(picked[picked.length - 1].toLowerCase())) {
    picked.pop();
  }
  return picked.join(' ') || words[0]?.slice(0, 20) || 'Services';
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

/** Preserve natural human section headings without wrapping sentences in awkward "How does ... work?" */
function cleanSectionHeading(raw: string, fallback: string): string {
  const clean = stripLeadingStepNumber(raw).replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  if (!clean) return fallback;
  if (/^(what|why|how|who|when|which|can|does|do|is|are|should|where)\b/i.test(clean) && !clean.endsWith('?')) {
    return `${clean}?`;
  }
  return clean;
}

function parseRealMetricCard(proofText: string): { value: string; label: string; context: string } | null {
  const match = proofText.match(/\b(24\/7|\d+(?:\.\d+)?%|[£$€]\d[\d,.]*|\d{1,3}(?:,\d{3})+\+?|\d+\+?\s*(?:mins?|minutes?|hours?|years?|stars?))\b/i);
  if (!match) return null;
  const val = match[1].trim();
  const rest = proofText.replace(match[0], '').replace(/^[\s\-:–—]+|[\s\-:–—]+$/g, '').trim();
  return {
    value: val,
    label: rest.split(/[.!?]/)[0]?.slice(0, 38) || 'Verified Standard',
    context: trimToCompleteSentence(proofText, 110),
  };
}

function buildRichStructuredBlueprint(params: {
  path: string;
  filePath: string;
  brand: BrandProfile;
  rawHtml: string;
  navPages: { label: string; path: string; summary?: string }[];
}): UpgradedPageBlueprint {
  const { path, filePath, brand, rawHtml, navPages } = params;
  const ctx = extractReadablePageContext(rawHtml);
  const navLabel = deriveCleanNavLabel(path, ctx.title, brand.brandName);
  const topicLabel = path === '/' ? brand.brandName : navLabel;

  const isLocal = brand.businessType === 'local_service';
  const formattedPhone = brand.contactPhone ? formatPhoneDisplay(brand.contactPhone) : '';
  const phoneHref = brand.contactPhone ? `tel:${brand.contactPhone.replace(/[^+\d]/g, '')}` : '';

  const primaryCtaLabel = formattedPhone
    ? `Call ${formattedPhone}`
    : brand.contactEmail
      ? 'Request a Free Quote'
      : isLocal
        ? 'Get Fast Help Now'
        : `Explore ${topicLabel}`;
  const primaryCtaHref = phoneHref || (brand.contactEmail ? `mailto:${brand.contactEmail}` : '#overview');

  // Homepage secondary CTA points cleanly to #services; subpages point to #overview (never random alphabetical page or "View Home")
  const secondaryCtaLabel = path === '/' ? 'Explore Services' : 'See How It Works';
  const secondaryCtaHref = path === '/' ? '#services' : '#overview';

  // Build real content-grounded sections from the actual scraped site!
  const realSections: UpgradedPageBlueprint['sections'] = [];
  for (const s of ctx.sections.slice(0, 3)) {
    const cleanHead = cleanSectionHeading(s.heading, `How ${brand.brandName} handles ${topicLabel.toLowerCase()}`);
    const bullets =
      s.bullets.length >= 2
        ? s.bullets.slice(0, 4)
        : ctx.lists.filter((l) => l.length >= 22).slice(realSections.length * 3, realSections.length * 3 + 3);
    const intro = s.paragraphs[0] || (bullets.length >= 2 ? '' : brand.summary);
    const fallbackSubject = path === '/' ? brand.industry.toLowerCase() : `${topicLabel.toLowerCase()} service`;

    realSections.push({
      questionHeading: cleanHead,
      introParagraph: intro,
      bullets:
        bullets.length >= 2
          ? bullets
          : [
              `Dedicated ${fallbackSubject} tailored to your situation.`,
              'Clear upfront communication before any work begins.',
              formattedPhone
                ? `Direct phone support from ${brand.brandName} on ${formattedPhone}.`
                : `Direct support from the ${brand.brandName} team.`,
            ],
      calloutStat: brand.proofPoints[realSections.length] || undefined,
    });
  }

  while (realSections.length < 2) {
    const idx = realSections.length;
    realSections.push(
      idx === 0
        ? {
            questionHeading: `How does ${brand.brandName} handle ${topicLabel.toLowerCase()}?`,
            introParagraph:
              ctx.paragraphs[1] ||
              `${brand.brandName} delivers reliable ${brand.industry.toLowerCase()} with clear pricing, experienced specialists, and fast turnaround.`,
            bullets:
              ctx.lists.filter((l) => l.length >= 22).slice(0, 3).length >= 2
                ? ctx.lists.filter((l) => l.length >= 22).slice(0, 3)
                : [
                    'Fast initial assessment with clear next steps.',
                    'Transparent pricing with no unexpected add-ons.',
                    'Direct communication from start to completion.',
                  ],
            calloutStat: brand.proofPoints[0] || undefined,
          }
        : {
            questionHeading: `Why do customers trust ${brand.brandName}?`,
            introParagraph:
              ctx.paragraphs[2] ||
              `Choosing an experienced specialist saves time, avoids costly mistakes, and gives you peace of mind.`,
            bullets:
              ctx.lists.filter((l) => l.length >= 22).slice(3, 6).length >= 2
                ? ctx.lists.filter((l) => l.length >= 22).slice(3, 6)
                : [
                    `Experienced ${brand.industry.toLowerCase()} specialists focused on reliable outcomes.`,
                    'Prompt response times and respectful customer care.',
                    formattedPhone
                      ? `Speak directly with our team on ${formattedPhone}.`
                      : `Clear answers to every question before you commit.`,
                  ],
            calloutStat: brand.proofPoints[1] || undefined,
          }
    );
  }

  // Extract real metrics if present on the site — never render ugly [Insert metric] billboards!
  const realMetrics = brand.proofPoints
    .map(parseRealMetricCard)
    .filter((m): m is { value: string; label: string; context: string } => Boolean(m))
    .slice(0, 3);

  const proofMetrics =
    realMetrics.length >= 2
      ? realMetrics
      : [
          ...(realMetrics[0] ? [realMetrics[0]] : []),
          {
            value: isLocal ? 'Mobile Service' : 'Clear Scope',
            label: isLocal ? 'Direct to Your Location' : 'Transparent Process',
            context: trimToCompleteSentence(brand.summary, 155),
          },
          {
            value: formattedPhone ? 'Direct Line' : 'Upfront Info',
            label: formattedPhone ? `Call ${formattedPhone}` : 'No Guesswork',
            context: `Speak directly with ${brand.brandName} for honest assessment and availability.`,
          },
          {
            value: 'Clear Pricing',
            label: 'Customer-First Approach',
            context: 'Straightforward options confirmed clearly before any work starts.',
          },
        ].slice(0, 3);

  const realQuote = brand.testimonials[0];

  const subNavPages = navPages.filter((n) => n.path !== '/' && !/privacy|terms|cookie/i.test(n.path));
  const serviceRows: string[][] =
    subNavPages.length >= 2
      ? subNavPages.slice(0, 5).map((n) => [
          n.label,
          n.summary && n.summary.length >= 24
            ? trimToCompleteSentence(n.summary, 155)
            : `Dedicated ${n.label.toLowerCase()} support from ${brand.brandName}.`,
          formattedPhone ? `Call ${formattedPhone}` : 'Request quote',
        ])
      : [
          ['Response & Scheduling', `Prompt direct help from ${brand.brandName}.`, 'Confirm availability upfront'],
          ['Pricing Clarity', 'Clear upfront quote before starting any work.', 'Avoid hidden callout charges'],
          ['Specialist Expertise', `Focused on ${brand.industry}.`, 'Experienced hands-on team'],
          ['Customer Support', formattedPhone || brand.contactEmail || 'Direct team contact', 'Speak to a real specialist'],
        ];

  const mergedFaqs: ExtractedFaq[] = [
    ...ctx.faqs.slice(0, 4),
    ...(ctx.faqs.length < 3
      ? [
          {
            question: `What services does ${brand.brandName} provide?`,
            answer: `${brand.brandName} provides ${brand.summary}`,
          },
          {
            question:
              path === '/'
                ? `How quickly can ${brand.brandName} respond?`
                : `How quickly can I get help with ${navLabel.toLowerCase()}?`,
            answer: formattedPhone
              ? `Call us directly on ${formattedPhone} for immediate availability and a clear upfront quote.`
              : `Contact ${brand.brandName} directly to confirm availability and receive a clear timeline for your request.`,
          },
          {
            question: `How do I request a quote from ${brand.brandName}?`,
            answer: formattedPhone
              ? `Call ${formattedPhone}${brand.contactEmail ? ` or email ${brand.contactEmail}` : ''} with your details for an upfront estimate.`
              : brand.contactEmail
                ? `Email ${brand.contactEmail} with your requirements and we will reply promptly.`
                : `Reach out through our contact options with your details for a clear, no-obligation quote.`,
          },
        ]
      : []),
  ].slice(0, 5);

  const takeaways =
    ctx.lists.slice(0, 3).length >= 2
      ? ctx.lists.slice(0, 3)
      : [
          trimToCompleteSentence(ctx.paragraphs[0] || brand.summary, 105),
          formattedPhone
            ? `Direct phone assistance on ${formattedPhone}`
            : `Dedicated ${brand.industry.toLowerCase()} expertise`,
          'Clear upfront communication with zero surprise fees',
        ];

  const answerFirstSource =
    ctx.paragraphs[0] && ctx.paragraphs[0].length >= 60
      ? `${ctx.paragraphs[0]} ${ctx.paragraphs[1] || ''}`
      : `${brand.brandName} provides dependable ${brand.industry.toLowerCase()} tailored to your needs. ${brand.summary}`;

  const cleanIndustry =
    !/^(service business|digital business|local specialist services)$/i.test(brand.industry.trim()) &&
    brand.industry.length <= 42
      ? brand.industry
      : 'Mobile Specialist Service';
  const heroEyebrow = path === '/' ? cleanIndustry : `${navLabel} · ${brand.brandName}`;

  const rawHeroSub = ctx.paragraphs[0] || ctx.metaDescription || brand.summary;
  const heroSubtitle = trimToCompleteSentence(rawHeroSub, 195);

  return {
    path,
    filePath,
    navLabel,
    title: clampSeoTitle(ctx.title || `${topicLabel} — ${brand.brandName}`, brand.brandName),
    metaDescription: clampMetaDescription(ctx.metaDescription || brand.summary, brand.brandName, brand.summary),
    h1: ctx.h1 || `${topicLabel} by ${brand.brandName}`,
    heroEyebrow,
    heroSubtitle,
    primaryCtaLabel,
    primaryCtaHref,
    secondaryCtaLabel,
    secondaryCtaHref,
    answerFirstHeading:
      path === '/'
        ? `How does ${brand.brandName} help you?`
        : `What is included in ${navLabel}?`,
    answerFirstParagraph: clampAnswerFirstParagraph(answerFirstSource, brand.brandName, brand.summary),
    keyTakeaways: takeaways,
    sections: realSections,
    comparisonTable: {
      heading:
        subNavPages.length >= 2
          ? 'Which service fits your situation?'
          : `What can you expect from ${brand.brandName}?`,
      caption: `Overview of core services and direct support options from ${brand.brandName}.`,
      columns: subNavPages.length >= 2 ? ['Service', 'How We Help', 'Next Step'] : ['Area', brand.brandName, 'What to Check'],
      rows: serviceRows,
    },
    proofMetrics,
    quote: realQuote
      ? {
          text: realQuote.quote,
          author: realQuote.author,
          role: realQuote.role,
        }
      : { text: '', author: '', role: '' },
    citations: [],
    faqs: mergedFaqs,
    schemaPrimaryType: pickPrimarySchemaType(brand, path),
    heroImageAlt: `${brand.brandName} — ${cleanIndustry} coverage overview`,
  };
}

async function generatePageBlueprintWithAi(params: {
  path: string;
  filePath: string;
  brand: BrandProfile;
  rawHtml: string;
  navPages: { label: string; path: string; summary?: string }[];
  geminiApiKey?: string;
}): Promise<UpgradedPageBlueprint> {
  const fallback = buildRichStructuredBlueprint(params);
  const client = getGeminiClient(params.geminiApiKey);
  if (!client) return fallback;

  const ctx = extractReadablePageContext(params.rawHtml);

  const prompt = `You are a world-class web designer, conversion copywriter, and SEO + AEO + GEO architect rebuilding a customer-facing website page.
CRITICAL QUALITY & TRUTHFULNESS RULES:
- Write 100% natural, persuasive, customer-facing website copy for REAL buyers — NEVER include SEO/meta jargon like "See Direct Summary", "Explore More Pages", "Mobile & AI-Search Ready", or "Clean semantic HTML".
- Base EVERY service, claim, location, and feature strictly on the Original Page Content and Brand Facts below.
- NEVER invent fake customer counts, fake awards, fake testimonials, or fake prices.
- NEVER put raw bracket placeholders like "[Insert metric]" in headline proof cards or customer quotes — if real testimonials aren't provided, return empty strings for quote fields; for proofMetrics, highlight genuine numbers from the source OR real qualitative service strengths (e.g. "24/7" / "Fast Mobile" / "Upfront Quote").
- Write at a crisp Grade 7-10 reading level with short, clear sentences.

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
- Structured Sections: ${JSON.stringify(ctx.sections.slice(0, 4))}
- Existing FAQs: ${JSON.stringify(ctx.faqs.slice(0, 4))}
- Key Paragraphs: ${JSON.stringify(ctx.paragraphs.slice(0, 8))}
- Bullet Items: ${JSON.stringify(ctx.lists.slice(0, 12))}
- Text Excerpt: ${ctx.plainExcerpt.slice(0, 2600)}

Return ONLY valid JSON matching this exact schema:
{
  "navLabel": string (clean 1-3 word nav label, max 22 chars, never cut mid-word),
  "title": string (STRICTLY 45-60 characters, compelling SEO title),
  "metaDescription": string (STRICTLY 130-155 characters, crisp meta description),
  "h1": string (single clear H1 headline, 5-11 words, clean spacing),
  "heroEyebrow": string (2-4 word authentic industry/location badge),
  "heroSubtitle": string (1-2 clear customer-focused sentences),
  "primaryCtaLabel": string (actionable buyer CTA like "Call 07..." or "Get a Free Quote"),
  "primaryCtaHref": string (tel:/mailto: or one of the Site Navigation Pages paths or "#overview"),
  "secondaryCtaLabel": string (helpful secondary buyer CTA),
  "secondaryCtaHref": string (one of the Site Navigation Pages paths or "#comparison" or "#faq"),
  "answerFirstHeading": string (natural buyer question starting with What/How/Why),
  "answerFirstParagraph": string (STRICTLY 42-60 words direct, plain-English answer — NEVER start with "Welcome to"),
  "keyTakeaways": [string, string, string] (3 crisp, specific customer benefits),
  "sections": [
    {
      "questionHeading": string (MUST be phrased as a real buyer question ending in ?),
      "introParagraph": string (2-3 clear plain-English sentences grounded in the original page),
      "bullets": [string, string, string] (3 concrete customer-facing details),
      "calloutStat": string (optional real fact/number from source, or empty string "")
    },
    {
      "questionHeading": string (MUST be phrased as a real buyer question ending in ?),
      "introParagraph": string,
      "bullets": [string, string, string],
      "calloutStat": string
    }
  ],
  "comparisonTable": {
    "heading": string (natural question heading),
    "caption": string (1 short sentence describing the table),
    "columns": [string, string, string] (3 column headers),
    "rows": [[string, string, string], [string, string, string], [string, string, string], [string, string, string]] (4 concise rows grounded in source)
  },
  "proofMetrics": [
    { "value": string (real number from source OR crisp 1-2 word highlight — NEVER "[Insert metric]"), "label": string, "context": string },
    { "value": string, "label": string, "context": string },
    { "value": string, "label": string, "context": string }
  ],
  "quote": {
    "text": string (real testimonial from source/Brand Facts, OR empty string "" if none exists),
    "author": string,
    "role": string
  },
  "citations": [
    { "label": string, "url": string (real authoritative https URL relevant to the industry), "note": string },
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
            questionHeading: cleanSectionHeading(
              s?.questionHeading || '',
              fallback.sections[idx % fallback.sections.length].questionHeading
            ),
            introParagraph: s?.introParagraph || fallback.sections[idx % fallback.sections.length].introParagraph,
            bullets:
              Array.isArray(s?.bullets) && s.bullets.length >= 2
                ? s.bullets.slice(0, 5).map(String)
                : fallback.sections[idx % fallback.sections.length].bullets,
            calloutStat: s?.calloutStat || '',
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
      navLabel: deriveCleanNavLabel(params.path, parsed.navLabel || fallback.navLabel, params.brand.brandName),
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
              value: String(m?.value || ''),
              label: String(m?.label || 'Service Standard'),
              context: String(m?.context || ''),
            }))
          : fallback.proofMetrics,
      quote: parsed.quote?.text
        ? {
            text: String(parsed.quote.text),
            author: String(parsed.quote.author || 'Verified Customer'),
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

  if (!$('link[rel="canonical"]').length) {
    $('head').append(`<link rel="canonical" href="${url}" />`);
    notes.push('Added missing self-referencing canonical tag.');
  }

  const h1s = $('h1');
  if (h1s.length > 1) {
    h1s.slice(1).each((_, el) => {
      const inner = $(el).html() || '';
      $(el).replaceWith(`<h2>${inner}</h2>`);
    });
    notes.push('Demoted duplicate H1 tags to H2 for clean heading hierarchy.');
  }

  let altFixed = 0;
  $('img').each((idx, el) => {
    const alt = ($(el).attr('alt') || '').trim();
    if (!alt) {
      $(el).attr('alt', `${brand.brandName} photo ${idx + 1}`);
      altFixed += 1;
    }
  });
  if (altFixed > 0) {
    notes.push(`Added descriptive alt text to ${altFixed} image(s).`);
  }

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
  const orderedPages = [...selectedPages].sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)));

  const navMeta = orderedPages.map((p) => {
    const filePath = pathToOutputFilePath(p.path);
    const $ = cheerio.load(p.html);
    const rawTitle = cleanTextWithSpaces($('title').first().html() || $('title').first().text());
    const metaDesc = ($('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();
    const firstMainP = cleanTextWithSpaces($('main p').first().html() || '');
    return {
      path: p.path,
      filePath,
      label: deriveCleanNavLabel(p.path, rawTitle, brandProfile.brandName),
      summary: metaDesc || firstMainP || '',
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
      navPages: navMeta.map((n) => ({ label: n.label, path: n.path, summary: n.summary })),
      geminiApiKey,
    });
    builtCount += 1;
    const pct = 22 + Math.round((builtCount / orderedPages.length) * 44);
    emit('pages', pct, `Upgraded ${builtCount}/${orderedPages.length} pages`, page.path);
    return bp;
  });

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
      heroAssetLocalPath: bp.path === '/' ? heroAssetLocalPath : null,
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
