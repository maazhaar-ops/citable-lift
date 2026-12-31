import { useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Loader2,
  Palette,
  Plus,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  BrandProfile,
  DesignPreset,
  SseProgressEvent,
  UpgradeProject,
} from '../../../shared/types';
import { ScoreRing } from '../../components/ScoreRing';
import { streamSsePost } from '../../lib/api';

interface ConfigureUpgradeViewProps {
  project: UpgradeProject;
  aiAvailable?: boolean;
  onOpenSettings?: () => void;
  onUpgradeComplete: (updatedProject: UpgradeProject) => void;
}

const DESIGN_PRESETS: {
  id: DesignPreset;
  name: string;
  desc: string;
  previewBg: string;
  previewAccent: string;
}[] = [
  {
    id: 'clean_editorial',
    name: 'Clean Editorial',
    desc: 'Warm stone canvas, crisp serif headlines, generous breathing room, high reading clarity.',
    previewBg: '#faf8f5',
    previewAccent: '#b45309',
  },
  {
    id: 'modern_saas',
    name: 'Modern SaaS',
    desc: 'Clean geometric sans typography, crisp slate cards, structured comparison tables.',
    previewBg: '#f8fafc',
    previewAccent: '#2563eb',
  },
  {
    id: 'local_trust',
    name: 'Local Trust',
    desc: 'Approachable service aesthetic highlighting contact info, proof metrics & buyer FAQs.',
    previewBg: '#fbfaf7',
    previewAccent: '#047857',
  },
  {
    id: 'bold_studio',
    name: 'Bold Studio',
    desc: 'High-contrast modern framing with sharp edges and prominent Answer-First callouts.',
    previewBg: '#fcfbf9',
    previewAccent: '#1c1917',
  },
];

export function ConfigureUpgradeView({
  project,
  aiAvailable = true,
  onOpenSettings,
  onUpgradeComplete,
}: ConfigureUpgradeViewProps) {
  const [selectedPaths, setSelectedPaths] = useState<string[]>(
    project.selectedPagePaths.length > 0
      ? project.selectedPagePaths
      : project.discoveredPages.slice(0, 5).map((p) => p.path)
  );
  const [designPreset, setDesignPreset] = useState<DesignPreset>(project.designPreset || 'clean_editorial');
  const [allowTrainingBots, setAllowTrainingBots] = useState<boolean>(project.allowTrainingBots ?? true);
  const [brand, setBrand] = useState<BrandProfile>(project.brandProfile);
  const [newSocialUrl, setNewSocialUrl] = useState('');
  const [newProofPoint, setNewProofPoint] = useState('');

  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<SseProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const beforeScores = project.beforeAudit?.scores;
  const failingChecks = (project.beforeAudit?.checks || []).filter((c) => c.status !== 'pass');

  function togglePage(path: string) {
    if (path === '/') return; // Always keep homepage
    setSelectedPaths((prev) => {
      if (prev.includes(path)) return prev.filter((p) => p !== path);
      if (prev.length >= 8) return prev;
      return [...prev, path];
    });
  }

  function addSocialUrl() {
    const trimmed = newSocialUrl.trim();
    if (!trimmed) return;
    const embedded = trimmed.match(/https?:\/\/[^\s<>"')]+/i);
    const candidate = embedded
      ? embedded[0]
      : /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (!parsed.hostname || !parsed.hostname.includes('.')) return;
      const clean = parsed.toString().replace(/\/+$/, '');
      if (!brand.sameAsUrls.includes(clean)) {
        setBrand({ ...brand, sameAsUrls: [...brand.sameAsUrls, clean] });
      }
      setNewSocialUrl('');
    } catch {
      // ignore invalid URL text
    }
  }

  function addProofPoint() {
    const trimmed = newProofPoint.trim();
    if (!trimmed) return;
    setBrand({ ...brand, proofPoints: [...brand.proofPoints, trimmed] });
    setNewProofPoint('');
  }

  async function handleStartUpgrade() {
    if (selectedPaths.length === 0) {
      setError('Select at least one page to rebuild.');
      return;
    }
    setBuilding(true);
    setError(null);
    setProgress({ stage: 'start', percent: 5, message: 'Starting multi-page SEO, AEO & GEO rebuild...' });

    try {
      const updated = await streamSsePost<UpgradeProject>(
        `/api/projects/${project.id}/upgrade`,
        {
          selectedPagePaths: selectedPaths,
          designPreset,
          allowTrainingBots,
          brandProfile: brand,
        },
        (ev) => setProgress(ev)
      );
      onUpgradeComplete(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rebuild failed. Please try again.');
    } finally {
      setBuilding(false);
      setProgress(null);
    }
  }

  return (
    <div className="space-y-6">
      {!aiAvailable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-5 py-3.5 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold">Want AI-rewritten headlines, FAQs &amp; custom copy?</p>
              <p className="mt-0.5 text-amber-900/80">
                Add your Gemini API key in Settings (stored only in your browser) before rebuilding —
                or continue now for a fast structured rebuild from your existing page content.
              </p>
            </div>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="shrink-0 rounded-xl bg-amber-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-950"
            >
              Add Gemini Key
            </button>
          )}
        </div>
      )}

      {/* Baseline Audit Summary Banner */}
      <div className="studio-card p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              Step 2 of 3 — Baseline Audit Complete
            </span>
            <h1 className="font-display mt-2 text-2xl font-semibold text-stone-900">
              {brand.brandName} ({project.domain})
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-stone-600">
              Found <strong>{project.discoveredPages.length}</strong> page
              {project.discoveredPages.length === 1 ? '' : 's'} and{' '}
              <strong>{failingChecks.length}</strong> SEO, AEO &amp; GEO improvement opportunities to
              fix automatically during rebuild.
            </p>
          </div>

          {beforeScores && (
            <div className="flex flex-wrap items-center gap-5">
              <ScoreRing score={beforeScores.overall} label="Overall" size="md" />
              <ScoreRing score={beforeScores.seo} label="SEO" size="sm" />
              <ScoreRing score={beforeScores.aeo} label="AEO" size="sm" />
              <ScoreRing score={beforeScores.geo} label="GEO" size="sm" />
            </div>
          )}
        </div>

        {failingChecks.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-stone-200/80 pt-4">
            {failingChecks.slice(0, 6).map((c) => (
              <span
                key={c.id}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  c.status === 'fail'
                    ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                    : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                }`}
              >
                <AlertTriangle className="h-3 w-3" />
                {c.title}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Interactive Page Picker */}
        <div className="space-y-6 lg:col-span-6">
          <div className="studio-card p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Pages to Rebuild
                </h2>
                <p className="text-xs text-stone-500">
                  Pick up to 8 pages. Homepage is always included; selected pages get consistent
                  navigation, schema &amp; sitemap entries.
                </p>
              </div>
              <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-800">
                {selectedPaths.length} / {Math.min(8, project.discoveredPages.length)}
              </span>
            </div>

            <div className="mt-4 max-h-96 space-y-2 overflow-y-auto pr-1">
              {project.discoveredPages.map((page) => {
                const checked = selectedPaths.includes(page.path);
                const isHome = page.path === '/';
                return (
                  <button
                    key={page.path}
                    type="button"
                    disabled={building}
                    onClick={() => togglePage(page.path)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                      checked
                        ? 'border-stone-900 bg-[#FAF8F5]'
                        : 'border-stone-200 bg-white hover:border-stone-300'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-amber-700" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-stone-400" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-stone-900">
                          {page.title || page.path}
                          {isHome && (
                            <span className="ml-2 rounded bg-stone-900 px-1.5 py-0.5 text-[10px] text-white">
                              Home
                            </span>
                          )}
                        </p>
                        <p className="truncate font-mono text-[11px] text-stone-500">
                          {page.path} · {page.wordCount} words
                        </p>
                      </div>
                    </div>
                    <span
                      className={`ml-3 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        page.overallScore >= 75
                          ? 'bg-emerald-50 text-emerald-800'
                          : page.overallScore >= 50
                            ? 'bg-amber-50 text-amber-900'
                            : 'bg-rose-50 text-rose-800'
                      }`}
                    >
                      {page.overallScore}/100
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Design Direction Picker */}
          <div className="studio-card p-5">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-amber-700" />
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Visual Design Direction
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">
              Your auto-extracted brand palette and fonts are preserved inside the layout style you
              pick.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-[#FAF8F5] p-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-stone-700">
                Primary
                <input
                  type="color"
                  value={brand.primaryColor}
                  onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-stone-300 bg-white p-0.5"
                />
                <span className="font-mono text-[11px] text-stone-500">{brand.primaryColor}</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-stone-700">
                Accent
                <input
                  type="color"
                  value={brand.accentColor}
                  onChange={(e) => setBrand({ ...brand, accentColor: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-stone-300 bg-white p-0.5"
                />
                <span className="font-mono text-[11px] text-stone-500">{brand.accentColor}</span>
              </label>
              <span className="text-xs text-stone-500">
                Fonts: <strong className="text-stone-800">{brand.headingFont}</strong> /{' '}
                <strong className="text-stone-800">{brand.bodyFont}</strong>
              </span>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {DESIGN_PRESETS.map((preset) => {
                const active = designPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={building}
                    onClick={() => setDesignPreset(preset.id)}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-stone-900 bg-[#FAF8F5] ring-1 ring-stone-900'
                        : 'border-stone-200 bg-white hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-stone-900">{preset.name}</span>
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-stone-300"
                        style={{ backgroundColor: preset.previewAccent }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-stone-600">{preset.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Optional Brand Facts & Crawler Policy */}
        <div className="space-y-6 lg:col-span-6">
          <div className="studio-card space-y-4 p-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Brand Facts &amp; Proof (Optional)
              </h2>
              <p className="text-xs text-stone-500">
                Pre-filled from your site crawl. Add real social profiles or metrics here so AI
                engines cite true facts — anything left blank uses honest editable placeholders.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-bold text-stone-700">Brand Name</label>
                <input
                  type="text"
                  value={brand.brandName}
                  onChange={(e) => setBrand({ ...brand, brandName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-stone-700">Industry</label>
                <input
                  type="text"
                  value={brand.industry}
                  onChange={(e) => setBrand({ ...brand, industry: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-stone-700">
                Plain-English Summary
              </label>
              <textarea
                rows={2}
                value={brand.summary}
                onChange={(e) => setBrand({ ...brand, summary: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-bold text-stone-700">Contact Email</label>
                <input
                  type="text"
                  value={brand.contactEmail}
                  onChange={(e) => setBrand({ ...brand, contactEmail: e.target.value })}
                  placeholder="hello@yourdomain.com"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-stone-700">Contact Phone</label>
                <input
                  type="text"
                  value={brand.contactPhone}
                  onChange={(e) => setBrand({ ...brand, contactPhone: e.target.value })}
                  placeholder="+1 (555) 123-4567"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-2 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Social sameAs URLs */}
            <div>
              <label className="block text-[11px] font-bold text-stone-700">
                Verified Social &amp; Directory Profiles (Organization <code className="font-mono">sameAs</code>)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  value={newSocialUrl}
                  onChange={(e) => setNewSocialUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSocialUrl();
                    }
                  }}
                  placeholder="https://linkedin.com/company/yourbrand"
                  className="flex-1 rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addSocialUrl}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              {brand.sameAsUrls.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {brand.sameAsUrls.map((u) => (
                    <span
                      key={u}
                      className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-2.5 py-1 text-[11px] text-stone-700"
                    >
                      <span className="max-w-[200px] truncate">{u}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setBrand({ ...brand, sameAsUrls: brand.sameAsUrls.filter((x) => x !== u) })
                        }
                        className="text-stone-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Real Proof Points */}
            <div>
              <label className="block text-[11px] font-bold text-stone-700">
                Real Proof Metrics / Benchmarks (Boosts GEO Citations)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  value={newProofPoint}
                  onChange={(e) => setNewProofPoint(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addProofPoint();
                    }
                  }}
                  placeholder="e.g. 4,200+ completed installations with 99.2% on-time arrival"
                  className="flex-1 rounded-lg border border-stone-300 bg-[#FAF8F5] px-3 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addProofPoint}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              {brand.proofPoints.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {brand.proofPoints.map((pt, idx) => (
                    <li
                      key={`${pt}-${idx}`}
                      className="flex items-center justify-between rounded-lg bg-[#FAF8F5] px-3 py-1.5 text-xs text-stone-700"
                    >
                      <span className="truncate">{pt}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setBrand({
                            ...brand,
                            proofPoints: brand.proofPoints.filter((_, i) => i !== idx),
                          })
                        }
                        className="ml-2 text-stone-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* AI Training Bot Toggle */}
            <div className="rounded-xl border border-stone-200 bg-[#FAF8F5] p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Shield className="mt-0.5 h-4 w-4 text-amber-700" />
                  <div>
                    <p className="text-xs font-bold text-stone-900">
                      AI Crawler Policy in <code className="font-mono">robots.txt</code>
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone-600">
                      Live search &amp; citation bots (Googlebot, OAI-SearchBot, PerplexityBot,
                      ClaudeBot) are always allowed. Choose whether model training crawlers (GPTBot,
                      Google-Extended, Applebot-Extended) are also allowed.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowTrainingBots(!allowTrainingBots)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    allowTrainingBots
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  {allowTrainingBots ? 'Allow Training' : 'Disallow Training'}
                </button>
              </div>
            </div>
          </div>

          {/* Primary Action */}
          <div className="studio-card p-5">
            {building && progress ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-stone-900">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-700" />
                    {progress.message}
                  </span>
                  <span>{progress.percent}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full rounded-full bg-amber-700 transition-all duration-300"
                    style={{ width: `${Math.max(5, Math.min(100, progress.percent))}%` }}
                  />
                </div>
                {progress.detail && (
                  <p className="font-mono text-[11px] text-stone-500">{progress.detail}</p>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-stone-900">Ready to rebuild &amp; verify</p>
                  <p className="text-xs text-stone-500">
                    Generates {selectedPaths.length} page{selectedPaths.length > 1 ? 's' : ''} +
                    CSS + root files, runs full audit &amp; auto-repair.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={building || selectedPaths.length === 0}
                  onClick={handleStartUpgrade}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800 disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4 text-amber-400" />
                  Rebuild &amp; Verify Website
                </button>
              </div>
            )}

            {error && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
