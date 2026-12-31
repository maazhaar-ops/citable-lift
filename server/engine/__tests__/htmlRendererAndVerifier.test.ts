import { describe, expect, it } from 'vitest';
import { auditInMemoryStaticSite } from '../auditScorer.js';
import { generateSiteStylesheet } from '../designSystem.js';
import {
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateRobotsTxt,
  generateSitemapXml,
  renderUpgradedPageHtml,
} from '../htmlRenderer.js';
import type { BrandProfile, UpgradedPageBlueprint } from '../../../shared/types.js';

const sampleBrand: BrandProfile = {
  brandName: 'BrightPath Plumbing',
  tagline: 'Fast, licensed plumbing service with transparent pricing',
  summary: 'BrightPath Plumbing provides same-day residential plumbing, water heater repair, and leak detection across Austin with upfront flat-rate pricing.',
  industry: 'Residential Plumbing Services',
  businessType: 'local_service',
  primaryColor: '#1e3a5f',
  accentColor: '#b45309',
  backgroundColor: '#faf8f5',
  textColor: '#1c1917',
  headingFont: 'Fraunces',
  bodyFont: 'Plus Jakarta Sans',
  logoAssetPath: 'assets/images/logo-1.svg',
  logoOriginalUrl: null,
  contactEmail: 'hello@brightpathplumbing.example',
  contactPhone: '+1 (512) 555-0148',
  location: 'Austin, TX',
  sameAsUrls: [
    'https://www.linkedin.com/company/brightpath-plumbing',
    'https://x.com/brightpathatx',
  ],
  proofPoints: [
    '4,800+ Austin homes served since 2018 with a 98.6% on-time arrival rate.',
    'Average emergency dispatch time of 45 minutes with $0 hidden trip fees.',
  ],
  testimonials: [
    {
      quote: 'BrightPath replaced our tankless water heater in 3 hours and charged the exact quote.',
      author: 'Elena Morales',
      role: 'Homeowner in South Austin',
    },
  ],
  navLinks: [],
};

const sampleBlueprints: UpgradedPageBlueprint[] = [
  {
    path: '/',
    filePath: 'index.html',
    navLabel: 'Home',
    title: 'BrightPath Plumbing — Same-Day Austin Plumbers',
    metaDescription:
      'Licensed Austin plumbers offering same-day leak detection, water heater repair, and transparent flat-rate pricing across 4,800+ local homes.',
    h1: 'Same-Day Austin Plumbing With Upfront Flat-Rate Pricing',
    heroEyebrow: 'Austin Residential Plumbing',
    heroSubtitle: 'Licensed technicians arrive in 45 minutes on average with zero surprise fees.',
    primaryCtaLabel: 'Read Direct Summary',
    primaryCtaHref: '#answer-summary',
    secondaryCtaLabel: 'View Services',
    secondaryCtaHref: '/services',
    answerFirstHeading: 'What does BrightPath Plumbing provide in Austin?',
    answerFirstParagraph:
      'BrightPath Plumbing is a licensed Austin residential plumbing company offering same-day leak detection, drain clearing, and tankless water heater repair. Every job begins with a written flat-rate quote, backed by a 98.6% on-time arrival rate across 4,800+ completed home service visits.',
    keyTakeaways: [
      '4,800+ Austin homes served with 98.6% on-time arrival.',
      'Written flat-rate pricing approved before work begins ($0 hidden trip fees).',
      '2-year workmanship guarantee on parts and labor.',
    ],
    sections: [
      {
        questionHeading: 'How fast can BrightPath Plumbing arrive for emergencies?',
        introParagraph:
          'Local dispatch trucks stay stocked with standard valves, pipes, and heater components so most repairs finish on the first visit.',
        bullets: [
          'Average 45-minute arrival window inside Austin city limits.',
          'Live SMS arrival tracking with technician photo and license number.',
          '92% of urgent leak and drain calls resolved in a single trip.',
        ],
        calloutStat: '98.6% on-time arrival across 4,800+ completed calls.',
      },
      {
        questionHeading: 'How does flat-rate plumbing pricing protect homeowners?',
        introParagraph:
          'Instead of open-ended hourly billing, you review an itemized quote before any wrench turns.',
        bullets: [
          'Zero overtime surcharges for evening or Saturday appointments.',
          'Clear repair vs. replacement cost comparison for aging heaters.',
          'Digital invoice with before/after inspection photos.',
        ],
        calloutStat: '$0 hidden trip fees and 2x longer warranty than local averages.',
      },
    ],
    comparisonTable: {
      heading: 'How does BrightPath compare to traditional hourly plumbers?',
      caption: 'Comparison of pricing clarity, response time, and warranty coverage.',
      columns: ['Criteria', 'BrightPath Plumbing', 'Traditional Hourly Plumber'],
      rows: [
        ['Pricing Model', 'Written flat-rate upfront ($0 trip fee)', 'Open hourly rate + trip fee'],
        ['Arrival Reliability', '98.6% on-time across 4,800+ visits', 'Wide 4-hour arrival window'],
        ['First-Visit Fix Rate', '92% resolved same day', 'Often requires parts return trip'],
        ['Warranty', '2-year written parts & labor', '30 to 90 days'],
      ],
    },
    proofMetrics: [
      { value: '4,800+', label: 'Homes Served', context: 'Completed Austin visits since 2018' },
      { value: '98.6%', label: 'On-Time Arrival', context: 'Tracked via dispatch logs' },
      { value: '92%', label: 'First-Visit Resolution', context: 'Fully stocked service vans' },
    ],
    quote: {
      text: 'BrightPath replaced our tankless water heater in 3 hours and charged the exact quote.',
      author: 'Elena Morales',
      role: 'Homeowner in South Austin',
    },
    citations: [
      {
        label: 'Texas State Board of Plumbing Examiners',
        url: 'https://tsbpe.texas.gov/',
        note: 'Official state licensing verification registry.',
      },
      {
        label: 'EPA WaterSense Home Efficiency Standards',
        url: 'https://www.epa.gov/watersense',
        note: 'Federal water-saving fixture benchmarks.',
      },
    ],
    faqs: [
      {
        question: 'Do you charge a trip fee to inspect a leak?',
        answer: 'No. We waive the trip fee when you approve the written flat-rate quote.',
      },
      {
        question: 'Are your plumbers licensed and insured in Texas?',
        answer: 'Yes. Every technician holds an active TSBPE license and full liability insurance.',
      },
      {
        question: 'Can you repair tankless water heaters the same day?',
        answer: 'Yes. Our vans carry ignition, valve, and descaling kits for 92% first-visit fixes.',
      },
    ],
    schemaPrimaryType: 'LocalBusiness',
    heroImageAlt: 'Licensed BrightPath Plumbing technician inspecting a residential water heater',
  },
  {
    path: '/services',
    filePath: 'services/index.html',
    navLabel: 'Services',
    title: 'Plumbing Services & Pricing — BrightPath Plumbing',
    metaDescription:
      'Compare BrightPath Plumbing services in Austin: leak detection, water heaters, and drain clearing with upfront flat-rate pricing and 2-year warranty.',
    h1: 'Residential Plumbing Services With Clear Upfront Rates',
    heroEyebrow: 'Services & Transparent Pricing',
    heroSubtitle: 'Compare every core service, average completion time, and warranty coverage.',
    primaryCtaLabel: 'Compare Services',
    primaryCtaHref: '#comparison',
    secondaryCtaLabel: 'Back to Home',
    secondaryCtaHref: '/',
    answerFirstHeading: 'What plumbing services does BrightPath cover?',
    answerFirstParagraph:
      'BrightPath Plumbing handles leak detection, hydro-jet drain clearing, tank and tankless water heater installation, and whole-home repiping for Austin homeowners. Over 4,800+ jobs have been completed with a 98.6% on-time arrival rate and 2-year parts and labor coverage.',
    keyTakeaways: [
      'Same-day water heater diagnostics and replacement.',
      'Non-invasive acoustic slab leak detection with 95% pinpoint accuracy.',
      'Camera-inspected drain clearing with written maintenance guidance.',
    ],
    sections: [
      {
        questionHeading: 'How does non-invasive slab leak detection work?',
        introParagraph:
          'Acoustic and thermal sensors locate under-slab pipe leaks without breaking floors unnecessarily.',
        bullets: [
          'Pinpoints active hot or cold line leaks with 95% accuracy.',
          'Provides clear repair options including spot fix or reroute.',
          'Saves an average of $1,200 in avoidable concrete demolition.',
        ],
        calloutStat: '95% pinpoint accuracy saving $1,200 on average.',
      },
      {
        questionHeading: 'When should you repair vs. replace a water heater?',
        introParagraph:
          'Units under 8 years old with valve or igniter faults are typically worth repairing, while corroded tanks should be replaced.',
        bullets: [
          'Full tank inspection and sediment flush completed in 60 minutes.',
          'Tankless upgrades reduce hot-water energy use by up to 24%.',
          'Includes haul-away of old unit and code-compliant expansion tank.',
        ],
        calloutStat: 'Up to 24% water-heating energy reduction with EPA-rated units.',
      },
    ],
    comparisonTable: {
      heading: 'Which plumbing service fits your issue?',
      caption: 'Typical completion windows and warranty terms by service category.',
      columns: ['Service', 'Typical Duration', 'Warranty'],
      rows: [
        ['Drain Clearing', '45–90 minutes', '1-year clear-flow guarantee'],
        ['Leak Detection & Repair', '1–3 hours', '2-year parts & labor'],
        ['Water Heater Replacement', '2–4 hours', '2-year labor + manufacturer warranty'],
        ['Fixture Upgrade', '60 minutes', '2-year workmanship'],
      ],
    },
    proofMetrics: [
      { value: '$1,200', label: 'Avg Demolition Saved', context: 'With acoustic leak pinpointing' },
      { value: '24%', label: 'Energy Reduction', context: 'With high-efficiency tankless units' },
      { value: '95%', label: 'Detection Accuracy', context: 'Non-invasive acoustic testing' },
    ],
    quote: {
      text: 'They found our slab leak in twenty minutes without tearing up the kitchen tile.',
      author: 'Marcus Chen',
      role: 'Austin Homeowner',
    },
    citations: [
      {
        label: 'U.S. DOE Water Heating Efficiency Guide',
        url: 'https://www.energy.gov/energysaver/water-heating',
        note: 'Official guidance on tankless water heater efficiency.',
      },
      {
        label: 'EPA WaterSense Fixture Benchmarks',
        url: 'https://www.epa.gov/watersense',
        note: 'Certified low-flow plumbing standards.',
      },
    ],
    faqs: [
      {
        question: 'How long does a water heater replacement take?',
        answer: 'Most standard and tankless replacements take 2 to 4 hours including haul-away.',
      },
      {
        question: 'Do you inspect sewer lines with a camera?',
        answer: 'Yes. Every main-line drain clearing includes a fiber-optic video inspection.',
      },
      {
        question: 'Are permits pulled for water heater installs?',
        answer: 'Yes. We handle all City of Austin permit filings and code inspections.',
      },
    ],
    schemaPrimaryType: 'Service',
    heroImageAlt: 'BrightPath Plumbing service comparison and copper pipe installation',
  },
];

describe('Upgraded HTML Renderer & Citable Verifier Parity', () => {
  it('renders a multi-page upgraded website that passes all 14 deterministic Citable checks with >= 95 score', async () => {
    const origin = 'https://brightpathplumbing.example';
    const domain = 'brightpathplumbing.example';
    const updatedDateIso = '2026-12-31T10:00:00.000Z';
    const navPages = sampleBlueprints.map((bp) => ({
      label: bp.navLabel,
      path: bp.path,
      filePath: bp.filePath,
    }));

    const htmlPages = sampleBlueprints.map((bp) => ({
      url: bp.path === '/' ? `${origin}/` : `${origin}${bp.path}/`,
      html: renderUpgradedPageHtml({
        origin,
        domain,
        brand: sampleBrand,
        blueprint: bp,
        navPages,
        heroAssetLocalPath: 'assets/images/hero-1.svg',
        logoAssetLocalPath: 'assets/images/logo-1.svg',
        updatedDateIso,
      }),
    }));

    const robotsTxt = generateRobotsTxt(origin, domain, true);
    const sitemapXml = generateSitemapXml(origin, sampleBlueprints, updatedDateIso);
    const llmsTxt = generateLlmsTxt({ origin, brand: sampleBrand, blueprints: sampleBlueprints, updatedDateIso });
    const llmsFullTxt = generateLlmsFullTxt({ origin, brand: sampleBrand, blueprints: sampleBlueprints, updatedDateIso });
    const css = generateSiteStylesheet(sampleBrand, 'local_trust');

    expect(css).toContain('--brand-primary');
    expect(robotsTxt).toContain('OAI-SearchBot');
    expect(robotsTxt).toContain('PerplexityBot');
    expect(sitemapXml).toContain('<lastmod>2026-12-31</lastmod>');
    expect(llmsTxt).toContain('# BrightPath Plumbing');
    expect(llmsFullTxt).toContain('Complete Machine-Readable Site Digest');

    const audit = await auditInMemoryStaticSite({
      origin,
      domain,
      htmlPages,
      robotsTxt,
      sitemapXml,
      llmsTxt,
      llmsFullTxt,
      runAiRubric: false,
    });

    const failing = audit.checks.filter((c) => c.status !== 'pass');
    expect(failing).toEqual([]);
    expect(audit.scores.deterministicSeo).toBe(100);
    expect(audit.scores.deterministicAeo).toBe(100);
    expect(audit.scores.deterministicGeo).toBe(100);
    expect(audit.scores.overall).toBeGreaterThanOrEqual(95);
    expect(audit.pages[0].jsonLd.invalidCount).toBe(0);
    expect(audit.pages[0].jsonLd.types).toContain('FAQPage');
    expect(audit.pages[0].jsonLd.types).toContain('LocalBusiness');
    expect(audit.pages[0].jsonLd.types).toContain('BreadcrumbList');
    expect(audit.pages[0].answerFirstDetected).toBe(true);
  });
});
