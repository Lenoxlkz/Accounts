import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AdapterView } from './components/AdapterView';
import { DoorView } from './components/DoorView';
import { FilesView } from './components/FilesView';
import { SimulatorView } from './components/SimulatorView';
import { TopBar } from './components/TopBar';
import {
  STORAGE_KEY,
  createInitialWorkbenchState,
  createSampleAccount,
} from './data/mockScenarios';
import { downloadPluginZip } from './data/pluginBundle';
import type {
  AccountStatus,
  AuditEntry,
  DeviceMode,
  LocaleMode,
  WorkbenchState,
  WorkbenchTab,
} from './types/workbench';

function loadSavedState(): WorkbenchState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialWorkbenchState();
    const parsed = JSON.parse(raw) as Partial<WorkbenchState>;
    if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.auditLog)) {
      return createInitialWorkbenchState();
    }
    return {
      accounts: parsed.accounts,
      auditLog: parsed.auditLog,
      device: parsed.device === 'tv' ? 'tv' : 'phone',
      locale: parsed.locale === 'en-US' ? 'en-US' : 'es',
    };
  } catch {
    return createInitialWorkbenchState();
  }
}

function makeAudit(
  action: string,
  target: string,
  result: string,
  kind: AuditEntry['kind']
): AuditEntry {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    action,
    target,
    result,
    kind,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('simulator');
  const [state, setState] = useState<WorkbenchState>(() => loadSavedState());
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota failures in restricted previews.
    }
  }, [state]);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3200);
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadPluginZip();
      showToast('Paquete kino-plugin-manga-accounts.zip descargado.');
    } finally {
      setDownloading(false);
    }
  };

  const handleAddAccount = (slot: 1 | 2, via: 'browser' | 'manual') => {
    const sample = createSampleAccount(slot);
    setState((prev) => {
      const exists = prev.accounts.some((a) => a.id === sample.id);
      const accounts = exists
        ? prev.accounts.map((a) =>
            a.id === sample.id
              ? {
                  ...a,
                  status: 'connected' as AccountStatus,
                  lastValidatedAt: new Date().toISOString(),
                  lastErrorCode: null,
                  hasPrivateSession: true,
                }
              : a
          )
        : [...prev.accounts, sample];

      return {
        ...prev,
        accounts,
        auditLog: [
          makeAudit(
            via === 'manual' ? 'Respaldo manual' : 'Ventana web',
            sample.id,
            via === 'manual'
              ? 'Validado y guardado en session_v1:<id>; entrada limpiada.'
              : 'Sesión aislada y sincronizada por SSO sin tocar otras cuentas.',
            'ok'
          ),
          ...prev.auditLog,
        ].slice(0, 20),
      };
    });
  };

  const handleSetStatus = (
    accountId: string,
    status: AccountStatus,
    errorCode: string | null,
    note: string
  ) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              status,
              lastErrorCode: errorCode,
              lastValidatedAt: new Date().toISOString(),
              hasPrivateSession: status === 'needs_login' ? false : acc.hasPrivateSession,
            }
          : acc
      ),
      auditLog: [
        makeAudit(
          status === 'connected' ? 'Validación' : 'Estado actualizado',
          accountId,
          note,
          status === 'connected'
            ? 'ok'
            : status === 'site_error'
              ? 'error'
              : 'warning'
        ),
        ...prev.auditLog,
      ].slice(0, 20),
    }));
  };

  const handleRefreshAll = () => {
    setState((prev) => {
      if (prev.accounts.length === 0) {
        return {
          ...prev,
          auditLog: [
            makeAudit(
              'Actualizar',
              'olympusscan',
              'Sin cuentas guardadas todavía.',
              'info'
            ),
            ...prev.auditLog,
          ].slice(0, 20),
        };
      }
      const now = new Date().toISOString();
      return {
        ...prev,
        accounts: prev.accounts.map((acc) => ({ ...acc, lastValidatedAt: now })),
        auditLog: [
          makeAudit(
            'Actualizar',
            'olympusscan',
            `Revisadas ${prev.accounts.length} cuentas con sus sesiones independientes.`,
            'info'
          ),
          ...prev.auditLog,
        ].slice(0, 20),
      };
    });
  };

  const handleDeleteAccount = (accountId: string) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accountId),
      auditLog: [
        makeAudit(
          'Eliminación',
          accountId,
          'Ficha visible y session_v1:<id> eliminadas de este aparato.',
          'info'
        ),
        ...prev.auditLog,
      ].slice(0, 20),
    }));
  };

  const handleToggleChapterRead = (accountId: string, chapterId: number) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              history: acc.history.map((item) =>
                item.chapterId === chapterId
                  ? { ...item, markedRead: !item.markedRead }
                  : item
              ),
            }
          : acc
      ),
      auditLog: [
        makeAudit(
          'Progreso',
          accountId,
          `Capítulo #${chapterId} actualizado en modo seguro (POST sin reintento).`,
          'ok'
        ),
        ...prev.auditLog,
      ].slice(0, 20),
    }));
  };

  const handleToggleBookmark = (accountId: string, seriesId: number) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              library: acc.library.map((item) =>
                item.id === seriesId
                  ? { ...item, bookmarked: !item.bookmarked }
                  : item
              ),
            }
          : acc
      ),
      auditLog: [
        makeAudit(
          'Favoritos',
          accountId,
          `Serie #${seriesId} actualizada para esta cuenta.`,
          'ok'
        ),
        ...prev.auditLog,
      ].slice(0, 20),
    }));
  };

  const handleReset = () => {
    setState((prev) => ({
      ...createInitialWorkbenchState(),
      device: prev.device,
      locale: prev.locale,
    }));
  };

  const handleChangeDevice = (device: DeviceMode) => {
    setState((prev) => ({ ...prev, device }));
  };

  const handleChangeLocale = (locale: LocaleMode) => {
    setState((prev) => ({ ...prev, locale }));
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onDownloadZip={handleDownloadZip}
        downloading={downloading}
      />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {activeTab === 'simulator' && (
          <SimulatorView
            accounts={state.accounts}
            auditLog={state.auditLog}
            device={state.device}
            locale={state.locale}
            onChangeDevice={handleChangeDevice}
            onChangeLocale={handleChangeLocale}
            onAddAccount={handleAddAccount}
            onSetStatus={handleSetStatus}
            onRefreshAll={handleRefreshAll}
            onDeleteAccount={handleDeleteAccount}
            onToggleChapterRead={handleToggleChapterRead}
            onToggleBookmark={handleToggleBookmark}
            onReset={handleReset}
          />
        )}

        {activeTab === 'adapter' && <AdapterView />}

        {activeTab === 'door' && (
          <DoorView
            accounts={state.accounts}
            onEnsureSampleAccount={() => handleAddAccount(1, 'browser')}
            onToggleChapterRead={handleToggleChapterRead}
            onToggleBookmark={handleToggleBookmark}
          />
        )}

        {activeTab === 'files' && <FilesView />}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-[#131720] px-4 py-2.5 text-xs font-medium text-emerald-200 shadow-xl"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
