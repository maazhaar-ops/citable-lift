export type Pillar = 'seo' | 'aeo' | 'geo';
export type CheckStatus = 'pass' | 'warn' | 'fail';
export type ImpactLevel = 'high' | 'medium' | 'low';
export type EffortLevel = '5m' | '30m' | 'deep';
export type DesignPreset = 'clean_editorial' | 'modern_saas' | 'local_trust' | 'bold_studio';
export type BusinessCategory = 'saas' | 'local_service' | 'ecommerce' | 'agency' | 'creator' | 'organization';

export type HostPlatform =
  | 'wordpress'
  | 'netlify'
  | 'vercel'
  | 'cloudflare'
  | 'wix'
  | 'squarespace'
  | 'shopify'
  | 'webflow'
  | 'framer'
  | 'godaddy'
  | 'github_pages'
  | 'custom'
  | 'unsure';

export interface SearchReadinessScores {
  overall: number;
  seo: number;
  aeo: number;
  geo: number;
  deterministicSeo: number;
  deterministicAeo: number;
  deterministicGeo: number;
  aiRubricScore: number | null;
}

export interface BotAccessRule {
  bot: string;
  owner: string;
  purpose: 'search' | 'training' | 'assistant';
  status: 'allowed' | 'blocked' | 'unspecified';
  ruleMatched: string;
}

export interface RootInfrastructureReport {
  robotsTxt: {
    found: boolean;
    status: number;
    rawPreview: string;
    sitemapsDeclared: string[];
    bots: BotAccessRule[];
    aiSearchBotsAllowedCount: number;
    aiSearchBotsTotal: number;
  };
  sitemapXml: {
    found: boolean;
    url: string;
    urlCount: number;
    hasLastmod: boolean;
    discoveredUrls: string[];
  };
  llmsTxt: {
    found: boolean;
    url: string;
    status: number;
    hasTitle: boolean;
    hasSummary: boolean;
    linkCount: number;
    rawPreview: string;
  };
  llmsFullTxt: {
    found: boolean;
    url: string;
  };
}

export interface HeadingNode {
  level: number;
  text: string;
}

export interface JsonLdSummary {
  types: string[];
  validCount: number;
  invalidCount: number;
  errors: string[];
  hasSameAs: boolean;
  hasAuthorOrOrg: boolean;
  hasDateModified: boolean;
  rawBlocks: string[];
}

export interface CrawledPageSummary {
  url: string;
  path: string;
  status: number;
  fetchMs: number;
  isHttps: boolean;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  canonical: string | null;
  canonicalMatchesSelf: boolean;
  robotsMeta: string;
  isIndexable: boolean;
  hasOgTags: boolean;
  hasTwitterCard: boolean;
  h1Count: number;
  h1Text: string;
  headings: HeadingNode[];
  headingHierarchyValid: boolean;
  wordCount: number;
  readingGrade: number;
  answerFirstDetected: boolean;
  openingSnippet: string;
  questionHeadingCount: number;
  listCount: number;
  tableCount: number;
  statCount: number;
  quoteCount: number;
  outboundCitationCount: number;
  internalLinkCount: number;
  imageCount: number;
  imagesWithAlt: number;
  hasMainOrArticleLandmark: boolean;
  hasFreshnessSignal: boolean;
  contentToHtmlRatio: number;
  jsonLd: JsonLdSummary;
  seoScore: number;
  aeoScore: number;
  geoScore: number;
  overallScore: number;
  textExcerpt: string;
}

export interface AuditCheck {
  id: string;
  pillar: Pillar;
  title: string;
  plainEnglishWhy: string;
  status: CheckStatus;
  pointsEarned: number;
  pointsPossible: number;
  evidence: string;
  affectedUrls: string[];
}

export interface QuickWin {
  id: string;
  pillar: Pillar;
  title: string;
  summary: string;
  plainEnglishWhy: string;
  impact: ImpactLevel;
  effort: EffortLevel;
  targetUrl: string;
  estimatedScoreLift: number;
}

export interface AiRubricSummary {
  available: boolean;
  overallRubricScore: number;
  semanticClarityScore: number;
  informationGainScore: number;
  answerReadinessScore: number;
  entityTrustScore: number;
  inferredBrandName: string;
  inferredIndustry: string;
  inferredSummary: string;
  strengths: string[];
  blindSpots: string[];
}

export interface AuditBundle {
  scores: SearchReadinessScores;
  rootChecks: RootInfrastructureReport;
  pages: CrawledPageSummary[];
  checks: AuditCheck[];
  quickWins: QuickWin[];
  aiRubricSummary: AiRubricSummary;
  auditedAt: string;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
}

export interface NavLinkItem {
  label: string;
  path: string;
}

export interface BrandProfile {
  brandName: string;
  tagline: string;
  summary: string;
  industry: string;
  businessType: BusinessCategory;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  headingFont: string;
  bodyFont: string;
  logoAssetPath: string | null;
  logoOriginalUrl: string | null;
  contactEmail: string;
  contactPhone: string;
  location: string;
  sameAsUrls: string[];
  proofPoints: string[];
  testimonials: TestimonialItem[];
  navLinks: NavLinkItem[];
}

export interface DiscoveredPage {
  url: string;
  path: string;
  slug: string;
  title: string;
  h1Text: string;
  wordCount: number;
  overallScore: number;
  seoScore: number;
  aeoScore: number;
  geoScore: number;
  priority: number;
  recommended: boolean;
}

export interface UpgradeChangelogItem {
  id: string;
  pillar: Pillar;
  title: string;
  detail: string;
  beforeValue?: string;
  afterValue?: string;
}

export interface PlaceholderMatch {
  token: string;
  label: string;
  category: 'metric' | 'quote' | 'social' | 'contact' | 'other';
  occurrences: number;
  files: string[];
}

export interface UpgradeProject {
  id: string;
  ownerId: string;
  name: string;
  sourceType: 'url' | 'upload';
  sourceUrl: string;
  domain: string;
  detectedPlatform: HostPlatform;
  status: 'crawled' | 'generating' | 'ready' | 'failed';
  errorMessage?: string;
  brandProfile: BrandProfile;
  designPreset: DesignPreset;
  allowTrainingBots: boolean;
  discoveredPages: DiscoveredPage[];
  selectedPagePaths: string[];
  beforeAudit: AuditBundle | null;
  afterAudit: AuditBundle | null;
  changelog: UpgradeChangelogItem[];
  autoRepairApplied: boolean;
  autoRepairNotes: string[];
  placeholderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSnapshot {
  id: string;
  ownerId: string;
  projectId: string;
  path: string;
  url: string;
  title: string;
  html: string;
  createdAt: string;
}

export interface ProjectFile {
  id: string;
  ownerId: string;
  projectId: string;
  filePath: string;
  kind: 'html' | 'css' | 'root' | 'doc';
  pageUrl: string;
  pageTitle: string;
  content: string;
  version: number;
  updatedAt: string;
}

export interface ProjectAsset {
  id: string;
  ownerId: string;
  projectId: string;
  localPath: string;
  originalUrl: string;
  mimeType: string;
  role: 'logo' | 'hero' | 'content';
  alt: string;
  width: number;
  height: number;
  inlineDataBase64?: string;
  fallbackSvg: string;
  createdAt: string;
}

export interface SseProgressEvent {
  stage: string;
  percent: number;
  message: string;
  detail?: string;
}

export interface ByokKeys {
  gemini: string;
}

export interface ExtractedImageRef {
  originalUrl: string;
  localPath: string;
  alt: string;
  width: number;
  height: number;
  role: 'logo' | 'hero' | 'content';
}

export interface UpgradedPageBlueprint {
  path: string;
  filePath: string;
  navLabel: string;
  title: string;
  metaDescription: string;
  h1: string;
  heroEyebrow: string;
  heroSubtitle: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  answerFirstHeading: string;
  answerFirstParagraph: string;
  keyTakeaways: string[];
  sections: {
    questionHeading: string;
    introParagraph: string;
    bullets: string[];
    calloutStat?: string;
  }[];
  comparisonTable: {
    heading: string;
    caption: string;
    columns: string[];
    rows: string[][];
  };
  proofMetrics: {
    value: string;
    label: string;
    context: string;
  }[];
  quote: {
    text: string;
    author: string;
    role: string;
  };
  citations: {
    label: string;
    url: string;
    note: string;
  }[];
  faqs: {
    question: string;
    answer: string;
  }[];
  schemaPrimaryType: 'Product' | 'SoftwareApplication' | 'LocalBusiness' | 'Service' | 'Article' | 'WebPage';
  heroImageAlt: string;
}
