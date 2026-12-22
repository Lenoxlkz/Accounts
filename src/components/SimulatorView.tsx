import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Globe,
  KeyRound,
  Lock,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Tv,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AccountStatus,
  AuditEntry,
  DeviceMode,
  LocaleMode,
  SimAccount,
} from '../types/workbench';
import { StatusLabel, getStatusLabel } from './StatusLabel';

interface SimulatorViewProps {
  accounts: SimAccount[];
  auditLog: AuditEntry[];
  device: DeviceMode;
  locale: LocaleMode;
  onChangeDevice: (device: DeviceMode) => void;
  onChangeLocale: (locale: LocaleMode) => void;
  onAddAccount: (slot: 1 | 2, via: 'browser' | 'manual') => void;
  onSetStatus: (accountId: string, status: AccountStatus, errorCode: string | null, note: string) => void;
  onRefreshAll: () => void;
  onDeleteAccount: (accountId: string) => void;
  onToggleChapterRead: (accountId: string, chapterId: number) => void;
  onToggleBookmark: (accountId: string, seriesId: number) => void;
  onReset: () => void;
}

interface BrowserModalState {
  mode: 'connect' | 'verify';
  accountId: string | null;
  step: 'login' | 'cloudflare' | 'sso' | 'done';
  labelDraft: string;
}

const COPY = {
  es: {
    appTitle: 'Cuentas de Manga',
    close: 'Cerrar',
    back: 'Volver',
    tvBanner:
      'La ventana web en TV es experimental. Si el control remoto se complica, conecta desde tu celular o usa Opciones avanzadas.',
    adapterSub: 'olympusxyz.com · Sesión aislada en este aparato',
    connectBtn: 'Conectar cuenta',
    refreshBtn: 'Actualizar',
    emptyTitle: 'Sin cuentas conectadas',
    emptyText:
      'Toca Conectar cuenta para iniciar sesión en la ventana real del sitio sin copiar cookies.',
    openBtn: 'Abrir',
    verifyBtn: 'Verificar',
    reloginBtn: 'Iniciar sesión otra vez',
    retryBtn: 'Reintentar',
    deleteBtn: 'Eliminar',
    confirmDeleteTitle: '¿Eliminar esta cuenta?',
    confirmDeleteBody:
      'Se borran tanto su ficha visible como su sesión privada guardada en este aparato.',
    confirmDeleteAction: 'Sí, eliminar',
    cancel: 'Cancelar',
    advancedToggle: 'Opciones avanzadas (respaldo manual)',
    advancedTitle: 'Respaldo manual para aparatos sin WebView',
    advancedNote:
      'El campo se oculta como secreto, nunca vuelve a la pantalla y no se guarda en registros.',
    advancedNameLabel: 'Nombre para identificar la cuenta',
    advancedCookieLabel: 'Encabezado Cookie del sitio',
    advancedSubmit: 'Validar y guardar',
    tabLibrary: 'Favoritos',
    tabHistory: 'Historial',
    markRead: 'Marcar leído',
    readDone: 'Leído',
    savedBookmark: 'Guardada',
    addBookmark: 'Guardar',
    detailSubtitle: 'Sesión aislada · Solo metadatos visibles',
    lastCheck: 'Última revisión',
    never: 'Sin revisar',
    accountsCount: 'cuentas',
  },
  'en-US': {
    appTitle: 'Manga Accounts',
    close: 'Close',
    back: 'Back',
    tvBanner:
      'The web window on TV is experimental. If remote navigation feels awkward, connect from your phone or use Advanced options.',
    adapterSub: 'olympusxyz.com · Isolated session on this device',
    connectBtn: 'Connect account',
    refreshBtn: 'Refresh',
    emptyTitle: 'No connected accounts',
    emptyText:
      'Tap Connect account to sign in inside the real site window without copying cookies.',
    openBtn: 'Open',
    verifyBtn: 'Verify',
    reloginBtn: 'Sign in again',
    retryBtn: 'Retry',
    deleteBtn: 'Delete',
    confirmDeleteTitle: 'Delete this account?',
    confirmDeleteBody:
      'Both its visible card and its private session stored on this device will be removed.',
    confirmDeleteAction: 'Yes, delete',
    cancel: 'Cancel',
    advancedToggle: 'Advanced options (manual fallback)',
    advancedTitle: 'Manual fallback for devices without WebView',
    advancedNote:
      'This field is masked as a secret, never echoed back to the screen, and excluded from logs.',
    advancedNameLabel: 'Display label for this account',
    advancedCookieLabel: 'Site Cookie header',
    advancedSubmit: 'Validate and save',
    tabLibrary: 'Bookmarks',
    tabHistory: 'History',
    markRead: 'Mark read',
    readDone: 'Read',
    savedBookmark: 'Saved',
    addBookmark: 'Save',
    detailSubtitle: 'Isolated session · Visible metadata only',
    lastCheck: 'Last check',
    never: 'Never',
    accountsCount: 'accounts',
  },
} as const;

export function SimulatorView({
  accounts,
  auditLog,
  device,
  locale,
  onChangeDevice,
  onChangeLocale,
  onAddAccount,
  onSetStatus,
  onRefreshAll,
  onDeleteAccount,
  onToggleChapterRead,
  onToggleBookmark,
  onReset,
}: SimulatorViewProps) {
  const t = COPY[locale];
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'library' | 'history'>('library');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualLabel, setManualLabel] = useState('');
  const [manualCookie, setManualCookie] = useState('');
  const [browserModal, setBrowserModal] = useState<BrowserModalState | null>(null);
  const [manualSavedNotice, setManualSavedNotice] = useState<string | null>(null);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) ?? null;

  const nextAvailableSlot: 1 | 2 = useMemo(() => {
    const hasMain = accounts.some((a) => a.id === 'acc_olympus_main');
    return hasMain ? 2 : 1;
  }, [accounts]);

  const sanitizedScreenPayload = useMemo(() => {
    return {
      route: selectedAccount ? `detail:${selectedAccount.id}` : 'home',
      appBar: {
        title: selectedAccount ? selectedAccount.displayName : t.appTitle,
        mergeWithKinoBar: true,
        dense: true,
      },
      accountsIndex: accounts.map((acc) => ({
        id: acc.id,
        siteId: acc.siteId,
        displayName: acc.displayName,
        status: acc.status,
        lastValidatedAt: acc.lastValidatedAt,
        lastErrorCode: acc.lastErrorCode,
      })),
    };
  }, [accounts, selectedAccount, t.appTitle]);

  const payloadString = useMemo(
    () => JSON.stringify(sanitizedScreenPayload, null, 2),
    [sanitizedScreenPayload]
  );

  const leakDetected = useMemo(() => {
    return /nuxt-session|cf_clearance|cookie:|set-cookie|password|secret/i.test(
      payloadString
    );
  }, [payloadString]);

  const openBrowserForConnect = () => {
    const defaultName = nextAvailableSlot === 1 ? 'Lectura principal' : 'Cuenta secundaria';
    setBrowserModal({
      mode: 'connect',
      accountId: null,
      step: 'login',
      labelDraft: defaultName,
    });
  };

  const openBrowserForVerify = (account: SimAccount) => {
    setBrowserModal({
      mode: 'verify',
      accountId: account.id,
      step: 'cloudflare',
      labelDraft: account.displayName,
    });
  };

  const openBrowserForRelogin = (account: SimAccount) => {
    setBrowserModal({
      mode: 'connect',
      accountId: account.id,
      step: 'login',
      labelDraft: account.displayName,
    });
  };

  const handleAdvanceBrowser = () => {
    if (!browserModal) return;
    if (browserModal.step === 'login') {
      setBrowserModal({ ...browserModal, step: 'cloudflare' });
    } else if (browserModal.step === 'cloudflare') {
      setBrowserModal({ ...browserModal, step: 'sso' });
    } else if (browserModal.step === 'sso') {
      if (browserModal.accountId) {
        onSetStatus(
          browserModal.accountId,
          'connected',
          null,
          browserModal.mode === 'verify'
            ? 'Verificación Turnstile completada; sesión conservada.'
            : 'Inicio de sesión renovado en ventana web limpia.'
        );
      } else {
        onAddAccount(nextAvailableSlot, 'browser');
      }
      setBrowserModal(null);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCookie.trim()) return;
    onAddAccount(nextAvailableSlot, 'manual');
    setManualCookie('');
    setManualLabel('');
    setShowAdvanced(false);
    setManualSavedNotice(
      locale === 'en-US'
        ? 'Session validated and stored privately. Input field cleared.'
        : 'Sesión validada y guardada en privado. Campo limpiado.'
    );
    window.setTimeout(() => setManualSavedNotice(null), 4000);
  };

  const primaryAccount = accounts[0] ?? null;

  const renderAccountActions = (account: SimAccount) => {
    const tvFocus =
      device === 'tv' ? 'focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#131720]' : '';
    if (account.status === 'needs_verification') {
      return (
        <button
          type="button"
          onClick={() => openBrowserForVerify(account)}
          className={`inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 ring-1 ring-amber-400/30 transition-colors hover:bg-amber-500/25 ${tvFocus}`}
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          {t.verifyBtn}
        </button>
      );
    }
    if (account.status === 'needs_login') {
      return (
        <button
          type="button"
          onClick={() => openBrowserForRelogin(account)}
          className={`inline-flex items-center gap-1.5 rounded-md bg-orange-500/15 px-2.5 py-1.5 text-xs font-medium text-orange-200 ring-1 ring-orange-400/30 transition-colors hover:bg-orange-500/25 ${tvFocus}`}
        >
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          {t.reloginBtn}
        </button>
      );
    }
    if (account.status === 'site_error') {
      return (
        <button
          type="button"
          onClick={() =>
            onSetStatus(
              account.id,
              'connected',
              null,
              'Sitio recuperado tras reintento manual; la sesión privada nunca se borró.'
            )
          }
          className={`inline-flex items-center gap-1.5 rounded-md bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-200 ring-1 ring-rose-400/30 transition-colors hover:bg-rose-500/25 ${tvFocus}`}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t.retryBtn}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => {
          setSelectedAccountId(account.id);
          setDetailTab('library');
        }}
        className={`inline-flex items-center gap-1 rounded-md bg-[#2563EB]/20 px-2.5 py-1.5 text-xs font-medium text-blue-200 ring-1 ring-[#3B82F6]/35 transition-colors hover:bg-[#2563EB]/30 ${tvFocus}`}
      >
        {t.openBtn}
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Simulador interactivo de Kino
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Prueba las pantallas reales del plugin en celular y TV, con aislamiento por cuenta y auditoría de privacidad en vivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Tipo de pantalla"
            className="inline-flex rounded-lg border border-white/[0.08] bg-[#131720] p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeDevice('phone')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                device === 'phone'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Celular
            </button>
            <button
              type="button"
              onClick={() => onChangeDevice('tv')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                device === 'tv'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Tv className="h-3.5 w-3.5" aria-hidden="true" />
              TV
            </button>
          </div>

          <div
            role="group"
            aria-label="Idioma de Kino"
            className="inline-flex rounded-lg border border-white/[0.08] bg-[#131720] p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeLocale('es')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                locale === 'es'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              es
            </button>
            <button
              type="button"
              onClick={() => onChangeLocale('en-US')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                locale === 'en-US'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              en-US
            </button>
          </div>
        </div>
      </div>

      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        <section className="flex flex-col lg:col-span-7">
          <div
            className={`mx-auto flex w-full flex-1 flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0F131B] shadow-2xl shadow-black/40 transition-all ${
              device === 'phone' ? 'max-w-[420px]' : 'max-w-full'
            }`}
          >
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#131720] px-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedAccount) setSelectedAccountId(null);
                  }}
                  aria-label={selectedAccount ? t.back : t.close}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  {selectedAccount ? (
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <X className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <span className="font-display text-sm font-semibold text-white">
                  {selectedAccount ? selectedAccount.displayName : t.appTitle}
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                {device === 'tv' ? (
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                mergeWithKinoBar
              </span>
            </div>

            <div className={`flex-1 space-y-4 overflow-y-auto p-4 ${device === 'tv' ? 'sm:p-6' : ''}`}>
              {device === 'tv' && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-400/25 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                  <span>{t.tvBanner}</span>
                </div>
              )}

              {manualSavedNotice && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
                  <span>{manualSavedNotice}</span>
                </div>
              )}

              {selectedAccount ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-semibold text-white">
                          {selectedAccount.displayName}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-400">{t.detailSubtitle}</p>
                      </div>
                      <StatusLabel status={selectedAccount.status} locale={locale} />
                    </div>
                  </div>

                  <div className="flex border-b border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setDetailTab('library')}
                      className={`relative px-4 py-2.5 text-xs font-medium transition-colors ${
                        detailTab === 'library'
                          ? 'text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t.tabLibrary} ({selectedAccount.library.length})
                      {detailTab === 'library' && (
                        <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563EB]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('history')}
                      className={`relative px-4 py-2.5 text-xs font-medium transition-colors ${
                        detailTab === 'history'
                          ? 'text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t.tabHistory} ({selectedAccount.history.length})
                      {detailTab === 'history' && (
                        <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563EB]" />
                      )}
                    </button>
                  </div>

                  {detailTab === 'library' ? (
                    <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#131720]">
                      {selectedAccount.library.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 p-3.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-100">
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {item.type === 'comic' ? 'Cómic' : 'Novela'} · #{item.id}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(selectedAccount.id, item.id)}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              item.bookmarked
                                ? 'bg-[#2563EB]/20 text-blue-200 ring-1 ring-[#3B82F6]/35 hover:bg-[#2563EB]/30'
                                : 'bg-white/[0.04] text-slate-300 ring-1 ring-white/10 hover:bg-white/[0.08]'
                            }`}
                          >
                            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.bookmarked ? t.savedBookmark : t.addBookmark}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#131720]">
                      {selectedAccount.history.map((item) => (
                        <div
                          key={item.chapterId}
                          className="flex items-center justify-between gap-3 p-3.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-100">
                              {item.seriesTitle}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {item.chapterName}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onToggleChapterRead(selectedAccount.id, item.chapterId)
                            }
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              item.markedRead
                                ? 'bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/30'
                                : 'bg-white/[0.04] text-slate-300 ring-1 ring-white/10 hover:bg-white/[0.08]'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.markedRead ? t.readDone : t.markRead}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div
                    className={`rounded-lg border border-white/[0.08] bg-[#131720] p-4 ${
                      device === 'tv' ? 'ring-1 ring-[#3B82F6]/30' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/15 text-[#60A5FA]">
                        <Bookmark className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="font-display text-sm font-semibold text-white">
                            OlympusScan
                          </h2>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {accounts.length} {t.accountsCount}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">{t.adapterSub}</p>
                      </div>
                    </div>

                    <div className="mt-3.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={openBrowserForConnect}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#131720]"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t.connectBtn}
                      </button>
                      <button
                        type="button"
                        onClick={onRefreshAll}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.07] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        {t.refreshBtn}
                      </button>
                    </div>
                  </div>

                  {accounts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/[0.12] bg-[#131720]/60 px-5 py-8 text-center">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.05] text-slate-400">
                        <Lock className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <h3 className="mt-3 font-display text-sm font-semibold text-slate-100">
                        {t.emptyTitle}
                      </h3>
                      <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                        {t.emptyText}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {accounts.map((account) => {
                        const confirming = confirmDeleteId === account.id;
                        return (
                          <div
                            key={account.id}
                            className="rounded-lg border border-white/[0.08] bg-[#131720] p-3.5 transition-colors hover:border-white/[0.14]"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-white">
                                  {account.displayName}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  {account.id}
                                </p>
                              </div>
                              <StatusLabel status={account.status} locale={locale} />
                            </div>

                            {account.lastErrorCode && (
                              <p className="mt-2 rounded-md bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                                código: {account.lastErrorCode}
                              </p>
                            )}

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                              {renderAccountActions(account)}
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteId(confirming ? null : account.id)
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                {t.deleteBtn}
                              </button>
                            </div>

                            {confirming && (
                              <div className="mt-3 rounded-md border border-rose-500/25 bg-rose-500/10 p-3">
                                <p className="text-xs font-semibold text-rose-200">
                                  {t.confirmDeleteTitle}
                                </p>
                                <p className="mt-1 text-xs text-rose-200/80">
                                  {t.confirmDeleteBody}
                                </p>
                                <div className="mt-2.5 flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteAccount(account.id);
                                      setConfirmDeleteId(null);
                                      if (selectedAccountId === account.id) {
                                        setSelectedAccountId(null);
                                      }
                                    }}
                                    className="rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
                                  >
                                    {t.confirmDeleteAction}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-md px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/[0.08]"
                                  >
                                    {t.cancel}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((v) => !v)}
                      className="text-xs font-medium text-slate-400 underline-offset-4 transition-colors hover:text-slate-200 hover:underline"
                    >
                      {t.advancedToggle}
                    </button>

                    {showAdvanced && (
                      <form
                        onSubmit={handleManualSubmit}
                        className="mt-3 space-y-3 rounded-lg border border-white/[0.08] bg-[#131720] p-4"
                      >
                        <div>
                          <h3 className="text-xs font-semibold text-slate-100">
                            {t.advancedTitle}
                          </h3>
                          <p className="mt-1 text-xs text-slate-400">{t.advancedNote}</p>
                        </div>

                        <label className="block">
                          <span className="text-[11px] font-medium text-slate-300">
                            {t.advancedNameLabel}
                          </span>
                          <input
                            type="text"
                            value={manualLabel}
                            onChange={(e) => setManualLabel(e.target.value)}
                            placeholder="Ej. Lectura noche"
                            className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0B0E14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
                          />
                        </label>

                        <label className="block">
                          <span className="text-[11px] font-medium text-slate-300">
                            {t.advancedCookieLabel}
                          </span>
                          <input
                            type="password"
                            autoComplete="off"
                            value={manualCookie}
                            onChange={(e) => setManualCookie(e.target.value)}
                            placeholder="Campo oculto (secret: true en Kino)"
                            className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0B0E14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
                          />
                        </label>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowAdvanced(false)}
                            className="rounded-md px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06]"
                          >
                            {t.cancel}
                          </button>
                          <button
                            type="submit"
                            className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B82F6]"
                          >
                            {t.advancedSubmit}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-xl border border-white/[0.08] bg-[#131720] p-5">
            <h2 className="font-display text-sm font-semibold text-white">
              Probar escenarios reales
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Dispara los mismos cambios de estado que el plugin maneja en celular y TV.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onAddAccount(1, 'browser')}
                className="rounded-lg border border-white/[0.08] bg-[#1A202C]/70 px-3 py-2.5 text-left text-xs font-medium text-slate-100 transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1A202C]"
              >
                Conectar cuenta 1
                <span className="mt-0.5 block font-normal text-slate-400">
                  Ventana limpia + SSO
                </span>
              </button>

              <button
                type="button"
                onClick={() => onAddAccount(2, 'browser')}
                className="rounded-lg border border-white/[0.08] bg-[#1A202C]/70 px-3 py-2.5 text-left text-xs font-medium text-slate-100 transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1A202C]"
              >
                Agregar cuenta 2
                <span className="mt-0.5 block font-normal text-slate-400">
                  Sesión totalmente aislada
                </span>
              </button>

              <button
                type="button"
                disabled={!primaryAccount}
                onClick={() =>
                  primaryAccount &&
                  onSetStatus(
                    primaryAccount.id,
                    'needs_verification',
                    'cloudflare_challenge',
                    'Cloudflare devolvió 403 con cf-mitigated. Se conserva la sesión privada.'
                  )
                }
                className="rounded-lg border border-amber-400/20 bg-amber-500/5 px-3 py-2.5 text-left text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Vencer Cloudflare (403)
                <span className="mt-0.5 block font-normal text-amber-200/70">
                  Solo pide verificar
                </span>
              </button>

              <button
                type="button"
                disabled={!primaryAccount}
                onClick={() =>
                  primaryAccount &&
                  onSetStatus(
                    primaryAccount.id,
                    'needs_login',
                    'auth_required',
                    'Nuxt devolvió 401 Unauthorized. Pide iniciar sesión otra vez.'
                  )
                }
                className="rounded-lg border border-orange-400/20 bg-orange-500/5 px-3 py-2.5 text-left text-xs font-medium text-orange-200 transition-colors hover:bg-orange-500/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Vencer sesión (401)
                <span className="mt-0.5 block font-normal text-orange-200/70">
                  Nuxt JSON Unauthorized
                </span>
              </button>

              <button
                type="button"
                disabled={!primaryAccount}
                onClick={() =>
                  primaryAccount &&
                  onSetStatus(
                    primaryAccount.id,
                    'site_error',
                    'site_unavailable',
                    'HTTP 502 temporal. La sesión privada se mantiene intacta.'
                  )
                }
                className="rounded-lg border border-rose-400/20 bg-rose-500/5 px-3 py-2.5 text-left text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Error del sitio (502)
                <span className="mt-0.5 block font-normal text-rose-200/70">
                  Conserva la sesión
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedAccountId(null);
                  setConfirmDeleteId(null);
                  onReset();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-transparent px-3 py-2.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.05]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Restablecer
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col rounded-xl border border-white/[0.08] bg-[#131720] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-white">
                Auditoría de privacidad en vivo
              </h2>
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium ${
                  leakDetected ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {leakDetected ? 'Revisar fuga' : '0 secretos expuestos'}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-white/[0.06] bg-[#0B0E14] p-3">
                <p className="font-mono text-[11px] text-slate-400">accounts_index_v1</p>
                <p className="mt-1 text-xs text-slate-200 tabular-nums">
                  {accounts.length} fichas visibles
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-[#0B0E14] p-3">
                <p className="font-mono text-[11px] text-slate-400">session_v1:&lt;id&gt;</p>
                <p className="mt-1 text-xs text-slate-200 tabular-nums">
                  {accounts.filter((a) => a.hasPrivateSession).length} aisladas (ocultas)
                </p>
              </div>
            </div>

            <div className="mt-3 flex-1 overflow-hidden rounded-lg border border-white/[0.06] bg-[#0B0E14]">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
                <span className="font-mono text-[11px] text-slate-400">
                  Árbol de pantalla saneado
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {accounts.map((a) => getStatusLabel(a.status, locale)).slice(0, 1).join('') || 'sin cuentas'}
                </span>
              </div>
              <pre className="max-h-44 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {payloadString}
              </pre>
            </div>

            <div className="mt-3 space-y-1.5">
              <p className="text-[11px] font-medium text-slate-400">
                Actividad reciente (valores sensibles redactados)
              </p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                {auditLog.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-2 rounded-md bg-white/[0.02] px-2.5 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-200">{entry.action}</span>
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span className="text-slate-400">{entry.result}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                      {entry.timestamp}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {browserModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ventana web de Kino"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-white/[0.12] bg-[#131720] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0F131B] px-4 py-3">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
                <span className="font-mono text-xs text-slate-200">
                  {browserModal.step === 'sso'
                    ? 'zonaolympus.unlimitedcalculators.com'
                    : 'olympusxyz.com'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setBrowserModal(null)}
                aria-label="Cerrar ventana web"
                className="rounded-md p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Lock className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>
                  {browserModal.mode === 'verify'
                    ? 'Reutiliza la sesión de esta cuenta para completar la verificación.'
                    : 'Cookie jar limpio: la otra cuenta no se cierra ni se mezcla.'}
                </span>
              </div>

              {browserModal.step === 'login' && (
                <div className="space-y-3 rounded-lg border border-white/[0.08] bg-[#0B0E14] p-4">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Paso 1 de 3 · Inicio de sesión en el sitio real
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Aquí la persona escribe su correo y contraseña directamente en OlympusScan. El plugin nunca lee ni guarda la contraseña.
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    Etiqueta simulada: {browserModal.labelDraft}
                  </p>
                </div>
              )}

              {browserModal.step === 'cloudflare' && (
                <div className="space-y-3 rounded-lg border border-amber-400/25 bg-amber-500/10 p-4">
                  <h3 className="font-display text-sm font-semibold text-amber-100">
                    {browserModal.mode === 'verify'
                      ? 'Verificación Turnstile'
                      : 'Paso 2 de 3 · Verificación Turnstile'}
                  </h3>
                  <p className="text-xs leading-relaxed text-amber-100/80">
                    Host autorizado: <code className="font-mono">challenges.cloudflare.com</code>. Cuando el sitio termina el chequeo, Kino continúa automáticamente.
                  </p>
                </div>
              )}

              {browserModal.step === 'sso' && (
                <div className="space-y-3 rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-4">
                  <h3 className="font-display text-sm font-semibold text-emerald-100">
                    Paso 3 de 3 · Sincronización SSO y validación
                  </h3>
                  <p className="text-xs leading-relaxed text-emerald-100/80">
                    Valida <code className="font-mono">/api/user</code>, ejecuta <code className="font-mono">/api/sso/code</code> → <code className="font-mono">/api/sso/consume</code> y guarda las cookies solo en <code className="font-mono">session_v1:&lt;id&gt;</code>.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBrowserModal(null)}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceBrowser}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#3B82F6]"
                >
                  {browserModal.step === 'sso'
                    ? 'Guardar sesión aislada'
                    : 'Continuar paso'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
