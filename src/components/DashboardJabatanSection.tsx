import React, { useMemo } from 'react';
import { Pegawai, ProgramItem } from '../types/program';
import { formatRMWithPrefix, getStatusConfig } from '../utils/formatters';
import { getProgramFinanceAggregate } from '../utils/financeCalculations';
import {
  computeNearOrOverduePrograms,
  computeProgramStatusKpis,
  formatDisplayDate,
  groupProgramsByMonth,
} from '../utils/dashboardAnalytics';
import { OrgProgramCalendar } from './OrgProgramCalendar';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  LayoutDashboard,
  Wallet,
} from 'lucide-react';

interface DashboardJabatanSectionProps {
  selectedJabatan: string;
  filterTahun: string;
  jabatanPrograms: ProgramItem[]; // Year-filtered & deduplicated by Kod Program
  allJabatanPrograms?: ProgramItem[];
  jabatanOfficers: Pegawai[];
  allPegawaiList?: Pegawai[];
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

export const DashboardJabatanSection: React.FC<DashboardJabatanSectionProps> = ({
  selectedJabatan,
  filterTahun,
  jabatanPrograms,
  jabatanOfficers,
  isExpanded,
  onToggleExpand,
  onViewProgram,
  onDrillDown,
}) => {
  const statusKpis = useMemo(() => computeProgramStatusKpis(jabatanPrograms), [jabatanPrograms]);

  const financeAgg = useMemo(
    () => getProgramFinanceAggregate(jabatanPrograms, true),
    [jabatanPrograms]
  );

  const byMonth = useMemo(() => groupProgramsByMonth(jabatanPrograms), [jabatanPrograms]);

  const nearOrOverdue = useMemo(
    () => computeNearOrOverduePrograms(jabatanPrograms),
    [jabatanPrograms]
  );

  const maxMonthCount = Math.max(1, ...byMonth.map((m) => m.count));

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
            2. Dashboard Jabatan · Prestasi, Kewangan &amp; Kalendar
          </span>
          <h3 className="text-base font-bold text-slate-900 mt-0.5 flex items-center gap-2">
            <LayoutDashboard className="w-4 h-4 text-blue-900" />
            <span>DASHBOARD JABATAN ({selectedJabatan || '-'})</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Pecahan status &amp; peranan, peruntukan BK65 mengikut Kod OS, pemantauan tarikh dan kalendar jabatan.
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
          {/* Program Mengikut Bulan Pelaksanaan (Jan - Dis) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Taburan Bulanan
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-0.5">
                  Program Mengikut Bulan Pelaksanaan (Januari – Disember)
                </h4>
              </div>
              <span className="text-[11px] text-slate-500">Klik mana-mana bulan untuk lihat program</span>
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
                        `Program Bulan ${m.name} · ${selectedJabatan}`,
                        `${m.count} program dijadualkan`,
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

          {/* 4. PERUNTUKAN KEWANGAN MENGIKUT KOD OS & PROGRAM (BK65) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Analisis Kewangan BK65 Program Jabatan
                </span>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Wallet className="w-4 h-4 text-blue-900" />
                  <span>Peruntukan Kewangan Mengikut Objek Sebagai (OS) &amp; Program</span>
                </h4>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Dikira secara automatik tanpa pengiraan berganda
              </span>
            </div>

            {/* 5 Cards: OS21000, OS24000, OS27000, OS29000, Jumlah Keseluruhan Peruntukan */}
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
                  Jumlah Keseluruhan Peruntukan
                </span>
                <div className="text-base font-black text-white font-mono tabular-nums">
                  {formatRMWithPrefix(financeAgg.diagihkan.total)}
                </div>
                <div className="text-[10px] text-slate-300">
                  Belanja: {formatRMWithPrefix(financeAgg.belanja.total)}
                </div>
              </div>
            </div>

          </div>

          {/* 5. PEMANTAUAN TARIKH PELAKSANAAN (HAMPIR ATAU MELEPASI TARIKH) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 block">
                  Pemantauan Tarikh Pelaksanaan Jabatan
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
                <span>Tiada program jabatan yang hampir tiba (≤14 hari) atau melepasi tarikh tanpa penyelesaian.</span>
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
                        <span className="truncate">{program.pengurusNama || '-'}</span>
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

          {/* 6. KALENDAR PROGRAM JABATAN (BULANAN, MINGGUAN, SENARAI) */}
          <OrgProgramCalendar
            title={`Kalendar Program · ${selectedJabatan}`}
            subtitle="Jadual Keseluruhan Program Jabatan"
            programs={jabatanPrograms}
            officers={jabatanOfficers}
            onViewProgram={onViewProgram}
          />
        </div>
      )}
    </section>
  );
};
