import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  Check,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ProjectAsset,
  ProjectFile,
  ProjectSnapshot,
  UpgradeProject,
} from '../shared/types';
import { SignInGate } from './features/auth/SignInGate';
import { ConfigureUpgradeView } from './features/configure/ConfigureUpgradeView';
import { WebsiteIngestView } from './features/ingest/WebsiteIngestView';
import { UpgradeStudioView } from './features/studio/UpgradeStudioView';
import { apiJson } from './lib/api';
import { loadByokKeys, saveByokKeys } from './lib/byok';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signOutUser,
} from './lib/firebase';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [projects, setProjects] = useState<UpgradeProject[]>([]);
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [assets, setAssets] = useState<ProjectAsset[]>([]);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [reconfiguring, setReconfiguring] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [byokGemini, setByokGemini] = useState('');
  const [byokSaved, setByokSaved] = useState(false);
  const [serverAiConfigured, setServerAiConfigured] = useState(true);
  const [toastError, setToastError] = useState<string | null>(null);

  useEffect(() => {
    setByokGemini(loadByokKeys().gemini);
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: { aiConfigured?: boolean }) => {
        if (typeof data.aiConfigured === 'boolean') {
          setServerAiConfigured(data.aiConfigured);
        }
      })
      .catch(() => {
        // ignore health check error
      });
  }, []);

  // Strictly gate Firestore realtime subscriptions behind authenticated user
  useEffect(() => {
    const unsubs: Unsubscribe[] = [];
    const clearListeners = () => {
      while (unsubs.length > 0) {
        unsubs.pop()?.();
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      clearListeners();
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setProjects([]);
        setSnapshots([]);
        setFiles([]);
        setAssets([]);
        setSelectedProjectId(null);
        return;
      }

      const uid = currentUser.uid;

      unsubs.push(
        onSnapshot(
          query(collection(db, 'upgradeProjects'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<UpgradeProject, 'id'>) }))
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            setProjects(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'upgradeProjects')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'projectSnapshots'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ProjectSnapshot, 'id'>),
            }));
            setSnapshots(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'projectSnapshots')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'projectFiles'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ProjectFile, 'id'>),
            }));
            setFiles(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'projectFiles')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'projectAssets'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ProjectAsset, 'id'>),
            }));
            setAssets(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'projectAssets')
        )
      );
    });

    return () => {
      clearListeners();
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    if (!creatingNew && !selectedProjectId && projects.length > 0) {
      setSelectedProjectId(projects[0].id);
    } else if (
      selectedProjectId &&
      projects.length > 0 &&
      !projects.some((p) => p.id === selectedProjectId)
    ) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId, creatingNew]);

  const activeProject = useMemo(
    () => (creatingNew ? null : projects.find((p) => p.id === selectedProjectId) || null),
    [projects, selectedProjectId, creatingNew]
  );

  const activeFiles = useMemo(
    () => (activeProject ? files.filter((f) => f.projectId === activeProject.id) : []),
    [files, activeProject]
  );

  const activeSnapshots = useMemo(
    () => (activeProject ? snapshots.filter((s) => s.projectId === activeProject.id) : []),
    [snapshots, activeProject]
  );

  const activeAssets = useMemo(
    () => (activeProject ? assets.filter((a) => a.projectId === activeProject.id) : []),
    [assets, activeProject]
  );

  async function handleDeleteProject(projectId: string) {
    setToastError(null);
    try {
      await apiJson(`/api/projects/${projectId}`, { method: 'DELETE' });
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
      }
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Could not delete project.');
    }
  }

  function handleSaveByok() {
    saveByokKeys({ gemini: byokGemini });
    setByokSaved(true);
    setTimeout(() => setByokSaved(false), 1800);
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5]">
        <Loader2 className="h-7 w-7 animate-spin text-amber-700" />
      </div>
    );
  }

  if (!user) {
    return <SignInGate />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF8F5] lg:flex-row">
      {/* Warm Editorial Workspace Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-stone-200/80 bg-[#F4F0E8]/75 lg:w-72 lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setCreatingNew(true);
              setReconfiguring(false);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-stone-900">
              <span className="h-3 w-3 rounded-full border-2 border-[#FAF8F5] bg-amber-500" />
            </span>
            <span className="font-display text-lg font-semibold text-stone-900">Citable Lift</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="API Key Settings"
            aria-label="Settings"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-white hover:text-stone-900"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={() => {
              setCreatingNew(true);
              setReconfiguring(false);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-3.5 py-2.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-stone-800"
          >
            <Plus className="h-4 w-4 text-amber-400" />
            Upgrade New Website
          </button>
        </div>

        {/* Saved Projects List */}
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <p className="px-2 pb-2 text-[10px] font-bold uppercase tracking-wider text-stone-400">
            Your Upgraded Websites ({projects.length})
          </p>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white/60 p-4 text-center text-xs text-stone-500">
              Insert your first website to see your saved upgrades here.
            </div>
          ) : (
            <div className="space-y-1.5">
              {projects.map((p) => {
                const selected = !creatingNew && activeProject?.id === p.id;
                const beforeScore = p.beforeAudit?.scores.overall;
                const afterScore = p.afterAudit?.scores.overall;
                return (
                  <div
                    key={p.id}
                    className={`group flex items-center justify-between rounded-xl px-3 py-2.5 transition ${
                      selected
                        ? 'bg-white shadow-xs ring-1 ring-stone-200'
                        : 'hover:bg-white/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(p.id);
                        setCreatingNew(false);
                        setReconfiguring(false);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <p className="truncate text-xs font-bold text-stone-900">{p.name}</p>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-500">
                        <span className="truncate font-mono">{p.domain}</span>
                        {typeof afterScore === 'number' ? (
                          <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            {beforeScore ?? '—'}→{afterScore}
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            Setup
                          </span>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProject(p.id)}
                      title="Delete project"
                      aria-label={`Delete ${p.name}`}
                      className="ml-2 rounded-md p-1 text-stone-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-700 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* User Footer */}
        <div className="flex items-center justify-between border-t border-stone-200/80 px-4 py-3.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-stone-800">
              {user.displayName || 'Workspace Owner'}
            </p>
            <p className="truncate text-[11px] text-stone-500">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOutUser()}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-white hover:text-stone-900"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-5">
          {toastError && (
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              <span>{toastError}</span>
              <button type="button" onClick={() => setToastError(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {creatingNew || !activeProject ? (
            <WebsiteIngestView
              onProjectCreated={(newProject) => {
                setSelectedProjectId(newProject.id);
                setCreatingNew(false);
                setReconfiguring(false);
              }}
            />
          ) : activeProject.status !== 'ready' || reconfiguring ? (
            <ConfigureUpgradeView
              key={activeProject.id}
              project={activeProject}
              aiAvailable={serverAiConfigured || Boolean(byokGemini.trim())}
              onOpenSettings={() => setShowSettings(true)}
              onUpgradeComplete={() => {
                setReconfiguring(false);
              }}
            />
          ) : (
            <UpgradeStudioView
              project={activeProject}
              files={activeFiles}
              snapshots={activeSnapshots}
              assets={activeAssets}
              onReconfigure={() => setReconfiguring(true)}
            />
          )}
        </div>
      </main>

      {/* Optional BYOK Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4 backdrop-blur-xs">
          <div className="studio-card w-full max-w-md p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-amber-700" />
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  AI Key Override (Optional)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1 text-stone-400 hover:text-stone-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-600">
              Citable Lift works out of the box using its built-in AI key. Optionally enter your own
              Gemini API key below (saved only in your browser) to use your personal quota.
            </p>
            <div className="mt-4">
              <label htmlFor="byok-gemini" className="block text-xs font-bold text-stone-700">
                Personal Gemini API Key
              </label>
              <input
                id="byok-gemini"
                type="password"
                value={byokGemini}
                onChange={(e) => setByokGemini(e.target.value)}
                placeholder="AIza..."
                className="mt-1.5 w-full rounded-xl border border-stone-300 bg-[#FAF8F5] px-3.5 py-2.5 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSaveByok}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              >
                {byokSaved ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : null}
                {byokSaved ? 'Saved' : 'Save Override'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
