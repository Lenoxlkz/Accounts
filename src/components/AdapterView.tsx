import { useState } from 'react';
import { Ban, CheckCircle2, Globe } from 'lucide-react';
import {
  CLASSIFIER_SCENARIOS,
  DECLARED_HOSTS,
  EXCLUDED_HOSTS,
  OLYMPUS_ENDPOINTS,
} from '../data/mockScenarios';
import { StatusLabel } from './StatusLabel';

export function AdapterView() {
  const [selectedId, setSelectedId] = useState(CLASSIFIER_SCENARIOS[2].id);
  const selected =
    CLASSIFIER_SCENARIOS.find((s) => s.id === selectedId) ?? CLASSIFIER_SCENARIOS[0];

  return (
    <div className="space-y-8">
      <div className="border-b border-white/[0.08] pb-5">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
          Adaptador de OlympusScan
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Contrato técnico real, lista mínima de hosts autorizados y clasificador que distingue sesión vencida, Cloudflare y caídas del sitio.
        </p>
      </div>

      <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Clasificador de respuestas HTTP
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Selecciona una respuesta para ver qué estado muestra el plugin y si conserva la sesión privada.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            HTTP {selected.httpStatus}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {CLASSIFIER_SCENARIOS.map((scenario) => {
            const active = scenario.id === selected.id;
            return (
              <button
                key={scenario.id}
                type="button"
                onClick={() => setSelectedId(scenario.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#3B82F6] bg-[#2563EB]/20 text-white'
                    : 'border-white/[0.08] bg-[#0B0E14] text-slate-300 hover:border-white/[0.18] hover:text-white'
                }`}
              >
                {scenario.label}
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#0B0E14] lg:col-span-6">
            <div className="border-b border-white/[0.06] px-3.5 py-2 font-mono text-[11px] text-slate-400">
              {selected.headers}
            </div>
            <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed text-slate-200">
              {selected.bodyPreview}
            </pre>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-lg border border-white/[0.08] bg-[#0B0E14] p-4 lg:col-span-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusLabel status={selected.resultingStatus} />
                <span className="font-mono text-[11px] text-slate-400">
                  {selected.keepsSession ? 'Conserva sesión' : 'Requiere nuevo login'}
                </span>
              </div>

              <p className="text-sm leading-relaxed text-slate-300">
                {selected.explanation}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
              <div>
                <p className="text-[11px] text-slate-500">Botón en pantalla</p>
                <p className="mt-0.5 text-xs font-semibold text-white">
                  {selected.actionButton}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Código interno</p>
                <p className="mt-0.5 font-mono text-xs text-slate-200">
                  {selected.errorCode ?? 'null'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#131720]">
        <div className="border-b border-white/[0.08] px-5 py-4">
          <h2 className="font-display text-base font-semibold text-white">
            Endpoints del adaptador
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Todas las peticiones pasan por rate limiting de 40 ms y lecturas paralelas. Los POST nunca se reintentan automáticamente.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-white/[0.08] bg-[#0F131B] text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Método</th>
                <th className="px-5 py-3">Ruta</th>
                <th className="px-5 py-3">Uso</th>
                <th className="px-5 py-3">Sesión</th>
                <th className="px-5 py-3">Verificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {OLYMPUS_ENDPOINTS.map((ep) => (
                <tr key={ep.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3.5 align-top">
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        ep.method === 'POST' ? 'text-amber-300' : 'text-blue-300'
                      }`}
                    >
                      {ep.method}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 align-top font-mono text-[11px] text-slate-100">
                    <span className="block">{ep.path}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      {ep.host}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 align-top text-slate-300 leading-relaxed">
                    {ep.purpose}
                  </td>
                  <td className="px-5 py-3.5 align-top text-slate-400 whitespace-nowrap">
                    {ep.auth}
                  </td>
                  <td className="px-5 py-3.5 align-top text-slate-400 whitespace-nowrap">
                    {ep.liveCheck}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="rounded-xl border border-white/[0.08] bg-[#131720] p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white">
              Hosts declarados (mínimos necesarios)
            </h2>
          </div>
          <ul className="mt-4 divide-y divide-white/[0.06]">
            {DECLARED_HOSTS.map((item) => (
              <li key={item.host} className="py-3 first:pt-0 last:pb-0">
                <p className="flex items-center gap-1.5 font-mono text-xs text-slate-100">
                  <Globe className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
                  {item.host}
                </p>
                <p className="mt-1 text-xs text-slate-400">{item.reason}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#131720] p-5">
          <div className="flex items-center gap-2">
            <Ban className="h-4 w-4 text-rose-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white">
              Hosts excluidos intencionalmente
            </h2>
          </div>
          <ul className="mt-4 divide-y divide-white/[0.06]">
            {EXCLUDED_HOSTS.map((item) => (
              <li key={item.host} className="py-3 first:pt-0 last:pb-0">
                <p className="font-mono text-xs text-slate-200">{item.host}</p>
                <p className="mt-1 text-xs text-slate-400">{item.reason}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 rounded-lg border border-white/[0.06] bg-[#0B0E14] p-3 text-xs leading-relaxed text-slate-400">
            El plugin también evita incluir cualquier correo, contraseña o cookie capturada en código, pruebas o ejemplos.
          </p>
        </div>
      </section>
    </div>
  );
}
