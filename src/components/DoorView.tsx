import { useMemo, useState } from 'react';
import { Play, ShieldCheck } from 'lucide-react';
import type { SimAccount } from '../types/workbench';

interface DoorViewProps {
  accounts: SimAccount[];
  onEnsureSampleAccount: () => void;
  onToggleChapterRead: (accountId: string, chapterId: number) => void;
  onToggleBookmark: (accountId: string, seriesId: number) => void;
}

type DoorMethod =
  | 'listAccounts'
  | 'getLibrary'
  | 'getHistory'
  | 'markChapterRead'
  | 'setBookmark';

const DOOR_SPECS: Array<{
  id: DoorMethod;
  exportName: string;
  summary: string;
  outType: string;
}> = [
  {
    id: 'listAccounts',
    exportName: 'proto_mangaAccounts_listAccounts',
    summary: 'Devuelve las fichas visibles (id, siteId, displayName, status, última revisión).',
    outType: 'Account[]',
  },
  {
    id: 'getLibrary',
    exportName: 'proto_mangaAccounts_getLibrary',
    summary: 'Lista las series favoritas de la cuenta elegida, sin cabeceras ni cookies.',
    outType: 'LibraryItem[]',
  },
  {
    id: 'getHistory',
    exportName: 'proto_mangaAccounts_getHistory',
    summary: 'Consulta los últimos capítulos leídos de la cuenta seleccionada.',
    outType: 'HistoryItem[]',
  },
  {
    id: 'markChapterRead',
    exportName: 'proto_mangaAccounts_markChapterRead',
    summary: 'Marca un capítulo como leído usando la sesión privada sin devolverla.',
    outType: 'ActionResult',
  },
  {
    id: 'setBookmark',
    exportName: 'proto_mangaAccounts_setBookmark',
    summary: 'Activa o desactiva un favorito en la cuenta seleccionada.',
    outType: 'ActionResult',
  },
];

export function DoorView({
  accounts,
  onEnsureSampleAccount,
  onToggleChapterRead,
  onToggleBookmark,
}: DoorViewProps) {
  const [selectedMethod, setSelectedMethod] = useState<DoorMethod>('listAccounts');
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accounts[0]?.id ?? ''
  );
  const [lastOutput, setLastOutput] = useState<string>('');
  const [lastInput, setLastInput] = useState<string>('');
  const [bookmarkActive, setBookmarkActive] = useState<boolean>(true);

  const effectiveAccountId = useMemo(() => {
    if (selectedAccountId && accounts.some((a) => a.id === selectedAccountId)) {
      return selectedAccountId;
    }
    return accounts[0]?.id ?? '';
  }, [accounts, selectedAccountId]);

  const currentSpec =
    DOOR_SPECS.find((spec) => spec.id === selectedMethod) ?? DOOR_SPECS[0];

  const handleRun = () => {
    const account = accounts.find((a) => a.id === effectiveAccountId) ?? null;

    if (selectedMethod === 'listAccounts') {
      const input = { siteId: 'olympusscan' };
      const output = accounts.map((acc) => ({
        id: acc.id,
        siteId: acc.siteId,
        displayName: acc.displayName,
        status: acc.status,
        lastValidatedAt: acc.lastValidatedAt,
        lastErrorCode: acc.lastErrorCode,
      }));
      setLastInput(JSON.stringify(input, null, 2));
      setLastOutput(JSON.stringify(output, null, 2));
      return;
    }

    if (!account) {
      setLastInput(JSON.stringify({ accountId: '' }, null, 2));
      setLastOutput(
        JSON.stringify(
          {
            error: 'not_found',
            userMessage:
              'Conecta primero una cuenta en el Simulador para probar esta llamada.',
          },
          null,
          2
        )
      );
      return;
    }

    if (account.status !== 'connected') {
      setLastInput(JSON.stringify({ accountId: account.id }, null, 2));
      setLastOutput(
        JSON.stringify(
          {
            error:
              account.status === 'site_error' ? 'unavailable' : 'auth_required',
            userMessage:
              account.status === 'needs_verification'
                ? 'La cuenta necesita completar verificación en la ventana web.'
                : account.status === 'needs_login'
                  ? 'Inicia sesión otra vez en esta cuenta antes de consultar.'
                  : 'El sitio devolvió un error temporal. Intenta más tarde.',
          },
          null,
          2
        )
      );
      return;
    }

    if (selectedMethod === 'getLibrary') {
      const input = { accountId: account.id, page: 1 };
      const output = account.library.map((item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        type: item.type,
        coverUrl: item.coverUrl,
        updatedAt: item.updatedAt,
      }));
      setLastInput(JSON.stringify(input, null, 2));
      setLastOutput(JSON.stringify(output, null, 2));
      return;
    }

    if (selectedMethod === 'getHistory') {
      const input = { accountId: account.id, kind: 'comic', page: 1 };
      const output = account.history.map((item) => ({
        chapterId: item.chapterId,
        seriesId: item.seriesId,
        seriesSlug: item.seriesSlug,
        seriesTitle: item.seriesTitle,
        chapterName: item.chapterName,
        type: item.type,
        readAt: item.readAt,
      }));
      setLastInput(JSON.stringify(input, null, 2));
      setLastOutput(JSON.stringify(output, null, 2));
      return;
    }

    if (selectedMethod === 'markChapterRead') {
      const chapter = account.history[0];
      if (chapter) {
        onToggleChapterRead(account.id, chapter.chapterId);
        setLastInput(
          JSON.stringify(
            {
              accountId: account.id,
              chapterId: chapter.chapterId,
              type: chapter.type,
            },
            null,
            2
          )
        );
        setLastOutput(
          JSON.stringify(
            {
              ok: true,
              message: `${chapter.chapterName} actualizado para ${account.displayName}.`,
            },
            null,
            2
          )
        );
      }
      return;
    }

    const series = account.library[0];
    if (series) {
      onToggleBookmark(account.id, series.id);
      setLastInput(
        JSON.stringify(
          {
            accountId: account.id,
            seriesId: series.id,
            active: bookmarkActive,
            type: series.type,
          },
          null,
          2
        )
      );
      setLastOutput(
        JSON.stringify(
          {
            ok: true,
            message: `Favorito actualizado para "${series.title}" en ${account.displayName}.`,
          },
          null,
          2
        )
      );
    }
  };

  const hasSecretLeak = /cookie|nuxt-session|cf_clearance|token|password/i.test(
    lastOutput
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Puerta <code className="font-mono text-xl text-[#60A5FA]">mangaAccounts</code>
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Así es como otro plugin de Kino consume tus cuentas conectadas mediante <code className="font-mono text-xs text-slate-200">provides</code>, sin ver nunca una cookie ni un token.
          </p>
        </div>

        {accounts.length === 0 && (
          <button
            type="button"
            onClick={onEnsureSampleAccount}
            className="shrink-0 rounded-lg border border-white/[0.12] bg-[#131720] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-[#3B82F6]/60 hover:bg-[#1A202C]"
          >
            Cargar cuenta de ejemplo
          </button>
        )}
      </div>

      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-5">
          {DOOR_SPECS.map((spec) => {
            const active = spec.id === selectedMethod;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => setSelectedMethod(spec.id)}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  active
                    ? 'border-[#3B82F6] bg-[#2563EB]/10'
                    : 'border-white/[0.08] bg-[#131720] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-white">
                    {spec.id}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    → {spec.outType}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {spec.summary}
                </p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-white/[0.08] bg-[#131720] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div className="min-w-0">
              <p className="text-[11px] text-slate-500">Export de plugin.js</p>
              <p className="truncate font-mono text-xs font-semibold text-slate-100">
                {currentSpec.exportName}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRun}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Ejecutar llamada
            </button>
          </div>

          {selectedMethod !== 'listAccounts' && (
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[200px] flex-1">
                <span className="text-[11px] font-medium text-slate-400">
                  Cuenta destino
                </span>
                <select
                  value={effectiveAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.1] bg-[#0B0E14] px-3 py-2 text-xs text-slate-100 focus:border-[#3B82F6] focus:outline-none"
                >
                  {accounts.length === 0 ? (
                    <option value="">Sin cuentas conectadas</option>
                  ) : (
                    accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} ({acc.status})
                      </option>
                    ))
                  )}
                </select>
              </label>

              {selectedMethod === 'setBookmark' && (
                <label className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0B0E14] px-3 py-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={bookmarkActive}
                    onChange={(e) => setBookmarkActive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#2563EB]"
                  />
                  active: {String(bookmarkActive)}
                </label>
              )}
            </div>
          )}

          <div className="grid flex-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col overflow-hidden rounded-lg border border-white/[0.06] bg-[#0B0E14]">
              <div className="border-b border-white/[0.06] px-3 py-2 font-mono text-[11px] text-slate-400">
                Entrada validada (in)
              </div>
              <pre className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {lastInput || '// Presiona "Ejecutar llamada"'}
              </pre>
            </div>

            <div className="flex flex-col overflow-hidden rounded-lg border border-white/[0.06] bg-[#0B0E14]">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
                <span className="font-mono text-[11px] text-slate-400">
                  Respuesta saneada (out)
                </span>
                {lastOutput && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      hasSecretLeak ? 'text-rose-300' : 'text-emerald-300'
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {hasSecretLeak ? 'Revisar' : 'Sin secretos'}
                  </span>
                )}
              </div>
              <pre className="max-h-72 flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                {lastOutput || '// Sin ejecutar todavía'}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
