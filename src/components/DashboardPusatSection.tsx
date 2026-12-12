import React, { useMemo, useState } from 'react';
import { Pegawai, ProgramItem } from '../types/program';
import { formatRM, formatRMWithPrefix, getStatusConfig } from '../utils/formatters';
import { getProgramFinanceAggregate } from '../utils/financeCalculations';
import { getProgramYear } from '../utils/financeYear';
import {
  computeNearOrOverduePrograms,
  computeProgramStatusKpis,
  formatDisplayDate,
  groupProgramsByMonth,
} from '../utils/dashboardAnalytics';
import { OrgProgramCalendar } from './OrgProgramCalendar';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Landmark,
  Wallet,
} from 'lucide-react';

interface DashboardPusatSectionProps {
  selectedPusat: string;
  filterTahun: string;
  jabatansUnderPusat: string[];
  pusatPrograms: ProgramItem[]; // Year-filtered & deduplicated by Kod Program
  allPusatPrograms: ProgramItem[]; // All years for selectedPusat (deduplicated)
  pusatOfficers: Pegawai[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onViewProgram: (p: ProgramItem) => void;
  onDrillDown: (title: string, subtitle: string, items: ProgramItem[]) => void;
}

const OS_KEYS = [
  { key: 'os21000' as const, label: 'OS21000', desc: 'Perjalanan & Sara Hidup' },
  { key: 'os24000' as const, label: 'OS24000', desc: 'Sewaan & Kemudahan' },
  { key: 'os27000' as const, label: 'OS27000', desc: 'Bekalan & Bahan' },
  { key: 'os29000' as const, label: 'OS29000', desc: 'Perkhidmatan Ikhtisas' },
];

type FinanceTab = 'JABATAN' | 'PROGRAM' | 'TAHUN' | 'OS';

export const DashboardPusatSection: React.FC<DashboardPusatSectionProps> = ({
  selectedPusat,
  filterTahun,
  jabatansUnderPusat,
  pusatPrograms,
  allPusatPrograms,
  pusatOfficers,
  isExpanded,
  onToggleExpand,
  onViewProgram,
  onDrillDown,
}) => {
  const [financeTab, setFinanceTab] = useState<FinanceTab>('JABATAN');

  const statusKpis = useMemo(() => computeProgramStatusKpis(pusatPrograms), [pusatPrograms]);

  const financeAgg = useMemo(
    () => getProgramFinanceAggregate(pusatPrograms, true),
    [pusatPrograms]
  );

  const byJabatan = useMemo(() => {
    const map = new Map<string, ProgramItem[]>();
    jabatansUnderPusat.forEach((j) => map.set(j, []));
    pusatPrograms.forEach((p) => {
      const j = (p.jabatan || 'TIDAK DINYATAKAN').trim();
      const arr = map.get(j) || [];
      arr.push(p);
      map.set(j, arr);
    });
    return Array.from(map.entries())
      .map(([jabatan, items]) => {
        const fin = getProgramFinanceAggregate(items, true);
        const selesai = items.filter((i) => (i.statusProgram || '').trim().toUpperCase() === 'SELESAI').length;
        return {
          jabatan,
          count: items.length,
          selesai,
          programs: items,
          diagihkan: fin.diagihkan,
          belanja: fin.belanja,
          penjimatan: fin.penjimatan,
        };
      })
      .sort((a, b) => b.count - a.count || b.diagihkan.total - a.diagihkan.total || a.jabatan.localeCompare(b.jabatan));
  }, [jabatansUnderPusat, pusatPrograms]);

  const byYearWithOs = useMemo(() => {
    const map = new Map<number, ProgramItem[]>();
    allPusatPrograms.forEach((p) => {
      const yr = getProgramYear(p);
      const arr = map.get(yr) || [];
      arr.push(p);
      map.set(yr, arr);
    });
    return Array.from(map.entries())
      .map(([tahun, items]) => ({
        tahun,
        count: items.length,
        fin: getProgramFinanceAggregate(items, true),
        programs: items,
      }))
      .sort((a, b) => b.tahun - a.tahun);
  }, [allPusatPrograms]);

  const byMonth = useMemo(() => groupProgramsByMonth(pusatPrograms), [pusatPrograms]);

  const nearOrOverdue = useMemo(
    () => computeNearOrOverduePrograms(pusatPrograms),
    [pusatPrograms]
  );

  const maxJabatanBudget = Math.max(1, ...byJabatan.map((j) => j.diagihkan.total));
  const maxMonthCount = Math.max(1, ...byMonth.map((m) => m.count));
  const maxOsAmount = Math.max(1, ...OS_KEYS.map((o) => financeAgg.diagihkan[o.key]));

  const sortedProgramsFinance = useMemo(() => {
    return [...pusatPrograms].sort((a, b) => (Number(b.jumlahRm) || 0) - (Number(a.jumlahRm) || 0));
  }, [pusatPrograms]);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left bg-slate-50/70 hover:bg-slate-100/70 transition-colors cursor-pointer"
      >
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
            3. Dashboard Pusat · Analitik, Kewangan BK65 &amp; Kalendar
          </span>
          <h3 className="text-base font-bold text-slate-900 mt-0.5 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-blue-900" />
            <span>DASHBOARD PUSAT ({selectedPusat || '-'})</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Paparan bersepadu taburan bulanan, pecahan kewangan BK65 mengikut Kod OS, pemantauan tarikh dan kalendar berpusat.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
          <div className="text-right">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">
              Skop Paparan
            </span>
            <span className="text-xs font-black text-slate-900 font-mono tabular-nums">
              {statusKpis.total} Program · {filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-lg whitespace-nowrap">
            <span>{isExpanded ? 'Sembunyi' : 'Papar'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>
      </button>

      {isExpanded && (
        <div className="p-5 sm:p-6 border-t border-slate-200 bg-slate-50/40 space-y-6">


          {/* Program Mengikut Bulan */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Taburan Bulanan Pusat
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-0.5">
                  Program Mengikut Bulan (Januari – Disember)
                </h4>
              </div>
              <span className="text-[11px] text-slate-500">Klik bulan untuk senarai program</span>
            </div>

            <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 items-end pt-2">
              {byMonth.map((m) => {
                const heightPct = m.count > 0 ? Math.max(12, Math.round((m.count / maxMonthCount) * 100)) : 4;
                return (
                  <button
                    key={m.month}
                    type="button"
                    disabled={m.count === 0}
                    onClick={() =>
                      onDrillDown(
                        `Program Bulan ${m.name} · ${selectedPusat}`,
                        `${m.count} program`,
                        m.programs
                      )
                    }
                    className={`flex flex-col items-center gap-1.5 group ${
                      m.count > 0 ? 'cursor-pointer' : 'cursor-default opacity-60'
                    }`}
                  >
                    <span className="text-[11px] font-mono font-bold text-slate-800 tabular-nums">
                      {m.count}
                    </span>
                    <div className="w-full h-24 bg-slate-100 rounded-md flex items-end overflow-hidden p-0.5 border border-slate-200 group-hover:border-blue-900">
                      <div
                        className={`w-full rounded-xs transition-all ${
                          m.count > 0 ? 'bg-blue-900 group-hover:bg-blue-700' : 'bg-slate-200'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-slate-600">{m.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. PERUNTUKAN KEWANGAN KESELURUHAN PUSAT BERDASARKAN BK65 & ANALISIS KEWANGAN */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Kewangan Keseluruhan Pusat Berdasarkan BK65
                </span>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Wallet className="w-4 h-4 text-blue-900" />
                  <span>Peruntukan Kewangan &amp; Analisis Mengikut Jabatan, Program, Tahun &amp; Kod OS</span>
                </h4>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Unik mengikut Kod Program (tiada pengiraan berganda)
              </span>
            </div>

            {/* 5 Cards: OS21000, OS24000, OS27000, OS29000, Jumlah Peruntukan Diterima */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {OS_KEYS.map((osItem) => {
                const amt = financeAgg.diagihkan[osItem.key];
                const share =
                  financeAgg.diagihkan.total > 0
                    ? Math.round((amt / financeAgg.diagihkan.total) * 100)
                    : 0;
                return (
                  <div
                    key={osItem.key}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-blue-900 font-mono">
                        {osItem.label}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-slate-500">
                        {share}%
                      </span>
                    </div>
                    <div className="text-base font-black text-slate-900 font-mono tabular-nums">
                      {formatRMWithPrefix(amt)}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">{osItem.desc}</div>
                  </div>
                );
              })}

              <div className="bg-slate-900 text-white border border-slate-900 rounded-xl p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                  Jumlah Peruntukan Diterima
                </span>
                <div className="text-base font-black text-white font-mono tabular-nums">
                  {formatRMWithPrefix(financeAgg.diagihkan.total)}
                </div>
                <div className="text-[10px] text-slate-300">
                  Belanja: {formatRMWithPrefix(financeAgg.belanja.total)} · Jimat: {formatRMWithPrefix(financeAgg.penjimatan.total)}
                </div>
              </div>
            </div>

            {/* Financial Analysis Tab Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5">
                {(
                  [
                    { id: 'JABATAN', label: 'Mengikut Jabatan' },
                    { id: 'PROGRAM', label: 'Mengikut Program' },
                    { id: 'TAHUN', label: 'Mengikut Tahun' },
                    { id: 'OS', label: 'Mengikut Kod OS' },
                  ] as Array<{ id: FinanceTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFinanceTab(t.id)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      financeTab === t.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                Semua jumlah dalam Ringgit Malaysia (RM)
              </span>
            </div>

            {/* Tab 1: Mengikut Jabatan */}
            {financeTab === 'JABATAN' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Jabatan</th>
                      <th className="py-2.5 px-2 text-center">Program</th>
                      <th className="py-2.5 px-2 text-right">OS21000</th>
                      <th className="py-2.5 px-2 text-right">OS24000</th>
                      <th className="py-2.5 px-2 text-right">OS27000</th>
                      <th className="py-2.5 px-2 text-right">OS29000</th>
                      <th className="py-2.5 px-3 text-right">BK65 Diterima</th>
                      <th className="py-2.5 px-3 text-right">Belanja Sebenar</th>
                      <th className="py-2.5 px-3 text-right">Penjimatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {byJabatan.map((j) => {
                      const barW = (j.diagihkan.total / maxJabatanBudget) * 100;
                      return (
                        <tr key={j.jabatan} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() =>
                                onDrillDown(
                                  `Kewangan Jabatan: ${j.jabatan}`,
                                  `${j.count} program · ${formatRMWithPrefix(j.diagihkan.total)}`,
                                  j.programs
                                )
                              }
                              className="font-bold text-slate-900 hover:text-blue-900 hover:underline text-left uppercase cursor-pointer block"
                            >
                              {j.jabatan}
                            </button>
                            <div className="h-1.5 w-36 bg-slate-100 rounded-full overflow-hidden mt-1">
                              <div className="h-full bg-blue-900" style={{ width: `${barW}%` }} />
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-bold">{j.count}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(j.diagihkan.os21000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(j.diagihkan.os24000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(j.diagihkan.os27000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(j.diagihkan.os29000)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 tabular-nums">
                            {formatRM(j.diagihkan.total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                            {formatRM(j.belanja.total)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700 tabular-nums">
                            {formatRM(j.penjimatan.total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                      <td className="py-3 px-3 uppercase">JUMLAH KESELURUHAN PUSAT</td>
                      <td className="py-3 px-2 text-center font-mono">{pusatPrograms.length}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{formatRM(financeAgg.diagihkan.os21000)}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{formatRM(financeAgg.diagihkan.os24000)}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{formatRM(financeAgg.diagihkan.os27000)}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{formatRM(financeAgg.diagihkan.os29000)}</td>
                      <td className="py-3 px-3 text-right font-mono text-blue-950 tabular-nums">
                        {formatRMWithPrefix(financeAgg.diagihkan.total)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-800 tabular-nums">
                        {formatRMWithPrefix(financeAgg.belanja.total)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-amber-800 tabular-nums">
                        {formatRMWithPrefix(financeAgg.penjimatan.total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* Tab 2: Mengikut Program */}
            {financeTab === 'PROGRAM' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Kod</th>
                      <th className="py-2.5 px-3 min-w-[200px]">Nama Program</th>
                      <th className="py-2.5 px-3">Jabatan</th>
                      <th className="py-2.5 px-2 text-right">OS21000</th>
                      <th className="py-2.5 px-2 text-right">OS24000</th>
                      <th className="py-2.5 px-2 text-right">OS27000</th>
                      <th className="py-2.5 px-2 text-right">OS29000</th>
                      <th className="py-2.5 px-3 text-right">BK65 (RM)</th>
                      <th className="py-2.5 px-3 text-right">Belanja (RM)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedProgramsFinance.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          Tiada rekod program bagi Pusat ini.
                        </td>
                      </tr>
                    ) : (
                      sortedProgramsFinance.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => onViewProgram(p)}
                          className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                            {p.kodProgram}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 uppercase">{p.namaProgram}</td>
                          <td className="py-2.5 px-3 text-slate-600 text-[11px]">{p.jabatan}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(p.os21000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(p.os24000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(p.os27000)}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(p.os29000)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatRM(p.jumlahRm)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRM(p.jumlahBelanjaRm || 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tab 3: Mengikut Tahun */}
            {financeTab === 'TAHUN' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Tahun</th>
                      <th className="py-2.5 px-2 text-center">Program</th>
                      <th className="py-2.5 px-2 text-right">OS21000</th>
                      <th className="py-2.5 px-2 text-right">OS24000</th>
                      <th className="py-2.5 px-2 text-right">OS27000</th>
                      <th className="py-2.5 px-2 text-right">OS29000</th>
                      <th className="py-2.5 px-3 text-right">BK65 Diterima</th>
                      <th className="py-2.5 px-3 text-right">Belanja Sebenar</th>
                      <th className="py-2.5 px-3 text-right">Penjimatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {byYearWithOs.map((row) => (
                      <tr
                        key={row.tahun}
                        onClick={() =>
                          onDrillDown(
                            `Kewangan Tahun ${row.tahun} · ${selectedPusat}`,
                            `${row.count} program · ${formatRMWithPrefix(row.fin.diagihkan.total)}`,
                            row.programs
                          )
                        }
                        className="hover:bg-blue-50/40 cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-mono font-black text-slate-900">{row.tahun}</td>
                        <td className="py-2.5 px-2 text-center font-mono font-bold">{row.count}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(row.fin.diagihkan.os21000)}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(row.fin.diagihkan.os24000)}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(row.fin.diagihkan.os27000)}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRM(row.fin.diagihkan.os29000)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 tabular-nums">
                          {formatRM(row.fin.diagihkan.total)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                          {formatRM(row.fin.belanja.total)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700 tabular-nums">
                          {formatRM(row.fin.penjimatan.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tab 4: Mengikut Kod OS */}
            {financeTab === 'OS' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3">
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-blue-900" />
                    <span>Carta Perbandingan Peruntukan vs Belanja Mengikut Kod OS</span>
                  </h5>
                  <div className="space-y-3">
                    {OS_KEYS.map((osItem) => {
                      const allocAmt = financeAgg.diagihkan[osItem.key];
                      const spentAmt = financeAgg.belanja[osItem.key];
                      const allocW = (allocAmt / maxOsAmount) * 100;
                      const spentW = (spentAmt / maxOsAmount) * 100;
                      return (
                        <div key={osItem.key} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-bold text-slate-900">{osItem.label}</span>
                            <span className="font-mono text-[11px] text-slate-700 tabular-nums">
                              <strong>{formatRMWithPrefix(allocAmt)}</strong> · Belanja: {formatRMWithPrefix(spentAmt)}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                              <div className="h-full bg-blue-900 rounded-full" style={{ width: `${allocW}%` }} />
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                              <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${spentW}%` }} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                        <th className="py-2.5 px-3">Kod OS</th>
                        <th className="py-2.5 px-3 text-right">BK65 (RM)</th>
                        <th className="py-2.5 px-3 text-right">Belanja (RM)</th>
                        <th className="py-2.5 px-3 text-right">Penjimatan (RM)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {OS_KEYS.map((osItem) => (
                        <tr key={osItem.key} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                            {osItem.label}
                            <span className="block font-sans text-[10px] font-normal text-slate-500">
                              {osItem.desc}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">
                            {formatRM(financeAgg.diagihkan[osItem.key])}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRM(financeAgg.belanja[osItem.key])}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-amber-700 tabular-nums">
                            {formatRM(financeAgg.penjimatan[osItem.key])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                        <td className="py-3 px-3 uppercase">JUMLAH</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatRMWithPrefix(financeAgg.diagihkan.total)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-emerald-800 tabular-nums">
                          {formatRMWithPrefix(financeAgg.belanja.total)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-amber-800 tabular-nums">
                          {formatRMWithPrefix(financeAgg.penjimatan.total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* 5. PEMANTAUAN TARIKH PELAKSANAAN (HAMPIR ATAU MELEPASI TARIKH) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 block">
                  Pemantauan Tarikh Pelaksanaan Pusat
                </span>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Hampir atau Melepasi Tarikh Pelaksanaan</span>
                </h4>
              </div>
              <span className="text-xs font-mono font-bold text-slate-700 tabular-nums">
                {nearOrOverdue.length} Program Perlu Perhatian
              </span>
            </div>

            {nearOrOverdue.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Tiada program Pusat yang hampir tiba (≤14 hari) atau melepasi tarikh tanpa penyelesaian.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
                {nearOrOverdue.map(({ program, kind, daysDiff }) => {
                  const cfg = getStatusConfig(program.statusProgram);
                  return (
                    <button
                      key={program.id}
                      type="button"
                      onClick={() => onViewProgram(program)}
                      className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-900 bg-slate-50/50 hover:bg-white transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-bold flex items-center gap-1 ${
                            kind === 'MELEPASI' ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>
                            {kind === 'MELEPASI'
                              ? `Melepasi tarikh (${daysDiff} hari lalu)`
                              : daysDiff === 0
                              ? 'Bermula hari ini'
                              : `Hampir tiba (${daysDiff} hari lagi)`}
                          </span>
                        </span>
                        <span className="font-mono text-slate-500">{program.kodProgram}</span>
                      </div>
                      <p className="text-xs font-bold text-slate-900 uppercase line-clamp-2">
                        {program.namaProgram}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span className="truncate">{program.jabatan || '-'}</span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${cfg.badgeBg}`}>
                          {cfg.label}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between">
                        <span>{program.tempoh || formatDisplayDate(program.tarikhMula)}</span>
                        <span className="text-blue-900 font-sans font-bold inline-flex items-center gap-0.5">
                          <Eye className="w-3 h-3" /> Lihat
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 6. KALENDAR BERPUSAT PUSAT */}
          <OrgProgramCalendar
            title={`Kalendar Berpusat · ${selectedPusat}`}
            subtitle="Jadual Berpusat Semua Program Jabatan di Bawah Pusat"
            programs={pusatPrograms}
            officers={pusatOfficers}
            jabatanOptions={jabatansUnderPusat}
            onViewProgram={onViewProgram}
          />

        </div>
      )}
    </section>
  );
};
