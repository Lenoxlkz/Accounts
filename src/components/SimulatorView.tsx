import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  Globe,
  Heart,
  Home,
  KeyRound,
  Lock,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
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
import { StatusLabel } from './StatusLabel';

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

type SimTab = 'home' | 'site' | 'settings';
type SiteSubTab = 'catalog' | 'bookmarks' | 'likes' | 'history';
type SimSiteId = 'olympusscan';

interface SimSeries {
  id: number;
  title: string;
  type: 'comic' | 'novel';
  chapters: number;
  status: string;
  genre: string;
}

const HOME_PAGE_2: SimSeries[] = [
  { id: 2210, title: 'Crónicas de la Torre Gris', type: 'comic', chapters: 88, status: 'Activo', genre: 'Fantasía' },
  { id: 3045, title: 'Espada del Eclipse', type: 'comic', chapters: 18, status: 'Activo', genre: 'Artes marciales' },
];

const CATALOG_PAGE_2: SimSeries[] = [
  { id: 2210, title: 'Crónicas de la Torre Gris', type: 'comic', chapters: 88, status: 'Activo', genre: 'Fantasía' },
  { id: 3045, title: 'Espada del Eclipse', type: 'comic', chapters: 18, status: 'Activo', genre: 'Artes marciales' },
  { id: 7290, title: 'Torre del retorno', type: 'novel', chapters: 112, status: 'Activo', genre: 'Reencarnación' },
];

const SIM_SITES: Record<SimSiteId, { id: SimSiteId; name: string; short: string; host: string; catalog: SimSeries[] }> = {
  olympusscan: {
    id: 'olympusscan',
    name: 'OlympusScan',
    short: 'Olympus',
    host: 'olympusxyz.com · zonaolympus.unlimitedcalculators.com',
    catalog: [
      { id: 11, title: 'Academia de la Ascensión', type: 'comic', chapters: 199, status: 'Activo', genre: 'Acción' },
      { id: 1772, title: 'Oda de los Valientes', type: 'comic', chapters: 24, status: 'Activo', genre: 'Fantasía' },
      { id: 4102, title: 'El lector omnisciente', type: 'comic', chapters: 234, status: 'Activo', genre: 'Sistema' },
      { id: 5831, title: 'Solo Leveling: Ragnarok', type: 'comic', chapters: 41, status: 'Activo', genre: 'Acción' },
    ],
  },
};

function LoadMoreButton({
  hasMore,
  onLoadMore,
  locale,
}: {
  hasMore: boolean;
  onLoadMore: () => void;
  locale: LocaleMode;
}) {
  if (hasMore) {
    return (
      <button
        type="button"
        onClick={onLoadMore}
        className="w-full rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.08]"
      >
        {locale === 'en-US' ? 'Load more content' : 'Cargar más contenido'}
      </button>
    );
  }
  return (
    <button
      type="button"
      disabled
      className="w-full cursor-default rounded-lg border border-white/[0.05] bg-transparent px-3 py-2 text-xs font-medium text-slate-500"
    >
      {locale === 'en-US' ? 'Nothing more to show' : 'No hay más que mostrar'}
    </button>
  );
}

export function SimulatorView({
  accounts,
  auditLog,
  device,
  locale,
  onChangeDevice,
  onChangeLocale,
  onAddAccount,
  onSetStatus,
  onDeleteAccount,
  onToggleChapterRead,
  onToggleBookmark,
  onReset,
}: SimulatorViewProps) {
  const [activeSiteId, setActiveSiteId] = useState<SimSiteId>('olympusscan');
  const [activeTab, setActiveTab] = useState<SimTab>('home');
  const [siteSubTab, setSiteSubTab] = useState<SiteSubTab>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedSeries, setSelectedSeries] = useState<SimSeries | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<number | null>(null);
  const [likedSeries, setLikedSeries] = useState<Record<number, boolean>>({});
  const [showSiteModal, setShowSiteModal] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualCookie, setManualCookie] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [switchBanner, setSwitchBanner] = useState<string | null>(null);
  const [browserModal, setBrowserModal] = useState<{ mode: 'connect' | 'verify' | 'reader'; accountId: string | null; title: string } | null>(null);
  const [homePage, setHomePage] = useState<1 | 2>(1);
  const [catalogPage, setCatalogPage] = useState<1 | 2>(1);
  const [bookmarksPage, setBookmarksPage] = useState<1 | 2>(1);
  const [historyPage, setHistoryPage] = useState<1 | 2>(1);
  const [chaptersPage, setChaptersPage] = useState<1 | 2>(1);

  const site = SIM_SITES[activeSiteId];
  const primaryAccount = accounts[0] ?? null;

  const homeItems = useMemo(
    () => (homePage === 2 ? [...site.catalog, ...HOME_PAGE_2] : site.catalog),
    [site.catalog, homePage]
  );

  const allCatalogItems = useMemo(
    () => (catalogPage === 2 ? [...site.catalog, ...CATALOG_PAGE_2] : site.catalog),
    [site.catalog, catalogPage]
  );

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCatalogItems.filter((s) => {
      if (selectedGenre && s.genre !== selectedGenre) return false;
      if (q && !s.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allCatalogItems, searchQuery, selectedGenre]);

  const genres = useMemo(() => [...new Set(allCatalogItems.map((s) => s.genre))], [allCatalogItems]);

  const visibleBookmarks = useMemo(() => {
    if (!primaryAccount) return [];
    if (bookmarksPage === 2) {
      return [
        ...primaryAccount.library,
        { id: 9102, slug: 'cronicas-de-la-torre-gris', title: 'Crónicas de la Torre Gris', type: 'comic' as const, coverUrl: '', updatedAt: '', bookmarked: true },
      ];
    }
    return primaryAccount.library;
  }, [primaryAccount, bookmarksPage]);

  const visibleLikes = useMemo(() => {
    if (!primaryAccount) return [];
    const pool = [...site.catalog, ...CATALOG_PAGE_2];
    const seen = new Set<number>();
    return pool.filter((s) => {
      if (!likedSeries[s.id] || seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [primaryAccount, site.catalog, likedSeries]);

  const visibleHistory = useMemo(() => {
    if (!primaryAccount) return [];
    if (historyPage === 2) {
      return [
        ...primaryAccount.history,
        { chapterId: 66102, seriesId: 1772, seriesSlug: 'oda-de-los-valientes', seriesTitle: 'Oda de los Valientes', chapterName: 'Capítulo 24', type: 'comic' as const, readAt: '2026-12-18T11:00:00Z', markedRead: true },
      ];
    }
    return primaryAccount.history;
  }, [primaryAccount, historyPage]);

  const resetPagination = () => {
    setHomePage(1);
    setCatalogPage(1);
    setBookmarksPage(1);
    setHistoryPage(1);
    setChaptersPage(1);
  };

  // Al cambiar/recargar el sitio se borra TODO el estado visual/caché del sitio anterior,
  // pero las cookies/cuentas guardadas permanecen intactas.
  const handleSwitchSite = (nextSiteId: SimSiteId) => {
    setActiveSiteId(nextSiteId);
    setSelectedSeries(null);
    setSelectedChapter(null);
    setSearchQuery('');
    setSelectedGenre('');
    setLikedSeries({});
    resetPagination();
    setSiteSubTab('catalog');
    setActiveTab('site');
    setShowSiteModal(false);
    setSwitchBanner(
      `Vista de ${SIM_SITES[nextSiteId].name} reiniciada: caché limpiada y cookies conservadas (${accounts.filter((a) => a.hasPrivateSession).length}).`
    );
    window.setTimeout(() => setSwitchBanner(null), 4000);
  };

  const sanitizedTree = useMemo(
    () => ({
      tab: activeTab,
      activeSiteId,
      route: selectedChapter ? 'reader' : selectedSeries ? 'series' : 'tabs',
      searchQuery,
      appBar: { mergeWithKinoBar: true, dense: true },
      navigationBar: ['home', 'site', 'settings'],
      storedCookiesPreserved: accounts.filter((a) => a.hasPrivateSession).length,
    }),
    [activeTab, activeSiteId, selectedSeries, selectedChapter, searchQuery, accounts]
  );

  const payloadString = useMemo(() => JSON.stringify(sanitizedTree, null, 2), [sanitizedTree]);

  const openTitle =
    selectedChapter !== null
      ? `Cap. ${selectedChapter}`
      : selectedSeries
        ? selectedSeries.title
        : activeTab === 'home'
          ? locale === 'en-US' ? 'Home' : 'Inicio'
          : activeTab === 'site'
            ? site.name
            : locale === 'en-US' ? 'Settings' : 'Configuración';

  const handleBackOrClose = () => {
    if (selectedChapter !== null) setSelectedChapter(null);
    else if (selectedSeries) setSelectedSeries(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Simulador interactivo de Kino
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Prueba la nueva Tab Bar (Inicio, sitio actual con modal de cambio y Ajustes), el catálogo accesible y el borrado limpio al cambiar de sitio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#131720] p-0.5">
            <button
              type="button"
              onClick={() => onChangeDevice('phone')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${device === 'phone' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Celular
            </button>
            <button
              type="button"
              onClick={() => onChangeDevice('tv')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${device === 'tv' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <Tv className="h-3.5 w-3.5" aria-hidden="true" />
              TV
            </button>
          </div>
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#131720] p-0.5">
            <button
              type="button"
              onClick={() => onChangeLocale('es')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${locale === 'es' ? 'bg-white/10 text-white' : 'text-slate-400'}`}
            >
              es
            </button>
            <button
              type="button"
              onClick={() => onChangeLocale('en-US')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${locale === 'en-US' ? 'bg-white/10 text-white' : 'text-slate-400'}`}
            >
              en-US
            </button>
          </div>
        </div>
      </div>

      <div className="grid w-full min-w-0 items-stretch gap-6 lg:grid-cols-12">
        <section className="flex min-w-0 flex-col lg:col-span-7">
          <div
            className={`mx-auto flex w-full min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0F131B] shadow-2xl shadow-black/40 ${device === 'phone' ? 'max-w-[430px] min-h-[600px]' : 'max-w-full min-h-[540px]'}`}
          >
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#131720] px-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleBackOrClose}
                  aria-label="Volver o cerrar"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.06] hover:text-white"
                >
                  {selectedSeries || selectedChapter !== null ? (
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <X className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <span className="truncate font-display text-sm font-semibold text-white">
                  {openTitle}
                </span>
              </div>

              {!selectedSeries && selectedChapter === null && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowSiteModal(true)}
                    title="Cambiar sitio"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-blue-200 hover:bg-white/[0.06]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Sitio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {}}
                    aria-label="Actualizar"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.06]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
              {device === 'tv' && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>La ventana web en TV es experimental.</span>
                </div>
              )}

              {switchBanner && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{switchBanner}</span>
                </div>
              )}

              {selectedChapter !== null && selectedSeries ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720] p-4">
                    <p className="text-sm font-semibold text-white">
                      {selectedSeries.title} · Capítulo {selectedChapter}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setBrowserModal({ mode: 'reader', accountId: primaryAccount?.id ?? null, title: `${selectedSeries.title} · Cap. ${selectedChapter}` })}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B82F6]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Leer en ventana web
                      </button>
                      <button
                        type="button"
                        onClick={() => primaryAccount && onToggleChapterRead(primaryAccount.id, primaryAccount.history[0]?.chapterId ?? 90124)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Marcar leído
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720]/70 p-4 text-xs leading-relaxed text-slate-300">
                    Si el sitio hidrata las páginas mediante su propio lector JS (por ejemplo placeholders <code className="font-mono">/cp/cp-*.jpg</code>), el botón <strong className="text-white">Leer en ventana web</strong> abre el capítulo directo con las cookies aisladas de tu cuenta.
                  </div>
                </div>
              ) : selectedSeries ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720] p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#2563EB]/30 to-[#0B0E14] text-blue-200 ring-1 ring-white/10">
                        <BookOpen className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-sm font-semibold text-white">{selectedSeries.title}</h2>
                        <p className="mt-1 text-xs text-slate-400">{selectedSeries.genre} · {selectedSeries.status} · {selectedSeries.chapters} caps.</p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => primaryAccount && onToggleBookmark(primaryAccount.id, primaryAccount.library[0]?.id ?? 4102)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#2563EB]/20 px-2.5 py-1 text-xs font-medium text-blue-200 ring-1 ring-[#3B82F6]/30"
                          >
                            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                            Favorito
                          </button>
                          <button
                            type="button"
                            onClick={() => setLikedSeries((p) => ({ ...p, [selectedSeries.id]: !p[selectedSeries.id] }))}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ${likedSeries[selectedSeries.id] ? 'bg-rose-500/20 text-rose-200 ring-rose-400/35' : 'bg-white/[0.04] text-slate-300 ring-white/10'}`}
                          >
                            <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                            {likedSeries[selectedSeries.id] ? 'Te gusta' : 'Me gusta'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-slate-300">Capítulos</p>
                  <div className="space-y-2">
                    {(chaptersPage === 2
                      ? [
                          selectedSeries.chapters,
                          Math.max(1, selectedSeries.chapters - 1),
                          Math.max(1, selectedSeries.chapters - 2),
                          Math.max(1, selectedSeries.chapters - 3),
                          Math.max(1, selectedSeries.chapters - 4),
                        ]
                      : [
                          selectedSeries.chapters,
                          Math.max(1, selectedSeries.chapters - 1),
                          Math.max(1, selectedSeries.chapters - 2),
                        ]
                    ).map((num) => (
                      <div key={num} className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#131720] px-3.5 py-2.5">
                        <span className="text-xs font-medium text-slate-100">Capítulo {num}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setBrowserModal({
                              mode: 'reader',
                              accountId: primaryAccount?.id ?? null,
                              title: `${selectedSeries.title} · Capítulo ${num}`,
                            })
                          }
                          className="rounded-md bg-[#2563EB] px-3 py-1 text-xs font-medium text-white hover:bg-[#3B82F6]"
                        >
                          Leer
                        </button>
                      </div>
                    ))}
                  </div>
                  <LoadMoreButton
                    hasMore={chaptersPage === 1}
                    onLoadMore={() => setChaptersPage(2)}
                    locale={locale}
                  />
                </div>
              ) : activeTab === 'home' ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-sm font-semibold text-white">{site.name}</p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {primaryAccount ? `${primaryAccount.displayName}` : 'Navegación pública · Sin cuenta'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSiteModal(true)}
                        className="rounded-md border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                      >
                        Cambiar sitio
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('site')}
                        className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B82F6]"
                      >
                        Explorar catálogo
                      </button>
                      {!primaryAccount && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('settings')}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
                        >
                          Conectar cuenta
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-slate-300">Capítulos recientes en {site.name}</p>
                  <div className={`grid gap-2.5 ${device === 'tv' ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {homeItems.map((item) => (
                      <div key={item.id} className="flex flex-col rounded-lg border border-white/[0.08] bg-[#131720] p-2.5">
                        <div className="flex h-20 items-center justify-center rounded-md bg-gradient-to-br from-[#2563EB]/25 to-[#0B0E14] text-blue-200/80">
                          <Bookmark className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <p className="mt-2 line-clamp-2 text-xs font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">Cap. {item.chapters}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setChaptersPage(1);
                            setSelectedSeries(item);
                          }}
                          className="mt-2 rounded-md bg-white/[0.06] py-1 text-[11px] font-medium text-slate-100 hover:bg-white/[0.12]"
                        >
                          Abrir
                        </button>
                      </div>
                    ))}
                  </div>
                  <LoadMoreButton
                    hasMore={homePage === 1}
                    onLoadMore={() => setHomePage(2)}
                    locale={locale}
                  />
                </div>
              ) : activeTab === 'site' ? (
                <div className="space-y-3">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-semibold text-white">{site.name}</p>
                      <p className="truncate text-[11px] text-slate-400">{site.host}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSiteModal(true)}
                      className="shrink-0 rounded-md border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                    >
                      Cambiar sitio
                    </button>
                  </div>

                  <div className="flex overflow-x-auto border-b border-white/[0.08]">
                    {([
                      ['catalog', 'Catálogo'],
                      ['bookmarks', 'Favoritos'],
                      ['likes', 'Me gusta'],
                      ['history', 'Historial'],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSiteSubTab(key)}
                        className={`relative shrink-0 px-3 py-2 text-xs font-medium ${siteSubTab === key ? 'text-white' : 'text-slate-400 hover:text-slate-200'}`}
                      >
                        {label}
                        {siteSubTab === key && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563EB]" />}
                      </button>
                    ))}
                  </div>

                  {siteSubTab === 'catalog' ? (
                    <div className="space-y-3">
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Buscar serie..."
                            className="w-full rounded-md border border-white/[0.1] bg-[#0B0E14] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedGenre('')}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${!selectedGenre ? 'bg-[#2563EB] text-white' : 'bg-white/[0.05] text-slate-300'}`}
                        >
                          Todos
                        </button>
                        {genres.map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setSelectedGenre(g)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${selectedGenre === g ? 'bg-[#2563EB] text-white' : 'bg-white/[0.05] text-slate-300'}`}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                      <div className={`grid gap-2.5 ${device === 'tv' ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {filteredCatalog.map((item) => (
                          <div key={item.id} className="flex flex-col rounded-lg border border-white/[0.08] bg-[#131720] p-2.5">
                            <p className="line-clamp-2 text-xs font-semibold text-white">{item.title}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400">{item.genre} · {item.chapters} caps.</p>
                            <button
                              type="button"
                              onClick={() => {
                                setChaptersPage(1);
                                setSelectedSeries(item);
                              }}
                              className="mt-2 rounded-md bg-[#2563EB]/20 py-1 text-[11px] font-medium text-blue-200 hover:bg-[#2563EB]/30"
                            >
                              Abrir serie
                            </button>
                          </div>
                        ))}
                      </div>
                      <LoadMoreButton
                        hasMore={catalogPage === 1}
                        onLoadMore={() => setCatalogPage(2)}
                        locale={locale}
                      />
                    </div>
                  ) : siteSubTab === 'bookmarks' ? (
                    !primaryAccount ? (
                      <div className="rounded-lg border border-dashed border-white/[0.12] p-6 text-center">
                        <Lock className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
                        <p className="mt-2 text-xs font-semibold text-slate-200">Conecta tu cuenta</p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('settings')}
                          className="mt-3 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          Ir a Ajustes
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {visibleBookmarks.map((b) => (
                          <div key={b.id} className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#131720] px-3 py-2.5">
                            <div>
                              <p className="text-xs font-semibold text-white">{b.title}</p>
                              <p className="text-[11px] text-slate-400">Favorito de {primaryAccount.displayName}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setChaptersPage(1);
                                setSelectedSeries({ id: b.id, title: b.title, type: b.type, chapters: 40, status: 'Activo', genre: 'Acción' });
                              }}
                              className="rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-100"
                            >
                              Abrir
                            </button>
                          </div>
                        ))}
                        <LoadMoreButton
                          hasMore={bookmarksPage === 1}
                          onLoadMore={() => setBookmarksPage(2)}
                          locale={locale}
                        />
                      </div>
                    )
                  ) : siteSubTab === 'likes' ? (
                    !primaryAccount ? (
                      <div className="rounded-lg border border-dashed border-white/[0.12] p-6 text-center">
                        <Lock className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
                        <p className="mt-2 text-xs font-semibold text-slate-200">Conecta tu cuenta</p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('settings')}
                          className="mt-3 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          Ir a Ajustes
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[11px] leading-relaxed text-slate-400">
                          OlympusScan no expone una lista remota de Me gusta; Kino guarda aquí por cuenta los títulos que marcas o abres con Me gusta.
                        </p>
                        {visibleLikes.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-white/[0.12] p-6 text-center">
                            <Heart className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
                            <p className="mt-2 text-xs font-semibold text-slate-200">Sin Me gusta aún</p>
                            <p className="mt-1 text-[11px] text-slate-400">Entra a cualquier serie del catálogo y toca Me gusta.</p>
                          </div>
                        ) : (
                          <>
                            {visibleLikes.map((s) => (
                              <div key={s.id} className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#131720] px-3 py-2.5">
                                <div>
                                  <p className="text-xs font-semibold text-white">{s.title}</p>
                                  <p className="text-[11px] text-slate-400">Me gusta de {primaryAccount.displayName}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setChaptersPage(1);
                                    setSelectedSeries(s);
                                  }}
                                  className="rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-100"
                                >
                                  Abrir
                                </button>
                              </div>
                            ))}
                            <LoadMoreButton
                              hasMore={false}
                              onLoadMore={() => {}}
                              locale={locale}
                            />
                          </>
                        )}
                      </div>
                    )
                  ) : !primaryAccount ? (
                    <div className="rounded-lg border border-dashed border-white/[0.12] p-6 text-center">
                      <p className="text-xs text-slate-400">Conecta tu cuenta en Ajustes para ver tu historial.</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleHistory.map((h) => (
                        <div key={h.chapterId} className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#131720] px-3 py-2.5">
                          <div>
                            <p className="text-xs font-semibold text-white">{h.seriesTitle}</p>
                            <p className="text-[11px] text-slate-400">{h.type === 'novel' ? 'Novela' : 'Cómic'} · {h.chapterName}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setChaptersPage(1);
                              setSelectedSeries({ id: h.seriesId, title: h.seriesTitle, type: h.type, chapters: 40, status: 'Activo', genre: 'Acción' });
                            }}
                            className="rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-100"
                          >
                            Abrir
                          </button>
                        </div>
                      ))}
                      <LoadMoreButton
                        hasMore={historyPage === 1}
                        onLoadMore={() => setHistoryPage(2)}
                        locale={locale}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg border border-white/[0.08] bg-[#131720] p-3.5">
                    <p className="text-sm font-semibold text-white">{site.name}</p>
                    <p className="mt-0.5 text-xs text-slate-400">Sesiones aisladas en este aparato (storageLarge)</p>
                    <button
                      type="button"
                      onClick={() => setBrowserModal({ mode: 'connect', accountId: null, title: `Iniciar sesión · ${site.name}` })}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B82F6]"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Conectar cuenta
                    </button>
                  </div>

                  {accounts.map((acc) => (
                    <div key={acc.id} className="rounded-lg border border-white/[0.08] bg-[#131720] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-white">{acc.displayName}</p>
                        <StatusLabel status={acc.status} locale={locale} />
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        {acc.status === 'needs_verification' ? (
                          <button
                            type="button"
                            onClick={() => setBrowserModal({ mode: 'verify', accountId: acc.id, title: 'Verificación Cloudflare' })}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                            Verificar
                          </button>
                        ) : acc.status === 'needs_login' ? (
                          <button
                            type="button"
                            onClick={() => setBrowserModal({ mode: 'connect', accountId: acc.id, title: 'Iniciar sesión' })}
                            className="inline-flex items-center gap-1 rounded-md bg-orange-500/15 px-2.5 py-1 text-xs font-medium text-orange-200"
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            Iniciar sesión
                          </button>
                        ) : acc.status === 'site_error' ? (
                          <button
                            type="button"
                            onClick={() => onSetStatus(acc.id, 'connected', null, 'Sitio recuperado; sesión intacta.')}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-200"
                          >
                            Reintentar
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">Activa para catálogo y favoritos</span>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(confirmDeleteId === acc.id ? null : acc.id)}
                          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Eliminar
                        </button>
                      </div>
                      {confirmDeleteId === acc.id && (
                        <div className="mt-2.5 flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteAccount(acc.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Sí, eliminar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-xs text-slate-300"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="text-xs text-slate-400 hover:text-slate-200"
                  >
                    Opciones avanzadas (respaldo manual)
                  </button>
                  {showAdvanced && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!manualCookie.trim()) return;
                        onAddAccount(accounts.length === 0 ? 1 : 2, 'manual');
                        setManualCookie('');
                        setShowAdvanced(false);
                      }}
                      className="space-y-2 rounded-lg border border-white/[0.08] bg-[#131720] p-3"
                    >
                      <input
                        type="password"
                        value={manualCookie}
                        onChange={(e) => setManualCookie(e.target.value)}
                        placeholder="Encabezado Cookie (oculto)"
                        className="w-full rounded-md border border-white/[0.1] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-slate-100"
                      />
                      <button type="submit" className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white">
                        Validar y guardar
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            <nav aria-label="Tab Bar de Kino" className="grid h-14 shrink-0 grid-cols-3 border-t border-white/[0.08] bg-[#131720]">
              {([
                { key: 'home', label: locale === 'en-US' ? 'Home' : 'Inicio', Icon: Home },
                { key: 'site', label: site.short, Icon: Bookmark },
                { key: 'settings', label: locale === 'en-US' ? 'Settings' : 'Ajustes', Icon: Settings },
              ] as const).map(({ key, label, Icon }) => {
                const active = activeTab === key && !selectedSeries && selectedChapter === null;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setActiveTab(key);
                      setSelectedSeries(null);
                      setSelectedChapter(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${active ? 'text-[#60A5FA]' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </section>

        <aside className="flex min-w-0 flex-col gap-5 lg:col-span-5">
          <div className="min-w-0 rounded-xl border border-white/[0.08] bg-[#131720] p-5">
            <h2 className="font-display text-sm font-semibold text-white">Probar escenarios</h2>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => onAddAccount(1, 'browser')} className="rounded-lg border border-white/[0.08] bg-[#1A202C]/70 px-3 py-2 text-left text-xs font-medium text-slate-100 hover:border-[#3B82F6]/50">
                Conectar cuenta 1
              </button>
              <button type="button" onClick={() => onAddAccount(2, 'browser')} className="rounded-lg border border-white/[0.08] bg-[#1A202C]/70 px-3 py-2 text-left text-xs font-medium text-slate-100 hover:border-[#3B82F6]/50">
                Agregar cuenta 2
              </button>
              <button type="button" onClick={() => setShowSiteModal(true)} className="rounded-lg border border-[#3B82F6]/30 bg-[#2563EB]/10 px-3 py-2 text-left text-xs font-medium text-blue-200 hover:bg-[#2563EB]/20">
                Abrir modal cambiar sitio
              </button>
              <button
                type="button"
                disabled={!primaryAccount}
                onClick={() => primaryAccount && onSetStatus(primaryAccount.id, 'needs_verification', 'cloudflare_challenge', 'Cloudflare 403; cookies conservadas.')}
                className="rounded-lg border border-amber-400/20 bg-amber-500/5 px-3 py-2 text-left text-xs font-medium text-amber-200 disabled:opacity-40"
              >
                Vencer Cloudflare (403)
              </button>
              <button
                type="button"
                disabled={!primaryAccount}
                onClick={() => primaryAccount && onSetStatus(primaryAccount.id, 'needs_login', 'auth_required', '401 Unauthorized.')}
                className="rounded-lg border border-orange-400/20 bg-orange-500/5 px-3 py-2 text-left text-xs font-medium text-orange-200 disabled:opacity-40"
              >
                Vencer sesión (401)
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedSeries(null);
                  setSelectedChapter(null);
                  setSearchQuery('');
                  setSelectedGenre('');
                  resetPagination();
                  onReset();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Restablecer
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-white/[0.08] bg-[#131720] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate font-display text-sm font-semibold text-white">Estado aislado en vivo</h2>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                0 secretos
              </span>
            </div>
            <pre className="mt-3 max-w-full flex-1 overflow-auto rounded-lg border border-white/[0.06] bg-[#0B0E14] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
              {payloadString}
            </pre>
            <div className="mt-3 max-h-32 min-w-0 space-y-1 overflow-y-auto">
              {auditLog.slice(0, 4).map((e) => (
                <div key={e.id} className="flex min-w-0 justify-between gap-2 rounded bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                  <span className="min-w-0 truncate text-slate-300"><strong className="text-slate-100">{e.action}:</strong> {e.result}</span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">{e.timestamp}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {showSiteModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xs rounded-xl border border-white/[0.12] bg-[#131720] p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Cambiar sitio</h3>
              <button type="button" onClick={() => setShowSiteModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              olympusxyz.com y zonaolympus.unlimitedcalculators.com son el mismo sitio (OlympusScan) y comparten cuenta. Al recargar o cambiar de sitio se limpia el catálogo y vista actual, conservando tus cookies.
            </p>
            <div className="mt-3 space-y-2">
              {(Object.values(SIM_SITES)).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSwitchSite(s.id)}
                  className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-medium ${s.id === activeSiteId ? 'border-[#3B82F6] bg-[#2563EB]/20 text-white' : 'border-white/[0.08] bg-[#0B0E14] text-slate-200 hover:border-white/[0.2]'}`}
                >
                  <span className="min-w-0 flex-1">
                    {s.name}
                    <span className="block break-words font-mono text-[10px] font-normal text-slate-400">{s.host}</span>
                  </span>
                  {s.id === activeSiteId && <Check className="h-4 w-4 shrink-0 text-[#60A5FA]" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {browserModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-xl border border-white/[0.12] bg-[#131720] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <Globe className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
                {browserModal.title}
              </span>
              <button type="button" onClick={() => setBrowserModal(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              {browserModal.mode === 'reader'
                ? 'Abre el capítulo real con la sesión aislada de tu cuenta (sin perder las otras cuentas).'
                : browserModal.mode === 'verify'
                  ? 'Completa la verificación Turnstile reutilizando la sesión existente.'
                  : 'Inicia sesión en el sitio real con un cookie jar limpio; el plugin nunca lee tu contraseña.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setBrowserModal(null)} className="rounded-md px-3 py-1.5 text-xs text-slate-300">Cancelar</button>
              <button
                type="button"
                onClick={() => {
                  if (browserModal.mode === 'verify' && browserModal.accountId) {
                    onSetStatus(browserModal.accountId, 'connected', null, 'Verificación Turnstile completada.');
                  } else if (browserModal.mode === 'connect') {
                    onAddAccount(browserModal.accountId === 'acc_olympus_alt' ? 2 : 1, 'browser');
                  }
                  setBrowserModal(null);
                }}
                className="rounded-md bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#3B82F6]"
              >
                Completar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
