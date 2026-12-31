import { useState, type FormEvent } from 'react';
import { ArrowRight, FileArchive, Globe, Loader2, Sparkles, Upload } from 'lucide-react';
import type { SseProgressEvent, UpgradeProject } from '../../../shared/types';
import { apiUpload, streamSsePost } from '../../lib/api';

interface WebsiteIngestViewProps {
  onProjectCreated: (project: UpgradeProject) => void;
}

export function WebsiteIngestView({ onProjectCreated }: WebsiteIngestViewProps) {
  const [mode, setMode] = useState<'url' | 'upload'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [targetDomain, setTargetDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SseProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleUrlSubmit(e: FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setBusy(true);
    setError(null);
    setProgress({ stage: 'init', percent: 4, message: 'Connecting to website and checking root files...' });

    try {
      const project = await streamSsePost<UpgradeProject>(
        '/api/projects/ingest-url',
        { url: urlInput.trim() },
        (ev) => setProgress(ev)
      );
      onProjectCreated(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not scan that website.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function handleUploadSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setError('Choose an .html file or static website .zip archive first.');
      return;
    }
    setBusy(true);
    setError(null);
    setProgress({
      stage: 'upload',
      percent: 45,
      message: `Analyzing ${selectedFile.name} and running baseline SEO/AEO/GEO audit...`,
    });

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (targetDomain.trim()) {
        formData.append('targetDomain', targetDomain.trim());
      }
      const project = await apiUpload<UpgradeProject>('/api/projects/ingest-upload', formData);
      onProjectCreated(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse uploaded website.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <div className="text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
          <Sparkles className="h-3.5 w-3.5" />
          Step 1 of 3 — Insert Your Old Website
        </span>
        <h1 className="font-display mt-3 text-3xl font-semibold text-stone-900 sm:text-4xl">
          Which website would you like to upgrade?
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm text-stone-600">
          We’ll audit your current SEO, AEO, and GEO health, extract your brand colors, fonts, logo,
          and pages, then let you pick exactly what to rebuild.
        </p>
      </div>

      <div className="studio-card overflow-hidden">
        <div className="flex border-b border-stone-200 bg-[#F4F0E8]/60 p-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('url');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              mode === 'url'
                ? 'bg-white text-stone-900 shadow-2xs ring-1 ring-stone-200'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Globe className="h-4 w-4 text-amber-700" />
            Paste Live Website URL
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('upload');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              mode === 'upload'
                ? 'bg-white text-stone-900 shadow-2xs ring-1 ring-stone-200'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <FileArchive className="h-4 w-4 text-amber-700" />
            Upload HTML or Static ZIP
          </button>
        </div>

        <div className="p-6 sm:p-8">
          {mode === 'url' ? (
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <div>
                <label htmlFor="website-url" className="block text-xs font-bold text-stone-700">
                  Website URL
                </label>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                  <input
                    id="website-url"
                    type="text"
                    required
                    disabled={busy}
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://your-old-website.com"
                    className="flex-1 rounded-xl border border-stone-300 bg-[#FAF8F5] px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy || !urlInput.trim()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Analyze Website
                    {!busy ? <ArrowRight className="h-4 w-4" /> : null}
                  </button>
                </div>
                <p className="mt-2 text-xs text-stone-500">
                  Works on WordPress, Wix, Squarespace, Webflow, Shopify, Netlify, Framer, and custom
                  HTML websites.
                </p>
              </div>
            </form>
          ) : (
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-stone-700">
                  Select an .html file or static website .zip (max 15 MB)
                </label>
                <label className="mt-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-[#FAF8F5] px-6 py-8 text-center transition hover:border-amber-600 hover:bg-amber-50/30">
                  <Upload className="h-7 w-7 text-amber-700" />
                  <span className="mt-2 text-sm font-semibold text-stone-800">
                    {selectedFile ? selectedFile.name : 'Click to choose your .html or .zip archive'}
                  </span>
                  <span className="mt-1 text-xs text-stone-500">
                    {selectedFile
                      ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB ready to audit`
                      : 'We inspect HTML pages, CSS brand colors, images, robots.txt, sitemap.xml & llms.txt'}
                  </span>
                  <input
                    type="file"
                    accept=".html,.htm,.zip,text/html,application/zip"
                    disabled={busy}
                    className="hidden"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div>
                <label htmlFor="target-domain" className="block text-xs font-bold text-stone-700">
                  Target Live Domain <span className="font-normal text-stone-400">(optional, used for canonicals &amp; sitemap.xml)</span>
                </label>
                <input
                  id="target-domain"
                  type="text"
                  disabled={busy}
                  value={targetDomain}
                  onChange={(e) => setTargetDomain(e.target.value)}
                  placeholder="https://yourdomain.com"
                  className="mt-1.5 w-full rounded-xl border border-stone-300 bg-[#FAF8F5] px-4 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy || !selectedFile}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Upload &amp; Analyze Website
                {!busy ? <ArrowRight className="h-4 w-4" /> : null}
              </button>
            </form>
          )}

          {busy && progress && (
            <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-950">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700" />
                  {progress.message}
                </span>
                <span>{progress.percent}%</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-amber-200/70">
                <div
                  className="h-full rounded-full bg-amber-700 transition-all duration-300"
                  style={{ width: `${Math.max(5, Math.min(100, progress.percent))}%` }}
                />
              </div>
              {progress.detail && (
                <p className="mt-1.5 truncate font-mono text-[11px] text-amber-800">{progress.detail}</p>
              )}
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            step: '01',
            title: 'Full Baseline Audit',
            desc: 'Scores every crawled page against all 14 SEO, AEO & GEO checks and extracts your palette, fonts, logo & links.',
          },
          {
            step: '02',
            title: 'Modern Brand Rebuild',
            desc: 'Generates semantic HTML5 pages with Answer-First blocks, comparison tables, FAQs, valid JSON-LD, llms.txt & robots.txt.',
          },
          {
            step: '03',
            title: 'Verify, Refine & Export',
            desc: 'Auto-repairs remaining warnings, previews Before vs. After side by side, and exports a deploy-ready static ZIP.',
          },
        ].map((card) => (
          <div key={card.step} className="studio-card p-4">
            <span className="font-mono text-xs font-bold text-amber-700">{card.step}</span>
            <h2 className="font-display mt-1 text-base font-semibold text-stone-900">{card.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">{card.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
