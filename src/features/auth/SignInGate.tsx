import { useState } from 'react';
import { ArrowRight, CheckCircle2, ExternalLink, Layers, Loader2, Sparkles, ShieldCheck } from 'lucide-react';
import { getStandaloneBrowserUrl, isEmbeddedPreview, signInWithGoogle } from '../../lib/firebase';

export function SignInGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsStandalone, setNeedsStandalone] = useState(isEmbeddedPreview());

  async function handleSignIn() {
    setLoading(true);
    setError(null);
    const outcome = await signInWithGoogle();
    setLoading(false);
    if (outcome.needsStandaloneBrowser) {
      setNeedsStandalone(true);
    }
    if (outcome.error) {
      setError(outcome.error);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-stone-900">
      <header className="border-b border-stone-200/80 bg-[#FAF8F5]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-[#FAF8F5] bg-amber-500" />
            </span>
            <div>
              <span className="font-display text-xl font-semibold tracking-tight text-stone-900">
                Citable Lift
              </span>
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                Website Upgrader
              </span>
            </div>
          </div>
          <button
            onClick={handleSignIn}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Sign in with Google
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-14 lg:py-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
              <Sparkles className="h-3.5 w-3.5" />
              SEO + AEO + GEO Website Rebuilder
            </span>
            <h1 className="font-display mt-5 text-4xl font-semibold leading-tight text-stone-900 sm:text-5xl">
              Insert your old website. Get a verified modern rebuild built for Google &amp; AI search.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-stone-600">
              Paste your live URL or upload your existing HTML/ZIP site. Citable Lift preserves your
              real brand, copy, and imagery while rebuilding every page with Answer-First blocks,
              question headings, comparison tables, valid JSON-LD graphs,{' '}
              <code className="rounded bg-stone-200/70 px-1.5 py-0.5 text-xs">llms.txt</code>,{' '}
              <code className="rounded bg-stone-200/70 px-1.5 py-0.5 text-xs">sitemap.xml</code>, and
              AI-crawler-ready{' '}
              <code className="rounded bg-stone-200/70 px-1.5 py-0.5 text-xs">robots.txt</code>.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={handleSignIn}
                disabled={loading}
                className="inline-flex items-center gap-2.5 rounded-xl bg-stone-900 px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800 disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.69l3.87 3c2.26-2.09 3.55-5.17 3.55-8.93z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.87-3c-1.08.72-2.46 1.16-3.41 1.16-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                  </svg>
                )}
                Sign in with Google to Start
                <ArrowRight className="h-4 w-4" />
              </button>

              {needsStandalone && (
                <a
                  href={getStandaloneBrowserUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-3.5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
                >
                  Open in Browser to Sign In
                  <ExternalLink className="h-4 w-4" />
                </a>
              )}
            </div>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                {error}
              </div>
            )}

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {[
                {
                  icon: Layers,
                  title: 'Multi-Page Rebuilds',
                  desc: 'Pick up to 8 key pages with shared nav, CSS & bundled assets.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Zero Fake Claims',
                  desc: 'Uses your real facts and editable placeholders — never fabricated stats.',
                },
                {
                  icon: CheckCircle2,
                  title: 'Verified Before Export',
                  desc: 'Runs all 14 SEO, AEO & GEO checks + auto-repair before ZIP download.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="studio-card p-3.5">
                    <Icon className="h-4 w-4 text-amber-700" />
                    <p className="mt-2 text-xs font-bold text-stone-900">{item.title}</p>
                    <p className="mt-1 text-xs text-stone-600">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="studio-card p-6">
              <div className="flex items-center justify-between border-b border-stone-200 pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                    Verified Upgrade Lift
                  </p>
                  <p className="font-display text-lg font-semibold text-stone-900">
                    Before → After Scorecard
                  </p>
                </div>
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  +54 pts avg
                </span>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-3 text-center">
                {[
                  { label: 'SEO', before: 52, after: 98 },
                  { label: 'AEO', before: 28, after: 96 },
                  { label: 'GEO', before: 34, after: 94 },
                ].map((m) => (
                  <div key={m.label} className="rounded-xl border border-stone-200 bg-[#FAF8F5] p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                      {m.label}
                    </p>
                    <p className="mt-1.5 text-xs text-stone-400 line-through">{m.before}</p>
                    <p className="font-display text-2xl font-bold text-emerald-700">{m.after}</p>
                  </div>
                ))}
              </div>

              <ul className="mt-5 space-y-2.5 text-xs text-stone-700">
                {[
                  'Answer-First 50-word opening blocks & PAA question H2s',
                  'Valid Organization + sameAs + FAQPage + BreadcrumbList JSON-LD',
                  'Complete /robots.txt, /sitemap.xml, /llms.txt & /llms-full.txt',
                  'Interactive Desktop/Mobile preview, AI editor & static ZIP export',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
