import React, { useState, useMemo } from 'react';
import { useProgramContext } from '../context/ProgramContext';
import { FilterBar } from './FilterBar';
import { ProgramItem } from '../types/program';
import { formatRM, getStatusConfig } from '../utils/formatters';
import { getProgramYear } from '../utils/financeYear';
import { deduplicateProgramsByCode, getProgramDedupeKey } from '../utils/programDedupe';
import {
  Calendar,
  MapPin,
  Building,
  Briefcase,
  ArrowRight,
  ArrowUpDown,
  Lock,
  ShieldAlert,
  Plus,
  UserCheck,
  Layers,
} from 'lucide-react';

export const ProgramCatalog: React.FC = () => {
  const {
    programs,
    filters,
    setFilter,
    filteredPrograms,
    viewProgramDetail,
    currentUser,
    isSuperAdmin,
    getPageAccessMode,
    canEditPage,
    getAuthorizedJabatanList,
    filterScope,
    pegawaiList,
    setActiveTab,
    setIsFormOpen,
    setProgramToEdit,
  } = useProgramContext();

  // Granular Page Permission Check
  const canAccess =
    Boolean(currentUser) && getPageAccessMode('PERINCIAN PROGRAM') !== 'none';
  const canCreateProgram = Boolean(currentUser) && canEditPage('PERINCIAN PROGRAM');

  // Bilangan paparan katalog dibenarkan: default 6
  const [displayLimit, setDisplayLimit] = useState<string>('6');
  const displayOptions = ['6', '12', '18', '24', '48', 'Semua'];

  // Filter sorting by STATUS PROGRAM
  const [statusSort, setStatusSort] = useState<string>('default');

  const authorizedJabatans = useMemo(
    () => getAuthorizedJabatanList(),
    [getAuthorizedJabatanList]
  );

  const uniqueFilteredPrograms = useMemo(
    () => deduplicateProgramsByCode(filteredPrograms),
    [filteredPrograms]
  );

  const uniqueAllPrograms = useMemo(
    () => deduplicateProgramsByCode(programs),
    [programs]
  );

  // Resolve logged-in officer identity (User ID + Pegawai ID + Full Name + Email) and Jabatan
  const officerContext = useMemo(() => {
    if (!currentUser) {
      return {
        matchIds: new Set<string>(),
        matchNames: new Set<string>(),
        userJabatanName: '',
        ownJabatansUpper: new Set<string>(),
        ownPusatsUpper: new Set<string>(),
      };
    }

    const userIdNorm = (currentUser.id || '').trim().toUpperCase();
    const userNameNorm = (currentUser.name || '').trim().toUpperCase();
    const userEmailNorm = (currentUser.emel || '').trim().toUpperCase();

    const matchedPegawai =
      pegawaiList?.find(
        (p) =>
          (p.nama && userNameNorm && p.nama.trim().toUpperCase() === userNameNorm) ||
          (p.id && userIdNorm && p.id.trim().toUpperCase() === userIdNorm) ||
          (p.emel && userEmailNorm && p.emel.trim().toUpperCase() === userEmailNorm)
      ) || null;

    const matchIds = new Set<string>();
    const matchNames = new Set<string>();
    if (userIdNorm) matchIds.add(userIdNorm);
    if (userNameNorm) matchNames.add(userNameNorm);
    if (matchedPegawai?.id) matchIds.add(matchedPegawai.id.trim().toUpperCase());
    if (matchedPegawai?.nama) matchNames.add(matchedPegawai.nama.trim().toUpperCase());

    const isGenericAll = (val?: string) => {
      const up = (val || '').trim().toUpperCase();
      return !up || up === 'SEMUA JABATAN' || up.includes('SEMUA JABATAN');
    };

    const concreteJabs: string[] = [];
    if (!isGenericAll(matchedPegawai?.jabatan)) {
      concreteJabs.push(matchedPegawai!.jabatan!.trim());
    }
    if (!isGenericAll(currentUser.jabatan)) {
      concreteJabs.push(currentUser.jabatan!.trim());
    }
    (currentUser.allowedJabatans || []).forEach((j) => {
      if (!isGenericAll(j)) concreteJabs.push(j.trim());
    });
    if (currentUser.levelId === 'KETUA_JABATAN') {
      filterScope.allowedJabatans.forEach((j) => {
        if (!isGenericAll(j)) concreteJabs.push(j.trim());
      });
    }

    const ownJabatansUpper = new Set(concreteJabs.map((j) => j.toUpperCase()));

    const ownPusatsList: string[] = [];
    if (currentUser.pusat && !currentUser.pusat.trim().toUpperCase().includes('SEMUA')) {
      ownPusatsList.push(currentUser.pusat.trim());
    }
    if (matchedPegawai?.pusat && !matchedPegawai.pusat.trim().toUpperCase().includes('SEMUA')) {
      ownPusatsList.push(matchedPegawai.pusat.trim());
    }
    filterScope.allowedPusats.forEach((p) => {
      if (p && !p.trim().toUpperCase().includes('SEMUA')) ownPusatsList.push(p.trim());
    });
    const ownPusatsUpper = new Set(ownPusatsList.map((p) => p.toUpperCase()));

    const userJabatanName =
      concreteJabs[0] || ownPusatsList[0] || 'JABATAN ANDA';

    return {
      matchIds,
      matchNames,
      userJabatanName,
      ownJabatansUpper,
      ownPusatsUpper,
    };
  }, [currentUser, pegawaiList, filterScope.allowedJabatans, filterScope.allowedPusats]);

  const getAssignedRolesForProgram = useMemo(() => {
    const { matchIds, matchNames } = officerContext;
    return (prog: ProgramItem): string[] => {
      const roles: string[] = [];
      if (matchIds.size === 0 && matchNames.size === 0) return roles;

      const matchesPerson = (idVal?: string, nameVal?: string) => {
        const idUp = (idVal || '').trim().toUpperCase();
        const nameUp = (nameVal || '').trim().toUpperCase();
        return (
          (idUp !== '' && matchIds.has(idUp)) ||
          (nameUp !== '' && matchNames.has(nameUp))
        );
      };

      if (matchesPerson(prog.pengurusId, prog.pengurusNama)) {
        roles.push('Pengurus');
      }
      if (matchesPerson(prog.pengurusBersamaId, prog.pengurusBersamaNama)) {
        roles.push('Pengurus Bersama');
      }
      if (matchesPerson(prog.urusSetiaId, prog.urusSetiaNama)) {
        roles.push('Urus Setia');
      }
      return roles;
    };
  }, [officerContext]);

  // User/Admin Access Filter (Main Catalog — dalam skop Jabatan / Pusat sendiri):
  // Selepas log masuk, memaparkan Katalog program mengikut Level ID / Jabatan diberi akses
  const accessiblePrograms = useMemo(() => {
    if (!currentUser) return [];

    // Super Admin, Pengarah & TPP/TPL mempunyai akses penuh untuk menapis semua
    if (
      isSuperAdmin ||
      currentUser.levelId === 'PENGARAH' ||
      currentUser.levelId === 'TPP_TPL'
    ) {
      return uniqueFilteredPrograms;
    }

    const allowed =
      currentUser.levelId === 'KETUA_PUSAT'
        ? Array.from(new Set([...authorizedJabatans, ...filterScope.allowedJabatans]))
        : authorizedJabatans;

    const isStaffOnlyScope =
      currentUser.levelId === 'P_PB' || currentUser.levelId === 'URUS_SETIA';

    return uniqueFilteredPrograms.filter((prog) => {
      if (!isStaffOnlyScope) {
        // Syarat A0: Ketua Pusat dibenarkan melihat semua program di bawah Pusatnya
        if (
          currentUser.levelId === 'KETUA_PUSAT' &&
          prog.pusat &&
          filterScope.allowedPusats.includes(prog.pusat)
        ) {
          return true;
        }

        // Syarat A: Di bawah JABATAN DIBERI AKSES
        if (prog.jabatan && allowed.includes(prog.jabatan)) {
          return true;
        }
      }

      // Syarat B/C/D: User sebagai Pengurus, Pengurus Bersama, atau Urus Setia (di bawah jabatan sendiri)
      const roles = getAssignedRolesForProgram(prog);
      if (roles.length === 0) return false;

      if (officerContext.ownJabatansUpper.size > 0) {
        const progJabUpper = (prog.jabatan || '').trim().toUpperCase();
        return officerContext.ownJabatansUpper.has(progJabUpper);
      }

      return true;
    });
  }, [
    uniqueFilteredPrograms,
    currentUser,
    isSuperAdmin,
    authorizedJabatans,
    filterScope,
    getAssignedRolesForProgram,
    officerContext.ownJabatansUpper,
  ]);

  const sortByStatusOption = useMemo(() => {
    return (list: ProgramItem[]) => {
      const copy = [...list];
      if (statusSort === 'az') {
        return copy.sort((a, b) => (a.statusProgram || '').localeCompare(b.statusProgram || ''));
      }
      if (statusSort === 'za') {
        return copy.sort((a, b) => (b.statusProgram || '').localeCompare(a.statusProgram || ''));
      }
      if (statusSort === 'selesai_first') {
        return copy.sort((a, b) => (a.statusProgram === 'SELESAI' ? -1 : b.statusProgram === 'SELESAI' ? 1 : 0));
      }
      if (statusSort === 'tanggung_first') {
        return copy.sort((a, b) => (a.statusProgram === 'TANGGUNG' ? -1 : b.statusProgram === 'TANGGUNG' ? 1 : 0));
      }
      if (statusSort === 'dalam_tindakan_first') {
        return copy.sort((a, b) => (a.statusProgram === 'DALAM TINDAKAN' ? -1 : b.statusProgram === 'DALAM TINDAKAN' ? 1 : 0));
      }
      if (statusSort === 'belum_ambil_first') {
        return copy.sort((a, b) => (a.statusProgram === 'BELUM AMBIL TINDAKAN' ? -1 : b.statusProgram === 'BELUM AMBIL TINDAKAN' ? 1 : 0));
      }
      if (statusSort === 'batal_first') {
        return copy.sort((a, b) => (a.statusProgram === 'BATAL' ? -1 : b.statusProgram === 'BATAL' ? 1 : 0));
      }
      return copy;
    };
  }, [statusSort]);

  const sortedPrograms = useMemo(
    () => sortByStatusOption(accessiblePrograms),
    [accessiblePrograms, sortByStatusOption]
  );

  const displayedPrograms = useMemo(() => {
    if (displayLimit === 'Semua') return sortedPrograms;
    return sortedPrograms.slice(0, Number(displayLimit));
  }, [sortedPrograms, displayLimit]);

  // Cross-Jabatan / Cross-Pusat programs where the logged-in user is assigned as Pengurus / Pengurus Bersama / Urus Setia
  const { crossJabatanAssignedEntries, crossJabatanOtherYearCount } = useMemo(() => {
    if (!currentUser) {
      return { crossJabatanAssignedEntries: [] as Array<{ program: ProgramItem; roles: string[] }>, crossJabatanOtherYearCount: 0 };
    }

    const mainKeys = new Set(accessiblePrograms.map((p) => getProgramDedupeKey(p)));

    const matchesNonOrgFilters = (p: ProgramItem, ignoreYear = false): boolean => {
      if (filters.jenisProgram && p.jenisProgram !== filters.jenisProgram) return false;
      if (filters.pengurus && p.pengurusId !== filters.pengurus && p.pengurusNama !== filters.pengurus) {
        return false;
      }
      if (
        filters.pengurusBersama &&
        p.pengurusBersamaId !== filters.pengurusBersama &&
        p.pengurusBersamaNama !== filters.pengurusBersama
      ) {
        return false;
      }
      if (filters.negeri && p.negeri !== filters.negeri) return false;
      if (!ignoreYear && filters.tahun && String(getProgramYear(p)) !== filters.tahun) return false;
      if (filters.bulan && p.bulan.toString() !== filters.bulan) return false;
      if (filters.status && p.statusProgram !== filters.status) return false;
      if (filters.sumberKewangan && p.sumberKewangan !== filters.sumberKewangan) return false;

      if (filters.searchQuery) {
        const q = filters.searchQuery.toLowerCase();
        const searchPool = [
          p.namaProgram,
          p.kodProgram,
          p.jenisProgram,
          p.tempat,
          p.negeri,
          p.pengurusNama,
          p.pengurusBersamaNama,
          p.urusSetiaNama || '',
          p.pusat,
          p.jabatan,
          p.sumberKewangan,
          p.catatan || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!searchPool.includes(q)) return false;
      }

      return true;
    };

    const isOutsideUserJabatan = (p: ProgramItem): boolean => {
      const key = getProgramDedupeKey(p);
      if (mainKeys.has(key)) return false;

      const progJabUpper = (p.jabatan || '').trim().toUpperCase();
      const progPusatUpper = (p.pusat || '').trim().toUpperCase();

      if (officerContext.ownJabatansUpper.size > 0) {
        return !officerContext.ownJabatansUpper.has(progJabUpper);
      }
      if (officerContext.ownPusatsUpper.size > 0) {
        return !officerContext.ownPusatsUpper.has(progPusatUpper);
      }
      return false;
    };

    const matchedCurrent: Array<{ program: ProgramItem; roles: string[] }> = [];
    let otherYearCount = 0;

    uniqueAllPrograms.forEach((prog) => {
      const roles = getAssignedRolesForProgram(prog);
      if (roles.length === 0) return;
      if (!isOutsideUserJabatan(prog)) return;

      if (matchesNonOrgFilters(prog, false)) {
        matchedCurrent.push({ program: prog, roles });
      } else if (filters.tahun && matchesNonOrgFilters(prog, true)) {
        otherYearCount++;
      }
    });

    const sortedProgramsOnly = sortByStatusOption(matchedCurrent.map((e) => e.program));
    const roleMap = new Map(matchedCurrent.map((e) => [e.program.id, e.roles]));

    return {
      crossJabatanAssignedEntries: sortedProgramsOnly.map((program) => ({
        program,
        roles: roleMap.get(program.id) || [],
      })),
      crossJabatanOtherYearCount: otherYearCount,
    };
  }, [
    currentUser,
    accessiblePrograms,
    uniqueAllPrograms,
    filters,
    officerContext.ownJabatansUpper,
    officerContext.ownPusatsUpper,
    getAssignedRolesForProgram,
    sortByStatusOption,
  ]);

  const showCrossJabatanSection =
    crossJabatanAssignedEntries.length > 0 ||
    crossJabatanOtherYearCount > 0 ||
    (Boolean(currentUser) &&
      !isSuperAdmin &&
      currentUser?.levelId !== 'PENGARAH' &&
      currentUser?.levelId !== 'TPP_TPL');

  const renderProgramCard = (prog: ProgramItem, assignedRoles?: string[]) => {
    const statusCfg = getStatusConfig(prog.statusProgram);

    return (
      <div
        key={prog.id}
        className={`relative overflow-hidden rounded-xl p-5 shadow-xs transition-all flex flex-col justify-between group border-2 ${statusCfg.cardBg}`}
      >
        {/* Top accent bar matching status color */}
        <div className={`absolute top-0 left-0 right-0 h-1.5 ${statusCfg.accentBar}`} />

        <div>
          {/* Card Top: Status Badge + Optional Cross-Jabatan Role Badges */}
          <div className="flex flex-wrap items-start justify-between gap-2 mb-3 pt-1">
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-md border whitespace-nowrap shadow-2xs ${statusCfg.badgeBg}`}
            >
              <span className={`w-2 h-2 rounded-full ${statusCfg.dotBg}`} />
              <span>{statusCfg.label}</span>
            </span>

            {assignedRoles && assignedRoles.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {assignedRoles.map((role) => (
                  <span
                    key={role}
                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 whitespace-nowrap"
                  >
                    <UserCheck className="w-3 h-3 text-indigo-600" />
                    <span>{role}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Nama Program (UPPERCASE) */}
          <h3 className="text-sm font-bold text-slate-900 line-clamp-2 min-h-[2.5rem] group-hover:text-slate-800 leading-snug uppercase">
            {prog.namaProgram.toUpperCase()}
          </h3>

          <div className="text-[11px] font-mono text-slate-500 mt-1 mb-4 uppercase">
            Kod: {prog.kodProgram} · {prog.jenisProgram}
          </div>

          <div className="space-y-2.5 text-xs text-slate-600 border-t border-slate-100 pt-3">
            {/* Tempoh & Jumlah Hari */}
            <div className="flex items-start gap-2">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-[11px] text-slate-400 block uppercase font-semibold">
                  Tempoh &amp; Jumlah Hari
                </span>
                <div className="font-semibold text-slate-800 tabular-nums">
                  {prog.tempoh}
                  <span className="text-slate-500 font-normal ml-1">
                    ({prog.jumlahHari} hari)
                  </span>
                </div>
              </div>
            </div>

            {/* Tempat & Negeri */}
            <div className="flex items-start gap-2">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-[11px] text-slate-400 block uppercase font-semibold">
                  Tempat &amp; Negeri
                </span>
                <div className="text-slate-800 font-medium line-clamp-1">
                  {prog.tempat}
                  <span className="text-slate-500 ml-1">({prog.negeri})</span>
                </div>
              </div>
            </div>

            {/* Pusat */}
            <div className="flex items-start gap-2">
              <Building className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-[11px] text-slate-400 block uppercase font-semibold">
                  Pusat
                </span>
                <div className="text-slate-800 font-medium text-[11px] line-clamp-1">
                  {prog.pusat}
                </div>
              </div>
            </div>

            {/* Jabatan */}
            <div className="flex items-start gap-2">
              <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-[11px] text-slate-400 block uppercase font-semibold">
                  Jabatan
                </span>
                <div className="text-slate-800 font-medium text-[11px] line-clamp-1">
                  {prog.jabatan}
                </div>
              </div>
            </div>

            {/* Additional Officer & Participant note */}
            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
              <span>
                Pengurus: <strong className="text-slate-700">{prog.pengurusNama}</strong>
              </span>
              <span className="tabular-nums font-medium">{prog.bilanganPeserta} peserta</span>
            </div>
          </div>
        </div>

        {/* Bottom link: Lihat Maklumat Lanjut */}
        <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
          <div className="text-xs font-bold text-slate-900 tabular-nums">
            RM {formatRM(prog.jumlahRm)}
          </div>

          <button
            onClick={() => viewProgramDetail(prog)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 hover:text-slate-700 hover:underline transition-all cursor-pointer py-1"
          >
            <span>Lihat Maklumat Lanjut</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // Jika pelawat biasa atau admin tanpa kebenaran paparan PERINCIAN PROGRAM
  if (!currentUser || !canAccess) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 shadow-sm text-center">
          <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-5 border-4 border-rose-50">
            <Lock className="w-8 h-8" />
          </div>
          <span className="text-xs font-bold uppercase tracking-widest text-rose-600 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
            Akses Dihadkan · Pengguna Diberi Kebenaran Sahaja
          </span>
          <h2 className="text-2xl font-black text-slate-900 mt-4 tracking-tight">
            Perincian &amp; Katalog Program (IAB)
          </h2>
          <p className="text-slate-600 text-sm max-w-lg mx-auto mt-2 leading-relaxed">
            Halaman ini dihadkan daripada capaian pelawat awam. Sila log masuk sebagai pentadbir yang mempunyai kebenaran paparan halaman ini dalam <strong>KEBENARAN VIEW/PAPAR PAGE</strong>.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => setActiveTab('admin')}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Log Masuk Pentadbir</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => setActiveTab(currentUser ? 'selamatDatang' : 'pengiraan')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <span>{currentUser ? 'Kembali ke Selamat Datang' : 'Kembali ke Pengiraan Bajet'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* 1. Filter by Pusat, Jabatan, Jenis Program, Pengurus, Pengurus Bersama, Negeri, Sumber Kewangan, Tahun, Bulan, Status */}
      <FilterBar showTahunBulan={true} showStatusFilter={true} />

      {/* Maklumat Skop Akses jika pengguna log masuk dan ada penapisan jabatan/pegawai */}
      {currentUser &&
        !isSuperAdmin &&
        currentUser.levelId !== 'PENGARAH' &&
        currentUser.levelId !== 'TPP_TPL' &&
        (currentUser.levelId === 'P_PB' ||
          currentUser.levelId === 'URUS_SETIA' ||
          (currentUser.allowedJabatans &&
            currentUser.allowedJabatans.length > 0 &&
            !currentUser.allowedJabatans.includes('SEMUA JABATAN'))) && (
        <div className="mb-4 px-3.5 py-2.5 bg-blue-50 border border-blue-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-900">
          <div className="flex items-center gap-2">
            <span className="font-bold uppercase tracking-wider text-[10px] bg-blue-200 text-blue-950 px-2 py-0.5 rounded shrink-0">
              Skop Akses Pengguna
            </span>
            <span>
              {currentUser.levelId === 'P_PB' || currentUser.levelId === 'URUS_SETIA'
                ? 'Memaparkan katalog program di mana anda dilantik sebagai Pengurus, Pengurus Bersama, atau Urus Setia (termasuk program merentas Jabatan atau Pusat di bahagian khas bawah).'
                : 'Memaparkan katalog program di bawah jabatan diberi akses, serta program merentas Jabatan/Pusat di mana anda dilantik sebagai Pengurus / Pengurus Bersama / Urus Setia.'}
            </span>
          </div>
          <span className="font-semibold text-blue-800 tabular-nums shrink-0">
            {accessiblePrograms.length} utama
            {crossJabatanAssignedEntries.length > 0
              ? ` + ${crossJabatanAssignedEntries.length} luar jabatan`
              : ''}
          </span>
        </div>
      )}

      {/* Catalog Header with controls: Bilangan Paparan & Sort by Status */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs mb-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 tracking-tight">
            Katalog Perincian Program
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Paparan katalog ringkasan program mengikut spesifikasi Dashboard Pusat IAB
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canCreateProgram && (
            <button
              type="button"
              onClick={() => {
                setProgramToEdit(null);
                setIsFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-md shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Program Baru</span>
            </button>
          )}
          {/* Sorting by STATUS PROGRAM */}
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
              <span>Susunan Status:</span>
            </label>
            <select
              value={statusSort}
              onChange={(e) => setStatusSort(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-300 rounded-md px-2.5 py-1.5 font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
            >
              <option value="default">Default (Susunan Asal)</option>
              <option value="az">Status (A - Z)</option>
              <option value="za">Status (Z - A)</option>
              <option value="selesai_first">Status: SELESAI Dahulu</option>
              <option value="tanggung_first">Status: TANGGUNG Dahulu</option>
              <option value="dalam_tindakan_first">Status: DALAM TINDAKAN Dahulu</option>
              <option value="belum_ambil_first">Status: BELUM AMBIL TINDAKAN Dahulu</option>
              <option value="batal_first">Status: BATAL Dahulu</option>
            </select>
          </div>

          {/* Bilangan Paparan Dibenarkan */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Papar:</span>
            <div className="inline-flex rounded-md shadow-2xs border border-slate-200 bg-slate-50 p-0.5">
              {displayOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setDisplayLimit(opt)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                    displayLimit === opt
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <span className="text-xs text-slate-600 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-md font-medium tabular-nums">
            Menunjukkan <strong>{displayedPrograms.length}</strong> / {accessiblePrograms.length} program
          </span>
        </div>
      </div>

      {/* Empty State / Main Grid */}
      {displayedPrograms.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg p-12 text-center">
          <Calendar className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-900">
            Tiada Program Ditemui
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Tiada rekod program di bawah skop jabatan anda yang menepati gabungan penapis yang dipilih.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedPrograms.map((prog) => renderProgramCard(prog))}
        </div>
      )}

      {/* Bahagian Tambahan: Katalog Paparan Program Bukan Di Bawah [Nama Jabatan User] (Merentas Jabatan / Pusat sebagai Pengurus / Pengurus Bersama / Urus Setia) */}
      {showCrossJabatanSection && (
        <div className="mt-10 pt-8 border-t-2 border-slate-200">
          <div className="bg-indigo-950 text-white rounded-xl p-4 sm:p-5 shadow-xs mb-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0 mt-0.5">
                <Layers className="w-5 h-5 text-indigo-300" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold tracking-tight uppercase text-white">
                  KATALOG PAPARAN PROGRAM BUKAN DI BAWAH {officerContext.userJabatanName.toUpperCase()}
                </h2>
                <p className="text-xs text-indigo-200 mt-0.5">
                  Dipaparkan kerana anda dilantik sebagai <strong className="text-white">Pengurus</strong>, <strong className="text-white">Pengurus Bersama</strong>, atau <strong className="text-white">Urus Setia</strong> bagi program di Jabatan atau Pusat lain.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {crossJabatanOtherYearCount > 0 && filters.tahun && (
                <button
                  type="button"
                  onClick={() => setFilter('tahun', '')}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-md transition-colors cursor-pointer"
                >
                  Papar Semua Tahun (+{crossJabatanOtherYearCount})
                </button>
              )}
              <span className="text-xs font-bold bg-white/10 border border-white/20 text-white px-3 py-1.5 rounded-md tabular-nums">
                {crossJabatanAssignedEntries.length} program
              </span>
            </div>
          </div>

          {crossJabatanAssignedEntries.length === 0 ? (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-6 text-center">
              <p className="text-xs text-slate-600">
                Tiada rekod program di luar <strong className="text-slate-900">{officerContext.userJabatanName}</strong> yang melantik anda sebagai Pengurus, Pengurus Bersama, atau Urus Setia bagi penapis semasa.
                {crossJabatanOtherYearCount > 0 && filters.tahun ? (
                  <>
                    {' '}
                    Terdapat <strong className="text-indigo-700">{crossJabatanOtherYearCount}</strong> program luar jabatan pada tahun lain — klik <strong className="text-slate-900">Papar Semua Tahun</strong> di atas untuk melihatnya.
                  </>
                ) : null}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {crossJabatanAssignedEntries.map(({ program, roles }) =>
                renderProgramCard(program, roles)
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
