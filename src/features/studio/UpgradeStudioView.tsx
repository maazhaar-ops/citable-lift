import { useState } from 'react';
import {
  BarChart3,
  Code2,
  Download,
  Eye,
  Loader2,
  Rocket,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ProjectAsset,
  ProjectFile,
  ProjectSnapshot,
  UpgradeProject,
} from '../../../shared/types';
import { apiBlob } from '../../lib/api';
import { BeforeAfterPreview } from './BeforeAfterPreview';
import { DeployGuideView } from './DeployGuideView';
import { RefineAndEditorView } from './RefineAndEditorView';
import { ScorecardDiffView } from './ScorecardDiffView';

interface UpgradeStudioViewProps {
  project: UpgradeProject;
  files: ProjectFile[];
  snapshots: ProjectSnapshot[];
  assets: ProjectAsset[];
  onReconfigure: () => void;
}

type StudioTab = 'preview' | 'scorecard' | 'editor' | 'deploy';

export function UpgradeStudioView({
  project,
  files,
  snapshots,
  assets,
  onReconfigure,
}: UpgradeStudioViewProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('preview');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const beforeOverall = project.beforeAudit?.scores.overall ?? 0;
  const afterOverall = project.afterAudit?.scores.overall ?? 0;
  const lift = afterOverall - beforeOverall;

  async function handleDownloadZip() {
    setDownloading(true);
    setDownloadError(null);
    try {
      const blob = await apiBlob(`/api/projects/${project.id}/download.zip`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.domain.replace(/[^a-z0-9.-]+/gi, '-')}-citable-lift.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'ZIP download failed.');
    } finally {
      setDownloading(false);
    }
  }

  const tabs: { id: StudioTab; label: string; icon: typeof Eye; badge?: string }[] = [
    { id: 'preview', label: 'Before / After Preview', icon: Eye },
    {
      id: 'scorecard',
      label: 'Scorecard & Diff',
      icon: BarChart3,
      badge: lift > 0 ? `+${lift}` : undefined,
    },
    {
      id: 'editor',
      label: 'Refine & Code Editor',
      icon: Code2,
      badge: project.placeholderCount > 0 ? `${project.placeholderCount} fill` : undefined,
    },
    { id: 'deploy', label: 'Deploy Guide', icon: Rocket },
  ];

  return (
    <div className="space-y-5">
      {/* Persistent Studio Top Bar */}
      <div className="studio-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold text-stone-900">
                {project.brandProfile.brandName}
              </h1>
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-mono text-xs text-stone-600">
                {project.domain}
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                {beforeOverall} → {afterOverall}/100 ({lift >= 0 ? `+${lift}` : lift})
              </span>
            </div>
            {project.afterAudit && (
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-stone-600">
                <span>
                  SEO: <strong className="text-stone-900">{project.afterAudit.scores.seo}</strong>
                </span>
                <span>
                  AEO: <strong className="text-stone-900">{project.afterAudit.scores.aeo}</strong>
                </span>
                <span>
                  GEO: <strong className="text-stone-900">{project.afterAudit.scores.geo}</strong>
                </span>
                <span>·</span>
                <span>
                  {files.filter((f) => f.kind === 'html').length} rebuilt pages + root AI/SEO files
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onReconfigure}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Pages &amp; Brand Facts
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-stone-800 disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4 text-amber-400" />
              )}
              Download Deploy-Ready ZIP
            </button>
          </div>
        </div>

        {downloadError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
            {downloadError}
          </div>
        )}

        {/* Studio Navigation Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-stone-200/80 pt-3.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-stone-900 text-white'
                    : 'bg-[#FAF8F5] text-stone-700 hover:bg-stone-200/70'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-amber-400' : 'text-stone-500'}`} />
                {tab.label}
                {tab.badge && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-amber-500 text-stone-950' : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Studio Tab */}
      {activeTab === 'preview' && (
        <BeforeAfterPreview
          project={project}
          files={files}
          snapshots={snapshots}
          assets={assets}
        />
      )}

      {activeTab === 'scorecard' && <ScorecardDiffView project={project} />}

      {activeTab === 'editor' && <RefineAndEditorView project={project} files={files} />}

      {activeTab === 'deploy' && (
        <DeployGuideView
          project={project}
          downloading={downloading}
          onDownloadZip={handleDownloadZip}
        />
      )}
    </div>
  );
}
