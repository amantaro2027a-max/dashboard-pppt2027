import React, { useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Pegawai, ProgramItem } from '../types/program';
import { formatRM, formatRMWithPrefix } from '../utils/formatters';
import { getProgramFinanceAggregate } from '../utils/financeCalculations';
import {
  computeOfficerInvolvementList,
  formatDisplayDate,
} from '../utils/dashboardAnalytics';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

interface PusatPelaporanSectionProps {
  selectedPusat: string;
  filterTahun: string;
  jabatansUnderPusat: string[];
  pusatPrograms: ProgramItem[]; // Year-filtered & deduplicated by Kod Program
  pusatOfficers: Pegawai[];
  allPegawaiList: Pegawai[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onLogExport: (description: string) => void;
  onNotify: (payload: { type: 'success' | 'error'; title: string; message: string }) => void;
}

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

export const PusatPelaporanSection: React.FC<PusatPelaporanSectionProps> = ({
  selectedPusat,
  filterTahun,
  jabatansUnderPusat,
  pusatPrograms,
  pusatOfficers,
  allPegawaiList,
  isExpanded,
  onToggleExpand,
  onLogExport,
  onNotify,
}) => {
  // Modul Pelaporan Rasmi Pusat: Preview & Penapis Medan modal state
  const [previewReportId, setPreviewReportId] = useState<string | null>(null);
  const [previewFormat, setPreviewFormat] = useState<'PDF' | 'EXCEL'>('PDF');
  const [selectedMedanKeys, setSelectedMedanKeys] = useState<string[]>([]);
  const [previewSearch, setPreviewSearch] = useState<string>('');
  const [previewJabatanFilter, setPreviewJabatanFilter] = useState<string>('SEMUA');
  const [previewStatusFilter, setPreviewStatusFilter] = useState<string>('SEMUA');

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
            8. Modul Pelaporan Rasmi Pusat · Preview, Tapis Medan &amp; Muat Turun
          </span>
          <h3 className="text-base font-bold text-slate-900 mt-0.5 flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-900" />
            <span>MODUL PELAPORAN RASMI PUSAT ({selectedPusat || '-'})</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Preview, tapis medan &amp; muat turun laporan rasmi PDF dan Excel (.xlsx) bagi Pusat terpilih.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
          <div className="text-right">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">
              Laporan Tersedia
            </span>
            <span className="text-xs font-black text-slate-900 font-mono tabular-nums">
              {reportModules.length} Laporan · {filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-lg whitespace-nowrap">
            <span>{isExpanded ? 'Sembunyi' : 'Papar'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>
      </button>

      {isExpanded && (
        <div className="p-5 sm:p-6 border-t border-slate-200 bg-slate-50/40 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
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
                className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col justify-between gap-3"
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
