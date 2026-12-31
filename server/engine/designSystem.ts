import type { BrandProfile, DesignPreset } from '../../shared/types.js';
import { ensureAccessiblePrimary } from './brandExtractor.js';

interface PresetTokens {
  canvas: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  ink: string;
  inkMuted: string;
  radius: string;
  radiusLg: string;
  headingFontStack: string;
  bodyFontStack: string;
  heroStyle: 'editorial' | 'saas' | 'trust' | 'bold';
}

function getPresetTokens(preset: DesignPreset, brand: BrandProfile): PresetTokens {
  const safeHeading = brand.headingFont.replace(/['";{}]/g, '').trim() || 'Fraunces';
  const safeBody = brand.bodyFont.replace(/['";{}]/g, '').trim() || 'Plus Jakarta Sans';

  switch (preset) {
    case 'modern_saas':
      return {
        canvas: '#f8fafc',
        surface: '#ffffff',
        surfaceAlt: '#f1f5f9',
        border: '#e2e8f0',
        ink: '#0f172a',
        inkMuted: '#475569',
        radius: '12px',
        radiusLg: '20px',
        headingFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        heroStyle: 'saas',
      };
    case 'local_trust':
      return {
        canvas: '#fbfaf7',
        surface: '#ffffff',
        surfaceAlt: '#f3efe6',
        border: '#e5dfd2',
        ink: '#1f2937',
        inkMuted: '#4b5563',
        radius: '14px',
        radiusLg: '22px',
        headingFontStack: `"${safeHeading}", Georgia, serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        heroStyle: 'trust',
      };
    case 'bold_studio':
      return {
        canvas: '#fcfbf9',
        surface: '#ffffff',
        surfaceAlt: '#f4f1ea',
        border: '#ddd6ca',
        ink: '#141210',
        inkMuted: '#4a453e',
        radius: '6px',
        radiusLg: '12px',
        headingFontStack: `"${safeHeading}", Georgia, serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        heroStyle: 'bold',
      };
    case 'clean_editorial':
    default:
      return {
        canvas: '#faf8f5',
        surface: '#ffffff',
        surfaceAlt: '#f4f0e8',
        border: '#e7e2da',
        ink: '#1c1917',
        inkMuted: '#57534e',
        radius: '14px',
        radiusLg: '22px',
        headingFontStack: `"${safeHeading}", Georgia, Cambria, serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        heroStyle: 'editorial',
      };
  }
}

export function buildGoogleFontsLink(brand: BrandProfile): string {
  const candidates = Array.from(
    new Set([brand.headingFont, brand.bodyFont].map((f) => f.trim()).filter((f) => /^[A-Za-z0-9 ]{2,40}$/.test(f)))
  );
  if (candidates.length === 0) {
    return 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';
  }
  const params = candidates
    .slice(0, 2)
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;500;600;700`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}

export function generateSiteStylesheet(brand: BrandProfile, preset: DesignPreset): string {
  const t = getPresetTokens(preset, brand);
  const primary = ensureAccessiblePrimary(brand.primaryColor, '#ffffff');
  const accent = ensureAccessiblePrimary(brand.accentColor, '#ffffff');

  return `/* Citable Lift — Lightweight Accessible Design System (${preset}) */
:root {
  --brand-primary: ${primary};
  --brand-accent: ${accent};
  --bg-canvas: ${t.canvas};
  --bg-surface: ${t.surface};
  --bg-surface-alt: ${t.surfaceAlt};
  --border-subtle: ${t.border};
  --text-ink: ${t.ink};
  --text-muted: ${t.inkMuted};
  --radius-md: ${t.radius};
  --radius-lg: ${t.radiusLg};
  --font-heading: ${t.headingFontStack};
  --font-body: ${t.bodyFontStack};
  --max-w: 1120px;
}

*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; }

body {
  margin: 0;
  font-family: var(--font-body);
  background: var(--bg-canvas);
  color: var(--text-ink);
  line-height: 1.65;
  font-size: 16px;
  -webkit-font-smoothing: antialiased;
}

img { max-width: 100%; height: auto; display: block; }
a { color: var(--brand-primary); text-underline-offset: 3px; }
a:hover { color: var(--brand-accent); }

.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  background: var(--brand-primary);
  color: #fff;
  padding: 0.75rem 1rem;
  z-index: 100;
}
.skip-link:focus { left: 1rem; top: 1rem; border-radius: 8px; }

.container {
  width: 100%;
  max-width: var(--max-w);
  margin: 0 auto;
  padding: 0 1.25rem;
}

/* Header & Zero-JS Responsive Navigation */
.site-header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border-subtle);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 70px;
}

.brand-mark {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  text-decoration: none;
  color: var(--text-ink);
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: 1.15rem;
}

.brand-mark img {
  height: 36px;
  width: auto;
  max-width: 150px;
  object-fit: contain;
  border-radius: 6px;
}

.brand-dot {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--brand-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand-primary) 16%, transparent);
}

.primary-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 1.15rem;
}

.primary-nav a {
  text-decoration: none;
  color: var(--text-muted);
  font-weight: 600;
  font-size: 0.92rem;
  padding: 0.35rem 0.25rem;
  border-bottom: 2px solid transparent;
  transition: color 150ms ease, border-color 150ms ease;
}

.primary-nav a:hover,
.primary-nav a[aria-current="page"] {
  color: var(--brand-primary);
  border-bottom-color: var(--brand-accent);
}

/* Breadcrumbs */
.breadcrumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.84rem;
  color: var(--text-muted);
  margin: 1.25rem 0 0.5rem;
}
.breadcrumbs a { color: var(--text-muted); text-decoration: none; }
.breadcrumbs a:hover { color: var(--brand-primary); text-decoration: underline; }

/* Hero */
.hero {
  padding: ${preset === 'bold_studio' ? '3.5rem 0 2.5rem' : '3rem 0 2.25rem'};
  border-bottom: 1px solid var(--border-subtle);
  background: ${
    preset === 'modern_saas'
      ? 'linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)'
      : preset === 'bold_studio'
        ? 'linear-gradient(135deg, color-mix(in srgb, var(--brand-primary) 7%, #ffffff) 0%, var(--bg-canvas) 100%)'
        : 'var(--bg-canvas)'
  };
}

.hero-grid {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 2.5rem;
  align-items: center;
}

.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--brand-accent);
  background: color-mix(in srgb, var(--brand-accent) 10%, #ffffff);
  border: 1px solid color-mix(in srgb, var(--brand-accent) 24%, transparent);
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
}

h1, h2, h3 {
  font-family: var(--font-heading);
  color: var(--text-ink);
  line-height: 1.18;
  letter-spacing: -0.02em;
  margin-top: 0;
}

h1 {
  font-size: clamp(2rem, 4vw, 3.1rem);
  margin: 0.9rem 0 1rem;
}

h2 {
  font-size: clamp(1.45rem, 2.5vw, 2rem);
  margin-bottom: 0.85rem;
}

h3 {
  font-size: 1.15rem;
  margin-bottom: 0.45rem;
}

.hero-subtitle {
  font-size: 1.08rem;
  color: var(--text-muted);
  margin-bottom: 1.5rem;
  max-width: 60ch;
}

.cta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.78rem 1.35rem;
  border-radius: var(--radius-md);
  font-weight: 600;
  font-size: 0.95rem;
  text-decoration: none;
  transition: transform 120ms ease, opacity 120ms ease;
}

.btn:hover { transform: translateY(-1px); }

.btn-primary {
  background: var(--brand-primary);
  color: #ffffff;
}
.btn-primary:hover { color: #ffffff; opacity: 0.93; }

.btn-secondary {
  background: var(--bg-surface);
  color: var(--text-ink);
  border: 1px solid var(--border-subtle);
}

.hero-media {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: 0 14px 36px -18px rgba(15, 23, 42, 0.22);
}

.hero-media img {
  width: 100%;
  aspect-ratio: 16 / 10;
  object-fit: cover;
}

.freshness-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.5rem;
  align-items: center;
  font-size: 0.84rem;
  color: var(--text-muted);
  margin-top: 1.35rem;
}

/* Answer-First Summary Card (AEO/GEO Crown Jewel) */
.answer-first-card {
  margin: 2.25rem 0;
  padding: 1.75rem 2rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-left: 5px solid var(--brand-accent);
  border-radius: var(--radius-lg);
  box-shadow: 0 8px 24px -14px rgba(15, 23, 42, 0.12);
}

.answer-badge {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: var(--brand-primary);
  margin-bottom: 0.45rem;
}

.answer-first-copy {
  font-size: 1.08rem;
  color: var(--text-ink);
  margin: 0.5rem 0 1rem;
  max-width: 74ch;
}

.takeaway-list {
  margin: 0;
  padding-left: 1.25rem;
  display: grid;
  gap: 0.45rem;
  color: var(--text-muted);
}

/* Proof Metrics Strip */
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 1rem;
  margin: 2rem 0;
}

.metric-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1.25rem 1.35rem;
}

.metric-value {
  font-family: var(--font-heading);
  font-size: 1.75rem;
  font-weight: 700;
  color: var(--brand-primary);
  line-height: 1.1;
}

.metric-label {
  font-weight: 700;
  font-size: 0.92rem;
  margin-top: 0.35rem;
}

.metric-context {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin-top: 0.25rem;
}

/* Content Sections */
.content-section {
  padding: 2rem 0;
  border-top: 1px solid var(--border-subtle);
}

.section-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 1.25rem;
  margin-top: 1.25rem;
}

.info-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1.35rem 1.5rem;
}

.info-card ul {
  margin: 0.75rem 0 0;
  padding-left: 1.2rem;
  display: grid;
  gap: 0.45rem;
  color: var(--text-muted);
}

.stat-callout {
  margin-top: 0.9rem;
  padding: 0.75rem 1rem;
  background: var(--bg-surface-alt);
  border-radius: 10px;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--brand-primary);
}

/* Responsive Comparison Table */
.table-wrap {
  overflow-x: auto;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  margin-top: 1rem;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.94rem;
  text-align: left;
}

caption {
  caption-side: bottom;
  padding: 0.65rem 1rem;
  font-size: 0.82rem;
  color: var(--text-muted);
  text-align: left;
}

th, td {
  padding: 0.9rem 1rem;
  border-bottom: 1px solid var(--border-subtle);
  vertical-align: top;
}

thead th {
  background: var(--bg-surface-alt);
  font-weight: 700;
  color: var(--text-ink);
}

tbody tr:last-child td { border-bottom: none; }

/* Attributed Quote & Citations */
.quote-block {
  margin: 1.5rem 0;
  padding: 1.5rem 1.75rem;
  background: var(--bg-surface-alt);
  border-left: 4px solid var(--brand-primary);
  border-radius: var(--radius-md);
}

.quote-block p {
  margin: 0 0 0.65rem;
  font-size: 1.05rem;
  font-style: italic;
}

.quote-block footer {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-muted);
}

.citations-list {
  margin: 0.75rem 0 0;
  padding-left: 1.25rem;
  display: grid;
  gap: 0.4rem;
  font-size: 0.92rem;
  color: var(--text-muted);
}

/* Accessible Zero-JS FAQ Accordion */
.faq-list {
  display: grid;
  gap: 0.75rem;
  margin-top: 1rem;
}

.faq-item {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 1rem 1.25rem;
}

.faq-item summary {
  cursor: pointer;
  font-weight: 700;
  font-size: 1rem;
  color: var(--text-ink);
  list-style: none;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}

.faq-item summary::after {
  content: "+";
  font-size: 1.25rem;
  color: var(--brand-accent);
  font-weight: 700;
}

.faq-item[open] summary::after { content: "−"; }

.faq-answer {
  margin: 0.75rem 0 0;
  color: var(--text-muted);
  font-size: 0.95rem;
}

/* Footer */
.site-footer {
  margin-top: 3rem;
  padding: 2.75rem 0 2rem;
  background: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  font-size: 0.9rem;
  color: var(--text-muted);
}

.footer-grid {
  display: grid;
  grid-template-columns: 1.5fr 1fr 1fr;
  gap: 2rem;
}

.footer-links {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}

.footer-links a {
  color: var(--text-muted);
  text-decoration: none;
}

.footer-links a:hover {
  color: var(--brand-primary);
  text-decoration: underline;
}

.footer-bottom {
  margin-top: 2rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.82rem;
}

@media (max-width: 820px) {
  .hero-grid,
  .footer-grid {
    grid-template-columns: 1fr;
  }
  .answer-first-card { padding: 1.25rem; }
  .header-inner { flex-direction: column; align-items: flex-start; padding: 0.85rem 0; }
}
`;
}
