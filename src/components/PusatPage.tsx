import React, { useState, useMemo, useEffect } from 'react';
import { useProgramContext } from '../context/ProgramContext';
import {
  ProgramItem,
  Pegawai,
  PullbackSourceType,
  MessageTopik,
  JabatanAllocationRecord,
} from '../types/program';
import { formatRM, formatRMWithPrefix, formatNumber, getStatusConfig } from '../utils/formatters';
import { getCurrentFinanceYear, getFasaYear, getProgramYear } from '../utils/financeYear';
import { deduplicateProgramsByCode } from '../utils/programDedupe';
import {
  getPeruntukanDiluluskanStats,
  getProgramFinanceAggregate,
  computeJabatanFinanceSummary,
  computePusatPoolSummary,
  JabatanFinanceSummary,
} from '../utils/financeCalculations';
import {
  computeProgramStatusKpis,
  countUniqueRoleOfficers,
  getUniqueRoleOfficerDetails,
  buildOfficerDetailList,
  RoleOfficerDetail,
} from '../utils/dashboardAnalytics';
import {
  Landmark,
  Lock,
  ShieldAlert,
  ArrowRight,
  Eye,
  AlertTriangle,
  X,
  Wallet,
  RotateCcw,
  PlusCircle,
  Trash2,
  History,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { PusatJabatanChatSection } from './PusatJabatanChatSection';
import { DashboardPusatSection } from './DashboardPusatSection';
import { PusatPelaporanSection } from './PusatPelaporanSection';

const OS_META: Array<{
  key: 'os21000' | 'os24000' | 'os27000' | 'os29000';
  label: string;
  shortLabel: string;
}> = [
  { key: 'os21000', label: 'OS21000', shortLabel: 'OS21' },
  { key: 'os24000', label: 'OS24000', shortLabel: 'OS24' },
  { key: 'os27000', label: 'OS27000', shortLabel: 'OS27' },
  { key: 'os29000', label: 'OS29000', shortLabel: 'OS29' },
];

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

interface JabatanMetrics {
  jabatan: string;
  pegawaiCount: number;
  pegawaiList: Pegawai[];
  programs: ProgramItem[];
  totalPrograms: number;
  selesai: number;
  dalamTindakan: number;
  tanggung: number;
  belum: number;
  batal: number;
  peserta: number;
  hari: number;
  peruntukan: number;
  belanja: number;
  penjimatan: number;
  successRate: number;
  utilRate: number;
  finSummary: JabatanFinanceSummary;
}

interface OsInputRow {
  os21000: number;
  os24000: number;
  os27000: number;
  os29000: number;
}

export const PusatPage: React.FC = () => {
  const {
    programs,
    pegawaiList,
    pusatList,
    jabatanMap,
    fasaPeruntukanList,
    sumberKewanganList,
    jabatanAllocations,
    jabatanPullbacks,
    pusatJabatanMessages,
    addJabatanAllocationsBatch,
    deleteJabatanAllocation,
    addJabatanPullback,
    sendPusatJabatanMessage,
    deletePusatJabatanMessage,
    showNotification,
    currentUser,
    isSuperAdmin,
    getPageAccessMode,
    getAuthorizedPusatList,
    viewProgramDetail,
    setActiveTab,
    logActivity,
  } = useProgramContext();

  const pageMode = getPageAccessMode('PUSAT');
  const canAccess = Boolean(currentUser) && pageMode !== 'none';
  const canManagePusatFinance = Boolean(
    currentUser && (isSuperAdmin || (pageMode === 'edit' && currentUser.levelId === 'KETUA_PUSAT'))
  );
  const canUsePusatJabatanChat = Boolean(
    currentUser &&
      (isSuperAdmin ||
        currentUser.levelId === 'KETUA_PUSAT' ||
        currentUser.levelId === 'KETUA_JABATAN')
  );

  const authorizedPusatList = useMemo(() => {
    const base = getAuthorizedPusatList();
    if (isSuperAdmin) {
      const merged = new Set<string>([...pusatList, ...base]);
      programs.forEach((p) => {
        if (p.pusat && p.pusat !== 'TIDAK BERKENAAN') merged.add(p.pusat);
      });
      return Array.from(merged);
    }
    return base;
  }, [getAuthorizedPusatList, isSuperAdmin, pusatList, programs]);

  const [selectedPusat, setSelectedPusat] = useState<string>('');
  const [filterTahun, setFilterTahun] = useState<string>(() => String(getCurrentFinanceYear()));

  const [drillModal, setDrillModal] = useState<{
    title: string;
    subtitle?: string;
    items: ProgramItem[];
  } | null>(null);

  const [officerDrillModal, setOfficerDrillModal] = useState<{
    title: string;
    subtitle?: string;
    officers: RoleOfficerDetail[];
  } | null>(null);

  const [jabatanDrillModal, setJabatanDrillModal] = useState<{
    title: string;
    subtitle?: string;
    items: JabatanMetrics[];
  } | null>(null);

  // State for Agihan kepada Jabatan
  const [agihanYear, setAgihanYear] = useState<number>(() => getCurrentFinanceYear());
  const [agihanTarikh, setAgihanTarikh] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [agihanCatatan, setAgihanCatatan] = useState<string>('');
  const [agihanInputs, setAgihanInputs] = useState<Record<string, OsInputRow>>({});

  // State for TARIK warning confirmation modal
  const [tarikModal, setTarikModal] = useState<{
    jabatan: string;
    sumberBaki: PullbackSourceType;
    tahun: number;
    maxOs: OsInputRow;
    os21000: number;
    os24000: number;
    os27000: number;
    os29000: number;
    tarikh: string;
    catatan: string;
  } | null>(null);

  // State for Delete Agihan confirmation modal
  const [deleteAgihanTarget, setDeleteAgihanTarget] = useState<JabatanAllocationRecord | null>(null);

  // Expandable pullback logs per Jabatan
  const [expandedPullbackJabs, setExpandedPullbackJabs] = useState<Record<string, boolean>>({});

  // Pusat-Jabatan private communication state
  const [chatJabatanFilter, setChatJabatanFilter] = useState<string>('SEMUA');
  const [chatTargetJabatan, setChatTargetJabatan] = useState<string>('');
  const [chatTopik, setChatTopik] = useState<MessageTopik>('BAKI');
  const [chatText, setChatText] = useState<string>('');

  // By default hide all sections except Section 1 (1. Nama Pusat)
  const [expandedSections, setExpandedSections] = useState<{
    statistikPusat: boolean;
    dashboardPusat: boolean;
    peruntukanPusat: boolean;
    s2: boolean;
    s2b: boolean;
    s2c: boolean;
    chat: boolean;
    pelaporan: boolean;
  }>({
    statistikPusat: false,
    dashboardPusat: false,
    peruntukanPusat: false,
    s2: false,
    s2b: false,
    s2c: false,
    chat: false,
    pelaporan: false,
  });

  const toggleSection = (key: keyof typeof expandedSections) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (authorizedPusatList.length === 0) {
      setSelectedPusat('');
    } else if (!selectedPusat || !authorizedPusatList.includes(selectedPusat)) {
      setSelectedPusat(authorizedPusatList[0]);
    }
  }, [authorizedPusatList, selectedPusat]);

  useEffect(() => {
    if (filterTahun !== 'SEMUA') {
      const yrNum = Number(filterTahun);
      if (!isNaN(yrNum)) setAgihanYear(yrNum);
    }
  }, [filterTahun]);

  const availableYears = useMemo(() => {
    const set = new Set<string>([
      String(getCurrentFinanceYear()),
      ...programs.map((p) => String(getProgramYear(p))),
      ...(fasaPeruntukanList || []).map((f) => String(getFasaYear(f))),
      ...(jabatanAllocations || []).map((a) => String(a.tahun)),
      ...(jabatanPullbacks || []).map((pb) => String(pb.tahun)),
    ]);
    return Array.from(set).sort().reverse();
  }, [programs, fasaPeruntukanList, jabatanAllocations, jabatanPullbacks]);

  // Peruntukan Diluluskan dari Page Peruntukan bagi Pusat terpilih (lengkap pecahan OS & Sumber Kewangan)
  const peruntukanPusatStats = useMemo(() => {
    if (!selectedPusat) {
      return getPeruntukanDiluluskanStats([], sumberKewanganList, [], 'SEMUA');
    }
    return getPeruntukanDiluluskanStats(
      fasaPeruntukanList,
      sumberKewanganList,
      [selectedPusat],
      filterTahun === 'SEMUA' ? 'SEMUA' : filterTahun
    );
  }, [fasaPeruntukanList, sumberKewanganList, selectedPusat, filterTahun]);

  const peruntukanDiluluskan = peruntukanPusatStats.overall.total;

  // Autohide OS yang bernilai 0.00 daripada Page Peruntukan
  const activeOsList = useMemo(
    () => OS_META.filter((osItem) => (peruntukanPusatStats.overall[osItem.key] || 0) > 0),
    [peruntukanPusatStats]
  );

  const canDeleteAgihanRecord = (rec: JabatanAllocationRecord) => {
    if (isSuperAdmin) return { allowed: true, expired: false };
    if (currentUser?.levelId !== 'KETUA_PUSAT' || pageMode !== 'edit') {
      return { allowed: false, expired: false };
    }
    const createdMs = rec.createdAtMs ?? (rec.createdAt ? Date.parse(rec.createdAt) : NaN);
    if (!isNaN(createdMs) && Date.now() - createdMs <= THREE_DAYS_MS) {
      return { allowed: true, expired: false };
    }
    return { allowed: false, expired: true };
  };

  // Programs filtered to selectedPusat across all years (deduplicated by Kod Program)
  const allPusatPrograms = useMemo(() => {
    if (!selectedPusat) return [];
    return deduplicateProgramsByCode(programs.filter((p) => p.pusat === selectedPusat));
  }, [programs, selectedPusat]);

  // Programs filtered to selectedPusat and optional year (deduplicated by Kod Program)
  const pusatPrograms = useMemo(() => {
    if (!selectedPusat) return [];
    return deduplicateProgramsByCode(
      programs.filter((p) => {
        if (p.pusat !== selectedPusat) return false;
        if (filterTahun !== 'SEMUA' && String(getProgramYear(p)) !== filterTahun) return false;
        return true;
      })
    );
  }, [programs, selectedPusat, filterTahun]);

  // Jabatans under selectedPusat
  const jabatansUnderPusat = useMemo(() => {
    if (!selectedPusat) return [];
    const set = new Set<string>(jabatanMap[selectedPusat] || []);
    pusatPrograms.forEach((p) => {
      if (p.jabatan && p.jabatan !== 'TIDAK BERKENAAN') set.add(p.jabatan);
    });
    pegawaiList.forEach((pg) => {
      if (pg.pusat === selectedPusat && pg.jabatan && pg.jabatan !== 'TIDAK BERKENAAN') {
        set.add(pg.jabatan);
      }
    });
    return Array.from(set);
  }, [selectedPusat, jabatanMap, pusatPrograms, pegawaiList]);

  // Strictly Master Data Jabatans for selectedPusat (used for Blue Agihan flashcards)
  const masterJabatansForPusat = useMemo(
    () =>
      (jabatanMap[selectedPusat] || []).filter(
        (j) => j && j !== 'SEMUA JABATAN' && j !== 'TIDAK BERKENAAN'
      ),
    [jabatanMap, selectedPusat]
  );

  // Officers under selectedPusat (plus any officer assigned on pusatPrograms)
  const pusatOfficers = useMemo(() => {
    if (!selectedPusat) return [];
    const byId = new Map<string, Pegawai>();
    pegawaiList.forEach((pg) => {
      if (
        pg.pusat === selectedPusat ||
        (pg.jabatan && jabatansUnderPusat.includes(pg.jabatan))
      ) {
        byId.set(pg.id, pg);
      }
    });
    pusatPrograms.forEach((p) => {
      pegawaiList.forEach((pg) => {
        const idNorm = (pg.id || '').trim().toUpperCase();
        const nmNorm = (pg.nama || '').trim().toUpperCase();
        const match =
          (idNorm &&
            ((p.pengurusId || '').trim().toUpperCase() === idNorm ||
              (p.pengurusBersamaId || '').trim().toUpperCase() === idNorm ||
              (p.urusSetiaId || '').trim().toUpperCase() === idNorm)) ||
          (nmNorm &&
            ((p.pengurusNama || '').trim().toUpperCase() === nmNorm ||
              (p.pengurusBersamaNama || '').trim().toUpperCase() === nmNorm ||
              (p.urusSetiaNama || '').trim().toUpperCase() === nmNorm));
        if (match && !byId.has(pg.id)) {
          byId.set(pg.id, pg);
        }
      });
    });
    return Array.from(byId.values());
  }, [pegawaiList, selectedPusat, jabatansUnderPusat, pusatPrograms]);

  // Per-Jabatan aggregated metrics + OS Breakdown Summary
  const jabatanMetricsList: JabatanMetrics[] = useMemo(() => {
    return jabatansUnderPusat.map((jab) => {
      const progs = pusatPrograms.filter((p) => p.jabatan === jab);
      const offs = pusatOfficers.filter((pg) => pg.jabatan === jab);

      let selesai = 0;
      let dalamTindakan = 0;
      let tanggung = 0;
      let belum = 0;
      let batal = 0;
      let peserta = 0;
      let hari = 0;

      progs.forEach((p) => {
        const st = (p.statusProgram || '').trim().toUpperCase();
        if (st === 'SELESAI') selesai++;
        else if (st === 'DALAM TINDAKAN') dalamTindakan++;
        else if (st === 'TANGGUNG') tanggung++;
        else if (st === 'BATAL') batal++;
        else belum++;

        if (st !== 'BATAL') {
          peserta += Number(p.bilanganPeserta) || 0;
          hari += Number(p.jumlahHari) || 0;
        }
      });

      const fin = getProgramFinanceAggregate(progs, true);
      const peruntukan = fin.diagihkan.total;
      const belanja = fin.belanja.total;
      const penjimatan = fin.penjimatan.total;

      const finSummary = computeJabatanFinanceSummary(
        jab,
        filterTahun,
        programs,
        jabatanAllocations,
        jabatanPullbacks,
        selectedPusat
      );

      const active = progs.length - batal;
      const successRate = active > 0 ? Math.round((selesai / active) * 100) : 0;
      const utilRate = peruntukan > 0 ? Math.round((belanja / peruntukan) * 100) : 0;

      return {
        jabatan: jab,
        pegawaiCount: offs.length,
        pegawaiList: offs,
        programs: progs,
        totalPrograms: progs.length,
        selesai,
        dalamTindakan,
        tanggung,
        belum,
        batal,
        peserta,
        hari,
        peruntukan,
        belanja,
        penjimatan,
        successRate,
        utilRate,
        finSummary,
      };
    });
  }, [
    jabatansUnderPusat,
    pusatPrograms,
    pusatOfficers,
    filterTahun,
    programs,
    jabatanAllocations,
    jabatanPullbacks,
    selectedPusat,
  ]);

  // Pusat Pool Summary for Agihan kepada Jabatan (always targeted at agihanYear)
  const effectiveAgihanYear = filterTahun === 'SEMUA' ? agihanYear : Number(filterTahun) || agihanYear;

  const pusatPool = useMemo(() => {
    return computePusatPoolSummary(
      selectedPusat,
      effectiveAgihanYear,
      fasaPeruntukanList,
      sumberKewanganList,
      jabatanAllocations,
      jabatanPullbacks
    );
  }, [
    selectedPusat,
    effectiveAgihanYear,
    fasaPeruntukanList,
    sumberKewanganList,
    jabatanAllocations,
    jabatanPullbacks,
  ]);

  // Reset agihan inputs & default chat Jabatan when selectedPusat changes
  useEffect(() => {
    setAgihanInputs({});
    if (jabatansUnderPusat.length > 0 && !jabatansUnderPusat.includes(chatTargetJabatan)) {
      setChatTargetJabatan(
        currentUser?.levelId === 'KETUA_JABATAN' && currentUser?.jabatan
          ? currentUser.jabatan
          : jabatansUnderPusat[0]
      );
    }
  }, [selectedPusat, jabatansUnderPusat, chatTargetJabatan, currentUser]);

  // Planned Agihan totals across all Jabatans in current form
  const plannedAgihanTotals = useMemo(() => {
    let os21000 = 0;
    let os24000 = 0;
    let os27000 = 0;
    let os29000 = 0;
    jabatansUnderPusat.forEach((jab) => {
      const row = agihanInputs[jab];
      if (!row) return;
      os21000 += Math.max(0, Number(row.os21000) || 0);
      os24000 += Math.max(0, Number(row.os24000) || 0);
      os27000 += Math.max(0, Number(row.os27000) || 0);
      os29000 += Math.max(0, Number(row.os29000) || 0);
    });
    return {
      os21000,
      os24000,
      os27000,
      os29000,
      total: os21000 + os24000 + os27000 + os29000,
    };
  }, [jabatansUnderPusat, agihanInputs]);

  const bakiPusatSelepasAgihan = useMemo(
    () => ({
      os21000: pusatPool.bakiPusatUntukAgihan.os21000 - plannedAgihanTotals.os21000,
      os24000: pusatPool.bakiPusatUntukAgihan.os24000 - plannedAgihanTotals.os24000,
      os27000: pusatPool.bakiPusatUntukAgihan.os27000 - plannedAgihanTotals.os27000,
      os29000: pusatPool.bakiPusatUntukAgihan.os29000 - plannedAgihanTotals.os29000,
      total: pusatPool.bakiPusatUntukAgihan.total - plannedAgihanTotals.total,
    }),
    [pusatPool, plannedAgihanTotals]
  );

  // Rekod Agihan per Jabatan matrix (ordered chronologically)
  const agihanMatrix = useMemo(() => {
    const byJab: Record<string, JabatanAllocationRecord[]> = {};
    jabatansUnderPusat.forEach((jab) => {
      byJab[jab] = (jabatanAllocations || [])
        .filter((rec) => {
          if ((rec.pusat || '').trim().toUpperCase() !== (selectedPusat || '').trim().toUpperCase())
            return false;
          if ((rec.jabatan || '').trim().toUpperCase() !== jab.trim().toUpperCase()) return false;
          if (filterTahun !== 'SEMUA' && String(rec.tahun) !== filterTahun) return false;
          return true;
        })
        .sort((a, b) => (a.tarikh || a.createdAt || '').localeCompare(b.tarikh || b.createdAt || ''));
    });

    const maxRows = Math.max(
      1,
      ...jabatansUnderPusat.map((j) => (byJab[j] ? byJab[j].length : 0))
    );

    const totalsByJab: Record<
      string,
      { os21000: number; os24000: number; os27000: number; os29000: number; total: number }
    > = {};
    jabatansUnderPusat.forEach((jab) => {
      const list = byJab[jab] || [];
      totalsByJab[jab] = list.reduce(
        (acc, r) => ({
          os21000: acc.os21000 + (Number(r.os21000) || 0),
          os24000: acc.os24000 + (Number(r.os24000) || 0),
          os27000: acc.os27000 + (Number(r.os27000) || 0),
          os29000: acc.os29000 + (Number(r.os29000) || 0),
          total: acc.total + (Number(r.jumlah) || 0),
        }),
        { os21000: 0, os24000: 0, os27000: 0, os29000: 0, total: 0 }
      );
    });

    return { byJab, maxRows, totalsByJab };
  }, [jabatansUnderPusat, jabatanAllocations, selectedPusat, filterTahun]);

  // Filtered Pusat-Jabatan Messages
  const filteredPusatMessages = useMemo(() => {
    if (!canUsePusatJabatanChat || !selectedPusat) return [];
    const pusUpper = selectedPusat.trim().toUpperCase();
    return (pusatJabatanMessages || [])
      .filter((m) => {
        if ((m.pusat || '').trim().toUpperCase() !== pusUpper) return false;
        if (filterTahun !== 'SEMUA' && String(m.tahun) !== filterTahun) return false;
        if (
          chatJabatanFilter !== 'SEMUA' &&
          (m.jabatan || '').trim().toUpperCase() !== chatJabatanFilter.trim().toUpperCase()
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }, [canUsePusatJabatanChat, selectedPusat, pusatJabatanMessages, filterTahun, chatJabatanFilter]);

  const handleAgihanInputChange = (
    jabatan: string,
    field: keyof OsInputRow,
    val: string
  ) => {
    const num = val === '' ? 0 : Math.max(0, Number(val) || 0);
    setAgihanInputs((prev) => ({
      ...prev,
      [jabatan]: {
        os21000: prev[jabatan]?.os21000 ?? 0,
        os24000: prev[jabatan]?.os24000 ?? 0,
        os27000: prev[jabatan]?.os27000 ?? 0,
        os29000: prev[jabatan]?.os29000 ?? 0,
        [field]: num,
      },
    }));
  };

  const handleSubmitAgihanBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPusat) return;

    const entries = jabatansUnderPusat
      .map((jab) => {
        const row = agihanInputs[jab] || { os21000: 0, os24000: 0, os27000: 0, os29000: 0 };
        return {
          pusat: selectedPusat,
          jabatan: jab,
          tahun: effectiveAgihanYear,
          tarikh: agihanTarikh || new Date().toISOString().slice(0, 10),
          os21000: Number(row.os21000) || 0,
          os24000: Number(row.os24000) || 0,
          os27000: Number(row.os27000) || 0,
          os29000: Number(row.os29000) || 0,
          catatan: agihanCatatan.trim(),
        };
      })
      .filter((en) => en.os21000 + en.os24000 + en.os27000 + en.os29000 > 0);

    if (entries.length === 0) {
      showNotification({
        type: 'error',
        title: 'Tiada Amaun Agihan',
        message: 'Sila masukkan sekurang-kurangnya satu amaun pecahan OS untuk diagihkan kepada Jabatan.',
      });
      return;
    }

    const res = addJabatanAllocationsBatch(entries);
    if (!res.success) {
      showNotification({
        type: 'error',
        title: 'Gagal Mengagihkan Peruntukan',
        message: res.message || 'Agihan peruntukan kepada Jabatan tidak dapat disimpan.',
      });
      return;
    }

    setAgihanInputs({});
    setAgihanCatatan('');
    showNotification({
      type: 'success',
      title: 'Agihan Kepada Jabatan Berjaya',
      message: res.message || 'Agihan peruntukan kepada Jabatan telah berjaya direkodkan.',
    });
  };

  const openTarikModal = (jabatan: string, sumberBaki: PullbackSourceType) => {
    const targetYr = filterTahun === 'SEMUA' ? effectiveAgihanYear : Number(filterTahun) || effectiveAgihanYear;
    const yrSummary = computeJabatanFinanceSummary(
      jabatan,
      targetYr,
      programs,
      jabatanAllocations,
      jabatanPullbacks,
      selectedPusat
    );
    const maxSource =
      sumberBaki === 'ASAL' ? yrSummary.availableTarikAsal : yrSummary.availableTarikPenjimatan;

    setTarikModal({
      jabatan,
      sumberBaki,
      tahun: targetYr,
      maxOs: {
        os21000: maxSource.os21000,
        os24000: maxSource.os24000,
        os27000: maxSource.os27000,
        os29000: maxSource.os29000,
      },
      os21000: maxSource.os21000,
      os24000: maxSource.os24000,
      os27000: maxSource.os27000,
      os29000: maxSource.os29000,
      tarikh: new Date().toISOString().slice(0, 10),
      catatan: '',
    });
  };

  const handleConfirmTarik = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tarikModal || !selectedPusat) return;

    const res = addJabatanPullback({
      pusat: selectedPusat,
      jabatan: tarikModal.jabatan,
      tahun: tarikModal.tahun,
      jenisTindakan: 'TARIK',
      sumberBaki: tarikModal.sumberBaki,
      tarikh: tarikModal.tarikh || new Date().toISOString().slice(0, 10),
      os21000: Number(tarikModal.os21000) || 0,
      os24000: Number(tarikModal.os24000) || 0,
      os27000: Number(tarikModal.os27000) || 0,
      os29000: Number(tarikModal.os29000) || 0,
      catatan: tarikModal.catatan.trim(),
    });

    if (!res.success) {
      showNotification({
        type: 'error',
        title: 'Gagal Menarik Baki Jabatan',
        message: res.message || 'Penarikan baki tidak berjaya.',
      });
      return;
    }

    setTarikModal(null);
    showNotification({
      type: 'success',
      title: 'Penarikan Baki Berjaya',
      message: res.message || 'Baki jabatan telah ditarik dan digabungkan semula ke Baki Pusat.',
    });
  };

  const handleConfirmDeleteAgihan = () => {
    if (!deleteAgihanTarget) return;
    const res = deleteJabatanAllocation(deleteAgihanTarget.id);
    setDeleteAgihanTarget(null);
    showNotification({
      type: res.success ? 'success' : 'error',
      title: res.success ? 'Rekod Agihan Dipadam' : 'Gagal Memadam Rekod',
      message: res.message || (res.success ? 'Rekod agihan telah dipadam dan baki Pusat dikembalikan.' : 'Tidak berjaya.'),
    });
  };

  const handleSendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPusat) return;
    const targetJab =
      chatTargetJabatan ||
      (currentUser?.levelId === 'KETUA_JABATAN' ? currentUser.jabatan || '' : jabatansUnderPusat[0] || '');
    if (!targetJab) {
      showNotification({
        type: 'error',
        title: 'Tiada Jabatan Dipilih',
        message: 'Sila pilih Jabatan untuk menghantar mesej.',
      });
      return;
    }
    const res = sendPusatJabatanMessage({
      pusat: selectedPusat,
      jabatan: targetJab,
      tahun: effectiveAgihanYear,
      mesej: chatText,
      topik: chatTopik,
    });
    if (!res.success) {
      showNotification({
        type: 'error',
        title: 'Gagal Menghantar Mesej',
        message: res.message || 'Sila cuba lagi.',
      });
      return;
    }
    setChatText('');
  };

  const pusatStatusKpis = useMemo(
    () => computeProgramStatusKpis(pusatPrograms),
    [pusatPrograms]
  );

  const pusatRoleOfficerCounts = useMemo(
    () => countUniqueRoleOfficers(pusatPrograms, pegawaiList),
    [pusatPrograms, pegawaiList]
  );

  const pusatRoleOfficerDetails = useMemo(
    () => getUniqueRoleOfficerDetails(pusatPrograms, pegawaiList),
    [pusatPrograms, pegawaiList]
  );

  const pusatAllOfficerDetails = useMemo(
    () => buildOfficerDetailList(pusatOfficers, pusatPrograms),
    [pusatOfficers, pusatPrograms]
  );

  const pusatBelanjaSebenarCard = peruntukanDiluluskan - pusatPool.bakiPusatUntukAgihan.total;

  if (!canAccess) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 shadow-sm text-center">
          <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-5 border-4 border-rose-50">
            <Lock className="w-8 h-8" />
          </div>
          <span className="text-xs font-bold uppercase tracking-widest text-rose-600 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
            Akses Dihadkan · Kebenaran Halaman Diperlukan
          </span>
          <h2 className="text-2xl font-black text-slate-900 mt-4 tracking-tight">
            Halaman Pusat (IAB)
          </h2>
          <p className="text-slate-600 text-sm max-w-lg mx-auto mt-2 leading-relaxed">
            {currentUser
              ? 'Akaun anda tidak mempunyai kebenaran untuk memaparkan Halaman Pusat. Sila hubungi Super Admin untuk menetapkan kebenaran dalam KEBENARAN VIEW/PAPAR PAGE.'
              : 'Halaman ini memerlukan log masuk pengguna. Sila log masuk melalui Portal Admin untuk melihat maklumat Pusat anda.'}
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            {!currentUser && (
              <button
                onClick={() => setActiveTab('admin')}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                <span>Log Masuk Portal Admin</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => setActiveTab('selamatDatang')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Kembali ke Selamat Datang
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      {/* ================================================================= */}
      {/* 1. NAMA PUSAT & KAWALAN TAPISAN                                    */}
      {/* ================================================================= */}
      <section className="bg-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Landmark className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-widest bg-blue-600/30 text-blue-300 border border-blue-400/30 px-2 py-0.5 rounded">
                  1. Nama Pusat
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border bg-slate-800 text-slate-300 border-slate-700">
                  {isSuperAdmin
                    ? 'Akses Penuh Super Admin'
                    : pageMode === 'edit'
                    ? 'Akses Pusat Pengguna (Edit)'
                    : 'Mod Paparan Sahaja (View Only)'}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-1.5 uppercase">
                {selectedPusat || 'Tiada Pusat Ditugaskan'}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                {isSuperAdmin
                  ? 'Paparan analitik lengkap mengikut Pusat dan perbandingan jabatan di bawahnya.'
                  : 'Paparan ditapis secara automatik mengikut Pusat yang berdaftar di bawah profil akaun anda.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Filter Tahun */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Tahun Program
              </label>
              <select
                value={filterTahun}
                onChange={(e) => setFilterTahun(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-800 border border-slate-700 text-white rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400"
              >
                <option value="SEMUA">SEMUA TAHUN</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            {/* Pusat Selector (Super Admin or multiple authorized) */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Pilih Pusat {isSuperAdmin ? '(Super Admin)' : '(Terkunci Mengikut Akaun)'}
              </label>
              <select
                value={selectedPusat}
                disabled={!isSuperAdmin && authorizedPusatList.length <= 1}
                onChange={(e) => setSelectedPusat(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-800 border border-slate-700 text-white rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400 max-w-xs disabled:opacity-75"
              >
                {authorizedPusatList.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2. RINGKASAN STATISTIK PUSAT                                      */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('statistikPusat')}
          className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              2. Ringkasan Statistik Pusat
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5 uppercase">
              RINGKASAN STATISTIK PUSAT ({selectedPusat || '-'})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Ringkasan jabatan &amp; pegawai, status program, kewangan pusat serta agihan mengikut jabatan (data induk).
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            <span className="text-xs font-bold text-slate-600 tabular-nums">
              {jabatansUnderPusat.length} Jabatan · {pusatStatusKpis.total} Program
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
              <span>{expandedSections.statistikPusat ? 'Sembunyi' : 'Papar'}</span>
              {expandedSections.statistikPusat ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </div>
        </button>

        {expandedSections.statistikPusat && (
          <div className="px-6 pb-6 pt-4 border-t border-slate-100 space-y-5">
            {/* Kumpulan 1: Jabatan & Pegawai (Hijau) */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 block">
                Ringkasan Jabatan &amp; Pegawai Pusat (Klik kad untuk perincian)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setJabatanDrillModal({
                      title: `Senarai Jabatan · ${selectedPusat}`,
                      subtitle: `${jabatansUnderPusat.length} jabatan (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      items: jabatanMetricsList,
                    })
                  }
                  className="group text-left bg-emerald-100/80 border border-emerald-300 hover:bg-emerald-200 hover:border-emerald-800 hover:ring-1 hover:ring-emerald-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-emerald-900/80 group-hover:text-emerald-950 block">
                    Jumlah Jabatan
                  </span>
                  <span className="text-lg font-black text-emerald-700 group-hover:text-emerald-950 tabular-nums mt-0.5 block">
                    {jabatansUnderPusat.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOfficerDrillModal({
                      title: `Jumlah Pegawai Keseluruhan · ${selectedPusat}`,
                      subtitle: `${pusatOfficers.length} pegawai (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      officers: pusatAllOfficerDetails,
                    })
                  }
                  className="group text-left bg-emerald-100/80 border border-emerald-300 hover:bg-emerald-200 hover:border-emerald-800 hover:ring-1 hover:ring-emerald-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-emerald-900/80 group-hover:text-emerald-950 block">
                    Jumlah Pegawai Keseluruhan
                  </span>
                  <span className="text-lg font-black text-emerald-700 group-hover:text-emerald-950 tabular-nums mt-0.5 block">
                    {pusatOfficers.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOfficerDrillModal({
                      title: `Pegawai (Pengurus) · ${selectedPusat}`,
                      subtitle: `${pusatRoleOfficerCounts.pengurus} pegawai (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      officers: pusatRoleOfficerDetails.pengurus,
                    })
                  }
                  className="group text-left bg-emerald-100/80 border border-emerald-300 hover:bg-emerald-200 hover:border-emerald-800 hover:ring-1 hover:ring-emerald-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-emerald-900/80 group-hover:text-emerald-950 block">
                    Bil. Pegawai (Pengurus)
                  </span>
                  <span className="text-lg font-black text-emerald-700 group-hover:text-emerald-950 tabular-nums mt-0.5 block">
                    {pusatRoleOfficerCounts.pengurus}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOfficerDrillModal({
                      title: `Pegawai (Pengurus Bersama) · ${selectedPusat}`,
                      subtitle: `${pusatRoleOfficerCounts.pengurusBersama} pegawai (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      officers: pusatRoleOfficerDetails.pengurusBersama,
                    })
                  }
                  className="group text-left bg-emerald-100/80 border border-emerald-300 hover:bg-emerald-200 hover:border-emerald-800 hover:ring-1 hover:ring-emerald-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-emerald-900/80 group-hover:text-emerald-950 block">
                    Bil. Pegawai (Pengurus Bersama)
                  </span>
                  <span className="text-lg font-black text-emerald-700 group-hover:text-emerald-950 tabular-nums mt-0.5 block">
                    {pusatRoleOfficerCounts.pengurusBersama}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOfficerDrillModal({
                      title: `Pegawai (Urus Setia) · ${selectedPusat}`,
                      subtitle: `${pusatRoleOfficerCounts.urusSetia} pegawai (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      officers: pusatRoleOfficerDetails.urusSetia,
                    })
                  }
                  className="group text-left bg-emerald-100/80 border border-emerald-300 hover:bg-emerald-200 hover:border-emerald-800 hover:ring-1 hover:ring-emerald-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-emerald-900/80 group-hover:text-emerald-950 block">
                    Bil. Pegawai (Urus Setia)
                  </span>
                  <span className="text-lg font-black text-emerald-700 group-hover:text-emerald-950 tabular-nums mt-0.5 block">
                    {pusatRoleOfficerCounts.urusSetia}
                  </span>
                </button>
              </div>
            </div>

            {/* Kumpulan 2: Program Pusat (Biru) & Mengikut Jabatan (Merah) */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-blue-700 block">
                Ringkasan Program Pusat (Klik kad untuk senarai program)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Jumlah Program Pusat · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.total} program (${filterTahun === 'SEMUA' ? 'Semua Tahun' : `Tahun ${filterTahun}`})`,
                      items: pusatPrograms,
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Jumlah Program Pusat
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.total}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Program Selesai · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.selesai} program`,
                      items: pusatPrograms.filter((p) => (p.statusProgram || '').trim().toUpperCase() === 'SELESAI'),
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Program Selesai
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.selesai}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Program Tanggung · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.tanggung} program`,
                      items: pusatPrograms.filter((p) => (p.statusProgram || '').trim().toUpperCase() === 'TANGGUNG'),
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Program Tanggung
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.tanggung}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Program Dalam Tindakan · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.dalamTindakan} program`,
                      items: pusatPrograms.filter((p) => (p.statusProgram || '').trim().toUpperCase() === 'DALAM TINDAKAN'),
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Program Dalam Tindakan
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.dalamTindakan}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Program Belum Ambil Tindakan · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.belum} program`,
                      items: pusatPrograms.filter((p) => {
                        const st = (p.statusProgram || '').trim().toUpperCase();
                        return !['SELESAI', 'TANGGUNG', 'DALAM TINDAKAN', 'BATAL'].includes(st);
                      }),
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Program Belum Ambil Tindakan
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.belum}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrillModal({
                      title: `Program Batal · ${selectedPusat}`,
                      subtitle: `${pusatStatusKpis.batal} program`,
                      items: pusatPrograms.filter((p) => (p.statusProgram || '').trim().toUpperCase() === 'BATAL'),
                    })
                  }
                  className="group text-left bg-blue-100/80 border border-blue-300 hover:bg-blue-200 hover:border-blue-800 hover:ring-1 hover:ring-blue-800 rounded-xl p-3 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-bold uppercase text-blue-900/80 group-hover:text-blue-950 block">
                    Program Batal
                  </span>
                  <span className="text-lg font-black text-blue-700 group-hover:text-blue-950 tabular-nums mt-0.5 block">
                    {pusatStatusKpis.batal}
                  </span>
                </button>
              </div>

              {jabatanMetricsList.length > 0 && (
                <div className="bg-rose-50/40 border border-rose-200 rounded-xl p-3 space-y-2">
                  <span className="text-[10px] font-bold uppercase text-rose-800 block">
                    Jumlah Program ikut Jabatan
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {jabatanMetricsList.map((jm) => (
                      <button
                        key={jm.jabatan}
                        type="button"
                        onClick={() =>
                          setDrillModal({
                            title: `${jm.jabatan} · ${selectedPusat}`,
                            subtitle: `${jm.totalPrograms} program`,
                            items: jm.programs,
                          })
                        }
                        className="group flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-100/80 border border-rose-300 hover:bg-rose-200 hover:border-rose-800 hover:ring-1 hover:ring-rose-800 text-left transition-all cursor-pointer"
                      >
                        <span className="text-[11px] font-semibold text-rose-900 group-hover:text-rose-950 uppercase truncate">
                          {jm.jabatan}
                        </span>
                        <span className="text-sm font-black text-rose-700 group-hover:text-rose-950 font-mono tabular-nums shrink-0">
                          {jm.totalPrograms}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Kumpulan 3: Kewangan Pusat */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-700 block">
                Ringkasan Kewangan Pusat
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Peruntukan Diluluskan
                  </span>
                  <span className="text-sm font-black text-amber-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                    {formatRMWithPrefix(peruntukanDiluluskan)}
                  </span>
                </div>
                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Jumlah Peruntukan Diagihkan
                  </span>
                  <span className="text-sm font-black text-amber-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                    {formatRMWithPrefix(pusatPool.jumlahDiagihkanKeJabatan.total)}
                  </span>
                </div>
                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Jumlah Peruntukan Ditarik
                  </span>
                  <span className="text-sm font-black text-amber-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                    {formatRMWithPrefix(pusatPool.jumlahDitarikDariJabatan.total)}
                  </span>
                </div>
                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Baki Tersedia Utk Agihan
                  </span>
                  <span className="text-sm font-black text-amber-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                    {formatRMWithPrefix(pusatPool.bakiPusatUntukAgihan.total)}
                  </span>
                </div>
                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Belanja Sebenar
                  </span>
                  <span className="text-sm font-black text-amber-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                    {formatRMWithPrefix(pusatBelanjaSebenarCard)}
                  </span>
                </div>
              </div>
            </div>

            {/* Kumpulan 4: Agihan Mengikut Jabatan Master Data */}
            {masterJabatansForPusat.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-sky-700 block">
                  Agihan Mengikut Jabatan (Data Induk)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {masterJabatansForPusat.map((jab) => {
                    const agihanTotal = agihanMatrix.totalsByJab[jab]?.total ?? 0;
                    return (
                      <div
                        key={jab}
                        className="bg-sky-50/60 border border-sky-200 rounded-xl p-3"
                      >
                        <span className="text-[10px] font-bold uppercase text-slate-500 block leading-snug">
                          Agihan {jab}
                        </span>
                        <span className="text-sm font-black text-sky-800 font-mono tabular-nums mt-1 block whitespace-nowrap">
                          {formatRMWithPrefix(agihanTotal)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* 3. DASHBOARD PUSAT                                                */}
      {/* ================================================================= */}
      <DashboardPusatSection
        selectedPusat={selectedPusat}
        filterTahun={filterTahun}
        jabatansUnderPusat={jabatansUnderPusat}
        pusatPrograms={pusatPrograms}
        allPusatPrograms={allPusatPrograms}
        pusatOfficers={pusatOfficers}
        isExpanded={expandedSections.dashboardPusat}
        onToggleExpand={() => toggleSection('dashboardPusat')}
        onViewProgram={viewProgramDetail}
        onDrillDown={(title, subtitle, items) => setDrillModal({ title, subtitle, items })}
      />

      {/* ================================================================= */}
      {/* 4. PERUNTUKAN DILULUSKAN MENGIKUT PECAHAN OS (DARI PAGE PERUNTUKAN) */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('peruntukanPusat')}
          className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              4. Peruntukan Diluluskan Pusat · Pecahan OS (Page Peruntukan)
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Peruntukan Diluluskan Mengikut Pecahan OS ({selectedPusat || '-'})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Hanya pecahan OS yang menerima peruntukan (&gt; RM 0.00) daripada Page Peruntukan dipaparkan.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            <span className="text-sm font-black text-blue-800 font-mono tabular-nums">
              {formatRMWithPrefix(peruntukanDiluluskan)}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
              <span>{expandedSections.peruntukanPusat ? 'Sembunyi' : 'Papar'}</span>
              {expandedSections.peruntukanPusat ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </div>
        </button>

        {expandedSections.peruntukanPusat && (
          <div className="px-6 pb-6 pt-3 border-t border-slate-100">
            {activeOsList.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                Tiada pecahan OS menerima peruntukan (RM 0.00) daripada Page Peruntukan bagi Pusat dan tahun yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3 text-left min-w-[200px]">SUMBER KEWANGAN</th>
                      {activeOsList.map((osItem) => (
                        <th key={osItem.key} className="py-2.5 px-3 text-right">
                          {osItem.label} (RM)
                        </th>
                      ))}
                      <th className="py-2.5 px-3 text-right bg-slate-800">JUMLAH DILULUSKAN (RM)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {Object.entries(peruntukanPusatStats.bySumber)
                      .filter(([, tot]) => tot.total > 0)
                      .map(([sk, tot]) => (
                        <tr key={sk} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-bold text-slate-900">{sk}</td>
                          {activeOsList.map((osItem) => (
                            <td key={osItem.key} className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                              {formatRM(tot[osItem.key])}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-blue-900 bg-blue-50/40">
                            {formatRM(tot.total)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                      <td className="py-3 px-3 uppercase">JUMLAH PERUNTUKAN DILULUSKAN</td>
                      {activeOsList.map((osItem) => (
                        <td key={osItem.key} className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatRM(peruntukanPusatStats.overall[osItem.key])}
                        </td>
                      ))}
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-900 bg-blue-100/60">
                        {formatRMWithPrefix(peruntukanPusatStats.overall.total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* 2. NAMA-NAMA JABATAN DI BAWAH PUSAT (DENGAN PECAHAN OS & TARIK)   */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('s2')}
          className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              5. Senarai Jabatan &amp; Pecahan OS Kewangan
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Nama-Nama Jabatan di Bawah {selectedPusat}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Perbelanjaan Sebenar mengambil nilai Belanja Sebenar bagi status SELESAI / TANGGUNG dan nilai BK65 bagi status aktif lain.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            <span className="text-xs font-bold text-slate-600 tabular-nums">
              {jabatansUnderPusat.length} Jabatan Aktif
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
              <span>{expandedSections.s2 ? 'Sembunyi' : 'Papar'}</span>
              {expandedSections.s2 ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </div>
        </button>

        {expandedSections.s2 && (
          <div className="px-6 pb-6 pt-4 border-t border-slate-100">
            {jabatanMetricsList.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
                Tiada jabatan direkodkan di bawah pusat ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {jabatanMetricsList.map((jm, idx) => {
                  const fs = jm.finSummary;
                  const isPullbackExpanded = Boolean(expandedPullbackJabs[jm.jabatan]);
                  return (
                    <div
                      key={jm.jabatan}
                      className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-slate-50/70 hover:bg-white hover:border-blue-300 transition-all shadow-2xs flex flex-col justify-between gap-4"
                    >
                      {/* Card Header */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                            <span className="font-mono text-slate-500">JABATAN #{idx + 1}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-emerald-700 tabular-nums">{jm.successRate}% Selesai</span>
                          </div>
                          <h4 className="text-sm font-black text-slate-900 mt-1.5 uppercase leading-snug">
                            {jm.jabatan}
                          </h4>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center text-xs shrink-0">
                          <div className="bg-white rounded-lg px-2.5 py-1.5 border border-slate-200">
                            <span className="text-[9px] uppercase text-slate-500 block">Pegawai</span>
                            <strong className="text-slate-900 tabular-nums">{jm.pegawaiCount}</strong>
                          </div>
                          <div className="bg-white rounded-lg px-2.5 py-1.5 border border-slate-200">
                            <span className="text-[9px] uppercase text-slate-500 block">Program</span>
                            <strong className="text-blue-700 tabular-nums">{jm.totalPrograms}</strong>
                          </div>
                          <div className="bg-white rounded-lg px-2.5 py-1.5 border border-slate-200">
                            <span className="text-[9px] uppercase text-slate-500 block">Peserta</span>
                            <strong className="text-slate-900 tabular-nums">{formatNumber(jm.peserta)}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Pecahan OS Table (autohide 0.00 OS from Page Peruntukan) */}
                      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                        <table className="w-full text-[11px] border-collapse">
                          <thead>
                            <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                              <th className="py-2 px-2.5 text-left min-w-[175px]">BUTIRAN KEWANGAN JABATAN</th>
                              {activeOsList.map((osItem) => (
                                <th key={osItem.key} className="py-2 px-2 text-right">
                                  {osItem.label}
                                </th>
                              ))}
                              <th className="py-2 px-2.5 text-right bg-slate-800">JUMLAH (RM)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            <tr className="bg-blue-50/40">
                              <td className="py-2 px-2.5 font-bold text-slate-900">
                                Peruntukan Diluluskan
                                <span className="block text-[10px] font-medium text-blue-700">
                                  ({fs.agihanCount} kali agihan)
                                </span>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.diluluskan[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-black text-blue-900 bg-blue-50/60">
                                {formatRM(fs.diluluskan.total)}
                              </td>
                            </tr>

                            <tr>
                              <td className="py-2 px-2.5 font-semibold text-slate-800">
                                Peruntukan Diagihkan
                                <span className="block text-[10px] text-slate-500">
                                  ({fs.programCount} program · BK65)
                                </span>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.diagihkan[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 bg-slate-50">
                                {formatRM(fs.diagihkan.total)}
                              </td>
                            </tr>

                            <tr>
                              <td className="py-2 px-2.5 font-semibold text-slate-800">
                                Perbelanjaan Sebenar
                                <span className="block text-[10px] text-slate-500">
                                  ({fs.programCount} program)
                                </span>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.belanjaSebenar[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 bg-emerald-50/40">
                                {formatRM(fs.belanjaSebenar.total)}
                              </td>
                            </tr>

                            <tr className="bg-amber-50/30">
                              <td className="py-2 px-2.5 font-semibold text-slate-900">
                                <div className="flex items-center justify-between gap-1.5">
                                  <div>
                                    <span>Baki (asal)</span>
                                    <span className="block text-[9px] text-slate-500 font-normal">
                                      Diluluskan - Diagihkan
                                    </span>
                                  </div>
                                  {canManagePusatFinance && (
                                    <button
                                      type="button"
                                      disabled={fs.availableTarikAsal.total <= 0}
                                      onClick={() => openTarikModal(jm.jabatan, 'ASAL')}
                                      className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-rose-600 hover:bg-rose-700 text-white disabled:bg-slate-200 disabled:text-slate-400 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                                    >
                                      TARIK
                                    </button>
                                  )}
                                </div>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.bakiAsal[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-amber-800 bg-amber-50/60">
                                {formatRM(fs.bakiAsal.total)}
                              </td>
                            </tr>

                            <tr className="bg-teal-50/30">
                              <td className="py-2 px-2.5 font-semibold text-slate-900">
                                <div className="flex items-center justify-between gap-1.5">
                                  <div>
                                    <span>Baki (Penjimatan)</span>
                                    <span className="block text-[9px] text-slate-500 font-normal">
                                      Diagihkan - Belanja Sebenar
                                    </span>
                                  </div>
                                  {canManagePusatFinance && (
                                    <button
                                      type="button"
                                      disabled={fs.availableTarikPenjimatan.total <= 0}
                                      onClick={() => openTarikModal(jm.jabatan, 'PENJIMATAN')}
                                      className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-rose-600 hover:bg-rose-700 text-white disabled:bg-slate-200 disabled:text-slate-400 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                                    >
                                      TARIK
                                    </button>
                                  )}
                                </div>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.bakiPenjimatan[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-teal-800 bg-teal-50/60">
                                {formatRM(fs.bakiPenjimatan.total)}
                              </td>
                            </tr>

                            <tr className="bg-slate-100 font-bold">
                              <td className="py-2 px-2.5 text-slate-900 uppercase">JUMLAH BAKI</td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.jumlahBaki[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-black text-slate-900">
                                {formatRM(fs.jumlahBaki.total)}
                              </td>
                            </tr>

                            <tr className="text-rose-800">
                              <td className="py-2 px-2.5 font-semibold">
                                Peruntukan Ditarik
                                <span className="block text-[10px] font-normal text-rose-600">
                                  ({fs.pullbackCount} rekod)
                                </span>
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.ditarik[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold bg-rose-50/50">
                                {formatRM(fs.ditarik.total)}
                              </td>
                            </tr>

                            <tr className="bg-slate-900 text-white font-black">
                              <td className="py-2.5 px-2.5 uppercase tracking-wide">
                                JUMLAH BAKI TERKINI
                              </td>
                              {activeOsList.map((osItem) => (
                                <td key={osItem.key} className="py-2.5 px-2 text-right font-mono tabular-nums">
                                  {formatRM(fs.jumlahBakiTerkini[osItem.key])}
                                </td>
                              ))}
                              <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-300 bg-slate-800">
                                {formatRM(fs.jumlahBakiTerkini.total)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* Card Footer & Optional Pullback History */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          {fs.pullbackCount > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPullbackJabs((prev) => ({
                                  ...prev,
                                  [jm.jabatan]: !prev[jm.jabatan],
                                }))
                              }
                              className="inline-flex items-center gap-1 font-bold text-rose-700 hover:text-rose-900 cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5" />
                              <span>Rekod Penarikan / Pemulangan ({fs.pullbackCount})</span>
                              {isPullbackExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="text-slate-400">Tiada rekod penarikan / pemulangan baki.</span>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setDrillModal({
                                title: jm.jabatan,
                                subtitle: `${jm.totalPrograms} Program di bawah ${selectedPusat}`,
                                items: jm.programs,
                              })
                            }
                            className="inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Papar Program ({jm.totalPrograms})</span>
                          </button>
                        </div>

                        {isPullbackExpanded && fs.pullbackRecords.length > 0 && (
                          <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-2.5 space-y-1.5 text-[11px]">
                            {fs.pullbackRecords.map((pb) => (
                              <div
                                key={pb.id}
                                className="flex flex-wrap items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded border border-rose-100"
                              >
                                <div>
                                  <span
                                    className={`inline-block text-[9px] font-black px-1.5 py-0.5 rounded mr-1.5 ${
                                      pb.jenisTindakan === 'TARIK'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {pb.jenisTindakan} · {pb.sumberBaki === 'ASAL' ? 'Baki (asal)' : 'Baki (Penjimatan)'}
                                  </span>
                                  <span className="text-slate-600 font-mono">{pb.tarikh}</span>
                                  {pb.catatan && (
                                    <span className="block text-[10px] text-slate-500 mt-0.5">
                                      Catatan: {pb.catatan} ({pb.dilakukanOlehNama || pb.dilakukanOlehId})
                                    </span>
                                  )}
                                </div>
                                <div className="text-right font-mono font-bold text-rose-800">
                                  {formatRMWithPrefix(pb.jumlah)}
                                  {activeOsList.length > 0 && (
                                    <span className="block text-[9px] font-normal text-slate-500">
                                      {activeOsList.map((o) => `${o.shortLabel}:${formatRM(pb[o.key])}`).join(' | ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* 2B. AGIHAN KEPADA JABATAN MENGIKUT PECAHAN OS                     */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('s2b')}
          className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              6. Agihan Kepada Jabatan Mengikut OS
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Pengurusan Agihan Peruntukan Pusat ke Jabatan ({effectiveAgihanYear})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Baki Pusat merangkumi Peruntukan Diluluskan Pusat ditolak agihan terdahulu serta ditambah semula peruntukan yang ditarik/dipulangkan.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            <span className="text-xs font-bold text-indigo-800 font-mono tabular-nums">
              Baki: {formatRMWithPrefix(pusatPool.bakiPusatUntukAgihan.total)}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
              <span>{expandedSections.s2b ? 'Sembunyi' : 'Papar'}</span>
              {expandedSections.s2b ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </div>
        </button>

        {expandedSections.s2b && (
          <div className="px-6 pb-6 pt-4 border-t border-slate-100 space-y-5">
            {filterTahun === 'SEMUA' && (
              <div className="flex items-center justify-end gap-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Tahun Agihan:</label>
                <select
                  value={agihanYear}
                  onChange={(e) => setAgihanYear(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs font-bold bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Ringkasan Pool Baki Pusat */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-3 text-left">KEDUDUKAN BAKI PUSAT ({effectiveAgihanYear})</th>
                    {activeOsList.map((osItem) => (
                      <th key={osItem.key} className="py-2.5 px-3 text-right">
                        {osItem.label} (RM)
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right bg-slate-800">JUMLAH (RM)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-blue-50/40">
                    <td className="py-2 px-3 font-bold text-slate-900">Peruntukan Diluluskan Pusat</td>
                    {activeOsList.map((osItem) => (
                      <td key={osItem.key} className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatRM(pusatPool.peruntukanDiluluskanPusat[osItem.key])}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-900">
                      {formatRM(pusatPool.peruntukanDiluluskanPusat.total)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold text-slate-700">(-) Telah Diagihkan ke Jabatan</td>
                    {activeOsList.map((osItem) => (
                      <td key={osItem.key} className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatRM(pusatPool.jumlahDiagihkanKeJabatan[osItem.key])}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatRM(pusatPool.jumlahDiagihkanKeJabatan.total)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/40">
                    <td className="py-2 px-3 font-semibold text-emerald-800">(+) Ditarik / Dipulangkan dari Jabatan</td>
                    {activeOsList.map((osItem) => (
                      <td key={osItem.key} className="py-2 px-3 text-right font-mono tabular-nums text-emerald-800">
                        {formatRM(pusatPool.jumlahDitarikDariJabatan[osItem.key])}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-900">
                      {formatRM(pusatPool.jumlahDitarikDariJabatan.total)}
                    </td>
                  </tr>
                  <tr className="bg-slate-100 font-black">
                    <td className="py-2.5 px-3 text-slate-900 uppercase">Baki Pusat Tersedia Untuk Agihan</td>
                    {activeOsList.map((osItem) => (
                      <td key={osItem.key} className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatRM(pusatPool.bakiPusatUntukAgihan[osItem.key])}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-800 bg-indigo-50">
                      {formatRM(pusatPool.bakiPusatUntukAgihan.total)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Borang Agihan Baharu (Ketua Pusat & Super Admin) */}
            {canManagePusatFinance && jabatansUnderPusat.length > 0 && (
              <form onSubmit={handleSubmitAgihanBatch} className="space-y-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                      <PlusCircle className="w-4 h-4 text-indigo-600" />
                      <span>Agihan Baharu Kepada Jabatan Mengikut OS</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ketua Pusat boleh membuat agihan kepada semua jabatan di bawah pusat selagi baki masih mencukupi.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Tarikh Agihan</label>
                      <input
                        type="date"
                        required
                        value={agihanTarikh}
                        onChange={(e) => setAgihanTarikh(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Catatan (Pilihan)</label>
                      <input
                        type="text"
                        value={agihanCatatan}
                        onChange={(e) => setAgihanCatatan(e.target.value)}
                        placeholder="cth: Agihan Fasa 1"
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 w-48"
                      />
                    </div>
                  </div>
                </div>

                {pusatPool.bakiPusatUntukAgihan.total <= 0 || activeOsList.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-semibold">
                    Tiada Baki Pusat tersedia untuk diagihkan bagi tahun {effectiveAgihanYear}. Tarik semula baki jabatan atau semak peruntukan diluluskan Pusat terlebih dahulu.
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                            <th className="py-2 px-3 text-left min-w-[230px]">NAMA JABATAN</th>
                            {activeOsList.map((osItem) => (
                              <th key={osItem.key} className="py-2 px-2 text-right">
                                {osItem.label} (RM)
                              </th>
                            ))}
                            <th className="py-2 px-3 text-right">JUMLAH AGIHAN (RM)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {jabatansUnderPusat.map((jab, idx) => {
                            const row = agihanInputs[jab] || {
                              os21000: 0,
                              os24000: 0,
                              os27000: 0,
                              os29000: 0,
                            };
                            const rowTot = activeOsList.reduce(
                              (sum, osItem) => sum + (Number(row[osItem.key]) || 0),
                              0
                            );
                            return (
                              <tr key={jab} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 font-bold text-slate-900">
                                  <span className="text-[10px] font-mono text-slate-400 mr-1.5">
                                    J{idx + 1}.
                                  </span>
                                  {jab}
                                </td>
                                {activeOsList.map((osItem) => (
                                  <td key={osItem.key} className="py-1.5 px-2">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="0.00"
                                      value={row[osItem.key] === 0 ? '' : row[osItem.key]}
                                      onChange={(e) => handleAgihanInputChange(jab, osItem.key, e.target.value)}
                                      className="w-full min-w-[95px] py-1.5 px-2 text-right font-mono bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-600"
                                    />
                                  </td>
                                ))}
                                <td className="py-2 px-3 text-right font-mono font-bold text-indigo-800">
                                  {formatRM(rowTot)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-100 font-bold text-slate-800 border-t border-slate-300">
                            <td className="py-2 px-3 text-right uppercase text-[11px]">Jumlah Agihan Semasa:</td>
                            {activeOsList.map((osItem) => (
                              <td key={osItem.key} className="py-2 px-2 text-right font-mono tabular-nums">
                                {formatRM(plannedAgihanTotals[osItem.key])}
                              </td>
                            ))}
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-indigo-900">
                              {formatRM(plannedAgihanTotals.total)}
                            </td>
                          </tr>
                          <tr
                            className={`font-black border-t border-slate-300 ${
                              bakiPusatSelepasAgihan.os21000 < -0.001 ||
                              bakiPusatSelepasAgihan.os24000 < -0.001 ||
                              bakiPusatSelepasAgihan.os27000 < -0.001 ||
                              bakiPusatSelepasAgihan.os29000 < -0.001 ||
                              bakiPusatSelepasAgihan.total < -0.001
                                ? 'bg-rose-100 text-rose-900'
                                : 'bg-slate-900 text-white'
                            }`}
                          >
                            <td className="py-2.5 px-3 text-right uppercase text-[11px]">
                              Baki Pusat (Auto Selepas Agihan):
                            </td>
                            {activeOsList.map((osItem) => (
                              <td key={osItem.key} className="py-2.5 px-2 text-right font-mono tabular-nums">
                                {formatRM(bakiPusatSelepasAgihan[osItem.key])}
                              </td>
                            ))}
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-300">
                              {formatRM(bakiPusatSelepasAgihan.total)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[11px] text-slate-500">
                        * Pastikan nilai Baki Pusat (Auto) bagi setiap OS dan Jumlah tidak bernilai negatif.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAgihanInputs({})}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Set Semula</span>
                        </button>
                        <button
                          type="submit"
                          disabled={
                            plannedAgihanTotals.total <= 0 ||
                            bakiPusatSelepasAgihan.os21000 < -0.001 ||
                            bakiPusatSelepasAgihan.os24000 < -0.001 ||
                            bakiPusatSelepasAgihan.os27000 < -0.001 ||
                            bakiPusatSelepasAgihan.os29000 < -0.001 ||
                            bakiPusatSelepasAgihan.total < -0.001
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer transition-colors"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Sahkan &amp; Agih Peruntukan</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* 2C. REKOD AGIHAN KEPADA SETIAP JABATAN OLEH KETUA PUSAT           */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('s2c')}
          className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              7. Rekod Agihan Kepada Jabatan Mengikut Pecahan OS
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Rekod Agihan Kepada Setiap Jabatan Oleh Ketua Pusat ({filterTahun === 'SEMUA' ? 'Semua Tahun' : filterTahun})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Butang padam bagi Ketua Pusat hanya aktif selama 3 hari selepas agihan direkodkan; selepas itu hanya Super Admin boleh memadam.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
              <span>{expandedSections.s2c ? 'Sembunyi' : 'Papar'}</span>
              {expandedSections.s2c ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </div>
        </button>

        {expandedSections.s2c && (
          <div className="px-6 pb-6 pt-4 border-t border-slate-100">
            {jabatansUnderPusat.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Tiada jabatan di bawah Pusat ini.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-3 text-left w-28 border-r border-slate-700">SIRI AGIHAN</th>
                      {jabatansUnderPusat.map((jab, idx) => (
                        <th key={jab} className="py-3 px-3 text-left min-w-[210px] border-r border-slate-700 last:border-r-0">
                          <span className="text-[9px] text-amber-300 block font-mono">JABATAN {idx + 1}</span>
                          <span className="uppercase">{jab}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {Array.from({ length: agihanMatrix.maxRows }).map((_, rowIdx) => (
                      <tr key={rowIdx} className="align-top hover:bg-slate-50/60">
                        <td className="py-3 px-3 font-black text-slate-800 bg-slate-50 border-r border-slate-200">
                          Agihan {rowIdx + 1}
                        </td>
                        {jabatansUnderPusat.map((jab) => {
                          const rec = agihanMatrix.byJab[jab]?.[rowIdx];
                          if (!rec) {
                            return (
                              <td
                                key={jab}
                                className="py-3 px-3 text-slate-400 italic border-r border-slate-200 last:border-r-0"
                              >
                                Tiada
                              </td>
                            );
                          }
                          const delEligibility = canDeleteAgihanRecord(rec);
                          return (
                            <td
                              key={jab}
                              className="py-3 px-3 border-r border-slate-200 last:border-r-0 space-y-1"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="font-mono font-black text-slate-900 block">
                                    Agihan {rowIdx + 1}: {formatRMWithPrefix(rec.jumlah)}
                                  </span>
                                  <span className="text-[11px] text-slate-600 block">
                                    Tarikh: <strong className="font-mono">{rec.tarikh}</strong>
                                  </span>
                                </div>
                                {canManagePusatFinance && (
                                  delEligibility.allowed ? (
                                    <button
                                      type="button"
                                      onClick={() => setDeleteAgihanTarget(rec)}
                                      title={
                                        isSuperAdmin
                                          ? 'Padam rekod agihan (Akses Super Admin)'
                                          : 'Padam rekod agihan (Aktif dalam tempoh 3 hari)'
                                      }
                                      className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled
                                      title="Tempoh 3 hari untuk memadam rekod telah tamat. Hanya Super Admin dibenarkan memadam rekod ini."
                                      className="p-1 text-slate-300 bg-slate-100 rounded cursor-not-allowed"
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                              {activeOsList.length > 0 && (
                                <div className="text-[10px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded px-2 py-1 grid grid-cols-2 gap-x-2">
                                  {activeOsList.map((osItem) => (
                                    <span key={osItem.key}>
                                      {osItem.shortLabel}: {formatRM(rec[osItem.key])}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {rec.catatan && (
                                <p className="text-[10px] text-slate-500 italic">{rec.catatan}</p>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                      <td className="py-3 px-3 uppercase border-r border-slate-300">JUMLAH AGIHAN</td>
                      {jabatansUnderPusat.map((jab) => {
                        const tot = agihanMatrix.totalsByJab[jab] || {
                          os21000: 0,
                          os24000: 0,
                          os27000: 0,
                          os29000: 0,
                          total: 0,
                        };
                        return (
                          <td
                            key={jab}
                            className="py-3 px-3 border-r border-slate-300 last:border-r-0 space-y-1"
                          >
                            <span className="font-mono text-sm text-indigo-900 block">
                              {formatRMWithPrefix(tot.total)}
                            </span>
                            {activeOsList.length > 0 && (
                              <div className="text-[10px] font-mono font-semibold text-slate-600 grid grid-cols-2 gap-x-2">
                                {activeOsList.map((osItem) => (
                                  <span key={osItem.key}>
                                    {osItem.shortLabel}: {formatRM(tot[osItem.key])}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* KOMUNIKASI EKSLUSIF KETUA PUSAT & KETUA JABATAN                   */}
      {/* ================================================================= */}
      {canUsePusatJabatanChat && (
        <PusatJabatanChatSection
          mode="pusat"
          sectionNumber="8."
          isExpanded={expandedSections.chat}
          onToggleExpand={() => toggleSection('chat')}
          title="Komunikasi Baki, Penarikan & Pemulangan Peruntukan"
          subtitle={`Saluran perbincangan antara Ketua Pusat (${selectedPusat || '-'}) dan Ketua Jabatan`}
          messages={filteredPusatMessages}
          currentUser={currentUser}
          isSuperAdmin={isSuperAdmin}
          jabatansUnderPusat={jabatansUnderPusat}
          chatJabatanFilter={chatJabatanFilter}
          onChangeChatJabatanFilter={setChatJabatanFilter}
          chatTargetJabatan={chatTargetJabatan}
          onChangeChatTargetJabatan={setChatTargetJabatan}
          chatTopik={chatTopik}
          onChangeChatTopik={setChatTopik}
          chatText={chatText}
          onChangeChatText={setChatText}
          onSendMessage={handleSendChatMessage}
          onDeleteMessage={deletePusatJabatanMessage}
          onNotify={showNotification}
          canEdit={isSuperAdmin || pageMode === 'edit'}
        />
      )}

      {/* ================================================================= */}
      {/* 9. MODUL PELAPORAN RASMI PUSAT                                    */}
      {/* ================================================================= */}
      <PusatPelaporanSection
        selectedPusat={selectedPusat}
        filterTahun={filterTahun}
        jabatansUnderPusat={jabatansUnderPusat}
        pusatPrograms={pusatPrograms}
        pusatOfficers={pusatOfficers}
        allPegawaiList={pegawaiList}
        isExpanded={expandedSections.pelaporan}
        onToggleExpand={() => toggleSection('pelaporan')}
        onLogExport={(description) =>
          logActivity({
            action_type: 'EXPORT',
            module_name: 'Page Pusat · Modul Pelaporan Rasmi Pusat',
            activity_description: description,
            record_id: selectedPusat || 'IAB',
            status: 'SUCCESS',
          })
        }
        onNotify={showNotification}
      />

      {/* Drill-down Jabatan Modal */}
      {jabatanDrillModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wide">{jabatanDrillModal.title}</h4>
                {jabatanDrillModal.subtitle && (
                  <p className="text-xs text-slate-300 mt-0.5">{jabatanDrillModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setJabatanDrillModal(null)}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {jabatanDrillModal.items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tiada jabatan direkodkan di bawah Pusat ini.
                </div>
              ) : (
                jabatanDrillModal.items.map((jm, idx) => (
                  <div
                    key={jm.jabatan}
                    className="p-3.5 border border-slate-200 rounded-xl bg-slate-50/50 hover:border-emerald-400 hover:bg-emerald-50/20 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-slate-400">#{idx + 1}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                          {jm.successRate}% Selesai
                        </span>
                      </div>
                      <p className="text-xs font-black text-slate-900 uppercase mt-1">{jm.jabatan}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {jm.pegawaiCount} pegawai · Peruntukan Diluluskan: {formatRMWithPrefix(jm.finSummary.diluluskan.total)} · Belanja: {formatRMWithPrefix(jm.finSummary.belanjaSebenar.total)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-slate-700 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                        {jm.totalPrograms} program
                      </span>
                      {jm.programs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setJabatanDrillModal(null);
                            setDrillModal({
                              title: `${jm.jabatan} · ${selectedPusat}`,
                              subtitle: `${jm.totalPrograms} program`,
                              items: jm.programs,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Lihat Program →</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drill-down Officers Modal */}
      {officerDrillModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wide">{officerDrillModal.title}</h4>
                {officerDrillModal.subtitle && (
                  <p className="text-xs text-slate-300 mt-0.5">{officerDrillModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOfficerDrillModal(null)}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {officerDrillModal.officers.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tiada pegawai direkodkan bagi kategori ini.
                </div>
              ) : (
                officerDrillModal.officers.map((off, idx) => (
                  <div
                    key={off.key}
                    className="p-3.5 border border-slate-200 rounded-xl bg-slate-50/50 hover:border-emerald-400 hover:bg-emerald-50/20 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-slate-400">#{idx + 1}</span>
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                          {off.id}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                          {off.jawatan}
                        </span>
                      </div>
                      <p className="text-xs font-black text-slate-900 uppercase mt-1">{off.nama}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {off.jabatan} · {off.pusat}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-slate-700 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                        {off.programs.length} program
                      </span>
                      {off.programs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setOfficerDrillModal(null);
                            setDrillModal({
                              title: `Senarai Program · ${off.nama}`,
                              subtitle: `${off.programs.length} program di bawah ${selectedPusat}`,
                              items: off.programs,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Lihat Program →</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drill-down Programs Modal */}
      {drillModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wide">{drillModal.title}</h4>
                {drillModal.subtitle && (
                  <p className="text-xs text-slate-300 mt-0.5">{drillModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrillModal(null)}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {drillModal.items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tiada program direkodkan.
                </div>
              ) : (
                drillModal.items.map((p) => {
                  const cfg = getStatusConfig(p.statusProgram);
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        setDrillModal(null);
                        viewProgramDetail(p);
                      }}
                      className="p-3.5 border border-slate-200 rounded-xl hover:border-blue-400 hover:bg-blue-50/30 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono font-bold text-slate-500">{p.kodProgram}</span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${cfg.badgeBg}`}>
                            {cfg.label}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 uppercase mt-1">{p.namaProgram}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {p.tempoh} · Pengurus: {p.pengurusNama} · {p.jabatan}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-bold text-slate-900 block">
                          {formatRMWithPrefix(p.jumlahRm)}
                        </span>
                        <span className="text-[10px] text-blue-600 font-semibold">Klik untuk perincian →</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TARIK BAKI JABATAN WARNING CONFIRMATION MODAL                     */}
      {/* ================================================================= */}
      {tarikModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmTarik}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden"
          >
            <div className="px-6 py-4 bg-rose-700 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-rose-200 block">
                  Peringatan &amp; Pengesahan Penarikan Baki
                </span>
                <h4 className="text-sm font-black uppercase tracking-wide mt-0.5">
                  TARIK {tarikModal.sumberBaki === 'ASAL' ? 'Baki (asal)' : 'Baki (Penjimatan)'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setTarikModal(null)}
                className="p-1.5 text-rose-200 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-2.5 text-amber-950">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    Amaran Sebelum Pengesahan:
                  </p>
                  <p className="leading-relaxed">
                    Anda bakal menarik semula{' '}
                    <strong>{tarikModal.sumberBaki === 'ASAL' ? 'Baki (asal)' : 'Baki (Penjimatan)'}</strong>{' '}
                    daripada <strong>{tarikModal.jabatan}</strong> (Tahun {tarikModal.tahun}). Peruntukan yang ditarik akan mengurangkan <strong>JUMLAH BAKI TERKINI</strong> jabatan dan digabungkan semula ke dalam <strong>Baki Pusat</strong> untuk agihan baharu.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 text-[11px] mb-1">Tahun</label>
                  <input
                    type="number"
                    value={tarikModal.tahun}
                    readOnly
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg font-mono font-bold text-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 text-[11px] mb-1">Tarikh Penarikan</label>
                  <input
                    type="date"
                    required
                    value={tarikModal.tarikh}
                    onChange={(e) => setTarikModal({ ...tarikModal, tarikh: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {(activeOsList.length > 0
                  ? activeOsList
                  : OS_META.filter((o) => tarikModal.maxOs[o.key] > 0)
                ).map((osItem) => (
                  <div key={osItem.key}>
                    <label className="block font-bold text-slate-700 text-[11px] mb-1 uppercase">
                      {osItem.label} (Maks: RM {formatRM(tarikModal.maxOs[osItem.key])})
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={tarikModal.maxOs[osItem.key]}
                      step="0.01"
                      value={tarikModal[osItem.key]}
                      onChange={(e) =>
                        setTarikModal({
                          ...tarikModal,
                          [osItem.key]: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-3 py-2 font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-600 text-slate-900"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between p-3 bg-slate-900 text-white rounded-lg">
                <span className="font-bold uppercase text-[11px]">Jumlah Bakal Ditarik</span>
                <span className="text-sm font-black font-mono text-amber-300">
                  {formatRMWithPrefix(
                    tarikModal.os21000 +
                      tarikModal.os24000 +
                      tarikModal.os27000 +
                      tarikModal.os29000
                  )}
                </span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 text-[11px] mb-1">Catatan (Pilihan)</label>
                <input
                  type="text"
                  value={tarikModal.catatan}
                  onChange={(e) => setTarikModal({ ...tarikModal, catatan: e.target.value })}
                  placeholder="cth: Penarikan baki tidak digunakan untuk agihan semula"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-100 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTarikModal(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Sahkan Penarikan (TARIK)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* DELETE AGIHAN CONFIRMATION MODAL                                  */}
      {/* ================================================================= */}
      {deleteAgihanTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h4 className="text-sm font-black uppercase">Sahkan Pemadaman Rekod Agihan</h4>
              <button
                type="button"
                onClick={() => setDeleteAgihanTarget(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p>
                Adakah anda pasti ingin memadam rekod agihan kepada{' '}
                <strong>{deleteAgihanTarget.jabatan}</strong> bertarikh{' '}
                <strong className="font-mono">{deleteAgihanTarget.tarikh}</strong> berjumlah{' '}
                <strong className="font-mono text-rose-700">
                  {formatRMWithPrefix(deleteAgihanTarget.jumlah)}
                </strong>
                ?
              </p>
              <p className="text-[11px] text-slate-500">
                Amaun agihan ini akan dipulangkan semula ke dalam Baki Pusat.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-100 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteAgihanTarget(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAgihan}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Padam Rekod
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
