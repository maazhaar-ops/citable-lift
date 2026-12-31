import type { BrandProfile, DesignPreset } from '../../shared/types.js';
import {
  ensureAccessiblePrimary,
  idealForegroundFor,
  normalizeBrandSwatch,
  relativeLuminance,
} from './brandExtractor.js';

interface PresetTokens {
  darkHero: boolean;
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
}

function getPresetTokens(preset: DesignPreset, brand: BrandProfile): PresetTokens {
  const safeHeading = brand.headingFont.replace(/['";{}]/g, '').trim() || 'Fraunces';
  const safeBody = brand.bodyFont.replace(/['";{}]/g, '').trim() || 'Plus Jakarta Sans';

  switch (preset) {
    case 'modern_saas':
      return {
        darkHero: false,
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
      };
    case 'local_trust':
      return {
        darkHero: true,
        canvas: '#f8f7f4',
        surface: '#ffffff',
        surfaceAlt: '#f2efe9',
        border: '#e5e0d6',
        ink: '#111827',
        inkMuted: '#4b5563',
        radius: '12px',
        radiusLg: '20px',
        headingFontStack: `"${safeHeading}", "${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
      };
    case 'bold_studio':
      return {
        darkHero: true,
        canvas: '#faf9f7',
        surface: '#ffffff',
        surfaceAlt: '#f3f1ec',
        border: '#dfdad0',
        ink: '#141210',
        inkMuted: '#4a453e',
        radius: '8px',
        radiusLg: '14px',
        headingFontStack: `"${safeHeading}", Georgia, serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
      };
    case 'clean_editorial':
    default:
      return {
        darkHero: false,
        canvas: '#faf8f5',
        surface: '#ffffff',
        surfaceAlt: '#f4f0e8',
        border: '#e7e2da',
        ink: '#1c1917',
        inkMuted: '#57534e',
        radius: '12px',
        radiusLg: '20px',
        headingFontStack: `"${safeHeading}", Georgia, Cambria, serif`,
        bodyFontStack: `"${safeBody}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
      };
  }
}

export function buildGoogleFontsLink(brand: BrandProfile): string {
  const candidates = Array.from(
    new Set(
      [brand.headingFont, brand.bodyFont]
        .map((f) => f.trim())
        .filter((f) => /^[A-Za-z0-9 ]{2,40}$/.test(f))
    )
  );
  if (candidates.length === 0) {
    return 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
  }
  const params = candidates
    .slice(0, 2)
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;500;600;700`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}

export function generateSiteStylesheet(brand: BrandProfile, preset: DesignPreset): string {
  const t = getPresetTokens(preset, brand);
  // Keep vivid brand accent intact for buttons/highlights with auto-computed dark/white foreground contrast!
  const brandPrimary = ensureAccessiblePrimary(brand.primaryColor, '#ffffff');
  const brandAccent = normalizeBrandSwatch(brand.accentColor, '#f59e0b');
  const accentFg = idealForegroundFor(brandAccent);
  const accentLink = ensureAccessiblePrimary(brandAccent, '#ffffff');
  const brandDarkBase =
    /^#[0-9a-f]{6}$/i.test(brand.primaryColor) && relativeLuminance(brand.primaryColor) < 0.16
      ? brand.primaryColor
      : `color-mix(in srgb, ${brandPrimary} 45%, #0c1017)`;

  return `/* Citable Lift — Modern Responsive Brand Design System (${preset}) */
:root {
  --brand-primary: ${brandPrimary};
  --brand-dark: ${brandDarkBase};
  --brand-dark-elevated: color-mix(in srgb, var(--brand-dark) 88%, #ffffff);
  --brand-accent: ${brandAccent};
  --brand-accent-fg: ${accentFg};
  --brand-link: ${accentLink};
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
  --max-w: 1140px;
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
a:hover { color: var(--brand-link); }

.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  background: var(--brand-primary);
  color: #ffffff;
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

/* Compact Sticky Header + Zero-JS Mobile Hamburger Drawer */
.site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: ${t.darkHero ? 'color-mix(in srgb, var(--brand-dark) 95%, transparent)' : 'rgba(255, 255, 255, 0.94)'};
  backdrop-filter: blur(12px);
  border-bottom: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.1)' : 'var(--border-subtle)'};
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  height: 64px;
}

.brand-mark {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  text-decoration: none;
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: 1.22rem;
  letter-spacing: 0.005em;
  min-width: 0;
}

.brand-mark span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.brand-mark img {
  height: 34px;
  width: auto;
  max-width: 120px;
  object-fit: contain;
  border-radius: 6px;
  flex-shrink: 0;
}

.brand-badge-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--brand-accent);
  color: var(--brand-accent-fg);
  font-family: var(--font-heading);
  font-weight: 800;
  font-size: 0.95rem;
  flex-shrink: 0;
}

.desktop-nav {
  display: flex;
  align-items: center;
  gap: 1.35rem;
}

.desktop-nav a {
  text-decoration: none;
  color: ${t.darkHero ? 'rgba(241, 245, 249, 0.82)' : 'var(--text-muted)'};
  font-weight: 600;
  font-size: 0.9rem;
  white-space: nowrap;
  padding: 0.35rem 0;
  border-bottom: 2px solid transparent;
  transition: color 150ms ease, border-color 150ms ease;
}

.desktop-nav a:hover,
.desktop-nav a[aria-current="page"] {
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  border-bottom-color: var(--brand-accent);
}

.header-cta {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.52rem 1rem;
  border-radius: 999px;
  background: var(--brand-accent);
  color: var(--brand-accent-fg);
  font-weight: 700;
  font-size: 0.84rem;
  text-decoration: none;
  white-space: nowrap;
  transition: transform 120ms ease, opacity 120ms ease;
}
.header-cta:hover {
  color: var(--brand-accent-fg);
  opacity: 0.92;
  transform: translateY(-1px);
}

.mobile-menu {
  display: none;
  position: relative;
}

.mobile-menu summary {
  list-style: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.8rem;
  border-radius: 10px;
  border: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.2)' : 'var(--border-subtle)'};
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.08)' : 'var(--bg-surface)'};
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  font-size: 0.85rem;
  font-weight: 700;
  user-select: none;
}
.mobile-menu summary::-webkit-details-marker { display: none; }

.mobile-menu-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 10px);
  width: min(290px, calc(100vw - 2rem));
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  box-shadow: 0 20px 44px -16px rgba(15, 23, 42, 0.3);
  padding: 0.65rem;
  display: grid;
  gap: 0.2rem;
  z-index: 60;
}

.mobile-menu-panel a {
  display: block;
  padding: 0.65rem 0.85rem;
  border-radius: 9px;
  text-decoration: none;
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--text-ink);
}
.mobile-menu-panel a:hover,
.mobile-menu-panel a[aria-current="page"] {
  background: var(--bg-surface-alt);
  color: var(--brand-primary);
}
.mobile-menu-panel .mobile-cta {
  margin-top: 0.4rem;
  text-align: center;
  background: var(--brand-accent);
  color: var(--brand-accent-fg);
  font-weight: 700;
}

/* Breadcrumbs */
.breadcrumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.82rem;
  color: ${t.darkHero ? 'rgba(226, 232, 240, 0.72)' : 'var(--text-muted)'};
  margin-bottom: 1.15rem;
}
.breadcrumbs a {
  color: ${t.darkHero ? 'rgba(226, 232, 240, 0.85)' : 'var(--text-muted)'};
  text-decoration: none;
}
.breadcrumbs a:hover { text-decoration: underline; }

/* Hero Section */
.hero {
  position: relative;
  overflow: hidden;
  padding: 3.5rem 0 3.25rem;
  background: ${
    t.darkHero
      ? 'radial-gradient(circle at 88% 12%, color-mix(in srgb, var(--brand-accent) 20%, transparent) 0%, transparent 46%), linear-gradient(155deg, var(--brand-dark) 0%, var(--brand-dark-elevated) 100%)'
      : preset === 'modern_saas'
        ? 'radial-gradient(circle at 85% 10%, color-mix(in srgb, var(--brand-accent) 14%, transparent) 0%, transparent 42%), linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)'
        : 'radial-gradient(circle at 90% 10%, color-mix(in srgb, var(--brand-accent) 12%, transparent) 0%, transparent 45%), var(--bg-canvas)'
  };
  color: ${t.darkHero ? '#f8fafc' : 'var(--text-ink)'};
  border-bottom: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.08)' : 'var(--border-subtle)'};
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
  font-size: 0.74rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: ${t.darkHero ? 'var(--brand-accent)' : 'var(--brand-link)'};
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.07)' : 'color-mix(in srgb, var(--brand-accent) 12%, #ffffff)'};
  border: 1px solid ${t.darkHero ? 'color-mix(in srgb, var(--brand-accent) 42%, transparent)' : 'color-mix(in srgb, var(--brand-accent) 30%, transparent)'};
  padding: 0.34rem 0.85rem;
  border-radius: 999px;
}

h1, h2, h3 {
  font-family: var(--font-heading);
  line-height: 1.12;
  letter-spacing: -0.015em;
  margin-top: 0;
}

h1 {
  font-size: clamp(2.25rem, 4.8vw, 3.6rem);
  font-weight: 700;
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  margin: 0.95rem 0 0.9rem;
}

h2 {
  font-size: clamp(1.5rem, 2.8vw, 2.1rem);
  font-weight: 700;
  color: var(--text-ink);
  margin-bottom: 0.75rem;
}

h3 {
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--text-ink);
  margin-bottom: 0.45rem;
}

.hero-subtitle {
  font-size: 1.06rem;
  line-height: 1.6;
  color: ${t.darkHero ? 'rgba(245, 245, 244, 0.84)' : 'var(--text-muted)'};
  margin-bottom: 1.65rem;
  max-width: 56ch;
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
  gap: 0.5rem;
  padding: 0.85rem 1.45rem;
  border-radius: var(--radius-md);
  font-weight: 700;
  font-size: 0.95rem;
  text-decoration: none;
  transition: transform 120ms ease, box-shadow 150ms ease, opacity 120ms ease;
}

.btn:hover { transform: translateY(-1px); }

.btn-primary {
  background: var(--brand-accent);
  color: var(--brand-accent-fg);
  box-shadow: 0 10px 24px -10px color-mix(in srgb, var(--brand-accent) 60%, transparent);
}
.btn-primary:hover { color: var(--brand-accent-fg); opacity: 0.94; }

.btn-secondary {
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.08)' : 'var(--bg-surface)'};
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  border: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.22)' : 'var(--border-subtle)'};
}
.btn-secondary:hover {
  color: ${t.darkHero ? '#ffffff' : 'var(--text-ink)'};
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.15)' : 'var(--bg-surface-alt)'};
}

.hero-trust-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 1.25rem;
  margin-top: 1.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.12)' : 'var(--border-subtle)'};
  font-size: 0.85rem;
  font-weight: 600;
  color: ${t.darkHero ? 'rgba(245, 245, 244, 0.9)' : 'var(--text-muted)'};
}

.hero-trust-item {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}

.trust-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  min-width: 18px;
  min-height: 18px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--brand-accent);
  color: var(--brand-accent-fg);
  font-size: 0.72rem;
  font-weight: 800;
}

/* Hero Right Panel: Real Verified Photo OR Sleek Highlights Card */
.hero-media {
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.05)' : 'var(--bg-surface)'};
  border: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.16)' : 'var(--border-subtle)'};
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: 0 24px 50px -24px rgba(0, 0, 0, 0.5);
}

.hero-media img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
}

.hero-media-caption {
  padding: 0.7rem 1rem;
  font-size: 0.82rem;
  font-weight: 600;
  color: ${t.darkHero ? 'rgba(245, 245, 244, 0.82)' : 'var(--text-muted)'};
  background: ${t.darkHero ? 'rgba(0, 0, 0, 0.28)' : 'var(--bg-surface-alt)'};
  border-top: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.08)' : 'var(--border-subtle)'};
}

.hero-summary-panel {
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.06)' : 'var(--bg-surface)'};
  border: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.14)' : 'var(--border-subtle)'};
  border-radius: var(--radius-lg);
  padding: 1.5rem;
  box-shadow: 0 20px 44px -22px rgba(15, 23, 42, 0.28);
}

.hero-summary-title {
  font-size: 0.76rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: ${t.darkHero ? 'var(--brand-accent)' : 'var(--brand-link)'};
  margin-bottom: 0.85rem;
}

.hero-summary-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.55rem;
}

.hero-summary-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  font-size: 0.92rem;
  color: ${t.darkHero ? '#e2e8f0' : 'var(--text-ink)'};
}

.hero-service-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  text-decoration: none;
  font-weight: 600;
  color: ${t.darkHero ? '#f1f5f9' : 'var(--text-ink)'};
  background: ${t.darkHero ? 'rgba(255, 255, 255, 0.06)' : 'var(--bg-surface-alt)'};
  border: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.1)' : 'var(--border-subtle)'};
  transition: border-color 140ms ease, transform 120ms ease;
}
.hero-service-link:hover {
  color: ${t.darkHero ? '#ffffff' : 'var(--brand-primary)'};
  border-color: var(--brand-accent);
  transform: translateX(2px);
}

.hero-contact-box {
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid ${t.darkHero ? 'rgba(255, 255, 255, 0.12)' : 'var(--border-subtle)'};
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 1.25rem;
  font-size: 0.88rem;
  font-weight: 600;
}

.hero-contact-box a {
  color: ${t.darkHero ? '#ffffff' : 'var(--brand-primary)'};
  text-decoration: none;
}
.hero-contact-box a:hover { color: var(--brand-accent); }

/* Overview / Answer-First Band (Natural, Editorial, Non-Robotic) */
.overview-band {
  margin: 2.5rem 0;
  padding: 2rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: 0 8px 28px -18px rgba(15, 23, 42, 0.14);
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 2rem;
  align-items: start;
}

.section-kicker {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: var(--brand-link);
  margin-bottom: 0.45rem;
}

.answer-first-copy {
  font-size: 1.05rem;
  line-height: 1.7;
  color: var(--text-ink);
  margin: 0.4rem 0 0;
}

.overview-highlights {
  background: var(--bg-surface-alt);
  border-radius: var(--radius-md);
  padding: 1.25rem 1.35rem;
  border: 1px solid var(--border-subtle);
}

.overview-highlights-title {
  font-size: 0.82rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-ink);
  margin-bottom: 0.65rem;
}

.takeaway-list {
  margin: 0;
  padding-left: 1.15rem;
  display: grid;
  gap: 0.5rem;
  font-size: 0.92rem;
  color: var(--text-muted);
}

/* Metrics / Proof Highlights Strip */
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 1rem;
  margin: 2rem 0;
}

.metric-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-top: 3px solid var(--brand-accent);
  border-radius: var(--radius-md);
  padding: 1.25rem 1.35rem;
}

.metric-value {
  font-family: var(--font-heading);
  font-size: 1.55rem;
  font-weight: 800;
  color: var(--brand-primary);
  line-height: 1.15;
}

.metric-label {
  font-weight: 700;
  font-size: 0.92rem;
  color: var(--text-ink);
  margin-top: 0.35rem;
}

.metric-context {
  font-size: 0.84rem;
  color: var(--text-muted);
  margin-top: 0.2rem;
}

/* Main Content Sections */
.content-section {
  padding: 2.25rem 0;
  border-top: 1px solid var(--border-subtle);
}

.section-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
  gap: 1.25rem;
  margin-top: 1rem;
}

.info-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 1.6rem;
  box-shadow: 0 4px 18px -14px rgba(15, 23, 42, 0.14);
}

.info-card-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--brand-accent) 18%, #ffffff);
  color: var(--brand-link);
  font-weight: 800;
  font-size: 0.8rem;
  margin-bottom: 0.85rem;
}

.info-card p {
  color: var(--text-muted);
  margin: 0.35rem 0 0;
  font-size: 0.96rem;
}

.info-card ul {
  margin: 0.9rem 0 0;
  padding-left: 1.2rem;
  display: grid;
  gap: 0.45rem;
  font-size: 0.93rem;
  color: var(--text-ink);
}

.stat-callout {
  margin-top: 1rem;
  padding: 0.75rem 1rem;
  background: var(--bg-surface-alt);
  border-left: 3px solid var(--brand-accent);
  border-radius: 8px;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-ink);
}

/* Comparison Table */
.table-wrap {
  overflow-x: auto;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  margin-top: 1rem;
  box-shadow: 0 6px 20px -16px rgba(15, 23, 42, 0.14);
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.93rem;
  text-align: left;
}

caption {
  caption-side: bottom;
  padding: 0.75rem 1.15rem;
  font-size: 0.8rem;
  color: var(--text-muted);
  text-align: left;
  background: var(--bg-surface-alt);
}

th, td {
  padding: 0.95rem 1.15rem;
  border-bottom: 1px solid var(--border-subtle);
  vertical-align: top;
}

thead th {
  background: var(--bg-surface-alt);
  font-weight: 700;
  color: var(--text-ink);
  font-size: 0.86rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

tbody td:nth-child(2) {
  background: color-mix(in srgb, var(--brand-accent) 6%, #ffffff);
  font-weight: 600;
}

tbody tr:last-child td { border-bottom: none; }

/* Attributed Quote & References */
.quote-block {
  margin: 1.25rem 0 0;
  padding: 1.6rem 1.85rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-left: 4px solid var(--brand-accent);
  border-radius: var(--radius-lg);
}

.quote-block p {
  margin: 0 0 0.75rem;
  font-size: 1.06rem;
  line-height: 1.65;
  color: var(--text-ink);
}

.quote-block footer {
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--text-muted);
}

.citations-box {
  margin-top: 1.25rem;
  padding: 1.25rem 1.4rem;
  background: var(--bg-surface-alt);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
}

.citations-box h3 {
  font-size: 0.92rem;
  margin-bottom: 0.5rem;
}

.citations-list {
  margin: 0;
  padding-left: 1.15rem;
  display: grid;
  gap: 0.35rem;
  font-size: 0.88rem;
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
  padding: 1.05rem 1.25rem;
}

.faq-item summary {
  cursor: pointer;
  list-style: none;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.faq-item summary::-webkit-details-marker { display: none; }

.faq-q {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-ink);
  line-height: 1.35;
}

.faq-item summary::after {
  content: "+";
  font-size: 1.25rem;
  color: var(--brand-link);
  font-weight: 700;
  flex-shrink: 0;
}

.faq-item[open] summary::after { content: "−"; }

.faq-answer {
  margin: 0.75rem 0 0;
  color: var(--text-muted);
  font-size: 0.94rem;
  line-height: 1.65;
}

/* Dark Refined Footer */
.site-footer {
  margin-top: 3.5rem;
  padding: 3rem 0 2rem;
  background: var(--brand-dark);
  color: rgba(245, 245, 244, 0.78);
  font-size: 0.9rem;
}

.site-footer strong {
  color: #ffffff;
  font-size: 0.98rem;
}

.site-footer a {
  color: rgba(245, 245, 244, 0.82);
  text-decoration: none;
}
.site-footer a:hover {
  color: var(--brand-accent);
  text-decoration: underline;
}

.footer-grid {
  display: grid;
  grid-template-columns: 1.5fr 1fr 1fr;
  gap: 2.25rem;
}

.footer-links {
  list-style: none;
  margin: 0.65rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.45rem;
}

.footer-bottom {
  margin-top: 2.25rem;
  padding-top: 1.25rem;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.8rem;
  color: rgba(245, 245, 244, 0.58);
}

.footer-utility-links {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

@media (max-width: 880px) {
  .desktop-nav,
  .header-cta {
    display: none;
  }
  .mobile-menu {
    display: block;
  }
  .hero {
    padding: 2.25rem 0 2.25rem;
  }
  .hero-grid,
  .overview-band,
  .footer-grid {
    grid-template-columns: 1fr;
    gap: 1.5rem;
  }
  .overview-band {
    padding: 1.35rem;
    margin: 1.75rem 0;
  }
  .info-card {
    padding: 1.25rem;
  }
  .cta-row .btn {
    width: 100%;
  }
}

@media (max-width: 680px) {
  .table-wrap {
    overflow-x: visible;
    background: transparent;
    border: none;
    box-shadow: none;
  }
  table, thead, tbody, tr, td {
    display: block;
    width: 100%;
  }
  thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }
  tbody {
    display: grid;
    gap: 0.75rem;
  }
  tbody tr {
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    padding: 0.75rem 1rem;
  }
  tbody td {
    border-bottom: 1px solid var(--border-subtle);
    padding: 0.5rem 0;
    background: transparent !important;
  }
  tbody td:last-child {
    border-bottom: none;
  }
  tbody td::before {
    content: attr(data-label);
    display: block;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin-bottom: 0.15rem;
  }
  caption {
    display: block;
    margin-top: 0.5rem;
    border-radius: 8px;
  }
}
`;
}
