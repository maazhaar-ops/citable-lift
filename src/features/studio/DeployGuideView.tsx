import { useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, Rocket } from 'lucide-react';
import { DEPLOY_PLATFORM_GUIDES } from '../../../shared/deployGuides';
import type { HostPlatform, UpgradeProject } from '../../../shared/types';

interface DeployGuideViewProps {
  project: UpgradeProject;
  downloading: boolean;
  onDownloadZip: () => void;
}

const PLATFORM_OPTIONS: HostPlatform[] = [
  'netlify',
  'cloudflare',
  'vercel',
  'github_pages',
  'wordpress',
  'wix',
  'squarespace',
  'shopify',
  'webflow',
  'framer',
  'godaddy',
  'custom',
  'unsure',
];

export function DeployGuideView({
  project,
  downloading,
  onDownloadZip,
}: DeployGuideViewProps) {
  const [selectedPlatform, setSelectedPlatform] = useState<HostPlatform>(
    project.detectedPlatform || 'unsure'
  );
  const guide = DEPLOY_PLATFORM_GUIDES[selectedPlatform] || DEPLOY_PLATFORM_GUIDES.unsure;
  const origin = project.sourceUrl.replace(/\/$/, '');

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-5 lg:col-span-8">
        <div className="studio-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                <Rocket className="h-3 w-3" />
                ~{guide.estimatedMinutes} min publish
              </span>
              <h2 className="font-display mt-2 text-2xl font-semibold text-stone-900">
                {guide.headline}
              </h2>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-stone-500">Hosting Platform</label>
              <select
                value={selectedPlatform}
                onChange={(e) => setSelectedPlatform(e.target.value as HostPlatform)}
                className="mt-1 rounded-xl border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none"
              >
                {PLATFORM_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {DEPLOY_PLATFORM_GUIDES[p].name}
                    {p === project.detectedPlatform ? ' (Detected)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <ol className="mt-5 space-y-3">
            {guide.steps.map((step, idx) => (
              <li
                key={idx}
                className="flex items-start gap-3 rounded-xl border border-stone-200 bg-[#FAF8F5] p-3.5 text-sm text-stone-800"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-900 font-mono text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={downloading}
              onClick={onDownloadZip}
              className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-3 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
            >
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4 text-amber-400" />}
              Download Deploy-Ready ZIP
            </button>
            <a
              href={guide.dashboardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-50"
            >
              {guide.dashboardLabel}
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>

      <div className="space-y-4 lg:col-span-4">
        <div className="studio-card p-5">
          <h3 className="font-display text-base font-semibold text-stone-900">
            What’s Inside Your ZIP
          </h3>
          <ul className="mt-3 space-y-2 text-xs text-stone-700">
            {[
              'Clean semantic HTML5 pages with valid JSON-LD graphs',
              'Lightweight responsive assets/styles.css matching your brand',
              'Bundled safe /assets/images/* with SEO alt text & SVG fallbacks',
              'AI-ready /robots.txt & /sitemap.xml with <lastmod> dates',
              'Structured /llms.txt & /llms-full.txt AI discovery files',
              'Tailored README-DEPLOY.md launch checklist',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="studio-card p-5">
          <h3 className="font-display text-base font-semibold text-stone-900">
            Post-Launch Checks
          </h3>
          <div className="mt-3 space-y-2 text-xs">
            {[
              { label: 'Verify /robots.txt', href: `${origin}/robots.txt` },
              { label: 'Verify /sitemap.xml', href: `${origin}/sitemap.xml` },
              { label: 'Verify /llms.txt', href: `${origin}/llms.txt` },
              {
                label: 'Google Rich Results Test',
                href: `https://search.google.com/test/rich-results?url=${encodeURIComponent(origin)}`,
              },
            ].map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-lg border border-stone-200 bg-[#FAF8F5] px-3 py-2 font-semibold text-stone-700 hover:border-stone-400 hover:text-stone-900"
              >
                <span>{link.label}</span>
                <ExternalLink className="h-3.5 w-3.5 text-stone-400" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
