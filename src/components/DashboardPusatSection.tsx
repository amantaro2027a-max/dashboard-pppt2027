import React, { useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Pegawai, ProgramItem } from '../types/program';
import { formatRM, formatRMWithPrefix, getStatusConfig } from '../utils/formatters';
import { getProgramFinanceAggregate } from '../utils/financeCalculations';
import { getProgramYear } from '../utils/financeYear';
import {
  computeNearOrOverduePrograms,
  computeOfficerInvolvementList,
  computeProgramStatusKpis,
  computeRoleInvolvementSummary,
  formatDisplayDate,
  groupProgramsByField,
  groupProgramsByMonth,
  groupProgramsByYear,
  ROLE_COLORS,
  ROLE_LABELS,
} from '../utils/dashboardAnalytics';
import { OrgProgramCalendar } from './OrgProgramCalendar';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  PieChart,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface DashboardPusatSectionProps {
  selectedPusat: string;
  filterTahun: string;
  jabatansUnderPusat: string[];
  pusatPrograms: ProgramItem[]; // Year-filtered & deduplicated by Kod Program
  allPusatPrograms: ProgramItem[]; // All years for selectedPusat (deduplicated)
  pusatOfficers: Pegawai[];
  allPegawaiList: Pegawai[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onViewProgram: (p: ProgramItem) => void;
  onDrillDown: (title: string, subtitle: string, items: ProgramItem[]) => void;
  onLogExport: (description: string) => void;
  onNotify: (payload: { type: 'success' | 'error'; title: string; message: string }) => void;
}

const STATUS_BAR_COLORS: Record<string, string> = {
  SELESAI: '#059669',
  'DALAM TINDAKAN': '#1d4ed8',
  TANGGUNG: '#d97706',
  'BELUM AMBIL TINDAKAN': '#64748b',
  BATAL: '#e11d48',
};

const OS_KEYS = [
  { key: 'os21000' as const, label: 'OS21000', desc: 'Perjalanan & Sara Hidup' },
  { key: 'os24000' as const, label: 'OS24000', desc: 'Sewaan & Kemudahan' },
  { key: 'os27000' as const, label: 'OS27000', desc: 'Bekalan & Bahan' },
  { key: 'os29000' as const, label: 'OS29000', desc: 'Perkhidmatan Ikhtisas' },
];

type FinanceTab = 'JABATAN' | 'PROGRAM' | 'TAHUN' | 'OS';

interface ReportColumnDef {
  key: string;
  label: string;
  alignRight?: boolean;
  format?: 'rm' | 'int' | 'text';
  defaultVisible?: boolean;
}

interface ReportRowRecord {
  id: string;
  cells: Record<string, string | number>;
  searchBlob: string;
  jabatanVal?: string;
  statusVal?: string;
  isSummary?: boolean;
}

interface ReportModuleDef {
  id: string;
  title: string;
  reportTitle: string;
  sheetName: string;
  filePrefix: string;
  desc: string;
  countLabel: string;
  supportsJabatanFilter?: boolean;
  supportsStatusFilter?: boolean;
  columns: ReportColumnDef[];
  rows: ReportRowRecord[];
}

export const DashboardPusatSection: React.FC<DashboardPusatSectionProps> = ({
  selectedPusat,
  filterTahun,
  jabatansUnderPusat,
  pusatPrograms,
  allPusatPrograms,
  pusatOfficers,
  allPegawaiList,
  isExpanded,
  onToggleExpand,
  onViewProgram,
  onDrillDown,
  onLogExport,
  onNotify,
}) => {
  const [hoveredRole, setHoveredRole] = useState<'PENGURUS' | 'PENGURUS BERSAMA' | 'URUS SETIA' | null>(null);
  const [financeTab, setFinanceTab] = useState<FinanceTab>('JABATAN');

  // Modul Pelaporan Rasmi Pusat: Preview & Penapis Medan modal state
  const [previewReportId, setPreviewReportId] = useState<string | null>(null);
  const [previewFormat, setPreviewFormat] = useState<'PDF' | 'EXCEL'>('PDF');
  const [selectedMedanKeys, setSelectedMedanKeys] = useState<string[]>([]);
  const [previewSearch, setPreviewSearch] = useState<string>('');
  const [previewJabatanFilter, setPreviewJabatanFilter] = useState<string>('SEMUA');
  const [previewStatusFilter, setPreviewStatusFilter] = useState<string>('SEMUA');

  const statusKpis = useMemo(() => computeProgramStatusKpis(pusatPrograms), [pusatPrograms]);

  const financeAgg = useMemo(
    () => getProgramFinanceAggregate(pusatPrograms, true),
    [pusatPrograms]
  );

  const officerInvolvements = useMemo(
    () => computeOfficerInvolvementList(pusatPrograms, pusatOfficers, allPegawaiList),
    [pusatPrograms, pusatOfficers, allPegawaiList]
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

  const byStatus = useMemo(
    () =>
      groupProgramsByField(pusatPrograms, (p) =>
        (p.statusProgram || 'BELUM AMBIL TINDAKAN').trim().toUpperCase()
      ),
    [pusatPrograms]
  );

  const byJenis = useMemo(
    () =>
      groupProgramsByField(pusatPrograms, (p) =>
        (p.jenisProgram || 'TIDAK DINYATAKAN').trim().toUpperCase()
      ),
    [pusatPrograms]
  );

  const byYear = useMemo(() => groupProgramsByYear(allPusatPrograms), [allPusatPrograms]);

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

  const roleSummary = useMemo(
    () => computeRoleInvolvementSummary(pusatPrograms),
    [pusatPrograms]
  );

  const nearOrOverdue = useMemo(
    () => computeNearOrOverduePrograms(pusatPrograms),
    [pusatPrograms]
  );

  const roleDonutSegments = useMemo(() => {
    const items = [
      {
        role: 'PENGURUS' as const,
        label: ROLE_LABELS.PENGURUS,
        count: roleSummary.pengurus.count,
        programs: roleSummary.pengurus.programs,
        color: ROLE_COLORS.PENGURUS,
      },
      {
        role: 'PENGURUS BERSAMA' as const,
        label: ROLE_LABELS['PENGURUS BERSAMA'],
        count: roleSummary.pengurusBersama.count,
        programs: roleSummary.pengurusBersama.programs,
        color: ROLE_COLORS['PENGURUS BERSAMA'],
      },
      {
        role: 'URUS SETIA' as const,
        label: ROLE_LABELS['URUS SETIA'],
        count: roleSummary.urusSetia.count,
        programs: roleSummary.urusSetia.programs,
        color: ROLE_COLORS['URUS SETIA'],
      },
    ];
    const totalAssign = items.reduce((sum, i) => sum + i.count, 0);
    const radius = 50;
    const circumference = 2 * Math.PI * radius;
    let offsetAcc = 0;

    return {
      totalAssign,
      circumference,
      segments: items.map((item) => {
        const pct = totalAssign > 0 ? Math.round((item.count / totalAssign) * 100) : 0;
        const dashLength = totalAssign > 0 ? (item.count / totalAssign) * circumference : 0;
        const dashOffset = -offsetAcc;
        offsetAcc += dashLength;
        return { ...item, pct, dashLength, dashOffset };
      }),
    };
  }, [roleSummary]);

  const bk04HistoryRows = useMemo(() => {
    const rows: Array<{
      kodProgram: string;
      namaProgram: string;
      jabatan: string;
      statusProgram: string;
      noPindaan: number;
      tarikhPindaan: string;
      dikemaskiniOleh: string;
      butiran: string;
    }> = [];
    pusatPrograms.forEach((p) => {
      const pindaanList = p.rekodPindaan || [];
      if (pindaanList.length === 0) {
        rows.push({
          kodProgram: p.kodProgram,
          namaProgram: p.namaProgram,
          jabatan: p.jabatan,
          statusProgram: p.statusProgram || 'BELUM AMBIL TINDAKAN',
          noPindaan: 0,
          tarikhPindaan: '-',
          dikemaskiniOleh: '-',
          butiran: 'Tiada rekod pindaan BK04',
        });
      } else {
        pindaanList.forEach((rec) => {
          const detailStr = (rec.perubahan || [])
            .map((ch) => `${ch.jenisPerubahan}: ${ch.maklumatAsal || '-'} -> ${ch.maklumatTerkini || '-'}`)
            .join('; ');
          rows.push({
            kodProgram: p.kodProgram,
            namaProgram: p.namaProgram,
            jabatan: p.jabatan,
            statusProgram: p.statusProgram || 'BELUM AMBIL TINDAKAN',
            noPindaan: rec.noPindaan,
            tarikhPindaan: rec.tarikhPindaan || '-',
            dikemaskiniOleh: rec.dikemaskiniOleh || '-',
            butiran: detailStr || '-',
          });
        });
      }
    });
    return rows;
  }, [pusatPrograms]);

  const maxJabatanProg = Math.max(1, ...byJabatan.map((j) => j.count));
  const maxJabatanBudget = Math.max(1, ...byJabatan.map((j) => j.diagihkan.total));
  const maxOfficerProg = Math.max(1, ...officerInvolvements.map((o) => o.totalUniquePrograms));
  const maxStatusCount = Math.max(1, ...byStatus.map((s) => s.count));
  const maxJenisCount = Math.max(1, ...byJenis.map((j) => j.count));
  const maxYearCount = Math.max(1, ...byYear.map((y) => y.count));
  const maxMonthCount = Math.max(1, ...byMonth.map((m) => m.count));
  const maxOsAmount = Math.max(1, ...OS_KEYS.map((o) => financeAgg.diagihkan[o.key]));

  const sortedProgramsFinance = useMemo(() => {
    return [...pusatPrograms].sort((a, b) => (Number(b.jumlahRm) || 0) - (Number(a.jumlahRm) || 0));
  }, [pusatPrograms]);

  // Helper to generate institutional PDF reports
  const generatePdfReport = (
    reportTitle: string,
    filePrefix: string,
    headers: string[],
    body: Array<Array<string | number>>,
    rightAlignedCols: number[] = []
  ) => {
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 10;

      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 21, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('KEMENTERIAN PENDIDIKAN MALAYSIA · INSTITUT AMINUDDIN BAKI (IAB)', margin, 7.5);
      doc.setFontSize(11.5);
      doc.text(reportTitle.toUpperCase(), margin, 15);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const tarikhStr = new Date().toLocaleDateString('ms-MY', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      const yearLabel = filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`;
      doc.text(
        `Pusat: ${selectedPusat || '-'} | Skop: ${yearLabel} | Jumlah Rekod: ${body.length} | Tarikh Dijana: ${tarikhStr}`,
        margin,
        27
      );

      const columnStyles: Record<number, { halign: 'right' }> = {};
      rightAlignedCols.forEach((colIdx) => {
        columnStyles[colIdx] = { halign: 'right' };
      });

      autoTable(doc, {
        head: [headers],
        body,
        startY: 31,
        margin: { left: margin, right: margin, bottom: 12 },
        styles: {
          fontSize: 7.5,
          cellPadding: 2,
          overflow: 'linebreak',
          lineColor: [203, 213, 225],
          lineWidth: 0.15,
        },
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles,
      });

      const safePusat = (selectedPusat || 'IAB').replace(/[^A-Z0-9]/gi, '_').slice(0, 24);
      const fileName = `${filePrefix}_${safePusat}_${new Date().toISOString().slice(0, 10)}.pdf`;
      doc.save(fileName);
      onLogExport(`Muat turun PDF: ${reportTitle} (${selectedPusat})`);
      onNotify({
        type: 'success',
        title: 'Laporan PDF Berjaya Dijana',
        message: `${reportTitle} telah dimuat turun sebagai fail PDF.`,
      });
    } catch {
      onNotify({
        type: 'error',
        title: 'Gagal Menjana PDF',
        message: 'Berlaku ralat semasa menjana dokumen PDF. Sila cuba semula.',
      });
    }
  };

  const generateExcelReport = (
    reportTitle: string,
    sheetName: string,
    filePrefix: string,
    rows: Array<Record<string, string | number>>
  ) => {
    try {
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
      const safePusat = (selectedPusat || 'IAB').replace(/[^A-Z0-9]/gi, '_').slice(0, 24);
      XLSX.writeFile(
        wb,
        `${filePrefix}_${safePusat}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      onLogExport(`Muat turun Excel: ${reportTitle} (${selectedPusat})`);
      onNotify({
        type: 'success',
        title: 'Laporan Excel Berjaya Dijana',
        message: `${reportTitle} telah dimuat turun sebagai fail Excel (.xlsx).`,
      });
    } catch {
      onNotify({
        type: 'error',
        title: 'Gagal Menjana Excel',
        message: 'Berlaku ralat semasa menjana fail Excel. Sila cuba semula.',
      });
    }
  };

  // 5 Report definitions with structured filterable columns (medan) & rows
  const reportModules: ReportModuleDef[] = useMemo(
    () => [
      {
        id: 'prestasi_pusat',
        title: '1. Prestasi Keseluruhan Program Pusat',
        reportTitle: 'Laporan Prestasi Keseluruhan Program Pusat',
        sheetName: 'Prestasi Program Pusat',
        filePrefix: 'LAPORAN_PRESTASI_PUSAT',
        desc: 'Senarai lengkap program unik di bawah Pusat berserta status, tempoh, pengurusan, peserta & kewangan BK65.',
        countLabel: `${pusatPrograms.length} Program`,
        supportsJabatanFilter: true,
        supportsStatusFilter: true,
        columns: [
          { key: 'bil', label: 'Bil', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'kod', label: 'Kod Program', format: 'text', defaultVisible: true },
          { key: 'nama', label: 'Nama Program', format: 'text', defaultVisible: true },
          { key: 'jabatan', label: 'Jabatan', format: 'text', defaultVisible: true },
          { key: 'jenis', label: 'Jenis Program', format: 'text', defaultVisible: true },
          { key: 'tarikhMula', label: 'Tarikh Mula', format: 'text', defaultVisible: false },
          { key: 'tarikhTamat', label: 'Tarikh Tamat', format: 'text', defaultVisible: false },
          { key: 'tempoh', label: 'Tempoh', format: 'text', defaultVisible: true },
          { key: 'pengurus', label: 'Pengurus', format: 'text', defaultVisible: true },
          { key: 'pengurusBersama', label: 'Pengurus Bersama', format: 'text', defaultVisible: false },
          { key: 'urusSetia', label: 'Urus Setia', format: 'text', defaultVisible: false },
          { key: 'peserta', label: 'Bil. Peserta', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'bk65', label: 'Peruntukan BK65 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'belanja', label: 'Belanja Sebenar (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'penjimatan', label: 'Penjimatan (RM)', alignRight: true, format: 'rm', defaultVisible: false },
          { key: 'status', label: 'Status Program', format: 'text', defaultVisible: true },
        ],
        rows: pusatPrograms.map((p, i) => {
          const cells = {
            bil: i + 1,
            kod: p.kodProgram || '-',
            nama: p.namaProgram || '-',
            jabatan: p.jabatan || '-',
            jenis: p.jenisProgram || '-',
            tarikhMula: p.tarikhMula || '-',
            tarikhTamat: p.tarikhTamat || '-',
            tempoh: p.tempoh || formatDisplayDate(p.tarikhMula),
            pengurus: p.pengurusNama || '-',
            pengurusBersama: p.pengurusBersamaNama || '-',
            urusSetia: p.urusSetiaNama || '-',
            peserta: Number(p.bilanganPeserta) || 0,
            bk65: Number(p.jumlahRm) || 0,
            belanja: Number(p.jumlahBelanjaRm) || 0,
            penjimatan: Number(p.jumlahPenjimatanRm) || 0,
            status: p.statusProgram || '-',
          };
          return {
            id: p.id || `pp-${i}`,
            cells,
            jabatanVal: (p.jabatan || '').trim(),
            statusVal: (p.statusProgram || '').trim().toUpperCase(),
            searchBlob: `${p.kodProgram} ${p.namaProgram} ${p.jabatan} ${p.jenisProgram} ${p.pengurusNama} ${p.pengurusBersamaNama} ${p.urusSetiaNama} ${p.statusProgram}`.toLowerCase(),
          };
        }),
      },
      {
        id: 'prestasi_jabatan',
        title: '2. Prestasi Program Mengikut Jabatan',
        reportTitle: 'Laporan Prestasi Program Mengikut Jabatan',
        sheetName: 'Prestasi Jabatan',
        filePrefix: 'LAPORAN_PRESTASI_JABATAN',
        desc: 'Perbandingan prestasi pelaksanaan, kadar selesai dan jumlah kewangan setiap Jabatan di bawah Pusat.',
        countLabel: `${byJabatan.length} Jabatan`,
        supportsJabatanFilter: true,
        supportsStatusFilter: false,
        columns: [
          { key: 'bil', label: 'Bil', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'jabatan', label: 'Nama Jabatan', format: 'text', defaultVisible: true },
          { key: 'jumlahProg', label: 'Jumlah Program', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'selesai', label: 'Selesai', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'dalamTindakan', label: 'Dalam Tindakan', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'tanggung', label: 'Tanggung', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'batal', label: 'Batal', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'bk65', label: 'Peruntukan BK65 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'belanja', label: 'Belanja Sebenar (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'penjimatan', label: 'Penjimatan (RM)', alignRight: true, format: 'rm', defaultVisible: true },
        ],
        rows: byJabatan.map((j, i) => {
          const dalam = j.programs.filter(
            (p) => (p.statusProgram || '').trim().toUpperCase() === 'DALAM TINDAKAN'
          ).length;
          const tanggung = j.programs.filter(
            (p) => (p.statusProgram || '').trim().toUpperCase() === 'TANGGUNG'
          ).length;
          const batal = j.programs.filter(
            (p) => (p.statusProgram || '').trim().toUpperCase() === 'BATAL'
          ).length;
          return {
            id: `pj-${i}`,
            cells: {
              bil: i + 1,
              jabatan: j.jabatan,
              jumlahProg: j.count,
              selesai: j.selesai,
              dalamTindakan: dalam,
              tanggung,
              batal,
              bk65: j.diagihkan.total,
              belanja: j.belanja.total,
              penjimatan: j.penjimatan.total,
            },
            jabatanVal: j.jabatan.trim(),
            searchBlob: j.jabatan.toLowerCase(),
          };
        }),
      },
      {
        id: 'penglibatan_pegawai',
        title: '3. Penglibatan Pegawai Mengikut Program & Peranan',
        reportTitle: 'Laporan Penglibatan Pegawai Mengikut Program & Peranan',
        sheetName: 'Penglibatan Pegawai',
        filePrefix: 'LAPORAN_PENGLIBATAN_PEGAWAI',
        desc: 'Pecahan tugasan pegawai sebagai Pengurus, Pengurus Bersama dan Urus Setia tanpa pengiraan berganda.',
        countLabel: `${officerInvolvements.length} Pegawai`,
        supportsJabatanFilter: true,
        supportsStatusFilter: false,
        columns: [
          { key: 'bil', label: 'Bil', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'idPegawai', label: 'ID Pegawai', format: 'text', defaultVisible: true },
          { key: 'namaPegawai', label: 'Nama Pegawai', format: 'text', defaultVisible: true },
          { key: 'jabatan', label: 'Jabatan', format: 'text', defaultVisible: true },
          { key: 'jawatan', label: 'Jawatan', format: 'text', defaultVisible: false },
          { key: 'pengurus', label: 'Sebagai Pengurus', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'pengurusBersama', label: 'Sebagai Pengurus Bersama', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'urusSetia', label: 'Sebagai Urus Setia', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'programUnik', label: 'Jumlah Program Unik', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'selesai', label: 'Selesai', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'peruntukan', label: 'Peruntukan Kendalian (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'belanja', label: 'Belanja Sebenar (RM)', alignRight: true, format: 'rm', defaultVisible: false },
        ],
        rows: officerInvolvements.map((o, i) => ({
          id: o.pegawai.id || `op-${i}`,
          cells: {
            bil: i + 1,
            idPegawai: o.pegawai.id,
            namaPegawai: o.pegawai.nama,
            jabatan: o.pegawai.jabatan || '-',
            jawatan: o.pegawai.jawatan || '-',
            pengurus: o.pengurusCount,
            pengurusBersama: o.pengurusBersamaCount,
            urusSetia: o.urusSetiaCount,
            programUnik: o.totalUniquePrograms,
            selesai: o.selesaiCount,
            peruntukan: o.peruntukan,
            belanja: o.belanja,
          },
          jabatanVal: (o.pegawai.jabatan || '').trim(),
          searchBlob: `${o.pegawai.id} ${o.pegawai.nama} ${o.pegawai.jabatan || ''} ${o.pegawai.jawatan || ''}`.toLowerCase(),
        })),
      },
      {
        id: 'kewangan_os_bk65',
        title: '4. Peruntukan Kewangan Mengikut Kod OS (BK65)',
        reportTitle: 'Laporan Peruntukan Kewangan Mengikut Kod OS (BK65)',
        sheetName: 'Kewangan Kod OS BK65',
        filePrefix: 'LAPORAN_KEWANGAN_OS_BK65',
        desc: 'Pecahan OS21000, OS24000, OS27000 dan OS29000 bagi setiap jabatan dan jumlah keseluruhan BK65 Pusat.',
        countLabel: formatRMWithPrefix(financeAgg.diagihkan.total),
        supportsJabatanFilter: true,
        supportsStatusFilter: false,
        columns: [
          { key: 'bil', label: 'Bil', alignRight: true, format: 'text', defaultVisible: true },
          { key: 'jabatan', label: 'Jabatan / Ringkasan', format: 'text', defaultVisible: true },
          { key: 'bilProg', label: 'Bilangan Program', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'os21000', label: 'OS21000 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'os24000', label: 'OS24000 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'os27000', label: 'OS27000 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'os29000', label: 'OS29000 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'jumlahBk65', label: 'Jumlah BK65 (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'belanja', label: 'Belanja Sebenar (RM)', alignRight: true, format: 'rm', defaultVisible: true },
          { key: 'penjimatan', label: 'Penjimatan (RM)', alignRight: true, format: 'rm', defaultVisible: false },
        ],
        rows: [
          ...byJabatan.map((j, i) => ({
            id: `osj-${i}`,
            cells: {
              bil: i + 1,
              jabatan: j.jabatan,
              bilProg: j.count,
              os21000: j.diagihkan.os21000,
              os24000: j.diagihkan.os24000,
              os27000: j.diagihkan.os27000,
              os29000: j.diagihkan.os29000,
              jumlahBk65: j.diagihkan.total,
              belanja: j.belanja.total,
              penjimatan: j.penjimatan.total,
            },
            jabatanVal: j.jabatan.trim(),
            searchBlob: j.jabatan.toLowerCase(),
          })),
          {
            id: 'os-summary',
            isSummary: true,
            cells: {
              bil: '-',
              jabatan: 'JUMLAH KESELURUHAN PUSAT (UNIK)',
              bilProg: pusatPrograms.length,
              os21000: financeAgg.diagihkan.os21000,
              os24000: financeAgg.diagihkan.os24000,
              os27000: financeAgg.diagihkan.os27000,
              os29000: financeAgg.diagihkan.os29000,
              jumlahBk65: financeAgg.diagihkan.total,
              belanja: financeAgg.belanja.total,
              penjimatan: financeAgg.penjimatan.total,
            },
            searchBlob: 'jumlah keseluruhan pusat unik',
          },
        ],
      },
      {
        id: 'status_sejarah_bk04',
        title: '5. Status Program & Sejarah Pindaan (BK04)',
        reportTitle: 'Laporan Status Program & Sejarah Pindaan (BK04)',
        sheetName: 'Status & Pindaan BK04',
        filePrefix: 'LAPORAN_STATUS_PINDAAN_BK04',
        desc: 'Status semasa setiap program serta log terperinci semua rekod pindaan BK04 dan pegawai pengemaskini.',
        countLabel: `${bk04HistoryRows.length} Rekod`,
        supportsJabatanFilter: true,
        supportsStatusFilter: true,
        columns: [
          { key: 'bil', label: 'Bil', alignRight: true, format: 'int', defaultVisible: true },
          { key: 'kod', label: 'Kod Program', format: 'text', defaultVisible: true },
          { key: 'nama', label: 'Nama Program', format: 'text', defaultVisible: true },
          { key: 'jabatan', label: 'Jabatan', format: 'text', defaultVisible: true },
          { key: 'status', label: 'Status Program', format: 'text', defaultVisible: true },
          { key: 'noPindaan', label: 'No. Pindaan BK04', alignRight: true, format: 'text', defaultVisible: true },
          { key: 'tarikhPindaan', label: 'Tarikh Pindaan', format: 'text', defaultVisible: true },
          { key: 'dikemaskiniOleh', label: 'Dikemaskini Oleh', format: 'text', defaultVisible: true },
          { key: 'butiran', label: 'Butiran Pindaan BK04', format: 'text', defaultVisible: true },
        ],
        rows: bk04HistoryRows.map((r, i) => ({
          id: `bk04-${i}`,
          cells: {
            bil: i + 1,
            kod: r.kodProgram,
            nama: r.namaProgram,
            jabatan: r.jabatan,
            status: r.statusProgram,
            noPindaan: r.noPindaan > 0 ? `#${r.noPindaan}` : '-',
            tarikhPindaan: r.tarikhPindaan,
            dikemaskiniOleh: r.dikemaskiniOleh,
            butiran: r.butiran,
          },
          jabatanVal: (r.jabatan || '').trim(),
          statusVal: (r.statusProgram || '').trim().toUpperCase(),
          searchBlob: `${r.kodProgram} ${r.namaProgram} ${r.jabatan} ${r.statusProgram} ${r.dikemaskiniOleh} ${r.butiran}`.toLowerCase(),
        })),
      },
    ],
    [pusatPrograms, byJabatan, officerInvolvements, financeAgg, bk04HistoryRows]
  );

  const activePreviewModule = useMemo(
    () => reportModules.find((m) => m.id === previewReportId) || null,
    [reportModules, previewReportId]
  );

  const openReportPreview = (reportId: string, preferredFormat: 'PDF' | 'EXCEL') => {
    const mod = reportModules.find((m) => m.id === reportId);
    if (!mod) return;
    setPreviewReportId(reportId);
    setPreviewFormat(preferredFormat);
    setSelectedMedanKeys(
      mod.columns.filter((c) => c.defaultVisible !== false).map((c) => c.key)
    );
    setPreviewSearch('');
    setPreviewJabatanFilter('SEMUA');
    setPreviewStatusFilter('SEMUA');
  };

  const activePreviewColumns = useMemo(() => {
    if (!activePreviewModule) return [];
    const selectedSet = new Set(selectedMedanKeys);
    return activePreviewModule.columns.filter((c) => selectedSet.has(c.key));
  }, [activePreviewModule, selectedMedanKeys]);

  const previewStatusOptions = useMemo(() => {
    if (!activePreviewModule || !activePreviewModule.supportsStatusFilter) return [];
    const set = new Set<string>();
    activePreviewModule.rows.forEach((r) => {
      if (r.statusVal) set.add(r.statusVal);
    });
    return Array.from(set).sort();
  }, [activePreviewModule]);

  const previewJabatanOptions = useMemo(() => {
    if (!activePreviewModule || !activePreviewModule.supportsJabatanFilter) return [];
    const set = new Set<string>();
    activePreviewModule.rows.forEach((r) => {
      if (r.jabatanVal) set.add(r.jabatanVal);
    });
    return Array.from(set).sort();
  }, [activePreviewModule]);

  const filteredPreviewRows = useMemo(() => {
    if (!activePreviewModule) return [];
    const q = previewSearch.trim().toLowerCase();
    return activePreviewModule.rows.filter((row) => {
      if (row.isSummary) {
        return previewJabatanFilter === 'SEMUA' && !q;
      }
      if (
        activePreviewModule.supportsJabatanFilter &&
        previewJabatanFilter !== 'SEMUA' &&
        (row.jabatanVal || '').toUpperCase() !== previewJabatanFilter.toUpperCase()
      ) {
        return false;
      }
      if (
        activePreviewModule.supportsStatusFilter &&
        previewStatusFilter !== 'SEMUA' &&
        (row.statusVal || '').toUpperCase() !== previewStatusFilter.toUpperCase()
      ) {
        return false;
      }
      if (q && !row.searchBlob.includes(q)) {
        return false;
      }
      return true;
    });
  }, [activePreviewModule, previewSearch, previewJabatanFilter, previewStatusFilter]);

  const formatCellForDisplay = (col: ReportColumnDef, val: string | number | undefined): string => {
    if (val === undefined || val === null) return '-';
    if (col.format === 'rm') {
      return typeof val === 'number' ? formatRM(val) : String(val);
    }
    return String(val);
  };

  const handleDownloadFilteredPdf = () => {
    if (!activePreviewModule || activePreviewColumns.length === 0) return;
    const headers = activePreviewColumns.map((c) => c.label);
    const rightAlignedCols = activePreviewColumns
      .map((c, idx) => (c.alignRight ? idx : -1))
      .filter((idx) => idx >= 0);

    let seq = 0;
    const body = filteredPreviewRows.map((row) => {
      if (!row.isSummary) seq++;
      return activePreviewColumns.map((col) => {
        if (col.key === 'bil' && !row.isSummary) return seq;
        const val = row.cells[col.key];
        return col.format === 'rm' && typeof val === 'number' ? formatRM(val) : val ?? '-';
      });
    });

    generatePdfReport(
      activePreviewModule.reportTitle,
      activePreviewModule.filePrefix,
      headers,
      body,
      rightAlignedCols
    );
  };

  const handleDownloadFilteredExcel = () => {
    if (!activePreviewModule || activePreviewColumns.length === 0) return;
    let seq = 0;
    const excelRows = filteredPreviewRows.map((row) => {
      if (!row.isSummary) seq++;
      const out: Record<string, string | number> = {};
      activePreviewColumns.forEach((col) => {
        if (col.key === 'bil' && !row.isSummary) {
          out[col.label] = seq;
        } else {
          out[col.label] = row.cells[col.key] ?? '-';
        }
      });
      return out;
    });

    generateExcelReport(
      activePreviewModule.reportTitle,
      activePreviewModule.sheetName,
      activePreviewModule.filePrefix,
      excelRows
    );
  };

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
            2. Dashboard Pusat · Analitik, Kewangan BK65, Kalendar &amp; Pelaporan
          </span>
          <h3 className="text-base font-bold text-slate-900 mt-0.5 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-blue-900" />
            <span>DASHBOARD PUSAT ({selectedPusat || '-'})</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Paparan bersepadu prestasi jabatan dan pegawai, pecahan kewangan BK65 mengikut Kod OS, pemantauan tarikh, kalendar berpusat serta muat turun laporan PDF &amp; Excel.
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

          {/* 2. INTERACTIVE CHARTS: JABATAN & PEGAWAI */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Program Mengikut Jabatan */}
            <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                    Pecahan Mengikut Jabatan
                  </span>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                    <Building2 className="w-4 h-4 text-blue-900" />
                    <span>Program Mengikut Jabatan ({byJabatan.length})</span>
                  </h4>
                </div>
                <span className="text-[11px] text-slate-400">Klik jabatan untuk drill-down</span>
              </div>

              {byJabatan.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">Tiada jabatan direkodkan.</p>
              ) : (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {byJabatan.map((j) => {
                    const barW = (j.count / maxJabatanProg) * 100;
                    return (
                      <button
                        key={j.jabatan}
                        type="button"
                        onClick={() =>
                          onDrillDown(
                            j.jabatan,
                            `${j.count} program (${j.selesai} selesai) · ${formatRMWithPrefix(j.diagihkan.total)}`,
                            j.programs
                          )
                        }
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-blue-900 bg-slate-50/50 hover:bg-white transition-colors cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 uppercase truncate">
                            {j.jabatan}
                          </span>
                          <span className="font-mono text-[11px] text-slate-700 shrink-0 tabular-nums">
                            <strong>{j.count}</strong> prog · <span className="text-emerald-700">{j.selesai} selesai</span> · {formatRMWithPrefix(j.diagihkan.total)}
                          </span>
                        </div>
                        <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-900 rounded-full" style={{ width: `${barW}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Program Mengikut Pegawai */}
            <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                    Rekod Pegawai Pusat
                  </span>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                    <Users className="w-4 h-4 text-blue-900" />
                    <span>Program Mengikut Pegawai ({officerInvolvements.length})</span>
                  </h4>
                </div>
                <span className="text-[11px] text-slate-400">Klik pegawai untuk drill-down</span>
              </div>

              {officerInvolvements.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">Tiada rekod pegawai Pusat.</p>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {officerInvolvements.map((o) => {
                    const barW = (o.totalUniquePrograms / maxOfficerProg) * 100;
                    return (
                      <button
                        key={o.pegawai.id}
                        type="button"
                        onClick={() =>
                          onDrillDown(
                            o.pegawai.nama,
                            `${o.totalUniquePrograms} program unik · Pengurus: ${o.pengurusCount} · Bersama: ${o.pengurusBersamaCount} · Urus Setia: ${o.urusSetiaCount}`,
                            o.programs
                          )
                        }
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-blue-900 bg-slate-50/50 hover:bg-white transition-colors cursor-pointer space-y-1.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                          <span className="font-bold text-slate-900 uppercase truncate">
                            {o.pegawai.nama}
                          </span>
                          <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                            <strong className="text-slate-900">{o.totalUniquePrograms} prog</strong> · P:{o.pengurusCount} · PB:{o.pengurusBersamaCount} · US:{o.urusSetiaCount}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-slate-800 rounded-full" style={{ width: `${barW}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 3. INTERACTIVE CHARTS: STATUS, JENIS, TAHUN & PENGLIBATAN PERANAN */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {/* Status */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <div className="border-b border-slate-100 pb-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Status Pelaksanaan
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-0.5">Program Mengikut Status</h4>
              </div>
              <div className="space-y-2.5">
                {byStatus.map((item) => {
                  const cfg = getStatusConfig(item.label);
                  const barW = (item.count / maxStatusCount) * 100;
                  const color = STATUS_BAR_COLORS[item.label] || '#334155';
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        onDrillDown(
                          `Status: ${cfg.label}`,
                          `${item.count} program di bawah ${selectedPusat}`,
                          item.programs
                        )
                      }
                      className="w-full text-left group cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 group-hover:text-blue-900 truncate">
                          {cfg.label}
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${barW}%`, backgroundColor: color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Jenis */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <div className="border-b border-slate-100 pb-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Kategori Program
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-0.5">Program Mengikut Jenis</h4>
              </div>
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {byJenis.map((item) => {
                  const barW = (item.count / maxJenisCount) * 100;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        onDrillDown(
                          `Jenis: ${item.label}`,
                          `${item.count} program · ${formatRMWithPrefix(item.peruntukan)}`,
                          item.programs
                        )
                      }
                      className="w-full text-left group cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-slate-800 group-hover:text-blue-900 truncate">
                          {item.label}
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-900 rounded-full" style={{ width: `${barW}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tahun */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <div className="border-b border-slate-100 pb-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Rekod Pelbagai Tahun
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-0.5">Program Mengikut Tahun</h4>
              </div>
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {byYear.map((yr) => {
                  const barW = (yr.count / maxYearCount) * 100;
                  return (
                    <button
                      key={yr.tahun}
                      type="button"
                      onClick={() =>
                        onDrillDown(
                          `Tahun ${yr.tahun} · ${selectedPusat}`,
                          `${yr.count} program (${yr.selesai} selesai)`,
                          yr.programs
                        )
                      }
                      className="w-full text-left group cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-black text-slate-900 group-hover:text-blue-900">
                          {yr.tahun}
                        </span>
                        <span className="font-mono text-[11px] text-slate-700 tabular-nums">
                          <strong>{yr.count}</strong> prog · {yr.selesai} selesai
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${barW}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Penglibatan Peranan Donut */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="border-b border-slate-100 pb-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Peranan Pegawai
                </span>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                  <PieChart className="w-4 h-4 text-blue-900" />
                  <span>Pengurus / Bersama / Urus Setia</span>
                </h4>
              </div>

              <div className="flex flex-col items-center gap-3">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg viewBox="0 0 130 130" className="w-28 h-28 -rotate-90">
                    <circle cx="65" cy="65" r="50" fill="none" stroke="#e2e8f0" strokeWidth="16" />
                    {roleDonutSegments.segments.map((seg) => (
                      <circle
                        key={seg.role}
                        cx="65"
                        cy="65"
                        r="50"
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={hoveredRole === seg.role ? '19' : '16'}
                        strokeDasharray={`${seg.dashLength} ${roleDonutSegments.circumference}`}
                        strokeDashoffset={seg.dashOffset}
                        className="transition-all duration-200 cursor-pointer"
                        onMouseEnter={() => setHoveredRole(seg.role)}
                        onMouseLeave={() => setHoveredRole(null)}
                        onClick={() =>
                          onDrillDown(
                            `Peranan: ${seg.label} · ${selectedPusat}`,
                            `${seg.count} program`,
                            seg.programs
                          )
                        }
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-base font-black font-mono text-slate-900">
                      {statusKpis.total}
                    </span>
                    <span className="text-[9px] font-bold uppercase text-slate-500">Unik</span>
                  </div>
                </div>

                <div className="w-full space-y-1.5">
                  {roleDonutSegments.segments.map((seg) => (
                    <button
                      key={seg.role}
                      type="button"
                      onMouseEnter={() => setHoveredRole(seg.role)}
                      onMouseLeave={() => setHoveredRole(null)}
                      onClick={() =>
                        onDrillDown(
                          `Peranan: ${seg.label} · ${selectedPusat}`,
                          `${seg.count} program`,
                          seg.programs
                        )
                      }
                      className="w-full flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-blue-900 bg-slate-50/60 hover:bg-white cursor-pointer"
                    >
                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-xs"
                          style={{ backgroundColor: seg.color }}
                        />
                        {seg.label}
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {seg.count} ({seg.pct}%)
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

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

          {/* 7. MODUL PELAPORAN PUSAT (PREVIEW & PENAPIS MEDAN SEBELUM MUAT TURUN) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 block">
                  Modul Pelaporan Rasmi Pusat
                </span>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Download className="w-4 h-4 text-blue-900" />
                  <span>Preview, Tapis Medan &amp; Muat Turun Laporan (PDF &amp; Excel)</span>
                </h4>
              </div>
              <span className="text-[11px] text-slate-500">
                Semua laporan dipratonton &amp; boleh ditapis medan dahulu sebelum muat turun
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {reportModules.map((rep) => (
                <div
                  key={rep.id}
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h5 className="text-xs font-black text-slate-900 leading-snug">
                        {rep.title}
                      </h5>
                      <span className="text-[10px] font-mono font-bold text-blue-900 shrink-0">
                        {rep.countLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{rep.desc}</p>
                    <p className="text-[10px] font-semibold text-slate-500">
                      {rep.columns.length} medan tersedia untuk ditapis
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => openReportPreview(rep.id, 'PDF')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-blue-950 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview &amp; PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openReportPreview(rep.id, 'EXCEL')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Preview &amp; Excel</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL PREVIEW & PENAPIS MEDAN LAPORAN RASMI PUSAT                 */}
      {/* ================================================================= */}
      {activePreviewModule && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setPreviewReportId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
                  Pratonton &amp; Penapis Medan Laporan Rasmi Pusat
                </span>
                <h4 className="text-sm sm:text-base font-black tracking-tight mt-0.5 truncate">
                  {activePreviewModule.reportTitle}
                </h4>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Pusat: <strong className="text-white">{selectedPusat || '-'}</strong> · Skop:{' '}
                  <strong className="text-white">
                    {filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`}
                  </strong>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setPreviewFormat('PDF')}
                    className={`px-3 py-1.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                      previewFormat === 'PDF'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Format PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFormat('EXCEL')}
                    className={`px-3 py-1.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                      previewFormat === 'EXCEL'
                        ? 'bg-emerald-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Format Excel
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewReportId(null)}
                  className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
                  title="Tutup Preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Filter & Medan Selector Area */}
            <div className="px-5 sm:px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
              {/* Penapis Medan (Columns) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-blue-900" />
                    <span>Pilih Medan untuk Dipaparkan &amp; Dimuat Turun</span>
                    <span className="text-[11px] font-mono text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                      {activePreviewColumns.length} / {activePreviewModule.columns.length} medan
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMedanKeys(activePreviewModule.columns.map((c) => c.key))
                      }
                      className="px-2.5 py-1 text-[11px] font-bold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMedanKeys(
                          activePreviewModule.columns
                            .filter((c) => c.defaultVisible !== false)
                            .map((c) => c.key)
                        )
                      }
                      className="px-2.5 py-1 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer"
                    >
                      Medan Utama
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {activePreviewModule.columns.map((col) => {
                    const checked = selectedMedanKeys.includes(col.key);
                    return (
                      <label
                        key={col.key}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer select-none transition-colors ${
                          checked
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedMedanKeys((prev) =>
                              prev.includes(col.key)
                                ? prev.filter((k) => k !== col.key)
                                : [...prev, col.key]
                            );
                          }}
                          className="w-3.5 h-3.5 rounded border-slate-300 accent-amber-400"
                        />
                        <span>{col.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Penapis Rekod (Search / Jabatan / Status) */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-200">
                <div className="sm:col-span-5 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    placeholder="Tapis rekod (kod, nama, pegawai...)"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-900"
                  />
                </div>

                {activePreviewModule.supportsJabatanFilter && (
                  <div className="sm:col-span-4">
                    <select
                      value={previewJabatanFilter}
                      onChange={(e) => setPreviewJabatanFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    >
                      <option value="SEMUA">Semua Jabatan</option>
                      {previewJabatanOptions.map((jab) => (
                        <option key={jab} value={jab}>
                          {jab}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activePreviewModule.supportsStatusFilter && (
                  <div className="sm:col-span-3">
                    <select
                      value={previewStatusFilter}
                      onChange={(e) => setPreviewStatusFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    >
                      <option value="SEMUA">Semua Status</option>
                      {previewStatusOptions.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Live Table Preview */}
            <div className="flex-1 overflow-auto p-4 sm:p-5 bg-white">
              {activePreviewColumns.length === 0 ? (
                <div className="py-14 text-center text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl">
                  Sila pilih sekurang-kurangnya satu medan di atas untuk memaparkan pratonton laporan.
                </div>
              ) : filteredPreviewRows.length === 0 ? (
                <div className="py-14 text-center text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl">
                  Tiada rekod sepadan dengan penapis yang dipilih.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                        {activePreviewColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2.5 px-3 whitespace-nowrap ${
                              col.alignRight ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        let rowSeq = 0;
                        return filteredPreviewRows.map((row) => {
                          if (!row.isSummary) rowSeq++;
                          return (
                            <tr
                              key={row.id}
                              className={
                                row.isSummary
                                  ? 'bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300'
                                  : 'hover:bg-slate-50'
                              }
                            >
                              {activePreviewColumns.map((col) => {
                                const rawVal =
                                  col.key === 'bil' && !row.isSummary
                                    ? rowSeq
                                    : row.cells[col.key];
                                const formatted = formatCellForDisplay(col, rawVal);
                                return (
                                  <td
                                    key={col.key}
                                    className={`py-2 px-3 ${
                                      col.alignRight
                                        ? 'text-right font-mono tabular-nums whitespace-nowrap'
                                        : 'text-left text-slate-800'
                                    }`}
                                  >
                                    {formatted}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="px-5 sm:px-6 py-3.5 bg-slate-100 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  Memaparkan <strong className="text-slate-900">{filteredPreviewRows.length}</strong> rekod ·{' '}
                  <strong className="text-slate-900">{activePreviewColumns.length}</strong> medan aktif
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewReportId(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={activePreviewColumns.length === 0 || filteredPreviewRows.length === 0}
                  onClick={handleDownloadFilteredPdf}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed ${
                    previewFormat === 'PDF'
                      ? 'bg-slate-900 hover:bg-blue-950 text-white shadow-xs'
                      : 'bg-white hover:bg-slate-50 text-slate-900 border border-slate-300'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Muat Turun PDF</span>
                </button>
                <button
                  type="button"
                  disabled={activePreviewColumns.length === 0 || filteredPreviewRows.length === 0}
                  onClick={handleDownloadFilteredExcel}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed ${
                    previewFormat === 'EXCEL'
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs'
                      : 'bg-white hover:bg-slate-50 text-emerald-800 border border-emerald-300'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Muat Turun Excel (.xlsx)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
