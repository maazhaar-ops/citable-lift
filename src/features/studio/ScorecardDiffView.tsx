import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, XCircle, Wrench, Sparkles } from 'lucide-react';
import type { Pillar, UpgradeProject } from '../../../shared/types';
import { ScoreRing } from '../../components/ScoreRing';

interface ScorecardDiffViewProps {
  project: UpgradeProject;
}

function StatusPill({ status }: { status: 'pass' | 'warn' | 'fail' }) {
  if (status === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" /> Pass
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
        <AlertTriangle className="h-3 w-3" /> Warn
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
      <XCircle className="h-3 w-3" /> Fail
    </span>
  );
}

export function ScorecardDiffView({ project }: ScorecardDiffViewProps) {
  const [pillarFilter, setPillarFilter] = useState<'all' | Pillar>('all');

  const before = project.beforeAudit;
  const after = project.afterAudit;

  const beforeCheckMap = useMemo(
    () => new Map((before?.checks || []).map((c) => [c.id, c])),
    [before]
  );

  if (!after) {
    return (
      <div className="studio-card p-8 text-center text-sm text-stone-600">
        Run the website upgrade first to view the verified Before vs. After scorecard.
      </div>
    );
  }

  const delta = (a: number, b: number | undefined) => (typeof b === 'number' ? a - b : null);

  const checks = after.checks.filter((c) => pillarFilter === 'all' || c.pillar === pillarFilter);

  return (
    <div className="space-y-6">
      {/* Top Score Comparison Banner */}
      <div className="studio-card p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">
              <Sparkles className="h-3.5 w-3.5" />
              Verified Against All 14 SEO, AEO &amp; GEO Checks
            </span>
            <h2 className="font-display mt-2.5 text-2xl font-semibold text-stone-900">
              Before vs. After Search Readiness Lift
            </h2>
            <p className="mt-1 max-w-xl text-sm text-stone-600">
              Every score below is computed directly on your generated HTML pages, JSON-LD graphs,{' '}
              <code className="font-mono text-xs">robots.txt</code>,{' '}
              <code className="font-mono text-xs">sitemap.xml</code>, and{' '}
              <code className="font-mono text-xs">llms.txt</code>.
            </p>
            {project.autoRepairApplied && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
                <Wrench className="h-3.5 w-3.5 text-amber-700" />
                Automatic 1-pass repair fixed {project.autoRepairNotes.length} edge case
                {project.autoRepairNotes.length === 1 ? '' : 's'} during verification.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <ScoreRing
              score={after.scores.overall}
              label="Overall"
              size="lg"
              delta={delta(after.scores.overall, before?.scores.overall)}
            />
            <ScoreRing
              score={after.scores.seo}
              label="SEO"
              size="md"
              delta={delta(after.scores.seo, before?.scores.seo)}
            />
            <ScoreRing
              score={after.scores.aeo}
              label="AEO"
              size="md"
              delta={delta(after.scores.aeo, before?.scores.aeo)}
            />
            <ScoreRing
              score={after.scores.geo}
              label="GEO"
              size="md"
              delta={delta(after.scores.geo, before?.scores.geo)}
            />
          </div>
        </div>
      </div>

      {/* Qualitative AI Rubric Comparison */}
      {after.aiRubricSummary.available && (
        <div className="studio-card p-5">
          <h3 className="font-display text-lg font-semibold text-stone-900">
            AI Citability &amp; Readability Rubric
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              {
                label: 'Semantic Clarity',
                beforeVal: before?.aiRubricSummary.semanticClarityScore,
                afterVal: after.aiRubricSummary.semanticClarityScore,
              },
              {
                label: 'Information Gain',
                beforeVal: before?.aiRubricSummary.informationGainScore,
                afterVal: after.aiRubricSummary.informationGainScore,
              },
              {
                label: 'Answer Readiness',
                beforeVal: before?.aiRubricSummary.answerReadinessScore,
                afterVal: after.aiRubricSummary.answerReadinessScore,
              },
              {
                label: 'Entity Trust',
                beforeVal: before?.aiRubricSummary.entityTrustScore,
                afterVal: after.aiRubricSummary.entityTrustScore,
              },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-stone-200 bg-[#FAF8F5] p-3.5">
                <p className="text-xs font-semibold text-stone-600">{item.label}</p>
                <div className="mt-2 flex items-baseline gap-2">
                  {typeof item.beforeVal === 'number' && (
                    <>
                      <span className="text-xs font-medium text-stone-400">{item.beforeVal}</span>
                      <ArrowRight className="h-3 w-3 text-stone-400" />
                    </>
                  )}
                  <span className="font-display text-xl font-bold text-stone-900">
                    {item.afterVal}
                  </span>
                  <span className="text-[11px] text-stone-400">/100</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 14-Check Before vs. After Table */}
      <div className="studio-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-stone-900">
              Check-by-Check Upgrade Verification
            </h3>
            <p className="text-xs text-stone-500">
              Direct comparison of your original website against the verified rebuild.
            </p>
          </div>
          <div className="flex rounded-lg border border-stone-200 bg-[#FAF8F5] p-0.5">
            {(['all', 'seo', 'aeo', 'geo'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPillarFilter(p)}
                className={`rounded-md px-3 py-1 text-xs font-bold uppercase transition ${
                  pillarFilter === p
                    ? 'bg-white text-stone-900 shadow-2xs'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 bg-[#FAF8F5] text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-5 py-3">Pillar &amp; Check</th>
                <th className="px-4 py-3">Before</th>
                <th className="px-4 py-3">After</th>
                <th className="px-5 py-3">Verified Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {checks.map((afterCheck) => {
                const beforeCheck = beforeCheckMap.get(afterCheck.id);
                return (
                  <tr key={afterCheck.id} className="hover:bg-[#FAF8F5]/60">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-stone-200/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-stone-700">
                          {afterCheck.pillar}
                        </span>
                        <span className="font-semibold text-stone-900">{afterCheck.title}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-stone-500">{afterCheck.plainEnglishWhy}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {beforeCheck ? (
                        <div className="space-y-1">
                          <StatusPill status={beforeCheck.status} />
                          <p className="font-mono text-[11px] text-stone-500">
                            {beforeCheck.pointsEarned}/{beforeCheck.pointsPossible} pts
                          </p>
                        </div>
                      ) : (
                        <span className="text-stone-400">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <div className="space-y-1">
                        <StatusPill status={afterCheck.status} />
                        <p className="font-mono text-[11px] font-semibold text-stone-800">
                          {afterCheck.pointsEarned}/{afterCheck.pointsPossible} pts
                        </p>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-stone-700">{afterCheck.evidence}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Plain-English Changelog */}
      {project.changelog.length > 0 && (
        <div className="studio-card p-5">
          <h3 className="font-display text-lg font-semibold text-stone-900">
            What We Upgraded ({project.changelog.length} improvements)
          </h3>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {project.changelog.map((item) => (
              <div key={item.id} className="rounded-xl border border-stone-200 bg-[#FAF8F5] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-900">{item.title}</span>
                  <span className="rounded bg-stone-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-stone-700">
                    {item.pillar}
                  </span>
                </div>
                <p className="mt-1 text-xs text-stone-600">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
