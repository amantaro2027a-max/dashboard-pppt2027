import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  AdminUser,
  FinancialSectionStats,
  Pegawai,
  ProgramFilterState,
  ProgramItem,
  FasaPeruntukanRecord,
  OsAllocation,
  SubwaranRecord,
  RekodPindaanBK04,
  ItemPerubahanBK04,
  BudgetRatesConfig,
  AdminLevelId,
  AccessMode,
  AdminRole,
  UserActivityLog,
  SecurityAlert,
  ActivityActionType,
  ActivityLogStatus,
  AlertStatus,
  MonitoringSettings,
  JabatanAllocationRecord,
  JabatanPullbackRecord,
  PusatJabatanMessage,
  PullbackActionType,
  PullbackSourceType,
  MessageTopik,
  getAdminLevelLabel,
} from '../types/program';
import {
  getMalaysiaTimestampParts,
  getDeviceInfo,
  generateSessionId,
  generateLogId,
  resolveModuleLabel,
  evaluateSecurityAlertRules,
} from '../utils/activityLogger';
import { formatRM } from '../utils/formatters';
import {
  getCurrentFinanceYear,
  getFasaYear,
  getProgramYear,
  getSubwaranYear,
  computeAvailableFinanceYears,
} from '../utils/financeYear';
import {
  aggregateProgramsByCode,
  deduplicateProgramsByCode,
  getProgramDedupeKey,
} from '../utils/programDedupe';
import {
  resolveTargetPusats,
  resolveUserDefaultPusat,
  computeJabatanFinanceSummary,
  computePusatPoolSummary,
} from '../utils/financeCalculations';
import { INITIAL_PROGRAMS } from '../data/samplePrograms';
import {
  KLUSTER_LIST,
  KLUSTER_MAP,
  PUSAT_LIST,
  JABATAN_MAP,
  PEGAWAI_LIST,
  JENIS_PROGRAM_LIST,
  SUMBER_KEWANGAN_LIST,
  STATUS_PROGRAM_LIST,
  DEFAULT_JAWATAN_LIST,
} from '../data/constants';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  deleteField,
  serverTimestamp,
} from 'firebase/firestore';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from 'firebase/auth';
import {
  auth,
  secondaryAuth,
  db,
  idToAuthEmail,
  authEmailToId,
  toFirebaseAuthPassword,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../firebase';

interface FlashCardGroup1Stats {
  bilanganProgram: number;
  bilanganJenisProgram: number;
  jumlahPeserta: number;
  bilanganSumberKewangan: number;
  jumlahHariProgram: number;
  purataPeserta: number;
}

interface FlashCardGroup2Stats {
  bilanganSelesai: number;
  bilanganDalamTindakan: number;
  bilanganTanggung: number;
  bilanganBelumAmbilTindakan: number;
  bilanganBatal: number;
}

export interface FilterScope {
  levelId?: AdminLevelId;
  isPusatRestricted: boolean;
  isJabatanRestricted: boolean;
  allowedPusats: string[];
  allowedJabatans: string[];
  lockedPusat: string | null;
  lockedJabatan: string | null;
}

export interface NotificationPopupState {
  isOpen: boolean;
  type: 'success' | 'error';
  title: string;
  message: string;
}

interface ProgramContextType {
  // Programs & Filtering
  programs: ProgramItem[];
  filters: ProgramFilterState;
  setFilter: (key: keyof ProgramFilterState, value: string) => void;
  resetFilters: () => void;
  filteredPrograms: ProgramItem[];
  selectedProgram: ProgramItem | null;
  setSelectedProgram: (prog: ProgramItem | null) => void;
  isDetailOpen: boolean;
  setIsDetailOpen: (open: boolean) => void;
  isFormOpen: boolean;
  setIsFormOpen: (open: boolean) => void;
  isExportOpen: boolean;
  setIsExportOpen: (open: boolean) => void;
  programToEdit: ProgramItem | null;
  setProgramToEdit: (prog: ProgramItem | null) => void;
  activeTab: 'welcome' | 'selamatDatang' | 'dashboard' | 'bersepadu' | 'perincian' | 'analisisPegawai' | 'pengiraan' | 'pusat' | 'jabatan' | 'pegawai' | 'iabAll' | 'klusterProfesional' | 'klusterLatihan' | 'admin' | 'monitoring' | 'peruntukan' | 'perbelanjaan' | 'subwaran' | 'baki';
  setActiveTab: (tab: 'welcome' | 'selamatDatang' | 'dashboard' | 'bersepadu' | 'perincian' | 'analisisPegawai' | 'pengiraan' | 'pusat' | 'jabatan' | 'pegawai' | 'iabAll' | 'klusterProfesional' | 'klusterLatihan' | 'admin' | 'monitoring' | 'peruntukan' | 'perbelanjaan' | 'subwaran' | 'baki') => void;

  // Program CRUD
  addProgram: (data: Omit<ProgramItem, 'id'>) => { success: boolean; message?: string };
  updateProgram: (id: string, data: Partial<ProgramItem>) => { success: boolean; message?: string };
  deleteProgram: (id: string) => { success: boolean; message?: string };
  deleteMultiplePrograms: (ids: string[]) => { success: boolean; message?: string; count?: number };
  importPrograms: (newPrograms: ProgramItem[], mode: 'replace' | 'merge') => { success: boolean; message?: string; count?: number };
  resetToDefaultData: () => void;

  // Stats
  group1Stats: FlashCardGroup1Stats;
  group2Stats: FlashCardGroup2Stats;
  financialStats: FinancialSectionStats;
  viewProgramDetail: (prog: ProgramItem) => void;

  // Auth, RBAC & Admin Management
  currentUser: AdminUser | null;
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  isSuperAdmin: boolean;
  adminUsers: AdminUser[];
  login: (id: string, pass: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  createAdminUser: (user: Omit<AdminUser, 'createdAt'>) => Promise<{ success: boolean; message?: string }>;
  updateAdminUser: (id: string, updated: Partial<AdminUser>) => Promise<{ success: boolean; message?: string }>;
  toggleAdminUserActive: (userId: string) => { success: boolean; message?: string };
  deleteAdminUser: (id: string) => { success: boolean; message?: string };
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; message?: string }>;
  updateOwnPhoto: (photoUrl: string) => { success: boolean; message?: string };
  updateOwnContactInfo: (noHp: string, emel: string) => { success: boolean; message?: string };
  resetUserPassword: (targetUserId: string, newPassword?: string) => Promise<{ success: boolean; message?: string }>;
  syncAdminUsersToFirebaseAuth: () => Promise<{ success: boolean; syncedCount: number; skippedCount: number; message: string }>;
  getPageAccessMode: (pageKey: string) => 'none' | AccessMode;
  getJabatanAccessMode: (jabatanName?: string) => 'none' | AccessMode;
  canEditPage: (pageKey: string) => boolean;
  canEditJabatan: (jabatanName?: string) => boolean;
  canEditProgram: (prog?: ProgramItem | null) => boolean;
  getEditableJabatans: () => string[];
  getCreatableJabatans: () => string[];
  getAuthorizedPusatList: () => string[];
  getAuthorizedJabatanList: () => string[];
  filterScope: FilterScope;

  // Master Data
  klusterList: string[];
  klusterMap: Record<string, string[]>;
  getKlusterForPusat: (pusatName: string) => string;
  pusatList: string[];
  jabatanMap: Record<string, string[]>;
  pegawaiList: Pegawai[];
  sumberKewanganList: string[];
  statusProgramList: string[];
  jenisProgramList: string[];
  jawatanList: string[];

  // Master Data Mutations
  addKluster: (namaKluster: string) => { success: boolean; message?: string };
  updateKluster: (oldKluster: string, newKluster: string) => { success: boolean; message?: string };
  deleteKluster: (namaKluster: string) => { success: boolean; message?: string };

  addPegawai: (pegawai: Pegawai) => void;
  updatePegawai: (id: string, updated: Partial<Pegawai>) => void;
  deletePegawai: (id: string) => void;

  addPusat: (namaPusat: string, kluster?: string) => { success: boolean; message?: string };
  updatePusat: (oldPusat: string, newPusat: string, newKluster?: string) => { success: boolean; message?: string };
  deletePusat: (pusat: string) => { success: boolean; message?: string };

  addJabatan: (pusat: string, namaJabatan: string) => { success: boolean; message?: string };
  updateJabatan: (pusat: string, oldJabatan: string, newJabatan: string) => { success: boolean; message?: string };
  deleteJabatan: (pusat: string, namaJabatan: string) => { success: boolean; message?: string };

  addSumberKewangan: (nama: string) => { success: boolean; message?: string };
  updateSumberKewangan: (oldNama: string, newNama: string) => { success: boolean; message?: string };
  deleteSumberKewangan: (nama: string) => { success: boolean; message?: string };

  addStatusProgram: (nama: string) => { success: boolean; message?: string };
  updateStatusProgram: (oldNama: string, newNama: string) => { success: boolean; message?: string };
  deleteStatusProgram: (nama: string) => { success: boolean; message?: string };

  addJenisProgram: (nama: string) => { success: boolean; message?: string };
  updateJenisProgram: (oldNama: string, newNama: string) => { success: boolean; message?: string };
  deleteJenisProgram: (nama: string) => { success: boolean; message?: string };

  addJawatan: (nama: string) => { success: boolean; message?: string };
  updateJawatan: (oldNama: string, newNama: string) => { success: boolean; message?: string };
  deleteJawatan: (nama: string) => { success: boolean; message?: string };

  // Bulk Import Master Data (Super Admin)
  importKlusterBulk: (items: string[]) => { success: boolean; added: number; message?: string };
  importPegawaiBulk: (items: Partial<Pegawai>[]) => { success: boolean; added: number; updated: number; message?: string };
  importPusatBulk: (items: Array<string | { pusat: string; kluster?: string }>) => { success: boolean; added: number; message?: string };
  importJabatanBulk: (entries: Array<{ pusat?: string; jabatan: string; kluster?: string }>, defaultPusat?: string) => { success: boolean; added: number; message?: string };
  importSumberKewanganBulk: (items: string[]) => { success: boolean; added: number; message?: string };
  importStatusProgramBulk: (items: string[]) => { success: boolean; added: number; message?: string };
  importJenisProgramBulk: (items: string[]) => { success: boolean; added: number; message?: string };
  importJawatanBulk: (items: string[]) => { success: boolean; added: number; message?: string };

  // Synchronized Finance Year (Default: current year) & Finance Org Filters (Kluster / Pusat)
  selectedFinanceYear: number;
  setSelectedFinanceYear: (year: number) => void;
  availableFinanceYears: number[];
  financeKlusterFilter: string;
  setFinanceKlusterFilter: (kluster: string) => void;
  financePusatFilter: string;
  setFinancePusatFilter: (pusat: string) => void;
  resetFinanceOrgFilters: () => void;
  financeTargetPusats: string[] | null;
  isFinanceOrgAutoFiltered: boolean;

  // Page Peruntukan (Super Admin)
  fasaPeruntukanList: FasaPeruntukanRecord[];
  updateFasaPeruntukan: (
    fasaId: string,
    allocations: Record<string, OsAllocation>,
    pusatAllocations?: Record<string, Record<string, OsAllocation>>
  ) => { success: boolean; message?: string };
  addFasaPeruntukan: (namaFasa?: string, tahun?: number) => { success: boolean; message?: string };
  deleteFasaPeruntukan: (fasaId: string) => { success: boolean; message?: string };

  // Page Subwaran (Super Admin)
  subwaranList: SubwaranRecord[];
  addSubwaran: (record: Omit<SubwaranRecord, 'id'>) => { success: boolean; message?: string };
  updateSubwaran: (id: string, record: Partial<SubwaranRecord>) => { success: boolean; message?: string };
  deleteSubwaran: (id: string) => { success: boolean; message?: string };

  // Pengiraan Bajet Unit Rates (Super Admin editable, persisted in Firestore)
  budgetRates: BudgetRatesConfig;
  updateBudgetRates: (rates: BudgetRatesConfig) => { success: boolean; message?: string };

  // Pengagihan, Penarikan, Pemulangan & Komunikasi Pusat-Jabatan
  jabatanAllocations: JabatanAllocationRecord[];
  jabatanPullbacks: JabatanPullbackRecord[];
  pusatJabatanMessages: PusatJabatanMessage[];
  addJabatanAllocationsBatch: (
    entries: Array<{
      pusat: string;
      jabatan: string;
      tahun: number;
      tarikh: string;
      os21000: number;
      os24000: number;
      os27000: number;
      os29000: number;
      catatan?: string;
    }>
  ) => { success: boolean; message?: string };
  deleteJabatanAllocation: (id: string) => { success: boolean; message?: string };
  addJabatanPullback: (entry: {
    pusat: string;
    jabatan: string;
    tahun: number;
    jenisTindakan: PullbackActionType;
    sumberBaki: PullbackSourceType;
    tarikh: string;
    os21000: number;
    os24000: number;
    os27000: number;
    os29000: number;
    catatan?: string;
  }) => { success: boolean; message?: string };
  sendPusatJabatanMessage: (entry: {
    pusat: string;
    jabatan: string;
    tahun: number;
    mesej: string;
    topik?: MessageTopik;
  }) => { success: boolean; message?: string };
  deletePusatJabatanMessage: (id: string) => { success: boolean; message?: string };

  // User Activity Logs, Security Alerts & Cost Control Settings (Admin Monitoring Dashboard)
  activityLogs: UserActivityLog[];
  securityAlerts: SecurityAlert[];
  sessionId: string;
  monitoringSettings: MonitoringSettings;
  isRefreshingMonitoring: boolean;
  updateMonitoringSettings: (updates: Partial<MonitoringSettings>) => { success: boolean; message?: string };
  refreshMonitoringLogs: () => Promise<void>;
  logActivity: (params: {
    action_type: ActivityActionType | string;
    module_name: string;
    activity_description: string;
    record_id?: string;
    status?: ActivityLogStatus;
    duration_seconds?: number;
    userOverride?: {
      user_id?: string;
      user_name?: string;
      user_email?: string;
      user_role?: string;
    };
  }) => void;
  updateAlertStatus: (alertId: string, newStatus: AlertStatus) => { success: boolean; message?: string };

  // Firebase Live Status
  firebaseStatus: 'connecting' | 'connected' | 'offline';

  // Global Pop-up Notification Dialog
  notificationPopup: NotificationPopupState;
  showNotification: (opts: { type: 'success' | 'error'; title: string; message: string }) => void;
  closeNotification: () => void;
}

const defaultFilters: ProgramFilterState = {
  pusat: '',
  jabatan: '',
  jenisProgram: '',
  pengurus: '',
  pengurusBersama: '',
  negeri: '',
  tahun: String(getCurrentFinanceYear()),
  bulan: '',
  status: '',
  sumberKewangan: '',
  searchQuery: '',
};

const STORAGE_PROGRAMS = 'pppt_dashboard_programs_v2';
const STORAGE_ADMINS = 'pppt_dashboard_admins_v2';
const STORAGE_SESSION = 'pppt_dashboard_session_v2';
const STORAGE_MASTER = 'pppt_dashboard_master_v2';
const STORAGE_PERUNTUKAN_FASA = 'pppt_dashboard_peruntukan_fasa_v2';
const STORAGE_BUDGET_RATES = 'pppt_dashboard_budget_rates_v2';
const STORAGE_ACTIVITY_LOGS = 'pppt_dashboard_activity_logs_v1';
const STORAGE_SECURITY_ALERTS = 'pppt_dashboard_security_alerts_v1';
const STORAGE_SESSION_ID = 'pppt_dashboard_session_id_v1';
const STORAGE_MONITORING_SETTINGS = 'pppt_dashboard_monitoring_settings_v1';
const STORAGE_JABATAN_ALLOCATIONS = 'pppt_dashboard_jabatan_allocations_v1';
const STORAGE_JABATAN_PULLBACKS = 'pppt_dashboard_jabatan_pullbacks_v1';
const STORAGE_PUSAT_JABATAN_MESSAGES = 'pppt_dashboard_pusat_jabatan_messages_v1';

export const DEFAULT_MONITORING_SETTINGS: MonitoringSettings = {
  masterEnabled: true,
  realtimeListenersEnabled: true,
  logReadLimit: 200,
  trackAuthEvents: true,
  trackNavigation: true,
  trackDataCrud: true,
  trackFileExports: true,
  trackSearchEvents: true,
  enableSecurityAlerts: true,
};

export const DEFAULT_BUDGET_RATES: BudgetRatesConfig = {
  makanMinum: {
    sarapan: 7.2,
    minumPagi: 5.4,
    lunch: 13.5,
    minumPetang: 5.4,
    dinner: 13.5,
  },
  dobi: {
    inapanIabi: 10.0,
    bestari: 12.2,
    eksekutif: 14.0,
    iabcu: 10.0,
    iabcswk: 10.0,
    iabcsbh: 10.0,
  },
};

const INITIAL_FASA_PERUNTUKAN: FasaPeruntukanRecord[] = [
  {
    id: 'fasa_1',
    nama: 'PERUNTUKAN FASA 1',
    allocations: {
      'IAB – LATIHAN': { os21000: 50000, os24000: 40000, os27000: 30000, os29000: 60000 },
      'IAB - PENGURUSAN': { os21000: 25000, os24000: 20000, os27000: 15000, os29000: 30000 },
      'BSTP': { os21000: 15000, os24000: 10000, os27000: 10000, os29000: 20000 },
      'BPG': { os21000: 10000, os24000: 8000, os27000: 5000, os29000: 12000 },
      'BPK': { os21000: 12000, os24000: 10000, os27000: 8000, os29000: 15000 },
    },
    updatedAt: '2026-01-10',
  },
  {
    id: 'fasa_2',
    nama: 'PERUNTUKAN FASA 2',
    allocations: {
      'IAB – LATIHAN': { os21000: 45000, os24000: 35000, os27000: 25000, os29000: 50000 },
      'IAB - PENGURUSAN': { os21000: 20000, os24000: 15000, os27000: 10000, os29000: 25000 },
      'BSTP': { os21000: 12000, os24000: 8000, os27000: 8000, os29000: 15000 },
      'BPG': { os21000: 8000, os24000: 6000, os27000: 4000, os29000: 10000 },
      'BPK': { os21000: 10000, os24000: 8000, os27000: 6000, os29000: 12000 },
    },
    updatedAt: '2026-03-15',
  },
];

const STORAGE_SUBWARAN = 'pppt_dashboard_subwaran_v2';

const INITIAL_SUBWARAN: SubwaranRecord[] = [
  {
    id: 'sub-001',
    sumberKewangan: 'IAB – LATIHAN',
    namaPtj: 'IABCGH',
    ptjLain: '',
    tarikhSubWaran: '2026-02-15',
    os21000: 15000,
    os24000: 10000,
    os27000: 8000,
    os29000: 12000,
    jumlah: 45000,
    namaProgram: 'BENGKEL KEPIMPINAN INSTRUKSIONAL PEMIMPIN SEKOLAH UTARA',
    objektif: 'Meningkatkan kompetensi pedagogi digital pemimpin sekolah zon utara',
    pegawaiPic: 'WAN AZROI BIN WAN JAMAL',
    createdAt: '2026-02-15',
  },
  {
    id: 'sub-002',
    sumberKewangan: 'IAB – LATIHAN',
    namaPtj: 'IABCSBH',
    ptjLain: '',
    tarikhSubWaran: '2026-03-20',
    os21000: 12000,
    os24000: 8000,
    os27000: 6000,
    os29000: 10000,
    jumlah: 36000,
    namaProgram: 'KURSUS PENGURUSAN DATA PENDIDIKAN ZON SABAH',
    objektif: 'Pemantapan kemahiran analitik data pengurusan sekolah',
    pegawaiPic: 'DR. AHMAD FAIZAL BIN MOHD',
    createdAt: '2026-03-20',
  },
  {
    id: 'sub-003',
    sumberKewangan: 'IAB - PENGURUSAN',
    namaPtj: 'JPN',
    ptjLain: 'JPN SELANGOR',
    tarikhSubWaran: '2026-04-10',
    os21000: 5000,
    os24000: 12000,
    os27000: 4000,
    os29000: 8000,
    jumlah: 29000,
    namaProgram: 'PROGRAM PENYELARASAN PENGURUSAN FASILITI PENDIDIKAN',
    objektif: 'Menyelaras keperluan fasiliti dan audit ICT sekolah',
    pegawaiPic: 'SITI BINTI SAMAD',
    createdAt: '2026-04-10',
  },
];

const INITIAL_ADMIN_USERS: AdminUser[] = [
  {
    id: 'AMAN',
    password: 'AMAN',
    name: 'Super Admin AMAN',
    role: 'SUPER_ADMIN',
    levelId: 'SUPER_ADMIN',
    createdAt: '2026-01-01',
  },
  {
    id: 'ADMIN_JPSM',
    password: '123',
    name: 'Admin Sistem Maklumat',
    role: 'ADMIN',
    levelId: 'KETUA_JABATAN',
    pusat: 'PUSAT PEMBANGUNAN DAN PENGURUSAN TEKNOLOGI',
    jabatan: 'JABATAN PENGURUSAN SISTEM MAKLUMAT',
    allowedJabatans: ['JABATAN PENGURUSAN SISTEM MAKLUMAT'],
    jabatanAccess: {
      'JABATAN PENGURUSAN SISTEM MAKLUMAT': 'view',
    },
    allowedPages: ['PERINCIAN PROGRAM', 'PEGAWAI', 'ANALISIS PEGAWAI', 'JABATAN'],
    pageAccess: {
      'PERINCIAN PROGRAM': 'edit',
      'PEGAWAI': 'edit',
      'ANALISIS PEGAWAI': 'view',
      'JABATAN': 'edit',
    },
    createdAt: '2026-01-15',
  },
];

// Helper to remove any undefined values before writing to Firestore
function sanitizeData<T extends Record<string, any>>(obj: T): T {
  const clean: any = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        clean[k] = sanitizeData(v);
      } else {
        clean[k] = v;
      }
    }
  }
  return clean;
}

function sanitizeProgramExpenditure(p: ProgramItem): ProgramItem {
  const status = (p.statusProgram || '').trim().toUpperCase();

  // REQUIREMENT: Bila status program dikemaskini sebagai BATAL, jadikan semua nilai (RM) setiap OS ialah 0.00.
  // Pecahan OS (seperti BK65) = 0.00, Bahagian BELANJA SEBENAR = 0.00, Bahagian PENJIMATAN = 0.00
  if (status === 'BATAL') {
    return {
      ...p,
      namaProgram: (p.namaProgram || '').toUpperCase(),
      os21000: 0,
      os24000: 0,
      os27000: 0,
      os29000: 0,
      jumlahRm: 0,
      os21000Belanja: 0,
      os24000Belanja: 0,
      os27000Belanja: 0,
      os29000Belanja: 0,
      jumlahBelanjaRm: 0,
      os21000Penjimatan: 0,
      os24000Penjimatan: 0,
      os27000Penjimatan: 0,
      os29000Penjimatan: 0,
      jumlahPenjimatanRm: 0,
    };
  }

  const isSelesaiOrTanggung = status === 'SELESAI' || status === 'TANGGUNG';
  if (!isSelesaiOrTanggung) {
    return {
      ...p,
      namaProgram: (p.namaProgram || '').toUpperCase(),
      os21000Belanja: 0,
      os24000Belanja: 0,
      os27000Belanja: 0,
      os29000Belanja: 0,
      jumlahBelanjaRm: 0,
      os21000Penjimatan: 0,
      os24000Penjimatan: 0,
      os27000Penjimatan: 0,
      os29000Penjimatan: 0,
      jumlahPenjimatanRm: 0,
    };
  }
  return {
    ...p,
    namaProgram: (p.namaProgram || '').toUpperCase(),
  };
}

const ProgramContext = createContext<ProgramContextType | undefined>(undefined);

export const ProgramProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Connection state
  const [firebaseStatus, setFirebaseStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const isInitialSyncDone = useRef(false);

  // 1. Raw Programs state (with localStorage cache fallback - no sample programs)
  const [rawPrograms, setPrograms] = useState<ProgramItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PROGRAMS);
      if (saved) {
        const parsed: ProgramItem[] = JSON.parse(saved);
        // Exclude any old sample data (e.g. prog-001 to prog-024)
        const clean = parsed.filter((p) => !p.id.match(/^prog-0\d\d$/));
        return clean.map(sanitizeProgramExpenditure);
      }
    } catch {}
    return [];
  });

  // Aggregate program data by Kod Program so programs with multiple assigned staff
  // are counted only once across all dashboard calculations, stats, and charts.
  const programs = useMemo(() => aggregateProgramsByCode(rawPrograms), [rawPrograms]);

  // 2. Admin Users state
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ADMINS);
      if (saved) {
        const parsed: AdminUser[] = JSON.parse(saved);
        const hasAman = parsed.some((u) => u.id.toUpperCase() === 'AMAN');
        if (hasAman) return parsed;
        return [...INITIAL_ADMIN_USERS, ...parsed];
      }
    } catch {}
    return INITIAL_ADMIN_USERS;
  });

  // 3. Current logged-in user & Firebase Auth state
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_SESSION);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {}
    return null;
  });
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState<boolean>(false);

  // Monitoring Cost Control Settings state
  const [monitoringSettings, setMonitoringSettings] = useState<MonitoringSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MONITORING_SETTINGS);
      if (saved) {
        return { ...DEFAULT_MONITORING_SETTINGS, ...JSON.parse(saved) };
      }
    } catch {}
    return DEFAULT_MONITORING_SETTINGS;
  });
  const [isRefreshingMonitoring, setIsRefreshingMonitoring] = useState<boolean>(false);
  const monitoringSettingsRef = useRef<MonitoringSettings>(monitoringSettings);
  useEffect(() => {
    monitoringSettingsRef.current = monitoringSettings;
    try {
      localStorage.setItem(STORAGE_MONITORING_SETTINGS, JSON.stringify(monitoringSettings));
    } catch {}
  }, [monitoringSettings]);

  // 4. Master Data state
  const [klusterList, setKlusterList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_kluster');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return KLUSTER_LIST;
  });

  const sanitizeKlusterMap = (map: any): Record<string, string[]> => {
    if (!map || typeof map !== 'object') return KLUSTER_MAP;
    const cleaned: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(map)) {
      const cleanK = k.trim().toUpperCase();
      if (!cleanK) continue;
      if (Array.isArray(list)) {
        cleaned[cleanK] = Array.from(
          new Set(
            list
              .filter((p) => typeof p === 'string' && p.trim())
              .map((p) => (p as string).trim().toUpperCase())
          )
        );
      } else {
        cleaned[cleanK] = [];
      }
    }
    return cleaned;
  };

  const [klusterMap, setKlusterMap] = useState<Record<string, string[]>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_kluster_map');
      if (saved) return sanitizeKlusterMap(JSON.parse(saved));
    } catch {}
    return KLUSTER_MAP;
  });

  const [pusatList, setPusatList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_pusat');
      if (saved) return JSON.parse(saved);
    } catch {}
    return PUSAT_LIST;
  });

  const sanitizeJabatanMap = (map: any): Record<string, string[]> => {
    if (!map || typeof map !== 'object') return JABATAN_MAP;
    const cleaned: Record<string, string[]> = {};
    for (const [p, list] of Object.entries(map)) {
      if (Array.isArray(list)) {
        cleaned[p] = Array.from(
          new Set(
            list
              .filter((j) => typeof j === 'string' && j.trim() && !j.toUpperCase().includes('SEMUA JABATAN'))
              .map((j) => (j as string).trim())
          )
        );
      }
    }
    const ppptKey = PUSAT_LIST[0];
    const pkpopKey = PUSAT_LIST[1];
    if (!cleaned[ppptKey] || cleaned[ppptKey].length !== 3) {
      cleaned[ppptKey] = [...JABATAN_MAP[ppptKey]];
    }
    if (!cleaned[pkpopKey] || cleaned[pkpopKey].length !== 4) {
      cleaned[pkpopKey] = [...JABATAN_MAP[pkpopKey]];
    }
    return cleaned;
  };

  const [jabatanMap, setJabatanMap] = useState<Record<string, string[]>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_jabatan');
      if (saved) return sanitizeJabatanMap(JSON.parse(saved));
    } catch {}
    return JABATAN_MAP;
  });

  const [pegawaiList, setPegawaiList] = useState<Pegawai[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_pegawai');
      if (saved) {
        const parsed: Pegawai[] = JSON.parse(saved);
        return parsed.map((p) => {
          let id = p.id;
          const match = (id || '').match(/Pegawai\s*(\d+)/i);
          if (match) {
            id = `IAB${String(match[1]).padStart(3, '0')}`;
          }
          const matchDefault = PEGAWAI_LIST.find((def) => def.id === id);
          return {
            ...p,
            id,
            label: `${id} (${p.nama})`,
            pusat: p.pusat || matchDefault?.pusat || PUSAT_LIST[0],
            jabatan:
              p.jabatan ||
              matchDefault?.jabatan ||
              (JABATAN_MAP[PUSAT_LIST[0]] && JABATAN_MAP[PUSAT_LIST[0]][0]) ||
              '',
            jawatan: p.jawatan || matchDefault?.jawatan || 'PENSYARAH',
            emel:
              p.emel ||
              matchDefault?.emel ||
              `${id.toLowerCase()}@iab.moe.edu.my`,
            noHp: p.noHp || matchDefault?.noHp || '012-3456789',
          };
        });
      }
    } catch {}
    return PEGAWAI_LIST;
  });

  const [sumberKewanganList, setSumberKewanganList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_sumber');
      if (saved) return JSON.parse(saved);
    } catch {}
    return SUMBER_KEWANGAN_LIST;
  });

  const [statusProgramList, setStatusProgramList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_status');
      if (saved) return JSON.parse(saved);
    } catch {}
    return STATUS_PROGRAM_LIST;
  });

  const [jenisProgramList, setJenisProgramList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_jenis_program');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return JENIS_PROGRAM_LIST;
  });

  const [jawatanList, setJawatanList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MASTER + '_jawatan');
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_JAWATAN_LIST;
  });

  // Peruntukan Fasa state (Super Admin)
  const [fasaPeruntukanList, setFasaPeruntukanList] = useState<FasaPeruntukanRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PERUNTUKAN_FASA);
      if (saved) return JSON.parse(saved);
    } catch {}
    return INITIAL_FASA_PERUNTUKAN;
  });

  // Subwaran state (Super Admin)
  const [subwaranList, setSubwaranList] = useState<SubwaranRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SUBWARAN);
      if (saved) return JSON.parse(saved);
    } catch {}
    return INITIAL_SUBWARAN;
  });

  // Budget Unit Rates state (Super Admin editable)
  const [budgetRates, setBudgetRates] = useState<BudgetRatesConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_BUDGET_RATES);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          makanMinum: { ...DEFAULT_BUDGET_RATES.makanMinum, ...(parsed?.makanMinum || {}) },
          dobi: { ...DEFAULT_BUDGET_RATES.dobi, ...(parsed?.dobi || {}) },
          updatedAt: parsed?.updatedAt,
          updatedBy: parsed?.updatedBy,
        };
      }
    } catch {}
    return DEFAULT_BUDGET_RATES;
  });

  // Jabatan Allocations, Pullbacks & Pusat-Jabatan Messages
  const [jabatanAllocations, setJabatanAllocations] = useState<JabatanAllocationRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_JABATAN_ALLOCATIONS);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [jabatanPullbacks, setJabatanPullbacks] = useState<JabatanPullbackRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_JABATAN_PULLBACKS);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [pusatJabatanMessages, setPusatJabatanMessages] = useState<PusatJabatanMessage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PUSAT_JABATAN_MESSAGES);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  // UI States
  const [selectedFinanceYear, setSelectedFinanceYear] = useState<number>(() => getCurrentFinanceYear());
  const availableFinanceYears = useMemo(
    () => computeAvailableFinanceYears(programs, fasaPeruntukanList, subwaranList),
    [programs, fasaPeruntukanList, subwaranList]
  );
  const [financeKlusterFilter, setFinanceKlusterFilterState] = useState<string>('SEMUA');
  const [financePusatFilter, setFinancePusatFilterState] = useState<string>('SEMUA');
  const [filters, setFilters] = useState<ProgramFilterState>(defaultFilters);
  const [selectedProgram, setSelectedProgram] = useState<ProgramItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [programToEdit, setProgramToEdit] = useState<ProgramItem | null>(null);
  const [activeTab, setActiveTabState] = useState<'welcome' | 'selamatDatang' | 'dashboard' | 'bersepadu' | 'perincian' | 'analisisPegawai' | 'pengiraan' | 'pusat' | 'jabatan' | 'pegawai' | 'iabAll' | 'klusterProfesional' | 'klusterLatihan' | 'admin' | 'monitoring' | 'peruntukan' | 'perbelanjaan' | 'subwaran' | 'baki'>('welcome');

  const [notificationPopup, setNotificationPopup] = useState<NotificationPopupState>({
    isOpen: false,
    type: 'success',
    title: '',
    message: '',
  });

  const showNotification = useCallback(
    (opts: { type: 'success' | 'error'; title: string; message: string }) => {
      setNotificationPopup({
        isOpen: true,
        type: opts.type,
        title: opts.title,
        message: opts.message,
      });
    },
    []
  );

  const closeNotification = useCallback(() => {
    setNotificationPopup((prev) => ({ ...prev, isOpen: false }));
  }, []);

  // Activity Logs, Security Alerts & Session Metadata
  const [activityLogs, setActivityLogs] = useState<UserActivityLog[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ACTIVITY_LOGS);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [securityAlerts, setSecurityAlerts] = useState<SecurityAlert[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SECURITY_ALERTS);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_SESSION_ID);
      if (saved) return saved;
    } catch {}
    return generateSessionId();
  });

  const ipAddressRef = useRef<string>('Client Browser (Private/Masked)');
  const activityLogsRef = useRef<UserActivityLog[]>(activityLogs);
  const securityAlertsRef = useRef<SecurityAlert[]>(securityAlerts);
  const pageVisitRef = useRef<{ tab: string; enteredAtMs: number }>({
    tab: 'welcome',
    enteredAtMs: Date.now(),
  });
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activityLogsRef.current = activityLogs;
    try {
      localStorage.setItem(STORAGE_ACTIVITY_LOGS, JSON.stringify(activityLogs.slice(0, 2000)));
    } catch {}
  }, [activityLogs]);

  useEffect(() => {
    securityAlertsRef.current = securityAlerts;
    try {
      localStorage.setItem(STORAGE_SECURITY_ALERTS, JSON.stringify(securityAlerts.slice(0, 500)));
    } catch {}
  }, [securityAlerts]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_SESSION_ID, sessionId);
    } catch {}
  }, [sessionId]);

  // Non-blocking best-effort IP lookup (subject to privacy/network policy)
  useEffect(() => {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3000);
    fetch('https://api.ipify.org?format=json', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ip && typeof d.ip === 'string') {
          ipAddressRef.current = d.ip;
        }
      })
      .catch(() => {})
      .finally(() => clearTimeout(t));
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, []);

  // Local storage persistence fallback
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PERUNTUKAN_FASA, JSON.stringify(fasaPeruntukanList));
    } catch {}
  }, [fasaPeruntukanList]);

  // Subwaran storage persistence
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SUBWARAN, JSON.stringify(subwaranList));
    } catch {}
  }, [subwaranList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_JABATAN_ALLOCATIONS, JSON.stringify(jabatanAllocations));
    } catch {}
  }, [jabatanAllocations]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_JABATAN_PULLBACKS, JSON.stringify(jabatanPullbacks));
    } catch {}
  }, [jabatanPullbacks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PUSAT_JABATAN_MESSAGES, JSON.stringify(pusatJabatanMessages));
    } catch {}
  }, [pusatJabatanMessages]);

  // Local storage persistence fallback
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROGRAMS, JSON.stringify(rawPrograms));
    } catch {}
  }, [rawPrograms]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ADMINS, JSON.stringify(adminUsers));
    } catch {}
  }, [adminUsers]);

  useEffect(() => {
    try {
      if (currentUser) {
        sessionStorage.setItem(STORAGE_SESSION, JSON.stringify(currentUser));
      } else {
        sessionStorage.removeItem(STORAGE_SESSION);
      }
    } catch {}
  }, [currentUser]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MASTER + '_kluster', JSON.stringify(klusterList));
      localStorage.setItem(STORAGE_MASTER + '_kluster_map', JSON.stringify(klusterMap));
      localStorage.setItem(STORAGE_MASTER + '_pusat', JSON.stringify(pusatList));
      localStorage.setItem(STORAGE_MASTER + '_jabatan', JSON.stringify(jabatanMap));
      localStorage.setItem(STORAGE_MASTER + '_pegawai', JSON.stringify(pegawaiList));
      localStorage.setItem(STORAGE_MASTER + '_sumber', JSON.stringify(sumberKewanganList));
      localStorage.setItem(STORAGE_MASTER + '_status', JSON.stringify(statusProgramList));
      localStorage.setItem(STORAGE_MASTER + '_jenis_program', JSON.stringify(jenisProgramList));
      localStorage.setItem(STORAGE_MASTER + '_jawatan', JSON.stringify(jawatanList));
    } catch {}
  }, [klusterList, klusterMap, pusatList, jabatanMap, pegawaiList, sumberKewanganList, statusProgramList, jenisProgramList, jawatanList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BUDGET_RATES, JSON.stringify(budgetRates));
    } catch {}
  }, [budgetRates]);

  // 1. Public Core Firestore Listeners (Programs, Pegawai, Master Data, Peruntukan Fasa, Subwaran)
  useEffect(() => {
    let unsubscribePrograms = () => {};
    let unsubscribePegawai = () => {};
    let unsubscribeMaster = () => {};
    let unsubscribePeruntukan = () => {};
    let unsubscribeSubwaran = () => {};
    let hasSubwaranFirestoreData = false;

    const setupPublicFirebaseSync = async () => {
      try {
        const isConnected = await testFirestoreConnection();
        if (!isConnected) {
          setFirebaseStatus('offline');
          return;
        }
        setFirebaseStatus('connected');

        // Live Programs Listener
        const programsCol = collection(db, 'programs');
        unsubscribePrograms = onSnapshot(
          programsCol,
          (snapshot) => {
            if (snapshot.empty) {
              setPrograms([]);
              try {
                localStorage.setItem(STORAGE_PROGRAMS, JSON.stringify([]));
              } catch {}
            } else {
              const loaded: ProgramItem[] = [];
              snapshot.forEach((docSnap) => {
                const data = docSnap.data() as ProgramItem;
                if (docSnap.id.match(/^prog-0\d\d$/)) return;
                loaded.push(
                  sanitizeProgramExpenditure({
                    ...data,
                    id: docSnap.id,
                  })
                );
              });
              setPrograms(loaded);
            }
          },
          (error) => {
            handleFirestoreError(error, { operation: OperationType.LIST, path: 'programs' });
          }
        );

        // Live Pegawai Listener
        const pegawaiCol = collection(db, 'pegawai');
        unsubscribePegawai = onSnapshot(
          pegawaiCol,
          (snapshot) => {
            if (!snapshot.empty) {
              const loaded: Pegawai[] = [];
              snapshot.forEach((docSnap) => {
                const data = docSnap.data() as Pegawai;
                let id = data.id || docSnap.id;
                const match = (id || '').match(/Pegawai\s*(\d+)/i);
                if (match) {
                  id = `IAB${String(match[1]).padStart(3, '0')}`;
                }
                loaded.push({
                  ...data,
                  id,
                  label: `${id} (${data.nama})`,
                });
              });
              setPegawaiList(loaded);
            }
          },
          (error) => {
            handleFirestoreError(error, { operation: OperationType.LIST, path: 'pegawai' });
          }
        );

        // Live Master Data Settings Listener (includes budgetRates & monitoringSettings)
        const masterDocRef = doc(db, 'master_data', 'settings');
        unsubscribeMaster = onSnapshot(
          masterDocRef,
          (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              if (Array.isArray(data?.klusterList) && data.klusterList.length > 0) {
                setKlusterList(data.klusterList);
              } else {
                setKlusterList(KLUSTER_LIST);
              }
              if (data?.klusterMap) setKlusterMap(sanitizeKlusterMap(data.klusterMap));
              if (data?.pusatList) setPusatList(data.pusatList);
              if (data?.jabatanMap) setJabatanMap(sanitizeJabatanMap(data.jabatanMap));
              if (data?.sumberKewanganList) setSumberKewanganList(data.sumberKewanganList);
              if (data?.statusProgramList) setStatusProgramList(data.statusProgramList);
              if (Array.isArray(data?.jenisProgramList)) setJenisProgramList(data.jenisProgramList);
              if (data?.jawatanList) setJawatanList(data.jawatanList);
              if (data?.budgetRates) {
                setBudgetRates({
                  makanMinum: { ...DEFAULT_BUDGET_RATES.makanMinum, ...(data.budgetRates.makanMinum || {}) },
                  dobi: { ...DEFAULT_BUDGET_RATES.dobi, ...(data.budgetRates.dobi || {}) },
                  updatedAt: data.budgetRates.updatedAt,
                  updatedBy: data.budgetRates.updatedBy,
                });
              }
              if (data?.monitoringSettings) {
                setMonitoringSettings({
                  ...DEFAULT_MONITORING_SETTINGS,
                  ...data.monitoringSettings,
                });
              }
            }
            isInitialSyncDone.current = true;
          },
          (error) => {
            handleFirestoreError(error, { operation: OperationType.READ, path: 'master_data/settings' });
          }
        );

        // Live Peruntukan Fasa Listener
        const peruntukanDocRef = doc(db, 'master_data', 'peruntukan_fasa');
        unsubscribePeruntukan = onSnapshot(
          peruntukanDocRef,
          (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              if (Array.isArray(data?.list)) {
                setFasaPeruntukanList(
                  data.list.map((f: FasaPeruntukanRecord) => ({
                    ...f,
                    tahun: getFasaYear(f),
                  }))
                );
              }
            }
          },
          (error) => {
            handleFirestoreError(error, { operation: OperationType.READ, path: 'master_data/peruntukan_fasa' });
          }
        );

        // Live Subwaran Listener
        const subwaranCol = collection(db, 'subwaran');
        unsubscribeSubwaran = onSnapshot(
          subwaranCol,
          (snapshot) => {
            if (!snapshot.empty || hasSubwaranFirestoreData) {
              hasSubwaranFirestoreData = true;
              const loaded: SubwaranRecord[] = [];
              snapshot.forEach((docSnap) => {
                const data = docSnap.data() as SubwaranRecord;
                loaded.push({
                  ...data,
                  id: docSnap.id,
                  tahun: getSubwaranYear(data),
                });
              });
              setSubwaranList(loaded);
            }
          },
          (error) => {
            handleFirestoreError(error, { operation: OperationType.LIST, path: 'subwaran' });
          }
        );
      } catch (err) {
        console.warn('Firebase setup notice:', err);
        setFirebaseStatus('offline');
      }
    };

    setupPublicFirebaseSync();

    return () => {
      unsubscribePrograms();
      unsubscribePegawai();
      unsubscribeMaster();
      unsubscribePeruntukan();
      unsubscribeSubwaran();
    };
  }, []);

  // 2. Firebase Authentication Session Restore Listener
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setCurrentUser(null);
        try {
          sessionStorage.removeItem(STORAGE_SESSION);
        } catch {}
        setAuthReady(true);
        return;
      }

      // Restore profile from admins collection using UID or Login ID derived from auth email
      try {
        let resolvedId = authEmailToId(fbUser.email);
        try {
          const authUserSnap = await getDoc(doc(db, 'auth_users', fbUser.uid));
          if (authUserSnap.exists() && authUserSnap.data()?.adminId) {
            resolvedId = String(authUserSnap.data().adminId).trim().toUpperCase();
          }
        } catch {}

        if (resolvedId) {
          const adminSnap = await getDoc(doc(db, 'admins', resolvedId));
          if (adminSnap.exists()) {
            const profile = adminSnap.data() as AdminUser;
            if (profile.isActive === false) {
              await signOut(auth);
              setCurrentUser(null);
              setAuthReady(true);
              return;
            }
            setCurrentUser(profile);
          } else if (resolvedId === 'AMAN') {
            const amanDefault: AdminUser = {
              id: 'AMAN',
              authUid: fbUser.uid,
              firebaseAuthSynced: true,
              name: 'Super Admin AMAN',
              role: 'SUPER_ADMIN',
              levelId: 'SUPER_ADMIN',
              isActive: true,
              createdAt: '2026-01-01',
            };
            setCurrentUser(amanDefault);
          }
        }
      } catch (err) {
        console.warn('Auth profile restore warning:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubAuth();
  }, []);

  // 3. Role-Scoped Admins Listener (NEVER attached for Pelawat / unauthenticated visitors)
  useEffect(() => {
    if (!firebaseUser || !currentUser) return;

    const userIsSuper =
      currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN';
    const hasMonitoringPerm =
      userIsSuper ||
      Boolean(
        currentUser.pageAccess?.['ADMIN MONITORING DASHBOARD'] ||
          currentUser.allowedPages?.includes('ADMIN MONITORING DASHBOARD')
      );

    // Super Admin or Monitoring users need the user directory; regular staff only listen to their own doc (1 read!)
    if (userIsSuper || hasMonitoringPerm) {
      const adminsCol = collection(db, 'admins');
      const unsub = onSnapshot(
        adminsCol,
        (snapshot) => {
          if (!snapshot.empty) {
            const loaded: AdminUser[] = [];
            snapshot.forEach((docSnap) => {
              loaded.push(docSnap.data() as AdminUser);
            });
            if (!loaded.some((u) => u.id.toUpperCase() === 'AMAN')) {
              loaded.unshift({ ...INITIAL_ADMIN_USERS[0] });
            }
            setAdminUsers(loaded);
          }
        },
        (error) => {
          handleFirestoreError(error, { operation: OperationType.LIST, path: 'admins' });
        }
      );
      return () => unsub();
    } else {
      const selfRef = doc(db, 'admins', currentUser.id);
      const unsub = onSnapshot(
        selfRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const selfProfile = docSnap.data() as AdminUser;
            if (selfProfile.isActive === false) {
              signOut(auth).catch(() => {});
              return;
            }
            setCurrentUser((prev) =>
              prev && JSON.stringify(prev) === JSON.stringify(selfProfile) ? prev : selfProfile
            );
            setAdminUsers((prev) =>
              prev.length === 1 && JSON.stringify(prev[0]) === JSON.stringify(selfProfile)
                ? prev
                : [selfProfile]
            );
          }
        },
        () => {}
      );
      return () => unsub();
    }
  }, [firebaseUser?.uid, currentUser?.id, currentUser?.role, currentUser?.levelId]);

  // 3b. Authenticated Firestore Listeners for Jabatan Allocations, Pullbacks & Pusat-Jabatan Messages
  useEffect(() => {
    if (!firebaseUser || !currentUser) return;

    const unsubAllocs = onSnapshot(
      collection(db, 'jabatan_allocations'),
      (snapshot) => {
        const loaded: JabatanAllocationRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as JabatanAllocationRecord & { serverCreatedAt?: { toMillis?: () => number } };
          const serverMs = data.serverCreatedAt && typeof data.serverCreatedAt.toMillis === 'function' ? data.serverCreatedAt.toMillis() : undefined;
          loaded.push({ ...data, id: docSnap.id, createdAtMs: data.createdAtMs ?? serverMs });
        });
        setJabatanAllocations(loaded);
      },
      (err) => {
        handleFirestoreError(err, { operation: OperationType.LIST, path: 'jabatan_allocations' });
      }
    );

    const unsubPulls = onSnapshot(
      collection(db, 'jabatan_pullbacks'),
      (snapshot) => {
        const loaded: JabatanPullbackRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as JabatanPullbackRecord;
          loaded.push({ ...data, id: docSnap.id });
        });
        setJabatanPullbacks(loaded);
      },
      (err) => {
        handleFirestoreError(err, { operation: OperationType.LIST, path: 'jabatan_pullbacks' });
      }
    );

    const canAccessMessages =
      currentUser.role === 'SUPER_ADMIN' ||
      currentUser.levelId === 'SUPER_ADMIN' ||
      currentUser.levelId === 'KETUA_PUSAT' ||
      currentUser.levelId === 'KETUA_JABATAN';

    let unsubMsgs = () => {};
    if (canAccessMessages) {
      unsubMsgs = onSnapshot(
        collection(db, 'pusat_jabatan_messages'),
        (snapshot) => {
          const loaded: PusatJabatanMessage[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as PusatJabatanMessage & { serverCreatedAt?: { toMillis?: () => number } };
            const serverMs = data.serverCreatedAt && typeof data.serverCreatedAt.toMillis === 'function' ? data.serverCreatedAt.toMillis() : undefined;
            loaded.push({ ...data, id: docSnap.id, createdAtMs: data.createdAtMs ?? serverMs });
          });
          loaded.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
          setPusatJabatanMessages(loaded);
        },
        (err) => {
          handleFirestoreError(err, { operation: OperationType.LIST, path: 'pusat_jabatan_messages' });
        }
      );
    } else {
      setPusatJabatanMessages([]);
    }

    return () => {
      unsubAllocs();
      unsubPulls();
      unsubMsgs();
    };
  }, [firebaseUser?.uid, currentUser?.id, currentUser?.role, currentUser?.levelId]);

  // Manual Fetch Function for Monitoring Dashboard (used when real-time listeners are disabled to save quota)
  const refreshMonitoringLogs = async () => {
    if (!firebaseUser || !currentUser) return;
    const limitNum = monitoringSettingsRef.current.logReadLimit || 200;
    setIsRefreshingMonitoring(true);
    try {
      const logsQuery = query(
        collection(db, 'user_activity_logs'),
        orderBy('timestamp', 'desc'),
        limit(limitNum)
      );
      const logsSnap = await getDocs(logsQuery);
      const loadedLogs: UserActivityLog[] = [];
      logsSnap.forEach((docSnap) => {
        loadedLogs.push(docSnap.data() as UserActivityLog);
      });
      setActivityLogs(loadedLogs);

      if (monitoringSettingsRef.current.enableSecurityAlerts) {
        const alertsQuery = query(
          collection(db, 'security_alerts'),
          orderBy('timestamp', 'desc'),
          limit(200)
        );
        const alertsSnap = await getDocs(alertsQuery);
        const loadedAlerts: SecurityAlert[] = [];
        alertsSnap.forEach((docSnap) => {
          loadedAlerts.push(docSnap.data() as SecurityAlert);
        });
        setSecurityAlerts(loadedAlerts);
      }
    } catch (err) {
      handleFirestoreError(err, { operation: OperationType.LIST, path: 'user_activity_logs' });
    } finally {
      setIsRefreshingMonitoring(false);
    }
  };

  // 4. Scoped & Cost-Controlled Activity Log + Alert Listeners
  // ONLY runs while an authorized user is viewing the Admin Monitoring Dashboard AND masterEnabled is true!
  useEffect(() => {
    if (!firebaseUser || !currentUser) return;
    if (activeTab !== 'monitoring') return;
    if (!monitoringSettings.masterEnabled) return;

    const userIsSuper =
      currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN';
    const hasMonitoringPerm =
      userIsSuper ||
      Boolean(
        currentUser.pageAccess?.['ADMIN MONITORING DASHBOARD'] ||
          currentUser.allowedPages?.includes('ADMIN MONITORING DASHBOARD')
      );
    if (!hasMonitoringPerm) return;

    const limitNum = monitoringSettings.logReadLimit || 200;

    if (!monitoringSettings.realtimeListenersEnabled) {
      refreshMonitoringLogs();
      return;
    }

    const logsQuery = query(
      collection(db, 'user_activity_logs'),
      orderBy('timestamp', 'desc'),
      limit(limitNum)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snapshot) => {
        const loaded: UserActivityLog[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push(docSnap.data() as UserActivityLog);
        });
        setActivityLogs(loaded);
      },
      () => {}
    );

    let unsubAlerts = () => {};
    if (monitoringSettings.enableSecurityAlerts) {
      const alertsQuery = query(
        collection(db, 'security_alerts'),
        orderBy('timestamp', 'desc'),
        limit(200)
      );
      unsubAlerts = onSnapshot(
        alertsQuery,
        (snapshot) => {
          const loaded: SecurityAlert[] = [];
          snapshot.forEach((docSnap) => {
            loaded.push(docSnap.data() as SecurityAlert);
          });
          setSecurityAlerts(loaded);
        },
        () => {}
      );
    }

    return () => {
      unsubLogs();
      unsubAlerts();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    firebaseUser?.uid,
    currentUser?.id,
    currentUser?.role,
    currentUser?.levelId,
    activeTab,
    monitoringSettings.masterEnabled,
    monitoringSettings.realtimeListenersEnabled,
    monitoringSettings.logReadLimit,
    monitoringSettings.enableSecurityAlerts,
  ]);

  // Helper to persist master data updates to Firestore
  const syncMasterDataToFirestore = async (updates: Partial<{
    klusterList: string[];
    klusterMap: Record<string, string[]>;
    pusatList: string[];
    jabatanMap: Record<string, string[]>;
    sumberKewanganList: string[];
    statusProgramList: string[];
    jenisProgramList: string[];
    jawatanList: string[];
    budgetRates: BudgetRatesConfig;
    monitoringSettings: MonitoringSettings;
  }>) => {
    try {
      const docRef = doc(db, 'master_data', 'settings');
      await setDoc(docRef, updates, { merge: true });
    } catch (err) {
      handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'master_data/settings' });
    }
  };

  // Super Admin Cost-Control Settings Updater
  const updateMonitoringSettings = (
    updates: Partial<MonitoringSettings>
  ): { success: boolean; message?: string } => {
    if (!currentUser || (currentUser.role !== 'SUPER_ADMIN' && currentUser.levelId !== 'SUPER_ADMIN')) {
      return { success: false, message: 'Hanya Super Admin dibenarkan mengubah tetapan pemantauan.' };
    }
    const { malaysia_datetime_display } = getMalaysiaTimestampParts();
    const next: MonitoringSettings = {
      ...monitoringSettingsRef.current,
      ...updates,
      updatedAt: malaysia_datetime_display,
      updatedBy: `${currentUser.name} (${currentUser.id})`,
    };
    setMonitoringSettings(next);
    monitoringSettingsRef.current = next;
    syncMasterDataToFirestore({ monitoringSettings: next });
    return { success: true };
  };

  // Helper: Core Automatic Activity Logger (Asia/Kuala_Lumpur) + Cost-Control Gating + Security Alert Evaluator
  const logActivity = (params: {
    action_type: ActivityActionType | string;
    module_name: string;
    activity_description: string;
    record_id?: string;
    status?: ActivityLogStatus;
    duration_seconds?: number;
    userOverride?: {
      user_id?: string;
      user_name?: string;
      user_email?: string;
      user_role?: string;
    };
  }) => {
    const cfg = monitoringSettingsRef.current;
    if (!cfg.masterEnabled) return;

    const act = String(params.action_type || '').toUpperCase();
    const isAuthAct = [
      'LOGIN',
      'FAILED_LOGIN',
      'LOGOUT',
      'SESSION_TIMEOUT',
      'PASSWORD_CHANGE',
      'PASSWORD_RESET',
      'UNAUTHORIZED_ACCESS',
    ].includes(act);
    const isNavAct = ['NAVIGATE', 'PAGE_DURATION', 'VIEW'].includes(act);
    const isCrudAct = ['CREATE', 'UPDATE', 'DELETE', 'ADMIN_ACTION'].includes(act);
    const isFileAct = ['EXPORT', 'DOWNLOAD', 'PREVIEW', 'UPLOAD', 'REPLACE', 'PRINT', 'REPORT'].includes(act);
    const isSearchAct = act === 'SEARCH';

    if (isAuthAct && !cfg.trackAuthEvents) return;
    if (isNavAct && !cfg.trackNavigation) return;
    if (isCrudAct && !cfg.trackDataCrud) return;
    if (isFileAct && !cfg.trackFileExports) return;
    if (isSearchAct && !cfg.trackSearchEvents) return;

    // Under Option A hardened rules, only signed-in Firebase Auth users write activity logs to Firestore
    const activeFbUser = auth.currentUser;
    const targetUserId = (params.userOverride?.user_id || currentUser?.id || 'PELAWAT').toUpperCase();
    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser?.name && p.nama?.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (targetUserId && p.id?.trim().toUpperCase() === targetUserId)
    );
    const resolvedName =
      params.userOverride?.user_name || currentUser?.name || matchedPeg?.nama || 'PELAWAT (VIEWER)';
    const resolvedEmail =
      params.userOverride?.user_email ||
      matchedPeg?.emel ||
      (currentUser ? `${currentUser.id.toLowerCase()}@iab.moe.edu.my` : '-');
    const resolvedRole =
      params.userOverride?.user_role ||
      (currentUser
        ? getAdminLevelLabel(currentUser.levelId, currentUser.role)
        : 'Pelawat (Viewer)');

    const { timestamp, malaysia_date, malaysia_datetime_display } = getMalaysiaTimestampParts();
    const logId = generateLogId();

    const entry: UserActivityLog = sanitizeData({
      log_id: logId,
      user_id: targetUserId,
      user_name: resolvedName,
      user_email: resolvedEmail,
      user_role: resolvedRole,
      action_type: params.action_type,
      module_name: params.module_name,
      activity_description: params.activity_description,
      record_id: params.record_id || '-',
      ip_address: ipAddressRef.current,
      device_info: getDeviceInfo(),
      session_id: sessionId,
      timestamp,
      malaysia_date,
      malaysia_datetime_display,
      ...(params.duration_seconds !== undefined ? { duration_seconds: params.duration_seconds } : {}),
      status: params.status || 'SUCCESS',
    });

    const prevLogs = activityLogsRef.current;
    const nextLogs = [entry, ...prevLogs].slice(0, 2000);
    activityLogsRef.current = nextLogs;
    setActivityLogs(nextLogs);

    if (activeFbUser) {
      setDoc(doc(db, 'user_activity_logs', logId), entry).catch(() => {});

      if (cfg.enableSecurityAlerts) {
        const generatedAlert = evaluateSecurityAlertRules(entry, prevLogs, securityAlertsRef.current);
        if (generatedAlert) {
          const cleanAlert = sanitizeData(generatedAlert);
          const nextAlerts = [cleanAlert, ...securityAlertsRef.current].slice(0, 500);
          securityAlertsRef.current = nextAlerts;
          setSecurityAlerts(nextAlerts);
          setDoc(doc(db, 'security_alerts', cleanAlert.alert_id), cleanAlert).catch(() => {});
        }
      }
    }
  };

  const updateAlertStatus = (
    alertId: string,
    newStatus: AlertStatus
  ): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk terlebih dahulu.' };
    }
    const { malaysia_datetime_display } = getMalaysiaTimestampParts();
    const reviewer = `${currentUser.name} (${currentUser.id})`;
    let updatedAlert: SecurityAlert | null = null;
    setSecurityAlerts((prev) =>
      prev.map((a) => {
        if (a.alert_id === alertId) {
          updatedAlert = {
            ...a,
            status: newStatus,
            reviewed_by: reviewer,
            reviewed_at: malaysia_datetime_display,
          };
          return updatedAlert;
        }
        return a;
      })
    );
    if (updatedAlert) {
      setDoc(doc(db, 'security_alerts', alertId), sanitizeData(updatedAlert), { merge: true }).catch(
        () => {}
      );
      logActivity({
        action_type: 'ADMIN_ACTION',
        module_name: 'Admin Monitoring Dashboard',
        activity_description: `Updated security alert status to "${newStatus}"`,
        record_id: alertId,
        status: 'SUCCESS',
      });
    }
    return { success: true };
  };

  // Wrapper for setActiveTab that logs navigation & page duration automatically
  const setActiveTab: ProgramContextType['setActiveTab'] = (nextTab) => {
    const resolvedTab = !currentUser && nextTab === 'dashboard' ? 'admin' : nextTab;
    const prevTab = pageVisitRef.current.tab;
    const nowMs = Date.now();
    const elapsedSec = Math.max(0, Math.round((nowMs - pageVisitRef.current.enteredAtMs) / 1000));

    if (currentUser && prevTab && prevTab !== resolvedTab && elapsedSec >= 2) {
      logActivity({
        action_type: 'PAGE_DURATION',
        module_name: resolveModuleLabel(prevTab),
        activity_description: `Time spent on ${resolveModuleLabel(prevTab)}: ${elapsedSec}s`,
        record_id: prevTab,
        duration_seconds: elapsedSec,
        status: 'SUCCESS',
      });
    }

    pageVisitRef.current = { tab: resolvedTab, enteredAtMs: nowMs };
    setActiveTabState(resolvedTab);

    if (currentUser && prevTab !== resolvedTab) {
      const targetIsSuperOnly = resolvedTab === 'admin';
      const targetUserIsSuper =
        currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN';
      if (targetIsSuperOnly && !targetUserIsSuper) {
        logActivity({
          action_type: 'UNAUTHORIZED_ACCESS',
          module_name: resolveModuleLabel(resolvedTab),
          activity_description: `Attempted unauthorized navigation to restricted module "${resolveModuleLabel(resolvedTab)}"`,
          record_id: resolvedTab,
          status: 'BLOCKED',
        });
      } else {
        logActivity({
          action_type: 'NAVIGATE',
          module_name: resolveModuleLabel(resolvedTab),
          activity_description: `Accessed ${resolveModuleLabel(resolvedTab)}`,
          record_id: resolvedTab,
          status: 'SUCCESS',
        });
      }
    }
  };

  // Automatic inactivity session timeout (30 minutes while logged in)
  useEffect(() => {
    const activeUserId = currentUser?.id;
    if (!activeUserId) return;
    let timeoutHandle: ReturnType<typeof setTimeout>;
    const TIMEOUT_MS = 30 * 60 * 1000;

    const resetInactivityTimer = () => {
      clearTimeout(timeoutHandle);
      timeoutHandle = setTimeout(() => {
        logActivity({
          action_type: 'SESSION_TIMEOUT',
          module_name: 'Authentication',
          activity_description: `Session timed out automatically after 30 minutes of inactivity`,
          status: 'SUCCESS',
        });
        signOut(auth).catch(() => {});
        setCurrentUser(null);
        sessionStorage.removeItem(STORAGE_SESSION);
        setActiveTabState('admin');
      }, TIMEOUT_MS);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetInactivityTimer, { passive: true }));
    resetInactivityTimer();

    return () => {
      clearTimeout(timeoutHandle);
      events.forEach((ev) => window.removeEventListener(ev, resetInactivityTimer));
    };
  }, [currentUser?.id]);

  // Helper to sync trusted RBAC record into auth_users/{uid} (for Firestore security rules)
  const syncAuthUserRuleDoc = async (uid: string, user: AdminUser) => {
    const resolvedLevelId: AdminLevelId =
      user.id.toUpperCase() === 'AMAN'
        ? 'SUPER_ADMIN'
        : user.levelId || (user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'URUS_SETIA');
    const resolvedRole: AdminRole =
      resolvedLevelId === 'SUPER_ADMIN' || user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
    await setDoc(
      doc(db, 'auth_users', uid),
      sanitizeData({
        uid,
        adminId: user.id.toUpperCase(),
        role: resolvedRole,
        levelId: resolvedLevelId,
        isActive: user.isActive !== false,
        pageAccess: user.pageAccess || {},
        jabatanAccess: user.jabatanAccess || {},
        allowedPages: user.allowedPages || [],
        allowedJabatans: user.allowedJabatans || [],
        updatedAt: new Date().toISOString(),
      })
    );
  };

  // Auth functions (Firebase Auth with Login ID -> internal email mapping)
  const login = async (id: string, pass: string): Promise<{ success: boolean; message?: string }> => {
    const cleanId = id.trim().toUpperCase();
    const cleanPass = pass.trim();
    const authEmail = idToAuthEmail(cleanId);
    const fbPass = toFirebaseAuthPassword(cleanPass);

    let fbUid = '';
    try {
      const cred = await signInWithEmailAndPassword(auth, authEmail, fbPass);
      fbUid = cred.user.uid;
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        return {
          success: false,
          message:
            'Kaedah log masuk Email/Password belum diaktifkan dalam Firebase Console. Sila aktifkan di Authentication → Sign-in method.',
        };
      }

      // First-time automatic bootstrap for default Super Admin AMAN
      if (
        cleanId === 'AMAN' &&
        cleanPass === 'AMAN' &&
        (code === 'auth/user-not-found' || code === 'auth/invalid-credential')
      ) {
        try {
          const bootCred = await createUserWithEmailAndPassword(auth, authEmail, fbPass);
          fbUid = bootCred.user.uid;
        } catch (bootErr: any) {
          if (bootErr?.code === 'auth/operation-not-allowed') {
            return {
              success: false,
              message:
                'Kaedah log masuk Email/Password belum diaktifkan dalam Firebase Console. Sila aktifkan di Authentication → Sign-in method.',
            };
          }
          return {
            success: false,
            message: 'ID Pengguna atau Kata Laluan tidak sah. Sila cuba lagi.',
          };
        }
      } else {
        return {
          success: false,
          message:
            code === 'auth/too-many-requests'
              ? 'Terlalu banyak percubaan gagal. Sila tunggu sebentar dan cuba lagi.'
              : 'ID Pengguna atau Kata Laluan tidak sah. Sila pastikan akaun telah disegerakkan ke Firebase Auth oleh Super Admin.',
        };
      }
    }

    // Now authenticated with Firebase Auth — fetch profile from admins/{cleanId}
    let profile: AdminUser | null = null;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', cleanId));
      if (adminSnap.exists()) {
        profile = adminSnap.data() as AdminUser;
      }
    } catch (err) {
      console.warn('Error loading admin profile:', err);
    }

    if (!profile && cleanId === 'AMAN') {
      profile = {
        id: 'AMAN',
        name: 'Super Admin AMAN',
        role: 'SUPER_ADMIN',
        levelId: 'SUPER_ADMIN',
        isActive: true,
        authUid: fbUid,
        firebaseAuthSynced: true,
        createdAt: '2026-01-01',
      };
      await setDoc(doc(db, 'admins', 'AMAN'), sanitizeData(profile), { merge: true }).catch(() => {});
    }

    if (!profile) {
      await signOut(auth).catch(() => {});
      return {
        success: false,
        message: `Profil pentadbir untuk ID "${cleanId}" tidak ditemui dalam pangkalan data.`,
      };
    }

    if (profile.isActive === false) {
      await signOut(auth).catch(() => {});
      return {
        success: false,
        message: 'Akaun ini telah dinyahaktifkan oleh Super Admin. Sila hubungi pentadbir.',
      };
    }

    const nextSession = generateSessionId();
    setSessionId(nextSession);
    const { timestamp } = getMalaysiaTimestampParts();
    const updatedUser: AdminUser = {
      ...profile,
      password: cleanPass,
      authUid: fbUid,
      firebaseAuthSynced: true,
      lastLoginAt: timestamp,
    };

    setCurrentUser(updatedUser);
    setAdminUsers((prev) => {
      const exists = prev.some((u) => u.id.toUpperCase() === updatedUser.id.toUpperCase());
      return exists
        ? prev.map((u) => (u.id.toUpperCase() === updatedUser.id.toUpperCase() ? updatedUser : u))
        : [...prev, updatedUser];
    });

    // Ensure auth_users/{uid} & admins/{id} metadata are synced
    if (cleanId === 'AMAN' || updatedUser.role === 'SUPER_ADMIN' || updatedUser.levelId === 'SUPER_ADMIN') {
      await syncAuthUserRuleDoc(fbUid, updatedUser).catch(() => {});
    }
    setDoc(
      doc(db, 'admins', updatedUser.id),
      { authUid: fbUid, firebaseAuthSynced: true, lastLoginAt: timestamp, password: cleanPass },
      { merge: true }
    ).catch(() => {});

    pageVisitRef.current = { tab: 'selamatDatang', enteredAtMs: Date.now() };
    setActiveTabState('selamatDatang');

    logActivity({
      action_type: 'LOGIN',
      module_name: 'Authentication',
      activity_description: `User "${updatedUser.name}" (${updatedUser.id}) logged in via Firebase Auth`,
      record_id: updatedUser.id,
      status: 'SUCCESS',
      userOverride: {
        user_id: updatedUser.id,
        user_name: updatedUser.name,
        user_role: getAdminLevelLabel(updatedUser.levelId, updatedUser.role),
      },
    });

    return { success: true };
  };

  const logout = async () => {
    if (currentUser) {
      logActivity({
        action_type: 'LOGOUT',
        module_name: 'Authentication',
        activity_description: `User "${currentUser.name}" (${currentUser.id}) logged out`,
        record_id: currentUser.id,
        status: 'SUCCESS',
      });
    }
    await signOut(auth).catch(() => {});
    setCurrentUser(null);
    sessionStorage.removeItem(STORAGE_SESSION);
    setSessionId(generateSessionId());
    pageVisitRef.current = { tab: 'admin', enteredAtMs: Date.now() };
    setActiveTabState('admin');
  };

  // Permission & Level Helpers
  const isSuperAdmin = useMemo(
    () => Boolean(currentUser && (currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN')),
    [currentUser]
  );

  const getPageAccessMode = (pageKey: string): 'none' | AccessMode => {
    const key = pageKey.trim().toUpperCase();
    // Default view-only unless logged in (Dashboard Program hidden from visitors)
    if (!currentUser) {
      if (key === 'PENGIRAAN BAJET') {
        return 'view';
      }
      return 'none';
    }

    if (currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN') {
      return 'edit';
    }

    // STRICT: Portal Pengurusan Pentadbir (Admin) hanya dibenarkan untuk Super Admin sahaja
    if (key === 'ADMIN') {
      return 'none';
    }

    if (key === 'SELAMAT DATANG') {
      return 'view';
    }

    // Strict RBAC governed by Page Admin Section 8 (8. KEBENARAN VIEW/PAPAR PAGE)
    if (currentUser.pageAccess) {
      if (Object.prototype.hasOwnProperty.call(currentUser.pageAccess, key)) {
        return currentUser.pageAccess[key] === 'edit' ? 'edit' : 'view';
      }
      const matchedEntry = Object.entries(currentUser.pageAccess).find(
        ([k]) => k.trim().toUpperCase() === key
      );
      if (matchedEntry) {
        return matchedEntry[1] === 'edit' ? 'edit' : 'view';
      }
    }

    // Legacy allowedPages array fallback -> view only by default
    if (
      currentUser.allowedPages &&
      currentUser.allowedPages.some((pg) => pg.trim().toUpperCase() === key)
    ) {
      return 'view';
    }

    // Always allow viewing Pengiraan Bajet
    if (key === 'PENGIRAAN BAJET') {
      return 'view';
    }

    return 'none';
  };

  const getJabatanAccessMode = (jabatanName?: string): 'none' | AccessMode => {
    if (!currentUser) return 'none';
    if (currentUser.role === 'SUPER_ADMIN' || currentUser.levelId === 'SUPER_ADMIN') {
      return 'edit';
    }

    const jab = (jabatanName || '').trim();
    if (currentUser.jabatanAccess && Object.keys(currentUser.jabatanAccess).length > 0) {
      if (jab && currentUser.jabatanAccess[jab]) {
        return currentUser.jabatanAccess[jab] === 'edit' ? 'edit' : 'view';
      }
      if (currentUser.jabatanAccess['SEMUA JABATAN']) {
        return currentUser.jabatanAccess['SEMUA JABATAN'] === 'edit' ? 'edit' : 'view';
      }
      return 'none';
    }

    // Legacy fallback -> view only by default
    const legacy = currentUser.allowedJabatans || (currentUser.jabatan ? [currentUser.jabatan] : []);
    if (legacy.includes('SEMUA JABATAN') || (jab && legacy.includes(jab))) {
      return 'view';
    }
    return 'none';
  };

  const canEditPage = (pageKey: string): boolean => {
    return getPageAccessMode(pageKey) === 'edit';
  };

  const canEditJabatan = (jabatanName?: string): boolean => {
    if (!currentUser) return false;
    if (isSuperAdmin) return true;
    return getJabatanAccessMode(jabatanName) === 'edit';
  };

  const getEditableJabatans = useCallback((): string[] => {
    const allJabs = Array.from(new Set(Object.values(jabatanMap).flat())).filter(
      (j) => j && j !== 'SEMUA JABATAN'
    );
    if (!currentUser) return [];
    if (isSuperAdmin) return allJabs;
    if (currentUser.jabatanAccess) {
      if (currentUser.jabatanAccess['SEMUA JABATAN'] === 'edit') return allJabs;
      return Object.entries(currentUser.jabatanAccess)
        .filter(([, mode]) => mode === 'edit')
        .map(([j]) => j);
    }
    return [];
  }, [jabatanMap, currentUser, isSuperAdmin]);

  const getAuthorizedJabatanList = useCallback((): string[] => {
    const allJabs = Array.from(new Set(Object.values(jabatanMap).flat())).filter(
      (j) => j && j !== 'SEMUA JABATAN'
    );
    if (!currentUser) return [];
    if (isSuperAdmin) return allJabs;

    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser.name && p.nama.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && p.id.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );

    const set = new Set<string>();
    if (currentUser.jabatanAccess) {
      Object.keys(currentUser.jabatanAccess).forEach((j) => {
        if (j === 'SEMUA JABATAN') allJabs.forEach((aj) => set.add(aj));
        else if (j && j !== 'TIDAK BERKENAAN') set.add(j);
      });
    }
    if (set.size === 0 && currentUser.allowedJabatans) {
      currentUser.allowedJabatans.forEach((j) => {
        if (j === 'SEMUA JABATAN') allJabs.forEach((aj) => set.add(aj));
        else if (j && j !== 'TIDAK BERKENAAN') set.add(j);
      });
    }
    if (set.size === 0 && currentUser.jabatan && currentUser.jabatan !== 'TIDAK BERKENAAN') {
      currentUser.jabatan.split(',').map((s) => s.trim()).forEach((j) => {
        if (j === 'SEMUA JABATAN') allJabs.forEach((aj) => set.add(aj));
        else if (j && j !== 'TIDAK BERKENAAN') set.add(j);
      });
    }
    if (set.size === 0 && matchedPeg?.jabatan && matchedPeg.jabatan !== 'TIDAK BERKENAAN') {
      set.add(matchedPeg.jabatan);
    }
    return Array.from(set);
  }, [jabatanMap, currentUser, isSuperAdmin, pegawaiList]);

  const getAuthorizedPusatList = useCallback((): string[] => {
    if (!currentUser) return [];
    if (isSuperAdmin) return pusatList;

    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser.name && p.nama.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && p.id.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );

    const set = new Set<string>();
    if (currentUser.pusat && currentUser.pusat !== 'TIDAK BERKENAAN') {
      set.add(currentUser.pusat);
    }
    if (matchedPeg?.pusat && matchedPeg.pusat !== 'TIDAK BERKENAAN') {
      set.add(matchedPeg.pusat);
    }
    const authJabs = getAuthorizedJabatanList();
    pusatList.forEach((pus) => {
      const jabs = jabatanMap[pus] || [];
      if (authJabs.some((aj) => jabs.includes(aj))) {
        set.add(pus);
      }
    });
    return Array.from(set);
  }, [currentUser, isSuperAdmin, pusatList, pegawaiList, getAuthorizedJabatanList, jabatanMap]);

  const filterScope = useMemo<FilterScope>(() => {
    const emptyScope: FilterScope = {
      levelId: currentUser?.levelId,
      isPusatRestricted: false,
      isJabatanRestricted: false,
      allowedPusats: [],
      allowedJabatans: [],
      lockedPusat: null,
      lockedJabatan: null,
    };
    if (!currentUser) return emptyScope;
    if (
      isSuperAdmin ||
      currentUser.levelId === 'PENGARAH' ||
      currentUser.levelId === 'TPP_TPL'
    ) {
      return emptyScope;
    }

    const isInvalidPusat = (p?: string) => {
      const u = (p || '').trim().toUpperCase();
      return !u || u === '-' || u === 'TIDAK BERKENAAN' || u === 'SEMUA PUSAT';
    };
    const isInvalidJabatan = (j?: string) => {
      const u = (j || '').trim().toUpperCase();
      return (
        !u ||
        u === '-' ||
        u === 'TIDAK BERKENAAN' ||
        u === 'SEMUA JABATAN' ||
        u === 'SEMUA JABATAN DI IAB' ||
        u.includes('SEMUA JABATAN')
      );
    };

    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser.name && p.nama?.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && p.id?.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );

    if (currentUser.levelId === 'KETUA_PUSAT') {
      const pusatSet = new Set<string>();
      if (!isInvalidPusat(currentUser.pusat)) pusatSet.add(currentUser.pusat!.trim());
      if (!isInvalidPusat(matchedPeg?.pusat)) pusatSet.add(matchedPeg!.pusat!.trim());
      if (pusatSet.size === 0) {
        const userJab =
          (!isInvalidJabatan(matchedPeg?.jabatan) && matchedPeg?.jabatan) ||
          (!isInvalidJabatan(currentUser.jabatan) && currentUser.jabatan) ||
          '';
        if (userJab) {
          for (const [pus, jabs] of Object.entries(jabatanMap)) {
            if ((jabs || []).some((j) => j.trim().toUpperCase() === userJab.trim().toUpperCase())) {
              pusatSet.add(pus);
            }
          }
        }
      }
      if (pusatSet.size === 0) {
        getAuthorizedPusatList()
          .filter((p) => !isInvalidPusat(p))
          .forEach((p) => pusatSet.add(p));
      }

      const allowedPusats = Array.from(pusatSet);
      const allowedPusatsUpper = new Set(allowedPusats.map((p) => p.trim().toUpperCase()));

      const jabSet = new Set<string>();
      allowedPusats.forEach((pus) => {
        (jabatanMap[pus] || []).forEach((j) => {
          if (!isInvalidJabatan(j)) jabSet.add(j);
        });
      });
      programs.forEach((p) => {
        if (p.pusat && allowedPusatsUpper.has(p.pusat.trim().toUpperCase()) && !isInvalidJabatan(p.jabatan)) {
          jabSet.add(p.jabatan);
        }
      });
      pegawaiList.forEach((pg) => {
        if (pg.pusat && allowedPusatsUpper.has(pg.pusat.trim().toUpperCase()) && !isInvalidJabatan(pg.jabatan)) {
          jabSet.add(pg.jabatan!);
        }
      });
      if (jabSet.size === 0) {
        getAuthorizedJabatanList()
          .filter((j) => !isInvalidJabatan(j))
          .forEach((j) => jabSet.add(j));
      }

      const allowedJabatans = Array.from(jabSet);
      return {
        levelId: currentUser.levelId,
        isPusatRestricted: allowedPusats.length > 0,
        isJabatanRestricted: allowedJabatans.length > 0,
        allowedPusats,
        allowedJabatans,
        lockedPusat: allowedPusats.length === 1 ? allowedPusats[0] : null,
        lockedJabatan: null,
      };
    }

    if (
      currentUser.levelId === 'KETUA_JABATAN' ||
      currentUser.levelId === 'P_PB' ||
      currentUser.levelId === 'URUS_SETIA'
    ) {
      const jabSet = new Set<string>();
      if (!isInvalidJabatan(matchedPeg?.jabatan)) {
        jabSet.add(matchedPeg!.jabatan!.trim());
      } else if (!isInvalidJabatan(currentUser.jabatan)) {
        currentUser.jabatan!
          .split(',')
          .map((s) => s.trim())
          .filter((j) => !isInvalidJabatan(j))
          .forEach((j) => jabSet.add(j));
      }
      if (jabSet.size === 0) {
        getAuthorizedJabatanList()
          .filter((j) => !isInvalidJabatan(j))
          .forEach((j) => jabSet.add(j));
      }

      const allowedJabatans = Array.from(jabSet);
      const allowedJabsUpper = new Set(allowedJabatans.map((j) => j.trim().toUpperCase()));

      const pusatSet = new Set<string>();
      Object.entries(jabatanMap).forEach(([pus, jabs]) => {
        if ((jabs || []).some((j) => allowedJabsUpper.has(j.trim().toUpperCase()))) {
          if (!isInvalidPusat(pus)) pusatSet.add(pus);
        }
      });
      if (pusatSet.size === 0 && !isInvalidPusat(matchedPeg?.pusat)) {
        pusatSet.add(matchedPeg!.pusat!.trim());
      }
      if (pusatSet.size === 0 && !isInvalidPusat(currentUser.pusat)) {
        pusatSet.add(currentUser.pusat!.trim());
      }

      const allowedPusats = Array.from(pusatSet);
      return {
        levelId: currentUser.levelId,
        isPusatRestricted: allowedPusats.length > 0,
        isJabatanRestricted: allowedJabatans.length > 0,
        allowedPusats,
        allowedJabatans,
        lockedPusat: allowedPusats.length === 1 ? allowedPusats[0] : null,
        lockedJabatan: allowedJabatans.length === 1 ? allowedJabatans[0] : null,
      };
    }

    return emptyScope;
  }, [currentUser, isSuperAdmin, pegawaiList, jabatanMap, programs, pusatList, getAuthorizedJabatanList, getAuthorizedPusatList]);

  const getKlusterForPusat = useCallback(
    (pusatName: string): string => {
      const cleanP = (pusatName || '').trim().toUpperCase();
      for (const [k, pusats] of Object.entries(klusterMap)) {
        if ((pusats || []).some((p) => p.trim().toUpperCase() === cleanP)) {
          return k;
        }
      }
      return '';
    },
    [klusterMap]
  );

  // Auto-filter Kluster & Pusat for the 4 financial pages:
  // Super Admin & Pengarah default to 'SEMUA' / 'SEMUA'; other authorized users auto-filter by their Pusat.
  const isFinanceOrgAutoFiltered = Boolean(
    currentUser && !isSuperAdmin && currentUser.levelId !== 'PENGARAH'
  );
  const autoFinanceFilterAppliedRef = useRef<string>('');

  useEffect(() => {
    if (!currentUser) {
      autoFinanceFilterAppliedRef.current = '';
      setFinanceKlusterFilterState('SEMUA');
      setFinancePusatFilterState('SEMUA');
      return;
    }

    if (isSuperAdmin || currentUser.levelId === 'PENGARAH') {
      const key = `${currentUser.id}::ALL`;
      if (autoFinanceFilterAppliedRef.current !== key) {
        autoFinanceFilterAppliedRef.current = key;
        setFinanceKlusterFilterState('SEMUA');
        setFinancePusatFilterState('SEMUA');
      }
      return;
    }

    const userPusat = resolveUserDefaultPusat(
      currentUser,
      pegawaiList,
      jabatanMap,
      getAuthorizedPusatList()
    );
    const key = `${currentUser.id}::${userPusat}`;
    if (autoFinanceFilterAppliedRef.current !== key) {
      autoFinanceFilterAppliedRef.current = key;
      if (userPusat) {
        setFinancePusatFilterState(userPusat);
        const mappedKluster = getKlusterForPusat(userPusat);
        setFinanceKlusterFilterState(mappedKluster || 'SEMUA');
      } else {
        setFinancePusatFilterState('SEMUA');
        setFinanceKlusterFilterState('SEMUA');
      }
    }
  }, [currentUser, isSuperAdmin, pegawaiList, jabatanMap, klusterMap, getAuthorizedPusatList, getKlusterForPusat]);

  const setFinanceKlusterFilter = useCallback(
    (nextKluster: string) => {
      if (isFinanceOrgAutoFiltered) return;
      const clean = nextKluster || 'SEMUA';
      setFinanceKlusterFilterState(clean);
      if (clean === 'SEMUA') {
        setFinancePusatFilterState('SEMUA');
      } else {
        const pusatsInKluster = klusterMap[clean] || [];
        setFinancePusatFilterState((prevPusat) => {
          if (
            prevPusat !== 'SEMUA' &&
            pusatsInKluster.some((p) => p.trim().toUpperCase() === prevPusat.trim().toUpperCase())
          ) {
            return prevPusat;
          }
          return 'SEMUA';
        });
      }
    },
    [klusterMap, isFinanceOrgAutoFiltered]
  );

  const setFinancePusatFilter = useCallback(
    (nextPusat: string) => {
      if (isFinanceOrgAutoFiltered) return;
      const clean = nextPusat || 'SEMUA';
      setFinancePusatFilterState(clean);
      if (clean !== 'SEMUA') {
        const mapped = getKlusterForPusat(clean);
        if (mapped) {
          setFinanceKlusterFilterState(mapped);
        }
      }
    },
    [getKlusterForPusat, isFinanceOrgAutoFiltered]
  );

  const resetFinanceOrgFilters = useCallback(() => {
    if (!currentUser || isSuperAdmin || currentUser.levelId === 'PENGARAH') {
      setFinanceKlusterFilterState('SEMUA');
      setFinancePusatFilterState('SEMUA');
      return;
    }
    const userPusat = resolveUserDefaultPusat(
      currentUser,
      pegawaiList,
      jabatanMap,
      getAuthorizedPusatList()
    );
    if (userPusat) {
      setFinancePusatFilterState(userPusat);
      setFinanceKlusterFilterState(getKlusterForPusat(userPusat) || 'SEMUA');
    } else {
      setFinanceKlusterFilterState('SEMUA');
      setFinancePusatFilterState('SEMUA');
    }
  }, [currentUser, isSuperAdmin, pegawaiList, jabatanMap, getAuthorizedPusatList, getKlusterForPusat]);

  const financeTargetPusats = useMemo(
    () => resolveTargetPusats(financeKlusterFilter, financePusatFilter, klusterMap, pusatList),
    [financeKlusterFilter, financePusatFilter, klusterMap, pusatList]
  );

  const getCreatableJabatans = useCallback((): string[] => {
    const allJabs = Array.from(new Set(Object.values(jabatanMap).flat())).filter(
      (j) => j && j !== 'SEMUA JABATAN'
    );
    if (!currentUser) return [];
    if (isSuperAdmin) return allJabs;
    if (!canEditPage('ADMIN') && !canEditPage('PERINCIAN PROGRAM')) return [];

    const explicitEditable = getEditableJabatans();
    if (filterScope.isJabatanRestricted && filterScope.allowedJabatans.length > 0) {
      const allowedUpper = new Set(filterScope.allowedJabatans.map((j) => j.trim().toUpperCase()));
      const intersected = explicitEditable.filter((j) => allowedUpper.has(j.trim().toUpperCase()));
      return intersected.length > 0 ? intersected : filterScope.allowedJabatans;
    }
    if (explicitEditable.length > 0) return explicitEditable;
    const authJabs = getAuthorizedJabatanList();
    return authJabs.length > 0 ? authJabs : allJabs;
  }, [jabatanMap, currentUser, isSuperAdmin, filterScope, getEditableJabatans, getAuthorizedJabatanList]);

  const canEditProgram = useCallback(
    (prog?: ProgramItem | null): boolean => {
      if (!currentUser || !prog) return false;
      if (isSuperAdmin) return true;

      // Only Super Admin can edit SELESAI programs
      const progStatus = (prog.statusProgram || '').trim().toUpperCase();
      if (progStatus === 'SELESAI') return false;

      // User must have Edit permission for ADMIN or PERINCIAN PROGRAM (governed by Section 8)
      if (!canEditPage('ADMIN') && !canEditPage('PERINCIAN PROGRAM')) {
        return false;
      }

      // Check whether user is explicitly assigned as Pengurus, Pengurus Bersama, or Urus Setia
      const userIdNorm = (currentUser.id || '').trim().toUpperCase();
      const userNameNorm = (currentUser.name || '').trim().toUpperCase();
      const userEmailNorm = (currentUser.emel || '').trim().toUpperCase();
      const matchedPeg = pegawaiList.find(
        (pg) =>
          (pg.nama && userNameNorm && pg.nama.trim().toUpperCase() === userNameNorm) ||
          (pg.id && userIdNorm && pg.id.trim().toUpperCase() === userIdNorm) ||
          (pg.emel && userEmailNorm && pg.emel.trim().toUpperCase() === userEmailNorm)
      );
      const pegIdNorm = (matchedPeg?.id || '').trim().toUpperCase();
      const pegNameNorm = (matchedPeg?.nama || '').trim().toUpperCase();

      const pId = (prog.pengurusId || '').trim().toUpperCase();
      const pName = (prog.pengurusNama || '').trim().toUpperCase();
      const pbId = (prog.pengurusBersamaId || '').trim().toUpperCase();
      const pbName = (prog.pengurusBersamaNama || '').trim().toUpperCase();
      const usId = (prog.urusSetiaId || '').trim().toUpperCase();
      const usName = (prog.urusSetiaNama || '').trim().toUpperCase();

      const isPengurus =
        (pId !== '' && (pId === userIdNorm || (pegIdNorm !== '' && pId === pegIdNorm))) ||
        (pName !== '' && (pName === userNameNorm || (pegNameNorm !== '' && pName === pegNameNorm)));

      const isPengurusBersama =
        (pbId !== '' && (pbId === userIdNorm || (pegIdNorm !== '' && pbId === pegIdNorm))) ||
        (pbName !== '' && (pbName === userNameNorm || (pegNameNorm !== '' && pbName === pegNameNorm)));

      const isUrusSetia =
        (usId !== '' && (usId === userIdNorm || (pegIdNorm !== '' && usId === pegIdNorm))) ||
        (usName !== '' && (usName === userNameNorm || (pegNameNorm !== '' && usName === pegNameNorm)));

      const isAssignedOfficer = isPengurus || isPengurusBersama || isUrusSetia;

      const level = currentUser.levelId;
      if (level === 'PENGARAH' || level === 'TPP_TPL') {
        if (isAssignedOfficer) return true;
        if (filterScope.isJabatanRestricted && filterScope.allowedJabatans.length > 0) {
          const allowedJabsUpper = new Set(
            filterScope.allowedJabatans.map((j) => j.trim().toUpperCase())
          );
          return allowedJabsUpper.has((prog.jabatan || '').trim().toUpperCase());
        }
        return true;
      }

      if (level === 'KETUA_PUSAT') {
        if (isAssignedOfficer) return true;
        const allowedPusatsUpper = new Set(
          filterScope.allowedPusats.map((p) => p.trim().toUpperCase())
        );
        const progPusatUpper = (prog.pusat || '').trim().toUpperCase();
        if (allowedPusatsUpper.has(progPusatUpper)) return true;
        return filterScope.allowedPusats.some((pus) =>
          (jabatanMap[pus] || []).some(
            (j) => j.trim().toUpperCase() === (prog.jabatan || '').trim().toUpperCase()
          )
        );
      }

      if (level === 'KETUA_JABATAN') {
        if (isAssignedOfficer) return true;
        const allowedJabsUpper = new Set(
          filterScope.allowedJabatans.map((j) => j.trim().toUpperCase())
        );
        return allowedJabsUpper.has((prog.jabatan || '').trim().toUpperCase());
      }

      if (level === 'P_PB' || level === 'URUS_SETIA') {
        return isAssignedOfficer;
      }

      return isAssignedOfficer;
    },
    [currentUser, isSuperAdmin, filterScope, jabatanMap, pegawaiList]
  );

  const prevLockedScopeRef = useRef<{
    userId?: string;
    lockedPusat: string | null;
    lockedJabatan: string | null;
  }>({ lockedPusat: null, lockedJabatan: null });

  useEffect(() => {
    const userId = currentUser?.id;
    const prev = prevLockedScopeRef.current;

    const isOfficerAllowedInScope = (officerRef: string): boolean => {
      if (!officerRef) return true;
      if (!filterScope.isPusatRestricted && !filterScope.isJabatanRestricted) return true;
      const cleanRef = officerRef.trim().toUpperCase();
      const officer = pegawaiList.find(
        (pg) =>
          (pg.id && pg.id.trim().toUpperCase() === cleanRef) ||
          (pg.nama && pg.nama.trim().toUpperCase() === cleanRef)
      );
      if (!officer) return false;
      const offPusat = (officer.pusat || '').trim().toUpperCase();
      const offJab = (officer.jabatan || '').trim().toUpperCase();
      if (
        filterScope.isPusatRestricted &&
        filterScope.allowedPusats.length > 0 &&
        !filterScope.allowedPusats.some((ap) => ap.trim().toUpperCase() === offPusat)
      ) {
        return false;
      }
      if (
        filterScope.isJabatanRestricted &&
        filterScope.allowedJabatans.length > 0 &&
        !filterScope.allowedJabatans.some((aj) => aj.trim().toUpperCase() === offJab)
      ) {
        return false;
      }
      return true;
    };

    setFilters((curr) => {
      let nextPusat = curr.pusat;
      let nextJabatan = curr.jabatan;
      let nextPengurus = curr.pengurus;
      let nextPengurusBersama = curr.pengurusBersama;

      if (filterScope.lockedPusat) {
        nextPusat = filterScope.lockedPusat;
      } else if (filterScope.isPusatRestricted) {
        if (nextPusat && !filterScope.allowedPusats.includes(nextPusat)) {
          nextPusat = '';
        }
      } else if (prev.userId !== userId && prev.lockedPusat) {
        nextPusat = '';
      }

      if (filterScope.lockedJabatan) {
        nextJabatan = filterScope.lockedJabatan;
      } else if (filterScope.isJabatanRestricted) {
        if (nextJabatan && !filterScope.allowedJabatans.includes(nextJabatan)) {
          nextJabatan = '';
        }
      } else if (prev.userId !== userId && prev.lockedJabatan) {
        nextJabatan = '';
      }

      if (nextPengurus && !isOfficerAllowedInScope(nextPengurus)) {
        nextPengurus = '';
      }
      if (nextPengurusBersama && !isOfficerAllowedInScope(nextPengurusBersama)) {
        nextPengurusBersama = '';
      }

      if (
        nextPusat === curr.pusat &&
        nextJabatan === curr.jabatan &&
        nextPengurus === curr.pengurus &&
        nextPengurusBersama === curr.pengurusBersama
      ) {
        return curr;
      }
      return {
        ...curr,
        pusat: nextPusat,
        jabatan: nextJabatan,
        pengurus: nextPengurus,
        pengurusBersama: nextPengurusBersama,
      };
    });
    prevLockedScopeRef.current = {
      userId,
      lockedPusat: filterScope.lockedPusat,
      lockedJabatan: filterScope.lockedJabatan,
    };
  }, [currentUser?.id, filterScope, pegawaiList]);

  const createAdminUser = async (
    userData: Omit<AdminUser, 'createdAt'>
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Hanya Super Admin dibenarkan mencipta ID Admin.' };
    }

    const cleanId = userData.id.trim().toUpperCase();
    if (adminUsers.some((u) => u.id.toUpperCase() === cleanId)) {
      return { success: false, message: `ID Admin "${cleanId}" telah wujud. Sila pilih ID lain.` };
    }

    const resolvedLevelId: AdminLevelId =
      userData.levelId || (userData.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'URUS_SETIA');
    const resolvedRole: AdminRole = resolvedLevelId === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
    const resolvedPassword = (userData.password || '123').trim() || '123';

    let provisionedUid = '';
    let relinkedExistingAuth = false;
    const authEmail = idToAuthEmail(cleanId);
    const desiredAuthPass = toFirebaseAuthPassword(resolvedPassword);

    try {
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        authEmail,
        desiredAuthPass
      );
      provisionedUid = cred.user.uid;
      await signOut(secondaryAuth).catch(() => {});
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use') {
        try {
          // Cubaan 1: Pautkan semula menggunakan kata laluan yang dimasukkan sekarang
          const signCred = await signInWithEmailAndPassword(
            secondaryAuth,
            authEmail,
            desiredAuthPass
          );
          provisionedUid = signCred.user.uid;
          relinkedExistingAuth = true;
        } catch {
          // Cubaan 2: Jika kata laluan baharu berbeza daripada '123', cuba kata laluan lalai '123' dan kemaskini kata laluan
          if (resolvedPassword !== '123') {
            try {
              const fallbackCred = await signInWithEmailAndPassword(
                secondaryAuth,
                authEmail,
                toFirebaseAuthPassword('123')
              );
              await updatePassword(fallbackCred.user, desiredAuthPass);
              provisionedUid = fallbackCred.user.uid;
              relinkedExistingAuth = true;
            } catch {
              // Kedua-dua cubaan gagal — pengguna terdahulu telah menukar kata laluan tersuai sendiri
            }
          }
        } finally {
          await signOut(secondaryAuth).catch(() => {});
        }

        if (!provisionedUid) {
          return {
            success: false,
            message: `Akaun Firebase Auth untuk "${cleanId}" (${authEmail}) sudah wujud daripada pendaftaran terdahulu dengan kata laluan tersuai yang berbeza. Sila masukkan kata laluan terdahulu akaun "${cleanId}" untuk memautkan semula secara automatik, ATAU padam "${authEmail}" di Firebase Console → Authentication → Users dahulu.`,
          };
        }
      } else if (err?.code === 'auth/operation-not-allowed') {
        return {
          success: false,
          message:
            'Sila aktifkan kaedah log masuk Email/Password dalam Firebase Console terlebih dahulu.',
        };
      } else {
        return {
          success: false,
          message: `Gagal mencipta akaun Firebase Auth: ${err?.message || 'Ralat tidak diketahui'}`,
        };
      }
    }

    const newUser: AdminUser = {
      ...userData,
      id: cleanId,
      password: resolvedPassword,
      authUid: provisionedUid,
      firebaseAuthSynced: true,
      name: userData.name.trim(),
      role: resolvedRole,
      levelId: resolvedLevelId,
      isActive: userData.isActive !== false,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    setAdminUsers((prev) => [...prev, newUser]);

    try {
      await setDoc(doc(db, 'admins', cleanId), sanitizeData(newUser));
      if (provisionedUid) {
        await syncAuthUserRuleDoc(provisionedUid, newUser);
      }
    } catch (err) {
      handleFirestoreError(err, { operation: OperationType.CREATE, path: `admins/${cleanId}` });
    }

    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Portal Admin',
      activity_description: `${
        relinkedExistingAuth ? 'Re-linked existing' : 'Created'
      } Firebase Auth user account "${newUser.name}" (${cleanId}) with role ${getAdminLevelLabel(
        resolvedLevelId,
        resolvedRole
      )}`,
      record_id: cleanId,
      status: 'SUCCESS',
    });

    return {
      success: true,
      message: relinkedExistingAuth
        ? `ID "${cleanId}" (${newUser.name}) berjaya diwujudkan semula & dipautkan dengan akaun Firebase Auth sedia ada! (Kata laluan: ${resolvedPassword})`
        : undefined,
    };
  };

  const updateAdminUser = async (
    id: string,
    updated: Partial<AdminUser>
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Hanya Super Admin dibenarkan mengemaskini ID Admin.' };
    }

    const target = adminUsers.find((u) => u.id === id);
    if (!target) {
      return { success: false, message: 'Akaun admin tidak ditemui.' };
    }

    const nextLevelId = updated.levelId !== undefined ? updated.levelId : target.levelId;
    const nextRole: AdminRole =
      id.toUpperCase() === 'AMAN'
        ? 'SUPER_ADMIN'
        : nextLevelId === 'SUPER_ADMIN'
        ? 'SUPER_ADMIN'
        : nextLevelId
        ? 'ADMIN'
        : updated.role || target.role;

    const nextPassword =
      updated.password !== undefined ? updated.password.trim() : target.password;
    if (updated.password !== undefined && !nextPassword) {
      return { success: false, message: 'Kata Laluan wajib diisi dan tidak boleh kosong.' };
    }

    const modifiedUser: AdminUser = {
      ...target,
      ...updated,
      ...(nextPassword ? { password: nextPassword } : {}),
      id: target.id,
      role: nextRole,
      levelId: id.toUpperCase() === 'AMAN' ? 'SUPER_ADMIN' : nextLevelId,
      name: updated.name !== undefined ? updated.name.trim() : target.name,
      pusat: updated.pusat !== undefined ? updated.pusat : target.pusat,
      jabatan: updated.jabatan !== undefined ? updated.jabatan : target.jabatan,
      allowedJabatans: updated.allowedJabatans !== undefined ? updated.allowedJabatans : target.allowedJabatans,
      jabatanAccess: updated.jabatanAccess !== undefined ? updated.jabatanAccess : target.jabatanAccess,
      allowedPages: updated.allowedPages !== undefined ? updated.allowedPages : target.allowedPages,
      pageAccess: updated.pageAccess !== undefined ? updated.pageAccess : target.pageAccess,
      createdAt: target.createdAt || new Date().toISOString().slice(0, 10),
    };

    // Build strict isValidAdmin-compliant Firestore payload and write WITHOUT { merge: true }
    // so unchecked keys in pageAccess / jabatanAccess are properly removed from Firestore.
    const cleanAdminPayload: AdminUser = sanitizeData({
      id: modifiedUser.id,
      authUid: modifiedUser.authUid,
      firebaseAuthSynced: modifiedUser.firebaseAuthSynced,
      password: modifiedUser.password,
      name: modifiedUser.name,
      role: modifiedUser.role,
      levelId: modifiedUser.levelId,
      pusat: modifiedUser.pusat,
      jabatan: modifiedUser.jabatan,
      allowedJabatans: modifiedUser.allowedJabatans,
      jabatanAccess: modifiedUser.jabatanAccess,
      allowedPages: modifiedUser.allowedPages,
      pageAccess: modifiedUser.pageAccess,
      emel: modifiedUser.emel,
      noHp: modifiedUser.noHp,
      photoUrl: modifiedUser.photoUrl,
      isActive: modifiedUser.isActive,
      lastLoginAt: modifiedUser.lastLoginAt,
      createdAt: modifiedUser.createdAt,
    });

    try {
      await setDoc(doc(db, 'admins', target.id), cleanAdminPayload);
      if (modifiedUser.authUid) {
        await syncAuthUserRuleDoc(modifiedUser.authUid, modifiedUser);
      }
    } catch (err: any) {
      handleFirestoreError(err, { operation: OperationType.UPDATE, path: `admins/${target.id}` });
      return {
        success: false,
        message: `Gagal menyimpan kemaskini ke pangkalan data Firestore: ${err?.message || 'Ralat kebenaran / rangkaian.'}`,
      };
    }

    setAdminUsers((prev) => prev.map((u) => (u.id === target.id ? modifiedUser : u)));

    if (currentUser.id === target.id) {
      setCurrentUser(modifiedUser);
    }

    // Sync password changes to Firebase Authentication if password was updated
    if (nextPassword && nextPassword !== target.password) {
      if (id.toUpperCase() === currentUser.id.toUpperCase() && auth.currentUser) {
        updatePassword(auth.currentUser, toFirebaseAuthPassword(nextPassword)).catch(() => {});
      } else if (target.authUid || target.firebaseAuthSynced) {
        const prevCandidates = Array.from(
          new Set([target.password, '123', id.toUpperCase() === 'AMAN' ? 'AMAN' : ''].filter(Boolean))
        ) as string[];
        (async () => {
          for (const prevPass of prevCandidates) {
            try {
              const cred = await signInWithEmailAndPassword(
                secondaryAuth,
                idToAuthEmail(id),
                toFirebaseAuthPassword(prevPass)
              );
              await updatePassword(cred.user, toFirebaseAuthPassword(nextPassword));
              await signOut(secondaryAuth).catch(() => {});
              break;
            } catch {}
          }
        })();
      }
    }

    const hasSemuaEdit = Object.entries(modifiedUser.jabatanAccess || {}).some(
      ([k, v]) => k === 'SEMUA JABATAN' && v === 'edit'
    );
    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Portal Admin',
      activity_description: `Updated user profile & permissions for "${modifiedUser.name}" (${id}) [Role: ${modifiedUser.role}${hasSemuaEdit ? ', SEMUA JABATAN edit' : ''}]`,
      record_id: id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const toggleAdminUserActive = (userId: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Hanya Super Admin dibenarkan menukar status akaun.' };
    }
    if (userId.toUpperCase() === 'AMAN') {
      return { success: false, message: 'Akaun Super Admin AMAN tidak boleh dinyahaktifkan.' };
    }
    const target = adminUsers.find((u) => u.id === userId);
    if (!target) {
      return { success: false, message: 'Akaun pengguna tidak ditemui.' };
    }
    const nextActive = target.isActive === false ? true : false;
    const updatedUser: AdminUser = { ...target, isActive: nextActive };
    setAdminUsers((prev) => prev.map((u) => (u.id === userId ? updatedUser : u)));
    setDoc(doc(db, 'admins', userId), sanitizeData({ isActive: nextActive }), { merge: true }).catch(
      () => {}
    );
    if (target.authUid) {
      syncAuthUserRuleDoc(target.authUid, updatedUser).catch(() => {});
    }
    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Portal Admin',
      activity_description: `${nextActive ? 'Activated' : 'Deactivated'} user account "${target.name}" (${userId})`,
      record_id: userId,
      status: 'SUCCESS',
    });
    return { success: true };
  };

  const changeOwnPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser || !auth.currentUser || !auth.currentUser.email) {
      return { success: false, message: 'Sila log masuk terlebih dahulu.' };
    }
    const cleanCurrent = currentPassword.trim();
    const cleanNewPass = newPassword.trim();
    if (!cleanNewPass) {
      return { success: false, message: 'Kata laluan baharu tidak boleh kosong.' };
    }

    try {
      const cred = EmailAuthProvider.credential(
        auth.currentUser.email,
        toFirebaseAuthPassword(cleanCurrent)
      );
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, toFirebaseAuthPassword(cleanNewPass));
    } catch (err: any) {
      logActivity({
        action_type: 'PASSWORD_CHANGE',
        module_name: 'Selamat Datang',
        activity_description: `Failed password change attempt (invalid current password) for "${currentUser.id}"`,
        record_id: currentUser.id,
        status: 'FAILED',
      });
      return {
        success: false,
        message: 'Kata laluan semasa tidak tepat atau sesi perlu log masuk semula.',
      };
    }

    const updatedUser: AdminUser = { ...currentUser, password: cleanNewPass };
    setCurrentUser(updatedUser);
    setAdminUsers((prev) =>
      prev.map((u) => (u.id === currentUser.id ? { ...u, password: cleanNewPass } : u))
    );
    setDoc(
      doc(db, 'admins', currentUser.id),
      { firebaseAuthSynced: true, password: cleanNewPass },
      { merge: true }
    ).catch(() => {});

    logActivity({
      action_type: 'PASSWORD_CHANGE',
      module_name: 'Selamat Datang',
      activity_description: `User "${currentUser.name}" (${currentUser.id}) changed own password in Firebase Auth`,
      record_id: currentUser.id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const updateOwnPhoto = (photoUrl: string): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk terlebih dahulu.' };
    }
    const cleanPhoto = photoUrl || '';
    const updatedUser: AdminUser = { ...currentUser, photoUrl: cleanPhoto };

    setAdminUsers((prev) =>
      prev.map((u) => (u.id === currentUser.id ? { ...u, photoUrl: cleanPhoto } : u))
    );
    setCurrentUser(updatedUser);

    setDoc(doc(db, 'admins', currentUser.id), sanitizeData({ photoUrl: cleanPhoto }), { merge: true }).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.UPDATE, path: `admins/${currentUser.id}` });
    });

    // Also sync to matching Pegawai record if exists
    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser.name && p.nama.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && p.id.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );
    if (matchedPeg) {
      setPegawaiList((prev) =>
        prev.map((p) => (p.id === matchedPeg.id ? { ...p, photoUrl: cleanPhoto } : p))
      );
      setDoc(
        doc(db, 'pegawai', matchedPeg.id),
        sanitizeData({ ...matchedPeg, photoUrl: cleanPhoto }),
        { merge: true }
      ).catch(() => {});
    }

    logActivity({
      action_type: cleanPhoto ? 'UPLOAD' : 'DELETE',
      module_name: 'Selamat Datang',
      activity_description: cleanPhoto
        ? `Uploaded/updated passport photo for "${currentUser.name}" (${currentUser.id})`
        : `Removed passport photo for "${currentUser.name}" (${currentUser.id})`,
      record_id: currentUser.id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const updateOwnContactInfo = (
    noHp: string,
    emel: string
  ): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk terlebih dahulu.' };
    }
    const cleanNoHp = (noHp || '').trim().slice(0, 50);
    const cleanEmel = (emel || '').trim().toLowerCase().slice(0, 200);

    if (cleanEmel && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmel)) {
      return { success: false, message: 'Format Emel Rasmi tidak sah. Sila masukkan emel yang betul.' };
    }

    const updatedUser: AdminUser = { ...currentUser, noHp: cleanNoHp, emel: cleanEmel };

    setAdminUsers((prev) =>
      prev.map((u) => (u.id === currentUser.id ? { ...u, noHp: cleanNoHp, emel: cleanEmel } : u))
    );
    setCurrentUser(updatedUser);

    setDoc(
      doc(db, 'admins', currentUser.id),
      sanitizeData({ noHp: cleanNoHp, emel: cleanEmel }),
      { merge: true }
    ).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.UPDATE, path: `admins/${currentUser.id}` });
    });

    const matchedPeg = pegawaiList.find(
      (p) =>
        (currentUser.name && p.nama.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && p.id.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );
    if (matchedPeg) {
      setPegawaiList((prev) =>
        prev.map((p) => (p.id === matchedPeg.id ? { ...p, noHp: cleanNoHp, emel: cleanEmel } : p))
      );
      setDoc(
        doc(db, 'pegawai', matchedPeg.id),
        sanitizeData({ ...matchedPeg, noHp: cleanNoHp, emel: cleanEmel }),
        { merge: true }
      ).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.UPDATE, path: `pegawai/${matchedPeg.id}` });
      });
    }

    logActivity({
      action_type: 'UPDATE',
      module_name: 'Selamat Datang',
      activity_description: `Updated contact info (No. HP: ${cleanNoHp || '-'}, Emel: ${cleanEmel || '-'}) for "${currentUser.name}" (${currentUser.id})`,
      record_id: currentUser.id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const resetUserPassword = async (
    targetUserId: string,
    newPassword = '123'
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser || !isSuperAdmin) {
      logActivity({
        action_type: 'UNAUTHORIZED_ACCESS',
        module_name: 'Portal Admin',
        activity_description: `Unauthorized password reset attempt on "${targetUserId}"`,
        record_id: targetUserId,
        status: 'BLOCKED',
      });
      return { success: false, message: 'Hanya Super Admin dibenarkan menetapkan semula kata laluan pengguna.' };
    }
    const target = adminUsers.find((u) => u.id === targetUserId);
    if (!target) {
      return { success: false, message: 'Akaun pengguna tidak ditemui.' };
    }

    // In pure client-side Option A (Firebase Auth without backend Admin SDK),
    // legacy unsynced users can still be provisioned with the reset password, while
    // already-synced users update their password themselves or via Firebase Console.
    const cleanResetPass = (newPassword || '123').trim() || '123';

    if (!target.firebaseAuthSynced && !target.authUid) {
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          idToAuthEmail(target.id),
          toFirebaseAuthPassword(cleanResetPass)
        );
        const newUid = cred.user.uid;
        await signOut(secondaryAuth).catch(() => {});
        const syncedUser: AdminUser = {
          ...target,
          password: cleanResetPass,
          authUid: newUid,
          firebaseAuthSynced: true,
        };
        setAdminUsers((prev) => prev.map((u) => (u.id === targetUserId ? syncedUser : u)));
        await setDoc(
          doc(db, 'admins', targetUserId),
          { authUid: newUid, firebaseAuthSynced: true, password: cleanResetPass },
          { merge: true }
        );
        await syncAuthUserRuleDoc(newUid, syncedUser);
        logActivity({
          action_type: 'PASSWORD_RESET',
          module_name: 'Portal Admin',
          activity_description: `Provisioned & reset default password ("${cleanResetPass}") for "${target.name}" (${targetUserId})`,
          record_id: targetUserId,
          status: 'SUCCESS',
        });
        return {
          success: true,
          message: `Akaun "${targetUserId}" telah disegerakkan ke Firebase Auth dengan kata laluan lalai "${cleanResetPass}".`,
        };
      } catch (err: any) {
        if (err?.code !== 'auth/email-already-in-use') {
          return {
            success: false,
            message: `Gagal menetapkan semula kata laluan: ${err?.message || 'Ralat Firebase Auth'}`,
          };
        }
      }
    }

    if (target.password) {
      try {
        const signCred = await signInWithEmailAndPassword(
          secondaryAuth,
          idToAuthEmail(target.id),
          toFirebaseAuthPassword(target.password)
        );
        await updatePassword(signCred.user, toFirebaseAuthPassword(cleanResetPass));
        await signOut(secondaryAuth).catch(() => {});
        const resetUser: AdminUser = { ...target, password: cleanResetPass, firebaseAuthSynced: true };
        setAdminUsers((prev) => prev.map((u) => (u.id === targetUserId ? resetUser : u)));
        await setDoc(
          doc(db, 'admins', targetUserId),
          { password: cleanResetPass, firebaseAuthSynced: true },
          { merge: true }
        );
        logActivity({
          action_type: 'PASSWORD_RESET',
          module_name: 'Portal Admin',
          activity_description: `Reset password to "${cleanResetPass}" for "${target.name}" (${targetUserId})`,
          record_id: targetUserId,
          status: 'SUCCESS',
        });
        return {
          success: true,
          message: `Kata laluan bagi "${targetUserId}" berjaya ditetapkan semula kepada "${cleanResetPass}".`,
        };
      } catch {
        await signOut(secondaryAuth).catch(() => {});
      }
    }

    return {
      success: false,
      message: `Akaun "${targetUserId}" sudah menggunakan Firebase Authentication (${idToAuthEmail(targetUserId)}). Untuk keselamatan, penetapan semula kata laluan pengguna lain dilakukan melalui Firebase Console → Authentication → Users, atau pengguna menukar kata laluan sendiri di halaman Selamat Datang.`,
    };
  };

  const syncAdminUsersToFirebaseAuth = async (): Promise<{
    success: boolean;
    syncedCount: number;
    skippedCount: number;
    message: string;
  }> => {
    if (!currentUser || !isSuperAdmin) {
      return {
        success: false,
        syncedCount: 0,
        skippedCount: 0,
        message: 'Hanya Super Admin dibenarkan menjalankan penyegerakan Firebase Auth.',
      };
    }
    let syncedCount = 0;
    let skippedCount = 0;

    for (const user of adminUsers) {
      if (user.id.toUpperCase() === 'AMAN' && firebaseUser?.uid) {
        await syncAuthUserRuleDoc(firebaseUser.uid, user).catch(() => {});
        await setDoc(
          doc(db, 'admins', user.id),
          {
            authUid: firebaseUser.uid,
            firebaseAuthSynced: true,
            ...(user.password ? { password: user.password } : {}),
          },
          { merge: true }
        ).catch(() => {});
        syncedCount++;
        continue;
      }

      if (user.authUid && user.firebaseAuthSynced) {
        await syncAuthUserRuleDoc(user.authUid, user).catch(() => {});
        skippedCount++;
        continue;
      }

      const rawPass = (user.password || '123').trim() || '123';
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          idToAuthEmail(user.id),
          toFirebaseAuthPassword(rawPass)
        );
        const uid = cred.user.uid;
        await signOut(secondaryAuth).catch(() => {});
        const nextUser: AdminUser = { ...user, password: rawPass, authUid: uid, firebaseAuthSynced: true };
        await setDoc(
          doc(db, 'admins', user.id),
          { authUid: uid, firebaseAuthSynced: true, password: rawPass },
          { merge: true }
        );
        await syncAuthUserRuleDoc(uid, nextUser);
        syncedCount++;
      } catch (err: any) {
        if (err?.code === 'auth/email-already-in-use') {
          try {
            const signCred = await signInWithEmailAndPassword(
              secondaryAuth,
              idToAuthEmail(user.id),
              toFirebaseAuthPassword(rawPass)
            );
            const uid = signCred.user.uid;
            await signOut(secondaryAuth).catch(() => {});
            const nextUser: AdminUser = { ...user, password: rawPass, authUid: uid, firebaseAuthSynced: true };
            await setDoc(
              doc(db, 'admins', user.id),
              { authUid: uid, firebaseAuthSynced: true, password: rawPass },
              { merge: true }
            );
            await syncAuthUserRuleDoc(uid, nextUser);
            syncedCount++;
          } catch {
            skippedCount++;
          }
        } else if (err?.code === 'auth/operation-not-allowed') {
          return {
            success: false,
            syncedCount,
            skippedCount,
            message:
              'Kaedah Email/Password belum diaktifkan di Firebase Console → Authentication → Sign-in method.',
          };
        } else {
          skippedCount++;
        }
      }
    }

    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Portal Admin',
      activity_description: `Synchronized admin accounts to Firebase Auth (${syncedCount} synced, ${skippedCount} skipped)`,
      record_id: 'FIREBASE_AUTH_SYNC',
      status: 'SUCCESS',
    });

    return {
      success: true,
      syncedCount,
      skippedCount,
      message: `Penyegerakan selesai: ${syncedCount} akaun disegerakkan ke Firebase Auth (${skippedCount} sedia ada / dilangkau).`,
    };
  };

  const deleteAdminUser = (userId: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Hanya Super Admin dibenarkan memadam ID Admin.' };
    }
    if (userId.toUpperCase() === 'AMAN') {
      return { success: false, message: 'Super Admin AMAN tidak boleh dipadamkan.' };
    }

    const target = adminUsers.find((u) => u.id === userId);
    setAdminUsers((prev) => prev.filter((u) => u.id !== userId));

    // Delete in Firestore (and RBAC mapping if synced)
    deleteDoc(doc(db, 'admins', userId)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.DELETE, path: `admins/${userId}` });
    });
    if (target?.authUid) {
      deleteDoc(doc(db, 'auth_users', target.authUid)).catch(() => {});
    }

    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Portal Admin',
      activity_description: `Deleted user account "${target?.name || userId}" (${userId})`,
      record_id: userId,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  // Filter handlers
  const setFilter = (key: keyof ProgramFilterState, value: string) => {
    setFilters((prev) => {
      let nextValue = value;
      if (key === 'pusat') {
        if (filterScope.lockedPusat) {
          nextValue = filterScope.lockedPusat;
        } else if (
          filterScope.isPusatRestricted &&
          nextValue &&
          !filterScope.allowedPusats.includes(nextValue)
        ) {
          return prev;
        }
      }
      if (key === 'jabatan') {
        if (filterScope.lockedJabatan) {
          nextValue = filterScope.lockedJabatan;
        } else if (
          filterScope.isJabatanRestricted &&
          nextValue &&
          !filterScope.allowedJabatans.includes(nextValue)
        ) {
          return prev;
        }
      }

      const updated = { ...prev, [key]: nextValue };

      if (key === 'pusat' && nextValue) {
        const allowedJabatan = jabatanMap[nextValue] || [];
        if (prev.jabatan && !allowedJabatan.includes(prev.jabatan) && !filterScope.lockedJabatan) {
          updated.jabatan = '';
        }
      }

      if (key === 'pengurus' && nextValue) {
        if (prev.pengurusBersama === nextValue) {
          updated.pengurusBersama = '';
        }
      }

      return updated;
    });

    if (key === 'searchQuery') {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      const trimmed = value.trim();
      if (trimmed && currentUser) {
        searchDebounceRef.current = setTimeout(() => {
          logActivity({
            action_type: 'SEARCH',
            module_name: resolveModuleLabel(activeTab),
            activity_description: `Searched query "${trimmed}"`,
            record_id: trimmed.slice(0, 40),
            status: 'SUCCESS',
          });
        }, 1200);
      }
    }
  };

  const resetFilters = () => {
    setFilters({
      ...defaultFilters,
      tahun: String(getCurrentFinanceYear()),
      pusat: filterScope.lockedPusat || '',
      jabatan: filterScope.lockedJabatan || '',
    });
  };

  // Filtered Programs
  const filteredPrograms = useMemo(() => {
    return programs.filter((p) => {
      if (
        filterScope.isPusatRestricted &&
        filterScope.allowedPusats.length > 0 &&
        !filterScope.allowedPusats.includes(p.pusat)
      ) {
        return false;
      }
      if (
        filterScope.isJabatanRestricted &&
        filterScope.allowedJabatans.length > 0 &&
        !filterScope.allowedJabatans.includes(p.jabatan)
      ) {
        return false;
      }
      if (filters.pusat && p.pusat !== filters.pusat) return false;
      if (filters.jabatan && p.jabatan !== filters.jabatan) return false;
      if (filters.jenisProgram && p.jenisProgram !== filters.jenisProgram) return false;

      if (filters.pengurus) {
        const match = p.pengurusId === filters.pengurus || p.pengurusNama === filters.pengurus;
        if (!match) return false;
      }

      if (filters.pengurusBersama) {
        const match =
          p.pengurusBersamaId === filters.pengurusBersama ||
          p.pengurusBersamaNama === filters.pengurusBersama;
        if (!match) return false;
      }

      if (filters.negeri && p.negeri !== filters.negeri) return false;
      if (filters.tahun && String(getProgramYear(p)) !== filters.tahun) return false;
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
        ].join(' ').toLowerCase();

        if (!searchPool.includes(q)) return false;
      }

      return true;
    });
  }, [programs, filters, filterScope]);

  // Deduplicated filtered programs by Kod Program so same program is never counted or summed twice
  const uniqueFilteredPrograms = useMemo(
    () => deduplicateProgramsByCode(filteredPrograms),
    [filteredPrograms]
  );

  // Flash Card Group 1 Stats
  const group1Stats = useMemo<FlashCardGroup1Stats>(() => {
    const uniqueJenis = new Set<string>();
    const uniqueSumber = new Set<string>();
    let totalPeserta = 0;
    let totalHari = 0;

    uniqueFilteredPrograms.forEach((p) => {
      if (p.jenisProgram) uniqueJenis.add(p.jenisProgram);
      if (p.sumberKewangan) uniqueSumber.add(p.sumberKewangan);
      totalPeserta += Number(p.bilanganPeserta) || 0;
      totalHari += Number(p.jumlahHari) || 0;
    });

    const bilanganProgram = uniqueFilteredPrograms.length;
    const purataPeserta = bilanganProgram > 0 ? Math.round(totalPeserta / bilanganProgram) : 0;

    return {
      bilanganProgram,
      bilanganJenisProgram: uniqueJenis.size,
      jumlahPeserta: totalPeserta,
      bilanganSumberKewangan: uniqueSumber.size,
      jumlahHariProgram: totalHari,
      purataPeserta,
    };
  }, [uniqueFilteredPrograms]);

  // Flash Card Group 2 Stats
  const group2Stats = useMemo<FlashCardGroup2Stats>(() => {
    let selesai = 0;
    let dalamTindakan = 0;
    let tanggung = 0;
    let belumAmbilTindakan = 0;
    let batal = 0;

    uniqueFilteredPrograms.forEach((p) => {
      const status = (p.statusProgram || '').trim().toUpperCase();
      if (status === 'SELESAI') selesai++;
      else if (status === 'DALAM TINDAKAN') dalamTindakan++;
      else if (status === 'TANGGUNG') tanggung++;
      else if (status === 'BELUM AMBIL TINDAKAN') belumAmbilTindakan++;
      else if (status === 'BATAL') batal++;
    });

    return {
      bilanganSelesai: selesai,
      bilanganDalamTindakan: dalamTindakan,
      bilanganTanggung: tanggung,
      bilanganBelumAmbilTindakan: belumAmbilTindakan,
      bilanganBatal: batal,
    };
  }, [uniqueFilteredPrograms]);

  // Financial Section Stats
  const financialStats = useMemo<FinancialSectionStats>(() => {
    let d21 = 0;
    let d24 = 0;
    let d27 = 0;
    let d29 = 0;
    let dTotal = 0;

    let b21 = 0;
    let b24 = 0;
    let b27 = 0;
    let b29 = 0;
    let bTotal = 0;

    uniqueFilteredPrograms.forEach((p) => {
      const os21 = Number(p.os21000) || 0;
      const os24 = Number(p.os24000) || 0;
      const os27 = Number(p.os27000) || 0;
      const os29 = Number(p.os29000) || 0;
      const totalProg = Number(p.jumlahRm) || (os21 + os24 + os27 + os29);

      d21 += os21;
      d24 += os24;
      d27 += os27;
      d29 += os29;
      dTotal += totalProg;

      let bel21 = p.os21000Belanja;
      let bel24 = p.os24000Belanja;
      let bel27 = p.os27000Belanja;
      let bel29 = p.os29000Belanja;

      const isSelesaiOrTanggung =
        p.statusProgram === 'SELESAI' || p.statusProgram === 'TANGGUNG';

      if (!isSelesaiOrTanggung) {
        bel21 = 0;
        bel24 = 0;
        bel27 = 0;
        bel29 = 0;
      } else if (
        bel21 === undefined ||
        bel24 === undefined ||
        bel27 === undefined ||
        bel29 === undefined
      ) {
        const factor = p.statusProgram === 'SELESAI' ? 0.94 : 0.5;
        bel21 = bel21 ?? Math.round(os21 * factor);
        bel24 = bel24 ?? Math.round(os24 * factor);
        bel27 = bel27 ?? Math.round(os27 * factor);
        bel29 = bel29 ?? Math.round(os29 * factor);
      }

      const belTotalProg =
        p.jumlahBelanjaRm ?? (Number(bel21) + Number(bel24) + Number(bel27) + Number(bel29));

      b21 += Number(bel21) || 0;
      b24 += Number(bel24) || 0;
      b27 += Number(bel27) || 0;
      b29 += Number(bel29) || 0;
      bTotal += Number(belTotalProg) || 0;
    });

    return {
      diterimaOs21: d21,
      diterimaOs24: d24,
      diterimaOs27: d27,
      diterimaOs29: d29,
      diterimaKeseluruhan: dTotal,

      dibelanjaOs21: b21,
      dibelanjaOs24: b24,
      dibelanjaOs27: b27,
      dibelanjaOs29: b29,
      dibelanjaKeseluruhan: bTotal,

      bakiOs21: Math.max(0, d21 - b21),
      bakiOs24: Math.max(0, d24 - b24),
      bakiOs27: Math.max(0, d27 - b27),
      bakiOs29: Math.max(0, d29 - b29),
      bakiKeseluruhan: Math.max(0, dTotal - bTotal),
    };
  }, [uniqueFilteredPrograms]);

  const viewProgramDetail = (prog: ProgramItem) => {
    setSelectedProgram(prog);
    setIsDetailOpen(true);
    if (currentUser) {
      logActivity({
        action_type: 'VIEW',
        module_name: resolveModuleLabel(activeTab),
        activity_description: `Viewed program record "${prog.namaProgram}" (${prog.kodProgram})`,
        record_id: prog.kodProgram || prog.id,
        status: 'SUCCESS',
      });
    }
  };

  // CRUD Program with RBAC validation & Firestore sync
  const addProgram = (data: Omit<ProgramItem, 'id'>): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk ke akaun Admin untuk menambah program.' };
    }

    if (!isSuperAdmin) {
      if (!canEditPage('ADMIN') && !canEditPage('PERINCIAN PROGRAM')) {
        logActivity({
          action_type: 'UNAUTHORIZED_ACCESS',
          module_name: 'Perincian Program',
          activity_description: `Blocked attempt to create program "${data.namaProgram}" (View Only page)`,
          record_id: data.kodProgram || '-',
          status: 'BLOCKED',
        });
        return {
          success: false,
          message: 'Akses View Only: Akaun anda tidak mempunyai kebenaran Edit halaman untuk menambah program.',
        };
      }
      const creatableJabs = getCreatableJabatans();
      const canCreateJab =
        canEditJabatan(data.jabatan) ||
        creatableJabs.some((j) => j.trim().toUpperCase() === (data.jabatan || '').trim().toUpperCase());
      const pusatAllowed =
        !filterScope.isPusatRestricted ||
        filterScope.allowedPusats.length === 0 ||
        filterScope.allowedPusats.some((p) => p.trim().toUpperCase() === (data.pusat || '').trim().toUpperCase());
      if (!canCreateJab || !pusatAllowed) {
        logActivity({
          action_type: 'UNAUTHORIZED_ACCESS',
          module_name: 'Perincian Program',
          activity_description: `Blocked attempt to create program under unauthorized department "${data.jabatan}"`,
          record_id: data.kodProgram || '-',
          status: 'BLOCKED',
        });
        return {
          success: false,
          message: `Akses Terhad: Anda hanya dibenarkan menambah program bagi Pusat / Jabatan yang berkaitan dengan anda.`,
        };
      }
    }

    // Semakan JUMLAH BAKI TERKINI Jabatan apabila Ketua Jabatan menambah program baharu
    const newProgStatusUpper = (data.statusProgram || '').trim().toUpperCase();
    if (currentUser.levelId === 'KETUA_JABATAN' && newProgStatusUpper !== 'BATAL') {
      const req21 = Number(data.os21000) || 0;
      const req24 = Number(data.os24000) || 0;
      const req27 = Number(data.os27000) || 0;
      const req29 = Number(data.os29000) || 0;
      const reqTotal =
        data.jumlahRm !== undefined && data.jumlahRm !== null
          ? Number(data.jumlahRm) || 0
          : req21 + req24 + req27 + req29;

      if (reqTotal > 0) {
        const progYear = data.tahun || getProgramYear(data as ProgramItem);
        const jabSummary = computeJabatanFinanceSummary(
          data.jabatan,
          progYear,
          programs,
          jabatanAllocations,
          jabatanPullbacks,
          data.pusat
        );
        const avail = jabSummary.jumlahBakiTerkini;
        const kekuranganOs: string[] = [];
        if (req21 > avail.os21000 + 0.001) kekuranganOs.push(`OS21000 (Baki: RM ${formatRM(avail.os21000)}, Mohon: RM ${formatRM(req21)})`);
        if (req24 > avail.os24000 + 0.001) kekuranganOs.push(`OS24000 (Baki: RM ${formatRM(avail.os24000)}, Mohon: RM ${formatRM(req24)})`);
        if (req27 > avail.os27000 + 0.001) kekuranganOs.push(`OS27000 (Baki: RM ${formatRM(avail.os27000)}, Mohon: RM ${formatRM(req27)})`);
        if (req29 > avail.os29000 + 0.001) kekuranganOs.push(`OS29000 (Baki: RM ${formatRM(avail.os29000)}, Mohon: RM ${formatRM(req29)})`);

        if (reqTotal > avail.total + 0.001 || kekuranganOs.length > 0) {
          return {
            success: false,
            message: `Peruntukan tidak mencukupi! JUMLAH BAKI TERKINI Jabatan "${data.jabatan}" (Tahun ${progYear}) ialah RM ${formatRM(avail.total)}, sedangkan jumlah permohonan ialah RM ${formatRM(reqTotal)}.${kekuranganOs.length > 0 ? ` Pecahan OS tidak mencukupi: ${kekuranganOs.join('; ')}.` : ''}`,
          };
        }
      }
    }

    const matchedRegistrar = pegawaiList.find(
      (pg) =>
        (currentUser.name && pg.nama?.trim().toUpperCase() === currentUser.name.trim().toUpperCase()) ||
        (currentUser.id && pg.id?.trim().toUpperCase() === currentUser.id.trim().toUpperCase())
    );
    const registrarName = (matchedRegistrar?.nama || currentUser.name || currentUser.id || '')
      .trim()
      .toUpperCase();
    const nowParts = getMalaysiaTimestampParts();
    const [yyyy, mm, dd] = nowParts.malaysia_date.split('-');
    const registrarDate =
      dd && mm && yyyy ? `${dd}/${mm}/${yyyy}` : nowParts.malaysia_datetime_display;

    const newId = `prog-${Date.now()}`;
    const resolvedKluster = (data.kluster || getKlusterForPusat(data.pusat) || '').trim();
    const newProg: ProgramItem = sanitizeProgramExpenditure({
      ...data,
      kluster: resolvedKluster || undefined,
      namaProgram: data.namaProgram.toUpperCase(),
      kodProgram: data.kodProgram.toUpperCase(),
      didaftarOleh: data.didaftarOleh || registrarName,
      tarikhDaftar: data.tarikhDaftar || registrarDate,
      id: newId,
    });

    setPrograms((prev) => [newProg, ...prev]);

    // Firestore persistence
    setDoc(doc(db, 'programs', newId), sanitizeData(newProg)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.CREATE, path: `programs/${newId}` });
      showNotification({
        type: 'error',
        title: 'Ralat Menyimpan Program ke Awan',
        message: `Gagal menyimpan rekod program "${newProg.namaProgram}" ke pangkalan data Firestore: ${err?.message || 'Ralat sambungan.'}`,
      });
    });

    logActivity({
      action_type: 'CREATE',
      module_name: 'Perincian Program',
      activity_description: `Created new program "${newProg.namaProgram}" (${newProg.kodProgram}) [${newProg.jabatan}]`,
      record_id: newProg.kodProgram || newId,
      status: 'SUCCESS',
    });

    return {
      success: true,
      message: `Program "${newProg.namaProgram}" (${newProg.kodProgram}) telah berjaya didaftarkan.`,
    };
  };

  const updateProgram = (
    id: string,
    data: Partial<ProgramItem>
  ): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk ke akaun Admin untuk mengemaskini program.' };
    }

    const target = programs.find((p) => p.id === id) || rawPrograms.find((p) => p.id === id);
    if (!target) {
      return { success: false, message: 'Program tidak ditemui.' };
    }
    const targetDedupeKey = getProgramDedupeKey(target);

    // REQUIREMENT: Super admin sahaja boleh edit program dengan STATUS PROGRAM: SELESAI
    const targetStatus = (target.statusProgram || '').trim().toUpperCase();
    if (targetStatus === 'SELESAI' && !isSuperAdmin) {
      return {
        success: false,
        message: 'Akses ditolak. Program berstatus SELESAI hanya boleh dikemaskini oleh Super Admin sahaja.',
      };
    }

    if (!isSuperAdmin) {
      if (!canEditPage('ADMIN') && !canEditPage('PERINCIAN PROGRAM')) {
        return {
          success: false,
          message: 'Akses View Only: Akaun anda tidak mempunyai kebenaran Edit halaman untuk mengemaskini program.',
        };
      }
      if (!canEditProgram(target)) {
        return {
          success: false,
          message:
            'Akses Ditolak: Hanya Ketua Pusat (Pusat berkaitan), Ketua Jabatan (Jabatan berkaitan), atau Pengurus / Pengurus Bersama (program berkaitan) yang mempunyai kebenaran Edit sahaja boleh mengemaskini program ini.',
        };
      }
    }

    // Semakan JUMLAH BAKI TERKINI Jabatan sekiranya Ketua Jabatan menambah/menaikkan peruntukan program
    const nextStatusCheck = (data.statusProgram ?? target.statusProgram ?? '').trim().toUpperCase();
    if (currentUser.levelId === 'KETUA_JABATAN' && nextStatusCheck !== 'BATAL') {
      const nextJab = data.jabatan ?? target.jabatan;
      const nextPus = data.pusat ?? target.pusat;
      const nextYr = data.tahun ?? getProgramYear({ ...target, ...data } as ProgramItem);
      const req21 = data.os21000 !== undefined ? Number(data.os21000) || 0 : Number(target.os21000) || 0;
      const req24 = data.os24000 !== undefined ? Number(data.os24000) || 0 : Number(target.os24000) || 0;
      const req27 = data.os27000 !== undefined ? Number(data.os27000) || 0 : Number(target.os27000) || 0;
      const req29 = data.os29000 !== undefined ? Number(data.os29000) || 0 : Number(target.os29000) || 0;
      const reqTotal = req21 + req24 + req27 + req29;

      const sameJabAndYr =
        (target.jabatan || '').trim().toUpperCase() === (nextJab || '').trim().toUpperCase() &&
        getProgramYear(target) === nextYr &&
        (target.statusProgram || '').trim().toUpperCase() !== 'BATAL';
      const old21 = sameJabAndYr ? Number(target.os21000) || 0 : 0;
      const old24 = sameJabAndYr ? Number(target.os24000) || 0 : 0;
      const old27 = sameJabAndYr ? Number(target.os27000) || 0 : 0;
      const old29 = sameJabAndYr ? Number(target.os29000) || 0 : 0;
      const oldTotal = old21 + old24 + old27 + old29;

      const isIncreasing =
        req21 > old21 || req24 > old24 || req27 > old27 || req29 > old29 || reqTotal > oldTotal;
      if (isIncreasing) {
        const jabSummary = computeJabatanFinanceSummary(
          nextJab,
          nextYr,
          programs,
          jabatanAllocations,
          jabatanPullbacks,
          nextPus
        );
        const avail21 = jabSummary.jumlahBakiTerkini.os21000 + old21;
        const avail24 = jabSummary.jumlahBakiTerkini.os24000 + old24;
        const avail27 = jabSummary.jumlahBakiTerkini.os27000 + old27;
        const avail29 = jabSummary.jumlahBakiTerkini.os29000 + old29;
        const availTot = jabSummary.jumlahBakiTerkini.total + oldTotal;

        const kekuranganOs: string[] = [];
        if (req21 > avail21 + 0.001) kekuranganOs.push(`OS21000 (Boleh guna: RM ${formatRM(avail21)})`);
        if (req24 > avail24 + 0.001) kekuranganOs.push(`OS24000 (Boleh guna: RM ${formatRM(avail24)})`);
        if (req27 > avail27 + 0.001) kekuranganOs.push(`OS27000 (Boleh guna: RM ${formatRM(avail27)})`);
        if (req29 > avail29 + 0.001) kekuranganOs.push(`OS29000 (Boleh guna: RM ${formatRM(avail29)})`);

        if (reqTotal > availTot + 0.001 || kekuranganOs.length > 0) {
          return {
            success: false,
            message: `Peruntukan tidak mencukupi untuk kemaskini ini! Baki boleh guna Jabatan "${nextJab}" (Tahun ${nextYr}) ialah RM ${formatRM(availTot)}, sedangkan amaun baharu ialah RM ${formatRM(reqTotal)}.${kekuranganOs.length > 0 ? ` ${kekuranganOs.join('; ')}.` : ''}`,
          };
        }
      }
    }

    // BK04: Rekod Perubahan Maklumat Program (Audit Log)
    const diffItems: ItemPerubahanBK04[] = [];

    if (
      data.tarikhMula !== undefined ||
      data.tarikhTamat !== undefined ||
      data.tempoh !== undefined
    ) {
      const oldVal = target.tempoh || `${target.tarikhMula} - ${target.tarikhTamat}`;
      const newVal =
        data.tempoh ||
        `${data.tarikhMula || target.tarikhMula} - ${data.tarikhTamat || target.tarikhTamat}`;
      if (oldVal !== newVal) {
        diffItems.push({
          jenisPerubahan: 'Tarikh & Tempoh',
          maklumatAsal: oldVal,
          maklumatTerkini: newVal,
        });
      }
    }

    if (data.tempat !== undefined && data.tempat !== target.tempat) {
      diffItems.push({
        jenisPerubahan: 'Tempat',
        maklumatAsal: target.tempat,
        maklumatTerkini: data.tempat,
      });
    }

    if (data.negeri !== undefined && data.negeri !== target.negeri) {
      diffItems.push({
        jenisPerubahan: 'Negeri',
        maklumatAsal: target.negeri,
        maklumatTerkini: data.negeri,
      });
    }

    if (
      data.bilanganPeserta !== undefined &&
      Number(data.bilanganPeserta) !== Number(target.bilanganPeserta)
    ) {
      diffItems.push({
        jenisPerubahan: 'Bilangan Peserta',
        maklumatAsal: `${target.bilanganPeserta} orang`,
        maklumatTerkini: `${data.bilanganPeserta} orang`,
      });
    }

    if (data.sumberKewangan !== undefined && data.sumberKewangan !== target.sumberKewangan) {
      diffItems.push({
        jenisPerubahan: 'Sumber Kewangan',
        maklumatAsal: target.sumberKewangan,
        maklumatTerkini: data.sumberKewangan,
      });
    }

    if (data.os21000 !== undefined && Number(data.os21000) !== Number(target.os21000)) {
      diffItems.push({
        jenisPerubahan: 'OS21000',
        maklumatAsal: `RM ${formatRM(target.os21000)}`,
        maklumatTerkini: `RM ${formatRM(data.os21000)}`,
      });
    }

    if (data.os24000 !== undefined && Number(data.os24000) !== Number(target.os24000)) {
      diffItems.push({
        jenisPerubahan: 'OS24000',
        maklumatAsal: `RM ${formatRM(target.os24000)}`,
        maklumatTerkini: `RM ${formatRM(data.os24000)}`,
      });
    }

    if (data.os27000 !== undefined && Number(data.os27000) !== Number(target.os27000)) {
      diffItems.push({
        jenisPerubahan: 'OS27000',
        maklumatAsal: `RM ${formatRM(target.os27000)}`,
        maklumatTerkini: `RM ${formatRM(data.os27000)}`,
      });
    }

    if (data.os29000 !== undefined && Number(data.os29000) !== Number(target.os29000)) {
      diffItems.push({
        jenisPerubahan: 'OS29000',
        maklumatAsal: `RM ${formatRM(target.os29000)}`,
        maklumatTerkini: `RM ${formatRM(data.os29000)}`,
      });
    }

    if (
      data.os21000Belanja !== undefined &&
      Number(data.os21000Belanja) !== Number(target.os21000Belanja ?? 0)
    ) {
      diffItems.push({
        jenisPerubahan: 'OS21000 Belanja Sebenar',
        maklumatAsal: `RM ${formatRM(target.os21000Belanja ?? 0)}`,
        maklumatTerkini: `RM ${formatRM(data.os21000Belanja)}`,
      });
    }

    if (
      data.os24000Belanja !== undefined &&
      Number(data.os24000Belanja) !== Number(target.os24000Belanja ?? 0)
    ) {
      diffItems.push({
        jenisPerubahan: 'OS24000 Belanja Sebenar',
        maklumatAsal: `RM ${formatRM(target.os24000Belanja ?? 0)}`,
        maklumatTerkini: `RM ${formatRM(data.os24000Belanja)}`,
      });
    }

    if (
      data.os27000Belanja !== undefined &&
      Number(data.os27000Belanja) !== Number(target.os27000Belanja ?? 0)
    ) {
      diffItems.push({
        jenisPerubahan: 'OS27000 Belanja Sebenar',
        maklumatAsal: `RM ${formatRM(target.os27000Belanja ?? 0)}`,
        maklumatTerkini: `RM ${formatRM(data.os27000Belanja)}`,
      });
    }

    if (
      data.os29000Belanja !== undefined &&
      Number(data.os29000Belanja) !== Number(target.os29000Belanja ?? 0)
    ) {
      diffItems.push({
        jenisPerubahan: 'OS29000 Belanja Sebenar',
        maklumatAsal: `RM ${formatRM(target.os29000Belanja ?? 0)}`,
        maklumatTerkini: `RM ${formatRM(data.os29000Belanja)}`,
      });
    }

    if (data.statusProgram !== undefined && data.statusProgram !== target.statusProgram) {
      diffItems.push({
        jenisPerubahan: 'Status Program',
        maklumatAsal: target.statusProgram,
        maklumatTerkini: data.statusProgram,
      });
    }

    if (
      data.namaProgram !== undefined &&
      data.namaProgram.toUpperCase() !== target.namaProgram.toUpperCase()
    ) {
      diffItems.push({
        jenisPerubahan: 'Nama Program',
        maklumatAsal: target.namaProgram,
        maklumatTerkini: data.namaProgram.toUpperCase(),
      });
    }

    if (
      data.kodProgram !== undefined &&
      data.kodProgram.toUpperCase() !== target.kodProgram.toUpperCase()
    ) {
      diffItems.push({
        jenisPerubahan: 'Kod Program',
        maklumatAsal: target.kodProgram,
        maklumatTerkini: data.kodProgram.toUpperCase(),
      });
    }

    if (data.jenisProgram !== undefined && data.jenisProgram !== target.jenisProgram) {
      diffItems.push({
        jenisPerubahan: 'Jenis Program',
        maklumatAsal: target.jenisProgram,
        maklumatTerkini: data.jenisProgram,
      });
    }

    const existingKluster = target.kluster || getKlusterForPusat(target.pusat) || '';
    const nextKlusterCandidate =
      data.kluster !== undefined
        ? data.kluster
        : data.pusat !== undefined
        ? getKlusterForPusat(data.pusat) || existingKluster
        : existingKluster;

    if (nextKlusterCandidate !== existingKluster && (data.kluster !== undefined || data.pusat !== undefined)) {
      diffItems.push({
        jenisPerubahan: 'Kluster',
        maklumatAsal: existingKluster || 'Tiada',
        maklumatTerkini: nextKlusterCandidate || 'Tiada',
      });
    }

    if (data.pusat !== undefined && data.pusat !== target.pusat) {
      diffItems.push({
        jenisPerubahan: 'Pusat',
        maklumatAsal: target.pusat,
        maklumatTerkini: data.pusat,
      });
    }

    if (data.jabatan !== undefined && data.jabatan !== target.jabatan) {
      diffItems.push({
        jenisPerubahan: 'Jabatan',
        maklumatAsal: target.jabatan,
        maklumatTerkini: data.jabatan,
      });
    }

    if (data.pengurusNama !== undefined && data.pengurusNama !== target.pengurusNama) {
      diffItems.push({
        jenisPerubahan: 'Pegawai Pengurus',
        maklumatAsal: target.pengurusNama,
        maklumatTerkini: data.pengurusNama,
      });
    }

    if (
      data.pengurusBersamaNama !== undefined &&
      data.pengurusBersamaNama !== (target.pengurusBersamaNama || '')
    ) {
      diffItems.push({
        jenisPerubahan: 'Pengurus Bersama',
        maklumatAsal: target.pengurusBersamaNama || 'Tiada',
        maklumatTerkini: data.pengurusBersamaNama || 'Tiada',
      });
    }

    if (
      data.urusSetiaNama !== undefined &&
      data.urusSetiaNama !== (target.urusSetiaNama || '')
    ) {
      diffItems.push({
        jenisPerubahan: 'Urus Setia',
        maklumatAsal: target.urusSetiaNama || 'Tiada',
        maklumatTerkini: data.urusSetiaNama || 'Tiada',
      });
    }

    if (data.catatan !== undefined && data.catatan !== (target.catatan || '')) {
      diffItems.push({
        jenisPerubahan: 'Catatan Tambahan',
        maklumatAsal: target.catatan || 'Tiada',
        maklumatTerkini: data.catatan || 'Tiada',
      });
    }

    const updatedItemsForSync: ProgramItem[] = [];
    const baseUpdated = sanitizeProgramExpenditure({
      ...target,
      ...data,
      kluster: nextKlusterCandidate || undefined,
      namaProgram: data.namaProgram !== undefined ? data.namaProgram.toUpperCase() : target.namaProgram,
      kodProgram: data.kodProgram !== undefined ? data.kodProgram.toUpperCase() : target.kodProgram,
    });

    if ((baseUpdated.statusProgram || '').trim().toUpperCase() === 'BATAL') {
      baseUpdated.os21000 = 0;
      baseUpdated.os24000 = 0;
      baseUpdated.os27000 = 0;
      baseUpdated.os29000 = 0;
      baseUpdated.jumlahRm = 0;
      baseUpdated.os21000Belanja = 0;
      baseUpdated.os24000Belanja = 0;
      baseUpdated.os27000Belanja = 0;
      baseUpdated.os29000Belanja = 0;
      baseUpdated.jumlahBelanjaRm = 0;
      baseUpdated.os21000Penjimatan = 0;
      baseUpdated.os24000Penjimatan = 0;
      baseUpdated.os27000Penjimatan = 0;
      baseUpdated.os29000Penjimatan = 0;
      baseUpdated.jumlahPenjimatanRm = 0;
    } else if (
      data.os21000 !== undefined ||
      data.os24000 !== undefined ||
      data.os27000 !== undefined ||
      data.os29000 !== undefined
    ) {
      baseUpdated.jumlahRm =
        (Number(baseUpdated.os21000) || 0) +
        (Number(baseUpdated.os24000) || 0) +
        (Number(baseUpdated.os27000) || 0) +
        (Number(baseUpdated.os29000) || 0);
    }

    if (diffItems.length > 0) {
      const now = new Date();
      const day = String(now.getDate()).padStart(2, '0');
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const year = now.getFullYear();
      const tarikhPindaan = `${day}/${month}/${year}`;
      const existingPindaan = target.rekodPindaan || [];
      const newPindaan: RekodPindaanBK04 = {
        noPindaan: existingPindaan.length + 1,
        tarikhPindaan,
        dikemaskiniOleh: currentUser.name || currentUser.id,
        perubahan: diffItems,
      };
      baseUpdated.rekodPindaan = [...existingPindaan, newPindaan];
    }

    setPrograms((prev) =>
      prev.map((p) => {
        if (p.id === id || getProgramDedupeKey(p) === targetDedupeKey) {
          const syncedItem: ProgramItem = { ...baseUpdated, id: p.id };
          updatedItemsForSync.push(syncedItem);
          return syncedItem;
        }
        return p;
      })
    );

    if (updatedItemsForSync.length > 0) {
      updatedItemsForSync.forEach((synced) => {
        updateDoc(doc(db, 'programs', synced.id), sanitizeData(synced)).catch((err) => {
          handleFirestoreError(err, { operation: OperationType.UPDATE, path: `programs/${synced.id}` });
          showNotification({
            type: 'error',
            title: 'Ralat Kemaskini Pangkalan Data',
            message: `Gagal mengemaskini rekod program "${target.namaProgram}" di pangkalan data Firestore: ${err?.message || 'Ralat sambungan.'}`,
          });
        });
      });
      logActivity({
        action_type: 'UPDATE',
        module_name: resolveModuleLabel(activeTab),
        activity_description: `Updated program "${target.namaProgram}" (${target.kodProgram})${
          diffItems.length > 0 ? ` [${diffItems.map((d) => d.jenisPerubahan).join(', ')}]` : ''
        }`,
        record_id: target.kodProgram || id,
        status: 'SUCCESS',
      });
    }

    return {
      success: true,
      message: `Maklumat program "${baseUpdated.namaProgram}" (${baseUpdated.kodProgram}) telah berjaya dikemaskini dan dicatatkan pada ruangan Rekod Perubahan Maklumat Program (BK04).`,
    };
  };

  const deleteProgram = (id: string): { success: boolean; message?: string } => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      logActivity({
        action_type: 'UNAUTHORIZED_ACCESS',
        module_name: 'Portal Admin',
        activity_description: `Unauthorized attempt to delete program "${id}"`,
        record_id: id,
        status: 'BLOCKED',
      });
      return {
        success: false,
        message: 'Akses ditolak. Super Admin sahaja yang dibenarkan memadam program.',
      };
    }

    const target = programs.find((p) => p.id === id) || rawPrograms.find((p) => p.id === id);
    const targetKey = target ? getProgramDedupeKey(target) : null;
    const idsToDelete = targetKey
      ? Array.from(
          new Set([
            id,
            ...rawPrograms.filter((p) => getProgramDedupeKey(p) === targetKey).map((p) => p.id),
          ])
        )
      : [id];
    const deleteSet = new Set(idsToDelete);

    setPrograms((prev) => prev.filter((p) => !deleteSet.has(p.id)));
    if (selectedProgram && deleteSet.has(selectedProgram.id)) {
      setSelectedProgram(null);
      setIsDetailOpen(false);
    }

    idsToDelete.forEach((delId) => {
      deleteDoc(doc(db, 'programs', delId)).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.DELETE, path: `programs/${delId}` });
      });
    });

    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted program "${target?.namaProgram || id}" (${target?.kodProgram || id})`,
      record_id: target?.kodProgram || id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const deleteMultiplePrograms = (ids: string[]): { success: boolean; message?: string; count?: number } => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      logActivity({
        action_type: 'UNAUTHORIZED_ACCESS',
        module_name: 'Portal Admin',
        activity_description: `Unauthorized attempt to bulk delete ${ids.length} programs`,
        record_id: `${ids.length} records`,
        status: 'BLOCKED',
      });
      return {
        success: false,
        message: 'Akses ditolak. Super Admin sahaja yang dibenarkan memadam program.',
      };
    }
    if (ids.length === 0) {
      return { success: false, message: 'Tiada program dipilih untuk dipadam.' };
    }

    const initialIdSet = new Set(ids);
    const targetKeys = new Set(
      rawPrograms
        .concat(programs)
        .filter((p) => initialIdSet.has(p.id))
        .map((p) => getProgramDedupeKey(p))
    );
    const expandedIds = Array.from(
      new Set([
        ...ids,
        ...rawPrograms.filter((p) => targetKeys.has(getProgramDedupeKey(p))).map((p) => p.id),
      ])
    );
    const idSet = new Set(expandedIds);

    setPrograms((prev) => prev.filter((p) => !idSet.has(p.id)));
    if (selectedProgram && idSet.has(selectedProgram.id)) {
      setSelectedProgram(null);
      setIsDetailOpen(false);
    }

    try {
      const chunkSize = 400;
      for (let i = 0; i < expandedIds.length; i += chunkSize) {
        const chunk = expandedIds.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach((delId) => {
          batch.delete(doc(db, 'programs', delId));
        });
        batch.commit().catch((err) => {
          handleFirestoreError(err, { operation: OperationType.DELETE, path: `programs/batch` });
        });
      }
    } catch (e) {
      console.warn('Batch delete firestore warning:', e);
    }

    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Bulk deleted ${ids.length} programs (${ids.length === programs.length ? 'SEMUA' : 'BATCH'})`,
      record_id: `${ids.length} records`,
      status: 'SUCCESS',
    });

    return { success: true, count: ids.length };
  };

  const importPrograms = (newPrograms: ProgramItem[], mode: 'replace' | 'merge'): { success: boolean; message?: string; count?: number } => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, message: 'Hanya Super Admin dibenarkan memuat naik data program.' };
    }
    if (!Array.isArray(newPrograms) || newPrograms.length === 0) {
      return { success: false, message: 'Format data tidak sah atau senarai program kosong.' };
    }

    const sanitized = newPrograms.map((p, idx) => {
      const id = p.id || `prog-${Date.now()}-${idx}`;
      return sanitizeProgramExpenditure({
        ...p,
        id,
        namaProgram: (p.namaProgram || '').toUpperCase(),
        kodProgram: (p.kodProgram || `PROG-${idx + 1}`).toUpperCase(),
      });
    });

    if (mode === 'replace') {
      setPrograms(sanitized);
    } else {
      setPrograms((prev) => {
        const existingMap = new Map(prev.map((p) => [p.id, p]));
        sanitized.forEach((p) => existingMap.set(p.id, p));
        return Array.from(existingMap.values());
      });
    }

    try {
      const chunkSize = 400;
      for (let i = 0; i < sanitized.length; i += chunkSize) {
        const chunk = sanitized.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach((p) => {
          batch.set(doc(db, 'programs', p.id), sanitizeData(p));
        });
        batch.commit().catch((err) => {
          handleFirestoreError(err, { operation: OperationType.UPDATE, path: `programs/import` });
        });
      }
    } catch (e) {
      console.warn('Batch import firestore warning:', e);
    }

    logActivity({
      action_type: mode === 'replace' ? 'REPLACE' : 'UPLOAD',
      module_name: 'Portal Admin',
      activity_description: `Imported ${sanitized.length} program records (Mode: ${mode === 'replace' ? 'Replace All' : 'Merge'})`,
      record_id: `${sanitized.length} records`,
      status: 'SUCCESS',
    });

    return { success: true, count: sanitized.length };
  };

  const resetToDefaultData = () => {
    setPrograms(INITIAL_PROGRAMS);
    setKlusterList(KLUSTER_LIST);
    setKlusterMap(KLUSTER_MAP);
    setPusatList(PUSAT_LIST);
    setJabatanMap(JABATAN_MAP);
    setPegawaiList(PEGAWAI_LIST);
    setSumberKewanganList(SUMBER_KEWANGAN_LIST);
    setStatusProgramList(STATUS_PROGRAM_LIST);
    setJenisProgramList(JENIS_PROGRAM_LIST);
    setJawatanList(DEFAULT_JAWATAN_LIST);
    setFasaPeruntukanList(INITIAL_FASA_PERUNTUKAN);
    setSubwaranList(INITIAL_SUBWARAN);
    localStorage.removeItem(STORAGE_PROGRAMS);
    localStorage.removeItem(STORAGE_MASTER + '_kluster');
    localStorage.removeItem(STORAGE_MASTER + '_kluster_map');
    localStorage.removeItem(STORAGE_MASTER + '_pusat');
    localStorage.removeItem(STORAGE_MASTER + '_jabatan');
    localStorage.removeItem(STORAGE_MASTER + '_pegawai');
    localStorage.removeItem(STORAGE_MASTER + '_sumber');
    localStorage.removeItem(STORAGE_MASTER + '_status');
    localStorage.removeItem(STORAGE_MASTER + '_jenis_program');
    localStorage.removeItem(STORAGE_MASTER + '_jawatan');
    localStorage.removeItem(STORAGE_PERUNTUKAN_FASA);
    localStorage.removeItem(STORAGE_SUBWARAN);
    // Bersihkan senarai program sepenuhnya tanpa sebarang data contoh
    setPrograms([]);
    try {
      localStorage.setItem(STORAGE_PROGRAMS, JSON.stringify([]));
    } catch {}
    resetFilters();

    // Pastikan master data kekal selaras
    try {
      syncMasterDataToFirestore({
        klusterList: KLUSTER_LIST,
        klusterMap: KLUSTER_MAP,
        pusatList: PUSAT_LIST,
        jabatanMap: JABATAN_MAP,
        sumberKewanganList: SUMBER_KEWANGAN_LIST,
        statusProgramList: STATUS_PROGRAM_LIST,
        jenisProgramList: JENIS_PROGRAM_LIST,
        jawatanList: DEFAULT_JAWATAN_LIST,
      });
    } catch {}
  };

  // Master Data CRUD functions (Super Admin Only)
  const addKluster = (namaKluster: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Kluster IAB.' };
    }
    const trimmed = namaKluster.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Kluster IAB yang sah.' };
    }
    if (klusterList.includes(trimmed)) {
      return { success: false, message: `Kluster IAB "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = [...klusterList, trimmed];
    const nextMap = { ...klusterMap, [trimmed]: klusterMap[trimmed] || [] };
    setKlusterList(nextList);
    setKlusterMap(nextMap);
    syncMasterDataToFirestore({ klusterList: nextList, klusterMap: nextMap });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Created Kluster IAB "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Kluster IAB "${trimmed}" telah berjaya didaftarkan.` };
  };

  const updateKluster = (oldKluster: string, newKluster: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Kluster IAB.' };
    }
    const trimmed = newKluster.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Kluster IAB yang sah.' };
    }
    if (oldKluster === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Kluster IAB "${trimmed}".` };
    }
    if (klusterList.includes(trimmed)) {
      return { success: false, message: `Kluster IAB "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = klusterList.map((k) => (k === oldKluster ? trimmed : k));
    const nextMap = { ...klusterMap };
    const pusats = nextMap[oldKluster] || [];
    delete nextMap[oldKluster];
    nextMap[trimmed] = Array.from(new Set([...(nextMap[trimmed] || []), ...pusats]));
    setKlusterList(nextList);
    setKlusterMap(nextMap);
    syncMasterDataToFirestore({ klusterList: nextList, klusterMap: nextMap });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Kluster IAB "${oldKluster}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Kluster IAB "${oldKluster}" berjaya dikemaskini kepada "${trimmed}".` };
  };

  const deleteKluster = (namaKluster: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Kluster IAB.' };
    }
    if (!klusterList.includes(namaKluster)) {
      return { success: false, message: `Kluster IAB "${namaKluster}" tidak ditemui.` };
    }
    const nextList = klusterList.filter((k) => k !== namaKluster);
    const nextMap = { ...klusterMap };
    delete nextMap[namaKluster];
    setKlusterList(nextList);
    setKlusterMap(nextMap);
    syncMasterDataToFirestore({ klusterList: nextList, klusterMap: nextMap });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Kluster IAB "${namaKluster}"`,
      record_id: namaKluster,
      status: 'SUCCESS',
    });
    return { success: true, message: `Kluster IAB "${namaKluster}" telah berjaya dipadam.` };
  };
  const addPegawai = (peg: Pegawai) => {
    setPegawaiList((prev) => [...prev, peg]);
    setDoc(doc(db, 'pegawai', peg.id), sanitizeData(peg)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.CREATE, path: `pegawai/${peg.id}` });
    });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Added Pegawai "${peg.nama}" (${peg.id})`,
      record_id: peg.id,
      status: 'SUCCESS',
    });
  };

  const updatePegawai = (id: string, updated: Partial<Pegawai>) => {
    setPegawaiList((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updated, label: `${p.id} (${updated.nama || p.nama})` } : p))
    );
    const existing = pegawaiList.find((p) => p.id === id);
    if (existing) {
      const merged = { ...existing, ...updated, label: `${existing.id} (${updated.nama || existing.nama})` };
      setDoc(doc(db, 'pegawai', id), sanitizeData(merged), { merge: true }).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.UPDATE, path: `pegawai/${id}` });
      });
    }
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Pegawai "${updated.nama || existing?.nama || id}" (${id})`,
      record_id: id,
      status: 'SUCCESS',
    });
  };

  const deletePegawai = (id: string) => {
    const pegToDelete = pegawaiList.find((p) => p.id === id);
    setPegawaiList((prev) => prev.filter((p) => p.id !== id));
    deleteDoc(doc(db, 'pegawai', id)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.DELETE, path: `pegawai/${id}` });
    });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Pegawai "${pegToDelete?.nama || id}" (${id})`,
      record_id: id,
      status: 'SUCCESS',
    });

    // REQUIREMENT: Bila delete data pegawai, data dalam Pengurusan ID Admin akan dihapuskan juga sekiranya sama/berkaitan.
    if (pegToDelete) {
      const relatedAdmins = adminUsers.filter((u) => {
        if (u.role === 'SUPER_ADMIN' || u.id.toUpperCase() === 'AMAN') return false;
        const idMatch = u.id.toUpperCase() === id.toUpperCase();
        const nameMatch = u.name.trim().toLowerCase() === pegToDelete.nama.trim().toLowerCase();
        return idMatch || nameMatch;
      });

      relatedAdmins.forEach((adm) => {
        deleteAdminUser(adm.id);
      });
    }
  };

  const addPusat = (namaPusat: string, kluster?: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Pusat.' };
    }
    const trimmed = namaPusat.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Pusat yang sah.' };
    }
    if (pusatList.includes(trimmed)) {
      return { success: false, message: `Pusat "${trimmed}" sudah wujud dalam senarai.` };
    }
    const targetKluster = (kluster || '').trim().toUpperCase();
    const nextList = [...pusatList, trimmed];
    const nextJabMap = jabatanMap[trimmed] ? jabatanMap : { ...jabatanMap, [trimmed]: [] };

    const nextKlusterMap = { ...klusterMap };
    if (targetKluster) {
      Object.keys(nextKlusterMap).forEach((k) => {
        nextKlusterMap[k] = (nextKlusterMap[k] || []).filter((p) => p !== trimmed);
      });
      nextKlusterMap[targetKluster] = Array.from(
        new Set([...(nextKlusterMap[targetKluster] || []), trimmed])
      );
    }

    setPusatList(nextList);
    setJabatanMap(nextJabMap);
    if (targetKluster) setKlusterMap(nextKlusterMap);
    syncMasterDataToFirestore({
      pusatList: nextList,
      jabatanMap: nextJabMap,
      ...(targetKluster ? { klusterMap: nextKlusterMap } : {}),
    });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Created Pusat "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Pusat "${trimmed}" telah berjaya didaftarkan.` };
  };

  const updatePusat = (oldPusat: string, newPusat: string, newKluster?: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Pusat.' };
    }
    const trimmed = newPusat.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Pusat yang sah.' };
    }
    const isNameChanged = oldPusat !== trimmed;
    if (isNameChanged && pusatList.includes(trimmed)) {
      return { success: false, message: `Pusat "${trimmed}" sudah wujud dalam senarai.` };
    }
    const targetKluster = (newKluster || '').trim().toUpperCase();

    const nextList = isNameChanged
      ? Array.from(new Set(pusatList.map((p) => (p === oldPusat ? trimmed : p))))
      : pusatList;

    const nextJabMap = { ...jabatanMap };
    if (isNameChanged) {
      const jabatans = nextJabMap[oldPusat] || [];
      delete nextJabMap[oldPusat];
      nextJabMap[trimmed] = Array.from(new Set([...(nextJabMap[trimmed] || []), ...jabatans]));
    }

    const nextKlusterMap = { ...klusterMap };
    if (targetKluster) {
      Object.keys(nextKlusterMap).forEach((k) => {
        nextKlusterMap[k] = (nextKlusterMap[k] || []).filter(
          (p) => p !== oldPusat && p !== trimmed
        );
      });
      nextKlusterMap[targetKluster] = Array.from(
        new Set([...(nextKlusterMap[targetKluster] || []), trimmed])
      );
    } else if (isNameChanged) {
      Object.keys(nextKlusterMap).forEach((k) => {
        nextKlusterMap[k] = (nextKlusterMap[k] || []).map((p) => (p === oldPusat ? trimmed : p));
      });
    }

    setPusatList(nextList);
    setJabatanMap(nextJabMap);
    setKlusterMap(nextKlusterMap);
    syncMasterDataToFirestore({
      pusatList: nextList,
      jabatanMap: nextJabMap,
      klusterMap: nextKlusterMap,
    });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Pusat "${oldPusat}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    if (isNameChanged) {
      setPrograms((prev) =>
        prev.map((p) => (p.pusat === oldPusat ? { ...p, pusat: trimmed } : p))
      );
      setPegawaiList((prev) =>
        prev.map((peg) => (peg.pusat === oldPusat ? { ...peg, pusat: trimmed } : peg))
      );
    }
    return { success: true, message: `Maklumat Pusat "${trimmed}" telah berjaya dikemaskini.` };
  };

  const deletePusat = (pusat: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Pusat.' };
    }
    if (!pusatList.includes(pusat)) {
      return { success: false, message: `Pusat "${pusat}" tidak ditemui.` };
    }
    const nextList = pusatList.filter((p) => p !== pusat);
    const nextMap = { ...jabatanMap };
    delete nextMap[pusat];
    const nextKlusterMap = { ...klusterMap };
    Object.keys(nextKlusterMap).forEach((k) => {
      nextKlusterMap[k] = (nextKlusterMap[k] || []).filter((p) => p !== pusat);
    });
    setPusatList(nextList);
    setJabatanMap(nextMap);
    setKlusterMap(nextKlusterMap);
    syncMasterDataToFirestore({
      pusatList: nextList,
      jabatanMap: nextMap,
      klusterMap: nextKlusterMap,
    });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Pusat "${pusat}"`,
      record_id: pusat,
      status: 'SUCCESS',
    });
    return { success: true, message: `Pusat "${pusat}" telah berjaya dipadam.` };
  };

  const addJabatan = (pusat: string, namaJabatan: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Jabatan.' };
    }
    if (!pusat.trim()) {
      return { success: false, message: 'Sila pilih Pusat Induk terlebih dahulu.' };
    }
    const trimmed = namaJabatan.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jabatan yang sah.' };
    }
    const existing = jabatanMap[pusat] || [];
    if (existing.includes(trimmed)) {
      return { success: false, message: `Jabatan "${trimmed}" sudah wujud di bawah "${pusat}".` };
    }
    const nextMap = { ...jabatanMap, [pusat]: [...existing, trimmed] };
    setJabatanMap(nextMap);
    syncMasterDataToFirestore({ jabatanMap: nextMap });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Created Jabatan "${trimmed}" under "${pusat}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jabatan "${trimmed}" berjaya didaftarkan di bawah "${pusat}".` };
  };

  const updateJabatan = (pusat: string, oldJabatan: string, newJabatan: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Jabatan.' };
    }
    const trimmed = newJabatan.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jabatan yang sah.' };
    }
    if (oldJabatan === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Jabatan "${trimmed}".` };
    }
    const list = jabatanMap[pusat] || [];
    if (list.includes(trimmed)) {
      return { success: false, message: `Jabatan "${trimmed}" sudah wujud di bawah "${pusat}".` };
    }
    const nextMap = {
      ...jabatanMap,
      [pusat]: list.map((j) => (j === oldJabatan ? trimmed : j)),
    };
    setJabatanMap(nextMap);
    syncMasterDataToFirestore({ jabatanMap: nextMap });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Jabatan "${oldJabatan}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    setPrograms((prev) =>
      prev.map((p) => (p.jabatan === oldJabatan ? { ...p, jabatan: trimmed } : p))
    );
    return { success: true, message: `Jabatan "${oldJabatan}" berjaya dikemaskini kepada "${trimmed}".` };
  };

  const deleteJabatan = (pusat: string, namaJabatan: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Jabatan.' };
    }
    const list = jabatanMap[pusat] || [];
    if (!list.includes(namaJabatan)) {
      return { success: false, message: `Jabatan "${namaJabatan}" tidak ditemui di bawah "${pusat}".` };
    }
    const nextMap = {
      ...jabatanMap,
      [pusat]: list.filter((j) => j !== namaJabatan),
    };
    setJabatanMap(nextMap);
    syncMasterDataToFirestore({ jabatanMap: nextMap });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Jabatan "${namaJabatan}" from "${pusat}"`,
      record_id: namaJabatan,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jabatan "${namaJabatan}" telah berjaya dipadam.` };
  };

  const addSumberKewangan = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Sumber Kewangan.' };
    }
    const trimmed = nama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Sumber Kewangan yang sah.' };
    }
    if (sumberKewanganList.includes(trimmed)) {
      return { success: false, message: `Sumber Kewangan "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = [...sumberKewanganList, trimmed];
    setSumberKewanganList(nextList);
    syncMasterDataToFirestore({ sumberKewanganList: nextList });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Added Sumber Kewangan "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Sumber Kewangan "${trimmed}" telah berjaya didaftarkan.` };
  };

  const updateSumberKewangan = (oldNama: string, newNama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Sumber Kewangan.' };
    }
    const trimmed = newNama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Sumber Kewangan yang sah.' };
    }
    if (oldNama === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Sumber Kewangan "${trimmed}".` };
    }
    if (sumberKewanganList.includes(trimmed)) {
      return { success: false, message: `Sumber Kewangan "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = sumberKewanganList.map((s) => (s === oldNama ? trimmed : s));
    setSumberKewanganList(nextList);
    syncMasterDataToFirestore({ sumberKewanganList: nextList });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Sumber Kewangan "${oldNama}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    setPrograms((prev) =>
      prev.map((p) => (p.sumberKewangan === oldNama ? { ...p, sumberKewangan: trimmed } : p))
    );
    return { success: true, message: `Sumber Kewangan "${oldNama}" berjaya dikemaskini kepada "${trimmed}".` };
  };

  const deleteSumberKewangan = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Sumber Kewangan.' };
    }
    if (!sumberKewanganList.includes(nama)) {
      return { success: false, message: `Sumber Kewangan "${nama}" tidak ditemui.` };
    }
    const nextList = sumberKewanganList.filter((s) => s !== nama);
    setSumberKewanganList(nextList);
    syncMasterDataToFirestore({ sumberKewanganList: nextList });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Sumber Kewangan "${nama}"`,
      record_id: nama,
      status: 'SUCCESS',
    });
    return { success: true, message: `Sumber Kewangan "${nama}" telah berjaya dipadam.` };
  };

  const addStatusProgram = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Status Program.' };
    }
    const trimmed = nama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Status Program yang sah.' };
    }
    if (statusProgramList.includes(trimmed)) {
      return { success: false, message: `Status Program "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = [...statusProgramList, trimmed];
    setStatusProgramList(nextList);
    syncMasterDataToFirestore({ statusProgramList: nextList });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Added Status Program "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Status Program "${trimmed}" telah berjaya didaftarkan.` };
  };

  const updateStatusProgram = (oldNama: string, newNama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Status Program.' };
    }
    const trimmed = newNama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Status Program yang sah.' };
    }
    if (oldNama === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Status Program "${trimmed}".` };
    }
    if (statusProgramList.includes(trimmed)) {
      return { success: false, message: `Status Program "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = statusProgramList.map((s) => (s === oldNama ? trimmed : s));
    setStatusProgramList(nextList);
    syncMasterDataToFirestore({ statusProgramList: nextList });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Status Program "${oldNama}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    setPrograms((prev) =>
      prev.map((p) => (p.statusProgram === oldNama ? { ...p, statusProgram: trimmed } : p))
    );
    return { success: true, message: `Status Program "${oldNama}" berjaya dikemaskini kepada "${trimmed}".` };
  };

  const deleteStatusProgram = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Status Program.' };
    }
    if (!statusProgramList.includes(nama)) {
      return { success: false, message: `Status Program "${nama}" tidak ditemui.` };
    }
    const nextList = statusProgramList.filter((s) => s !== nama);
    setStatusProgramList(nextList);
    syncMasterDataToFirestore({ statusProgramList: nextList });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Status Program "${nama}"`,
      record_id: nama,
      status: 'SUCCESS',
    });
    return { success: true, message: `Status Program "${nama}" telah berjaya dipadam.` };
  };

  const addJenisProgram = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Jenis Program.' };
    }
    const trimmed = nama.trim();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jenis Program yang sah.' };
    }
    if (jenisProgramList.some((jp) => jp.trim().toLowerCase() === trimmed.toLowerCase())) {
      return { success: false, message: `Jenis Program "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = [...jenisProgramList, trimmed];
    setJenisProgramList(nextList);
    syncMasterDataToFirestore({ jenisProgramList: nextList });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Added Jenis Program "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jenis Program "${trimmed}" telah berjaya didaftarkan dan dikemaskini ke semua halaman berkaitan.` };
  };

  const updateJenisProgram = (oldNama: string, newNama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Jenis Program.' };
    }
    const trimmed = newNama.trim();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jenis Program yang sah.' };
    }
    if (oldNama === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Jenis Program "${trimmed}".` };
    }
    const duplicate = jenisProgramList.some(
      (jp) => jp !== oldNama && jp.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      return { success: false, message: `Jenis Program "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = jenisProgramList.map((jp) => (jp === oldNama ? trimmed : jp));
    setJenisProgramList(nextList);
    syncMasterDataToFirestore({ jenisProgramList: nextList });

    const oldLower = oldNama.trim().toLowerCase();
    const affectedProgramIds = rawPrograms
      .filter((p) => (p.jenisProgram || '').trim().toLowerCase() === oldLower)
      .map((p) => p.id);

    if (affectedProgramIds.length > 0) {
      setPrograms((prev) =>
        prev.map((p) =>
          (p.jenisProgram || '').trim().toLowerCase() === oldLower
            ? { ...p, jenisProgram: trimmed }
            : p
        )
      );
      setSelectedProgram((prev) =>
        prev && (prev.jenisProgram || '').trim().toLowerCase() === oldLower
          ? { ...prev, jenisProgram: trimmed }
          : prev
      );
      // Persist cascaded update to Firestore programs in chunks of 400
      for (let i = 0; i < affectedProgramIds.length; i += 400) {
        const chunk = affectedProgramIds.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((pid) => {
          batch.update(doc(db, 'programs', pid), { jenisProgram: trimmed });
        });
        batch.commit().catch((err) => {
          handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'programs' });
        });
      }
    }

    setFilters((prev) =>
      (prev.jenisProgram || '').trim().toLowerCase() === oldLower
        ? { ...prev, jenisProgram: trimmed }
        : prev
    );

    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Jenis Program "${oldNama}" -> "${trimmed}" (${affectedProgramIds.length} programs synced)`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    return {
      success: true,
      message:
        affectedProgramIds.length > 0
          ? `Jenis Program "${oldNama}" berjaya dikemaskini kepada "${trimmed}" dan diselaraskan ke ${affectedProgramIds.length} rekod program di semua halaman.`
          : `Jenis Program "${oldNama}" berjaya dikemaskini kepada "${trimmed}" di semua halaman berkaitan.`,
    };
  };

  const deleteJenisProgram = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Jenis Program.' };
    }
    if (!jenisProgramList.includes(nama)) {
      return { success: false, message: `Jenis Program "${nama}" tidak ditemui.` };
    }
    const nextList = jenisProgramList.filter((jp) => jp !== nama);
    setJenisProgramList(nextList);
    syncMasterDataToFirestore({ jenisProgramList: nextList });
    setFilters((prev) =>
      (prev.jenisProgram || '').trim().toLowerCase() === nama.trim().toLowerCase()
        ? { ...prev, jenisProgram: '' }
        : prev
    );
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Jenis Program "${nama}"`,
      record_id: nama,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jenis Program "${nama}" telah berjaya dipadam daripada senarai Data Induk.` };
  };

  const addJawatan = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan menambah Jawatan.' };
    }
    const trimmed = nama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jawatan yang sah.' };
    }
    if (jawatanList.includes(trimmed)) {
      return { success: false, message: `Jawatan "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = [...jawatanList, trimmed];
    setJawatanList(nextList);
    syncMasterDataToFirestore({ jawatanList: nextList });
    logActivity({
      action_type: 'CREATE',
      module_name: 'Portal Admin',
      activity_description: `Added Jawatan "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jawatan "${trimmed}" telah berjaya didaftarkan.` };
  };

  const updateJawatan = (oldNama: string, newNama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan mengemaskini Jawatan.' };
    }
    const trimmed = newNama.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'Sila masukkan nama Jawatan yang sah.' };
    }
    if (oldNama === trimmed) {
      return { success: true, message: `Tiada perubahan dibuat pada Jawatan "${trimmed}".` };
    }
    if (jawatanList.includes(trimmed)) {
      return { success: false, message: `Jawatan "${trimmed}" sudah wujud dalam senarai.` };
    }
    const nextList = jawatanList.map((j) => (j === oldNama ? trimmed : j));
    setJawatanList(nextList);
    syncMasterDataToFirestore({ jawatanList: nextList });
    logActivity({
      action_type: 'UPDATE',
      module_name: 'Portal Admin',
      activity_description: `Updated Jawatan "${oldNama}" -> "${trimmed}"`,
      record_id: trimmed,
      status: 'SUCCESS',
    });

    setPegawaiList((prev) =>
      prev.map((p) => (p.jawatan === oldNama ? { ...p, jawatan: trimmed } : p))
    );
    return { success: true, message: `Jawatan "${oldNama}" berjaya dikemaskini kepada "${trimmed}".` };
  };

  const deleteJawatan = (nama: string): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Akses ditolak. Hanya Super Admin dibenarkan memadam Jawatan.' };
    }
    if (!jawatanList.includes(nama)) {
      return { success: false, message: `Jawatan "${nama}" tidak ditemui.` };
    }
    const nextList = jawatanList.filter((j) => j !== nama);
    setJawatanList(nextList);
    syncMasterDataToFirestore({ jawatanList: nextList });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Portal Admin',
      activity_description: `Deleted Jawatan "${nama}"`,
      record_id: nama,
      status: 'SUCCESS',
    });
    return { success: true, message: `Jawatan "${nama}" telah berjaya dipadam.` };
  };

  // Bulk Import Master Data Functions (Super Admin)
  const importPegawaiBulk = (items: Partial<Pegawai>[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, updated: 0, message: 'Hanya Super Admin dibenarkan mengimport data pegawai.' };
    }
    const valid = items.filter((it) => it.nama && it.nama.trim());
    if (valid.length === 0) {
      return { success: false, added: 0, updated: 0, message: 'Tiada rekod nama pegawai yang sah ditemui.' };
    }

    let maxNum = 0;
    pegawaiList.forEach((p) => {
      const m = (p.id || '').match(/(\d+)/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    });

    const nextMap = new Map<string, Pegawai>(pegawaiList.map((p) => [p.id.toUpperCase(), p]));
    const changedRecords: Pegawai[] = [];
    let added = 0;
    let updated = 0;

    valid.forEach((raw) => {
      const cleanNama = (raw.nama || '').trim().toUpperCase();
      let candidateId = (raw.id || '').trim().toUpperCase();
      const pegMatch = candidateId.match(/Pegawai\s*(\d+)/i);
      if (pegMatch) {
        candidateId = `IAB${String(pegMatch[1]).padStart(3, '0')}`;
      }

      const existingById = candidateId ? nextMap.get(candidateId) : undefined;
      const existingByName = !existingById
        ? Array.from(nextMap.values()).find((p) => p.nama.trim().toUpperCase() === cleanNama)
        : undefined;

      const targetExisting = existingById || existingByName;
      if (targetExisting) {
        const merged: Pegawai = {
          ...targetExisting,
          nama: cleanNama,
          pusat: (raw.pusat !== undefined ? raw.pusat : targetExisting.pusat || '').trim().toUpperCase(),
          jabatan: (raw.jabatan !== undefined ? raw.jabatan : targetExisting.jabatan || '').trim().toUpperCase(),
          jawatan: (raw.jawatan !== undefined ? raw.jawatan : targetExisting.jawatan || 'PENSYARAH').trim().toUpperCase(),
          emel: (raw.emel !== undefined ? raw.emel : targetExisting.emel || '').trim().toLowerCase(),
          noHp: (raw.noHp !== undefined ? raw.noHp : targetExisting.noHp || '').trim(),
          label: `${targetExisting.id} (${cleanNama})`,
        };
        nextMap.set(targetExisting.id.toUpperCase(), merged);
        changedRecords.push(merged);
        updated++;
      } else {
        let newId = candidateId;
        if (!newId || nextMap.has(newId)) {
          maxNum += 1;
          newId = `IAB${String(maxNum).padStart(3, '0')}`;
          while (nextMap.has(newId)) {
            maxNum += 1;
            newId = `IAB${String(maxNum).padStart(3, '0')}`;
          }
        } else {
          const m = newId.match(/(\d+)/);
          if (m) {
            const n = parseInt(m[1], 10);
            if (!isNaN(n) && n > maxNum) maxNum = n;
          }
        }
        const created: Pegawai = {
          id: newId,
          nama: cleanNama,
          pusat: (raw.pusat || pusatList[0] || 'TIDAK BERKENAAN').trim().toUpperCase(),
          jabatan: (raw.jabatan || 'TIDAK BERKENAAN').trim().toUpperCase(),
          jawatan: (raw.jawatan || jawatanList[0] || 'PENSYARAH').trim().toUpperCase(),
          emel: (raw.emel || '').trim().toLowerCase(),
          noHp: (raw.noHp || '').trim(),
          label: `${newId} (${cleanNama})`,
        };
        nextMap.set(newId.toUpperCase(), created);
        changedRecords.push(created);
        added++;
      }
    });

    const nextList = Array.from(nextMap.values());
    setPegawaiList(nextList);

    try {
      const chunkSize = 400;
      for (let i = 0; i < changedRecords.length; i += chunkSize) {
        const chunk = changedRecords.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach((p) => {
          batch.set(doc(db, 'pegawai', p.id), sanitizeData(p));
        });
        batch.commit().catch((err) => {
          handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'pegawai/import' });
        });
      }
    } catch {}

    logActivity({
      action_type: 'UPLOAD',
      module_name: 'Portal Admin',
      activity_description: `Bulk imported Pegawai (${added} added, ${updated} updated)`,
      record_id: `${added + updated} records`,
      status: 'SUCCESS',
    });

    return { success: true, added, updated };
  };

  const importKlusterBulk = (items: string[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport Kluster IAB.' };
    }
    const cleaned = Array.from(new Set(items.map((x) => x.trim().toUpperCase()).filter(Boolean)));
    if (cleaned.length === 0) {
      return { success: false, added: 0, message: 'Tiada nama Kluster yang sah ditemui.' };
    }
    const nextList = [...klusterList];
    const nextMap = { ...klusterMap };
    let added = 0;
    cleaned.forEach((k) => {
      if (!nextList.includes(k)) {
        nextList.push(k);
        if (!nextMap[k]) nextMap[k] = [];
        added++;
      }
    });
    if (added > 0) {
      setKlusterList(nextList);
      setKlusterMap(nextMap);
      syncMasterDataToFirestore({ klusterList: nextList, klusterMap: nextMap });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Kluster IAB records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importPusatBulk = (items: Array<string | { pusat: string; kluster?: string }>) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport senarai Pusat.' };
    }
    const normalized = items
      .map((item) =>
        typeof item === 'string'
          ? { pusat: item.trim().toUpperCase(), kluster: '' }
          : {
              pusat: (item.pusat || '').trim().toUpperCase(),
              kluster: (item.kluster || '').trim().toUpperCase(),
            }
      )
      .filter((x) => Boolean(x.pusat));

    if (normalized.length === 0) {
      return { success: false, added: 0, message: 'Tiada nama Pusat yang sah ditemui.' };
    }

    const nextList = [...pusatList];
    const nextMap = { ...jabatanMap };
    const nextKlusterList = [...klusterList];
    const nextKlusterMap = { ...klusterMap };
    let added = 0;
    let klusterChanged = false;

    normalized.forEach(({ pusat: p, kluster: k }) => {
      if (!nextList.includes(p)) {
        nextList.push(p);
        if (!nextMap[p]) nextMap[p] = [];
        added++;
      }
      if (k) {
        if (!nextKlusterList.includes(k)) nextKlusterList.push(k);
        Object.keys(nextKlusterMap).forEach((existingK) => {
          nextKlusterMap[existingK] = (nextKlusterMap[existingK] || []).filter((x) => x !== p);
        });
        nextKlusterMap[k] = Array.from(new Set([...(nextKlusterMap[k] || []), p]));
        klusterChanged = true;
      }
    });
    if (added > 0 || klusterChanged) {
      setPusatList(nextList);
      setJabatanMap(nextMap);
      if (klusterChanged) {
        setKlusterList(nextKlusterList);
        setKlusterMap(nextKlusterMap);
      }
      syncMasterDataToFirestore({
        pusatList: nextList,
        jabatanMap: nextMap,
        ...(klusterChanged ? { klusterList: nextKlusterList, klusterMap: nextKlusterMap } : {}),
      });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Pusat records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importJabatanBulk = (entries: Array<{ pusat?: string; jabatan: string; kluster?: string }>, defaultPusat?: string) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport senarai Jabatan.' };
    }
    const nextPusatList = [...pusatList];
    const nextMap = { ...jabatanMap };
    const nextKlusterList = [...klusterList];
    const nextKlusterMap = { ...klusterMap };
    let added = 0;
    let pusatAdded = false;
    let klusterChanged = false;

    entries.forEach((entry) => {
      const jab = (entry.jabatan || '').trim().toUpperCase();
      const pus = (entry.pusat || defaultPusat || pusatList[0] || '').trim().toUpperCase();
      const klu = (entry.kluster || '').trim().toUpperCase();
      if (!jab || !pus) return;
      if (!nextPusatList.includes(pus)) {
        nextPusatList.push(pus);
        pusatAdded = true;
      }
      if (klu) {
        if (!nextKlusterList.includes(klu)) nextKlusterList.push(klu);
        if (!(nextKlusterMap[klu] || []).includes(pus)) {
          nextKlusterMap[klu] = Array.from(new Set([...(nextKlusterMap[klu] || []), pus]));
          klusterChanged = true;
        }
      }
      const existing = nextMap[pus] || [];
      if (!existing.includes(jab)) {
        nextMap[pus] = [...existing, jab];
        added++;
      }
    });

    if (added > 0 || pusatAdded || klusterChanged) {
      if (pusatAdded) setPusatList(nextPusatList);
      setJabatanMap(nextMap);
      if (klusterChanged) {
        setKlusterList(nextKlusterList);
        setKlusterMap(nextKlusterMap);
      }
      syncMasterDataToFirestore({
        ...(pusatAdded ? { pusatList: nextPusatList } : {}),
        ...(klusterChanged ? { klusterList: nextKlusterList, klusterMap: nextKlusterMap } : {}),
        jabatanMap: nextMap,
      });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Jabatan records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importSumberKewanganBulk = (items: string[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport Sumber Kewangan.' };
    }
    const cleaned = Array.from(new Set(items.map((x) => x.trim().toUpperCase()).filter(Boolean)));
    if (cleaned.length === 0) {
      return { success: false, added: 0, message: 'Tiada Sumber Kewangan yang sah ditemui.' };
    }
    const nextList = [...sumberKewanganList];
    let added = 0;
    cleaned.forEach((s) => {
      if (!nextList.includes(s)) {
        nextList.push(s);
        added++;
      }
    });
    if (added > 0) {
      setSumberKewanganList(nextList);
      syncMasterDataToFirestore({ sumberKewanganList: nextList });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Sumber Kewangan records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importStatusProgramBulk = (items: string[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport Status Program.' };
    }
    const cleaned = Array.from(new Set(items.map((x) => x.trim().toUpperCase()).filter(Boolean)));
    if (cleaned.length === 0) {
      return { success: false, added: 0, message: 'Tiada Status Program yang sah ditemui.' };
    }
    const nextList = [...statusProgramList];
    let added = 0;
    cleaned.forEach((st) => {
      if (!nextList.includes(st)) {
        nextList.push(st);
        added++;
      }
    });
    if (added > 0) {
      setStatusProgramList(nextList);
      syncMasterDataToFirestore({ statusProgramList: nextList });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Status Program records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importJenisProgramBulk = (items: string[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport Jenis Program.' };
    }
    const seen = new Set(jenisProgramList.map((j) => j.trim().toLowerCase()));
    const nextList = [...jenisProgramList];
    let added = 0;
    items.forEach((raw) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        nextList.push(trimmed);
        added++;
      }
    });
    if (nextList.length === jenisProgramList.length && items.length === 0) {
      return { success: false, added: 0, message: 'Tiada Jenis Program yang sah ditemui.' };
    }
    if (added > 0) {
      setJenisProgramList(nextList);
      syncMasterDataToFirestore({ jenisProgramList: nextList });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Jenis Program records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  const importJawatanBulk = (items: string[]) => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { success: false, added: 0, message: 'Hanya Super Admin dibenarkan mengimport Jawatan.' };
    }
    const cleaned = Array.from(new Set(items.map((x) => x.trim().toUpperCase()).filter(Boolean)));
    if (cleaned.length === 0) {
      return { success: false, added: 0, message: 'Tiada Jawatan yang sah ditemui.' };
    }
    const nextList = [...jawatanList];
    let added = 0;
    cleaned.forEach((j) => {
      if (!nextList.includes(j)) {
        nextList.push(j);
        added++;
      }
    });
    if (added > 0) {
      setJawatanList(nextList);
      syncMasterDataToFirestore({ jawatanList: nextList });
      logActivity({
        action_type: 'UPLOAD',
        module_name: 'Portal Admin',
        activity_description: `Bulk imported ${added} Jawatan records`,
        record_id: `${added} records`,
        status: 'SUCCESS',
      });
    }
    return { success: true, added };
  };

  // Peruntukan Fasa CRUD Functions (Super Admin or Page Peruntukan Edit Permission)
  const updateFasaPeruntukan = (
    fasaId: string,
    allocations: Record<string, OsAllocation>,
    pusatAllocations?: Record<string, Record<string, OsAllocation>>
  ): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('PERUNTUKAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk mengemaskini peruntukan fasa.' };
    }

    const nextList = fasaPeruntukanList.map((f) =>
      f.id === fasaId
        ? {
            ...f,
            tahun: getFasaYear(f),
            allocations,
            ...(pusatAllocations !== undefined ? { pusatAllocations } : {}),
            updatedAt: new Date().toISOString().slice(0, 10),
          }
        : f
    );

    setFasaPeruntukanList(nextList);
    try {
      localStorage.setItem(STORAGE_PERUNTUKAN_FASA, JSON.stringify(nextList));
      const docRef = doc(db, 'master_data', 'peruntukan_fasa');
      setDoc(docRef, { list: nextList.map((item) => sanitizeData(item)) }, { merge: true }).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'master_data/peruntukan_fasa' });
      });
    } catch {}

    logActivity({
      action_type: 'UPDATE',
      module_name: 'Peruntukan',
      activity_description: `Updated Fasa Peruntukan allocations (${fasaId})`,
      record_id: fasaId,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const addFasaPeruntukan = (namaFasa?: string, tahun?: number): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('PERUNTUKAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk menambah fasa peruntukan.' };
    }

    const targetYear = typeof tahun === 'number' && Number.isFinite(tahun) ? tahun : selectedFinanceYear;
    const sameYearCount = fasaPeruntukanList.filter((f) => getFasaYear(f) === targetYear).length;
    const nextNum = sameYearCount + 1;
    const newId = `fasa_${Date.now()}`;
    const newName = (namaFasa || `PERUNTUKAN FASA ${nextNum}`).toUpperCase();

    const initialAlloc: Record<string, OsAllocation> = {};
    sumberKewanganList.forEach((sk) => {
      initialAlloc[sk] = { os21000: 0, os24000: 0, os27000: 0, os29000: 0 };
    });

    const newFasa: FasaPeruntukanRecord = {
      id: newId,
      nama: newName,
      tahun: targetYear,
      allocations: initialAlloc,
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    const nextList = [...fasaPeruntukanList, newFasa];
    setFasaPeruntukanList(nextList);
    try {
      localStorage.setItem(STORAGE_PERUNTUKAN_FASA, JSON.stringify(nextList));
      const docRef = doc(db, 'master_data', 'peruntukan_fasa');
      setDoc(docRef, { list: nextList.map((item) => sanitizeData(item)) }, { merge: true }).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'master_data/peruntukan_fasa' });
      });
    } catch {}

    logActivity({
      action_type: 'CREATE',
      module_name: 'Peruntukan',
      activity_description: `Created new Fasa Peruntukan "${newName}" (${targetYear})`,
      record_id: newId,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const deleteFasaPeruntukan = (fasaId: string): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('PERUNTUKAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk memadam fasa peruntukan.' };
    }

    const nextList = fasaPeruntukanList.filter((f) => f.id !== fasaId);
    setFasaPeruntukanList(nextList);
    try {
      localStorage.setItem(STORAGE_PERUNTUKAN_FASA, JSON.stringify(nextList));
      const docRef = doc(db, 'master_data', 'peruntukan_fasa');
      setDoc(docRef, { list: nextList.map((item) => sanitizeData(item)) }, { merge: true }).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.UPDATE, path: 'master_data/peruntukan_fasa' });
      });
    } catch {}

    logActivity({
      action_type: 'DELETE',
      module_name: 'Peruntukan',
      activity_description: `Deleted Fasa Peruntukan "${fasaId}"`,
      record_id: fasaId,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  // Subwaran CRUD Functions (Super Admin or Page Subwaran Edit Permission)
  const addSubwaran = (
    record: Omit<SubwaranRecord, 'id'>
  ): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('SUBWARAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk mendaftar subwaran.' };
    }

    const newId = `sub-${Date.now()}`;
    const os21 = Number(record.os21000) || 0;
    const os24 = Number(record.os24000) || 0;
    const os27 = Number(record.os27000) || 0;
    const os29 = Number(record.os29000) || 0;
    const resolvedYear =
      record.tarikhSubWaran && /^\d{4}/.test(record.tarikhSubWaran)
        ? Number(record.tarikhSubWaran.slice(0, 4))
        : (typeof record.tahun === 'number' ? record.tahun : selectedFinanceYear);

    const newRecord: SubwaranRecord = {
      ...record,
      id: newId,
      tahun: resolvedYear,
      os21000: os21,
      os24000: os24,
      os27000: os27,
      os29000: os29,
      jumlah: os21 + os24 + os27 + os29,
      namaProgram: record.namaProgram.toUpperCase(),
      createdAt: new Date().toISOString().slice(0, 10),
    };

    const nextList = [newRecord, ...subwaranList];
    setSubwaranList(nextList);
    try {
      localStorage.setItem(STORAGE_SUBWARAN, JSON.stringify(nextList));
      const docRef = doc(db, 'subwaran', newId);
      setDoc(docRef, sanitizeData(newRecord)).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.CREATE, path: `subwaran/${newId}` });
      });
    } catch {}

    logActivity({
      action_type: 'CREATE',
      module_name: 'Subwaran',
      activity_description: `Created subwaran "${newRecord.namaProgram}" for PTJ ${newRecord.namaPtj} (${resolvedYear}, RM ${formatRM(newRecord.jumlah)})`,
      record_id: newId,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const updateSubwaran = (
    id: string,
    updated: Partial<SubwaranRecord>
  ): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('SUBWARAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk mengemaskini subwaran.' };
    }

    let modified: SubwaranRecord | null = null;
    const nextList = subwaranList.map((s) => {
      if (s.id === id) {
        const os21 = updated.os21000 !== undefined ? Number(updated.os21000) : s.os21000;
        const os24 = updated.os24000 !== undefined ? Number(updated.os24000) : s.os24000;
        const os27 = updated.os27000 !== undefined ? Number(updated.os27000) : s.os27000;
        const os29 = updated.os29000 !== undefined ? Number(updated.os29000) : s.os29000;
        const nextTarikh = updated.tarikhSubWaran !== undefined ? updated.tarikhSubWaran : s.tarikhSubWaran;
        const resolvedYear =
          nextTarikh && /^\d{4}/.test(nextTarikh)
            ? Number(nextTarikh.slice(0, 4))
            : (updated.tahun ?? getSubwaranYear(s));
        const merged: SubwaranRecord = {
          ...s,
          ...updated,
          tahun: resolvedYear,
          os21000: os21,
          os24000: os24,
          os27000: os27,
          os29000: os29,
          jumlah: os21 + os24 + os27 + os29,
          namaProgram: updated.namaProgram !== undefined ? updated.namaProgram.toUpperCase() : s.namaProgram,
        };
        modified = merged;
        return merged;
      }
      return s;
    });

    setSubwaranList(nextList);
    try {
      localStorage.setItem(STORAGE_SUBWARAN, JSON.stringify(nextList));
      if (modified) {
        const docRef = doc(db, 'subwaran', id);
        updateDoc(docRef, sanitizeData(modified)).catch(() => {});
      }
    } catch {}

    logActivity({
      action_type: 'UPDATE',
      module_name: 'Subwaran',
      activity_description: `Updated subwaran record (${id})`,
      record_id: id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  const deleteSubwaran = (id: string): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !canEditPage('SUBWARAN'))) {
      return { success: false, message: 'Mod Paparan Sahaja: Kebenaran Edit diperlukan untuk memadam subwaran.' };
    }

    const nextList = subwaranList.filter((s) => s.id !== id);
    setSubwaranList(nextList);
    try {
      localStorage.setItem(STORAGE_SUBWARAN, JSON.stringify(nextList));
      const docRef = doc(db, 'subwaran', id);
      deleteDoc(docRef).catch(() => {});
    } catch {}

    logActivity({
      action_type: 'DELETE',
      module_name: 'Subwaran',
      activity_description: `Deleted subwaran record (${id})`,
      record_id: id,
      status: 'SUCCESS',
    });

    return { success: true };
  };

  // Pusat -> Jabatan Allocation, Pullback (TARIK/PULANGKAN) & Messaging
  const addJabatanAllocationsBatch = (
    entries: Array<{
      pusat: string;
      jabatan: string;
      tahun: number;
      tarikh: string;
      os21000: number;
      os24000: number;
      os27000: number;
      os29000: number;
      catatan?: string;
    }>
  ): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk untuk membuat agihan kepada jabatan.' };
    }
    const isKetuaPusatUser = currentUser.levelId === 'KETUA_PUSAT' && canEditPage('PUSAT');
    if (!isSuperAdmin && !isKetuaPusatUser) {
      return {
        success: false,
        message: 'Akses ditolak. Hanya Ketua Pusat (dengan kebenaran Edit Page Pusat) atau Super Admin boleh membuat agihan kepada jabatan.',
      };
    }

    const validEntries = entries.filter((e) => {
      const sum =
        (Number(e.os21000) || 0) +
        (Number(e.os24000) || 0) +
        (Number(e.os27000) || 0) +
        (Number(e.os29000) || 0);
      return e.pusat && e.jabatan && sum > 0;
    });

    if (validEntries.length === 0) {
      return { success: false, message: 'Sila masukkan sekurang-kurangnya satu amaun agihan (> RM 0.00).' };
    }

    const targetPusat = validEntries[0].pusat;
    const targetTahun = Number(validEntries[0].tahun) || getCurrentFinanceYear();

    if (!isSuperAdmin) {
      const authPusats = getAuthorizedPusatList().map((p) => p.trim().toUpperCase());
      if (authPusats.length > 0 && !authPusats.includes(targetPusat.trim().toUpperCase())) {
        return { success: false, message: 'Anda hanya dibenarkan mengagihkan peruntukan bagi Pusat anda sendiri.' };
      }
    }

    const pool = computePusatPoolSummary(
      targetPusat,
      targetTahun,
      fasaPeruntukanList,
      sumberKewanganList,
      jabatanAllocations,
      jabatanPullbacks
    );

    const req21 = validEntries.reduce((s, e) => s + (Number(e.os21000) || 0), 0);
    const req24 = validEntries.reduce((s, e) => s + (Number(e.os24000) || 0), 0);
    const req27 = validEntries.reduce((s, e) => s + (Number(e.os27000) || 0), 0);
    const req29 = validEntries.reduce((s, e) => s + (Number(e.os29000) || 0), 0);
    const reqTot = req21 + req24 + req27 + req29;

    const baki = pool.bakiPusatUntukAgihan;
    const issues: string[] = [];
    if (req21 > baki.os21000 + 0.001) issues.push(`OS21000 (Baki Pusat: RM ${formatRM(baki.os21000)}, Agihan: RM ${formatRM(req21)})`);
    if (req24 > baki.os24000 + 0.001) issues.push(`OS24000 (Baki Pusat: RM ${formatRM(baki.os24000)}, Agihan: RM ${formatRM(req24)})`);
    if (req27 > baki.os27000 + 0.001) issues.push(`OS27000 (Baki Pusat: RM ${formatRM(baki.os27000)}, Agihan: RM ${formatRM(req27)})`);
    if (req29 > baki.os29000 + 0.001) issues.push(`OS29000 (Baki Pusat: RM ${formatRM(baki.os29000)}, Agihan: RM ${formatRM(req29)})`);

    if (reqTot > baki.total + 0.001 || issues.length > 0) {
      return {
        success: false,
        message: `Baki peruntukan Pusat tidak mencukupi! Baki Pusat tersedia ialah RM ${formatRM(baki.total)}.${issues.length > 0 ? ` ${issues.join('; ')}.` : ''}`,
      };
    }

    const nowMs = Date.now();
    const { timestamp } = getMalaysiaTimestampParts(new Date(nowMs));
    const newRecords: JabatanAllocationRecord[] = validEntries.map((e, idx) => {
      const o21 = Math.max(0, Number(e.os21000) || 0);
      const o24 = Math.max(0, Number(e.os24000) || 0);
      const o27 = Math.max(0, Number(e.os27000) || 0);
      const o29 = Math.max(0, Number(e.os29000) || 0);
      const jumlah = o21 + o24 + o27 + o29;
      return {
        id: `jalloc-${nowMs}-${idx}`,
        pusat: e.pusat,
        jabatan: e.jabatan,
        tahun: Number(e.tahun) || targetTahun,
        tarikh: e.tarikh || timestamp.slice(0, 10),
        os21000: o21,
        os24000: o24,
        os27000: o27,
        os29000: o29,
        jumlah,
        catatan: e.catatan?.trim() || undefined,
        diagihkanOlehId: currentUser.id,
        diagihkanOlehNama: currentUser.name || currentUser.id,
        createdAt: timestamp,
        createdAtMs: nowMs,
      };
    });

    setJabatanAllocations((prev) => [...prev, ...newRecords]);

    newRecords.forEach((rec) => {
      setDoc(doc(db, 'jabatan_allocations', rec.id), {
        ...sanitizeData(rec),
        serverCreatedAt: serverTimestamp(),
      }).catch((err) => {
        handleFirestoreError(err, { operation: OperationType.CREATE, path: `jabatan_allocations/${rec.id}` });
      });
    });

    logActivity({
      action_type: 'CREATE',
      module_name: 'Page Pusat',
      activity_description: `Agihan RM ${formatRM(reqTot)} kepada ${newRecords.length} jabatan di bawah ${targetPusat} (Tahun ${targetTahun})`,
      record_id: targetPusat,
      status: 'SUCCESS',
    });

    return {
      success: true,
      message: `Agihan peruntukan berjumlah RM ${formatRM(reqTot)} kepada ${newRecords.length} jabatan telah berjaya direkodkan.`,
    };
  };

  const deleteJabatanAllocation = (id: string): { success: boolean; message?: string } => {
    if (!currentUser || (!isSuperAdmin && !(currentUser.levelId === 'KETUA_PUSAT' && canEditPage('PUSAT')))) {
      return { success: false, message: 'Hanya Ketua Pusat (dengan kebenaran Edit Page Pusat) atau Super Admin boleh memadam rekod agihan.' };
    }
    const target = jabatanAllocations.find((a) => a.id === id);
    if (!target) {
      return { success: false, message: 'Rekod agihan tidak ditemui.' };
    }
    if (!isSuperAdmin) {
      const createdMs = target.createdAtMs ?? (target.createdAt ? Date.parse(target.createdAt) : NaN);
      const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
      if (isNaN(createdMs) || Date.now() - createdMs > THREE_DAYS_MS) {
        return {
          success: false,
          message: 'Tempoh 3 hari untuk memadam rekod agihan telah tamat. Selepas 3 hari, hanya Super Admin dibenarkan memadam rekod ini.',
        };
      }
    }
    setJabatanAllocations((prev) => prev.filter((a) => a.id !== id));
    deleteDoc(doc(db, 'jabatan_allocations', id)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.DELETE, path: `jabatan_allocations/${id}` });
    });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Page Pusat',
      activity_description: `Memadam rekod agihan ${target?.jabatan || id} (RM ${formatRM(target?.jumlah || 0)})`,
      record_id: id,
      status: 'SUCCESS',
    });
    return { success: true, message: 'Rekod agihan berjaya dipadam dan baki dikemaskini.' };
  };

  const addJabatanPullback = (entry: {
    pusat: string;
    jabatan: string;
    tahun: number;
    jenisTindakan: PullbackActionType;
    sumberBaki: PullbackSourceType;
    tarikh: string;
    os21000: number;
    os24000: number;
    os27000: number;
    os29000: number;
    catatan?: string;
  }): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk untuk meneruskan tindakan ini.' };
    }
    const isTarik = entry.jenisTindakan === 'TARIK';
    if (isTarik && !isSuperAdmin && !(currentUser.levelId === 'KETUA_PUSAT' && canEditPage('PUSAT'))) {
      return { success: false, message: 'Hanya Ketua Pusat (dengan kebenaran Edit Page Pusat) atau Super Admin boleh menarik semula peruntukan jabatan.' };
    }
    if (!isTarik && !isSuperAdmin && !(currentUser.levelId === 'KETUA_JABATAN' && canEditPage('JABATAN'))) {
      return { success: false, message: 'Hanya Ketua Jabatan (dengan kebenaran Edit Page Jabatan) atau Super Admin boleh memulangkan peruntukan ke Pusat.' };
    }

    const o21 = Math.max(0, Number(entry.os21000) || 0);
    const o24 = Math.max(0, Number(entry.os24000) || 0);
    const o27 = Math.max(0, Number(entry.os27000) || 0);
    const o29 = Math.max(0, Number(entry.os29000) || 0);
    const jumlah = o21 + o24 + o27 + o29;
    if (jumlah <= 0) {
      return { success: false, message: 'Sila masukkan amaun melebihi RM 0.00.' };
    }

    const yr = Number(entry.tahun) || getCurrentFinanceYear();
    const summary = computeJabatanFinanceSummary(
      entry.jabatan,
      yr,
      programs,
      jabatanAllocations,
      jabatanPullbacks,
      entry.pusat
    );

    const maxSource =
      entry.sumberBaki === 'PENJIMATAN' ? summary.availableTarikPenjimatan : summary.availableTarikAsal;
    const issues: string[] = [];
    if (o21 > maxSource.os21000 + 0.001) issues.push(`OS21000 (Maks: RM ${formatRM(maxSource.os21000)})`);
    if (o24 > maxSource.os24000 + 0.001) issues.push(`OS24000 (Maks: RM ${formatRM(maxSource.os24000)})`);
    if (o27 > maxSource.os27000 + 0.001) issues.push(`OS27000 (Maks: RM ${formatRM(maxSource.os27000)})`);
    if (o29 > maxSource.os29000 + 0.001) issues.push(`OS29000 (Maks: RM ${formatRM(maxSource.os29000)})`);

    if (jumlah > maxSource.total + 0.001 || issues.length > 0) {
      return {
        success: false,
        message: `Amaun melebihi baki tersedia bagi ${entry.sumberBaki === 'PENJIMATAN' ? 'Baki (Penjimatan)' : 'Baki (Asal)'} (Maksimum: RM ${formatRM(maxSource.total)}).${issues.length > 0 ? ` ${issues.join('; ')}.` : ''}`,
      };
    }

    const { timestamp } = getMalaysiaTimestampParts();
    const newId = `jpull-${Date.now()}`;
    const record: JabatanPullbackRecord = {
      id: newId,
      pusat: entry.pusat,
      jabatan: entry.jabatan,
      tahun: yr,
      jenisTindakan: entry.jenisTindakan,
      sumberBaki: entry.sumberBaki,
      tarikh: entry.tarikh || timestamp.slice(0, 10),
      os21000: o21,
      os24000: o24,
      os27000: o27,
      os29000: o29,
      jumlah,
      catatan: entry.catatan?.trim() || undefined,
      dilakukanOlehId: currentUser.id,
      dilakukanOlehNama: currentUser.name || currentUser.id,
      dilakukanOlehPeranan: getAdminLevelLabel(currentUser.levelId, currentUser.role),
      createdAt: timestamp,
    };

    setJabatanPullbacks((prev) => [record, ...prev]);

    setDoc(doc(db, 'jabatan_pullbacks', newId), sanitizeData(record)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.CREATE, path: `jabatan_pullbacks/${newId}` });
    });

    logActivity({
      action_type: 'CREATE',
      module_name: isTarik ? 'Page Pusat' : 'Page Jabatan',
      activity_description: `${isTarik ? 'Tarik semula' : 'Pulangkan'} RM ${formatRM(jumlah)} (${entry.sumberBaki}) daripada ${entry.jabatan} ke ${entry.pusat}`,
      record_id: newId,
      status: 'SUCCESS',
    });

    return {
      success: true,
      message: isTarik
        ? `Peruntukan berjumlah RM ${formatRM(jumlah)} telah berjaya ditarik daripada ${entry.jabatan} dan digabungkan semula ke Baki Pusat.`
        : `Peruntukan berjumlah RM ${formatRM(jumlah)} telah berjaya dipulangkan daripada ${entry.jabatan} ke ${entry.pusat}.`,
    };
  };

  const sendPusatJabatanMessage = (entry: {
    pusat: string;
    jabatan: string;
    tahun: number;
    mesej: string;
    topik?: MessageTopik;
  }): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk untuk menghantar mesej.' };
    }
    const allowed =
      isSuperAdmin ||
      (currentUser.levelId === 'KETUA_PUSAT' && canEditPage('PUSAT')) ||
      (currentUser.levelId === 'KETUA_JABATAN' && canEditPage('JABATAN'));
    if (!allowed) {
      return {
        success: false,
        message: 'Hanya Ketua Pusat atau Ketua Jabatan yang mempunyai kebenaran Edit halaman dibenarkan menghantar mesej di saluran ini.',
      };
    }
    const text = (entry.mesej || '').trim();
    if (!text) {
      return { success: false, message: 'Sila taip mesej sebelum menghantar.' };
    }
    const nowMs = Date.now();
    const { timestamp, malaysia_datetime_display } = getMalaysiaTimestampParts(new Date(nowMs));
    const newId = `pjmsg-${nowMs}`;
    const msgObj: PusatJabatanMessage = {
      id: newId,
      pusat: entry.pusat,
      jabatan: entry.jabatan,
      tahun: Number(entry.tahun) || getCurrentFinanceYear(),
      pengirimId: currentUser.id,
      pengirimNama: currentUser.name || currentUser.id,
      pengirimLevel: currentUser.levelId || currentUser.role,
      mesej: text,
      topik: entry.topik || 'UMUM',
      createdAt: timestamp,
      createdAtMs: nowMs,
      malaysiaDisplay: malaysia_datetime_display,
    };

    setPusatJabatanMessages((prev) => [...prev, msgObj]);

    setDoc(doc(db, 'pusat_jabatan_messages', newId), {
      ...sanitizeData(msgObj),
      serverCreatedAt: serverTimestamp(),
    }).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.CREATE, path: `pusat_jabatan_messages/${newId}` });
    });

    return { success: true };
  };

  const deletePusatJabatanMessage = (id: string): { success: boolean; message?: string } => {
    if (!currentUser) {
      return { success: false, message: 'Sila log masuk untuk memadam mesej.' };
    }
    const target = pusatJabatanMessages.find((m) => m.id === id);
    if (!target) {
      return { success: false, message: 'Mesej tidak ditemui.' };
    }
    if (!isSuperAdmin) {
      const isRoleAllowed =
        (currentUser.levelId === 'KETUA_PUSAT' && canEditPage('PUSAT')) ||
        (currentUser.levelId === 'KETUA_JABATAN' && canEditPage('JABATAN'));
      if (!isRoleAllowed) {
        return { success: false, message: 'Hanya Ketua Pusat, Ketua Jabatan (kebenaran Edit) atau Super Admin boleh memadam mesej.' };
      }
      if ((target.pengirimId || '').toUpperCase() !== (currentUser.id || '').toUpperCase()) {
        return { success: false, message: 'Anda hanya boleh memadam mesej anda sendiri.' };
      }
      const createdMs = target.createdAtMs ?? (target.createdAt ? Date.parse(target.createdAt) : NaN);
      const TEN_MINUTES_MS = 10 * 60 * 1000;
      if (isNaN(createdMs) || Date.now() - createdMs > TEN_MINUTES_MS) {
        return {
          success: false,
          message: 'Tempoh 10 minit untuk memadam mesej sendiri telah tamat. Selepas 10 minit, hanya Super Admin boleh memadam mesej ini.',
        };
      }
    }

    setPusatJabatanMessages((prev) => prev.filter((m) => m.id !== id));
    deleteDoc(doc(db, 'pusat_jabatan_messages', id)).catch((err) => {
      handleFirestoreError(err, { operation: OperationType.DELETE, path: `pusat_jabatan_messages/${id}` });
    });
    logActivity({
      action_type: 'DELETE',
      module_name: 'Saluran Sulit Pusat-Jabatan',
      activity_description: `Memadam mesej daripada ${target.pengirimNama} (${target.jabatan})`,
      record_id: id,
      status: 'SUCCESS',
    });
    return { success: true, message: 'Mesej berjaya dipadam.' };
  };

  // Update Budget Rates (Super Admin Only)
  const updateBudgetRates = (newRates: BudgetRatesConfig): { success: boolean; message?: string } => {
    if (!currentUser || !isSuperAdmin) {
      return { success: false, message: 'Hanya Super Admin dibenarkan mengubah kadar RM seunit.' };
    }
    const sanitizedRates: BudgetRatesConfig = {
      makanMinum: {
        sarapan: Math.max(0, Number(newRates.makanMinum.sarapan) || 0),
        minumPagi: Math.max(0, Number(newRates.makanMinum.minumPagi) || 0),
        lunch: Math.max(0, Number(newRates.makanMinum.lunch) || 0),
        minumPetang: Math.max(0, Number(newRates.makanMinum.minumPetang) || 0),
        dinner: Math.max(0, Number(newRates.makanMinum.dinner) || 0),
      },
      dobi: {
        inapanIabi: Math.max(0, Number(newRates.dobi.inapanIabi) || 0),
        bestari: Math.max(0, Number(newRates.dobi.bestari) || 0),
        eksekutif: Math.max(0, Number(newRates.dobi.eksekutif) || 0),
        iabcu: Math.max(0, Number(newRates.dobi.iabcu) || 0),
        iabcswk: Math.max(0, Number(newRates.dobi.iabcswk) || 0),
        iabcsbh: Math.max(0, Number(newRates.dobi.iabcsbh) || 0),
      },
      updatedAt: new Date().toISOString().slice(0, 10),
      updatedBy: currentUser.name || currentUser.id,
    };
    setBudgetRates(sanitizedRates);
    syncMasterDataToFirestore({ budgetRates: sanitizedRates });
    logActivity({
      action_type: 'ADMIN_ACTION',
      module_name: 'Pengiraan Bajet',
      activity_description: `Updated system unit cost rates (Makan Minum & Dobi)`,
      record_id: 'budgetRates',
      status: 'SUCCESS',
    });
    return { success: true };
  };

  return (
    <ProgramContext.Provider
      value={{
        programs,
        filters,
        setFilter,
        resetFilters,
        filteredPrograms,
        selectedProgram,
        setSelectedProgram,
        isDetailOpen,
        setIsDetailOpen,
        isFormOpen,
        setIsFormOpen,
        isExportOpen,
        setIsExportOpen,
        programToEdit,
        setProgramToEdit,
        activeTab,
        setActiveTab,
        addProgram,
        updateProgram,
        deleteProgram,
        deleteMultiplePrograms,
        importPrograms,
        resetToDefaultData,
        group1Stats,
        group2Stats,
        financialStats,
        viewProgramDetail,
        currentUser,
        firebaseUser,
        authReady,
        isSuperAdmin,
        adminUsers,
        login,
        logout,
        createAdminUser,
        updateAdminUser,
        toggleAdminUserActive,
        deleteAdminUser,
        changeOwnPassword,
        updateOwnPhoto,
        updateOwnContactInfo,
        resetUserPassword,
        syncAdminUsersToFirebaseAuth,
        getPageAccessMode,
        getJabatanAccessMode,
        canEditPage,
        canEditJabatan,
        canEditProgram,
        getEditableJabatans,
        getCreatableJabatans,
        getAuthorizedPusatList,
        getAuthorizedJabatanList,
        filterScope,
        klusterList,
        klusterMap,
        getKlusterForPusat,
        pusatList,
        jabatanMap,
        pegawaiList,
        sumberKewanganList,
        statusProgramList,
        jenisProgramList,
        jawatanList,
        addKluster,
        updateKluster,
        deleteKluster,
        addPegawai,
        updatePegawai,
        deletePegawai,
        addPusat,
        updatePusat,
        deletePusat,
        addJabatan,
        updateJabatan,
        deleteJabatan,
        addSumberKewangan,
        updateSumberKewangan,
        deleteSumberKewangan,
        addStatusProgram,
        updateStatusProgram,
        deleteStatusProgram,
        addJenisProgram,
        updateJenisProgram,
        deleteJenisProgram,
        addJawatan,
        updateJawatan,
        deleteJawatan,
        importKlusterBulk,
        importPegawaiBulk,
        importPusatBulk,
        importJabatanBulk,
        importSumberKewanganBulk,
        importStatusProgramBulk,
        importJenisProgramBulk,
        importJawatanBulk,
        selectedFinanceYear,
        setSelectedFinanceYear,
        availableFinanceYears,
        financeKlusterFilter,
        setFinanceKlusterFilter,
        financePusatFilter,
        setFinancePusatFilter,
        resetFinanceOrgFilters,
        financeTargetPusats,
        isFinanceOrgAutoFiltered,
        fasaPeruntukanList,
        updateFasaPeruntukan,
        addFasaPeruntukan,
        deleteFasaPeruntukan,
        subwaranList,
        addSubwaran,
        updateSubwaran,
        deleteSubwaran,
        budgetRates,
        updateBudgetRates,
        jabatanAllocations,
        jabatanPullbacks,
        pusatJabatanMessages,
        addJabatanAllocationsBatch,
        deleteJabatanAllocation,
        addJabatanPullback,
        sendPusatJabatanMessage,
        deletePusatJabatanMessage,
        activityLogs,
        securityAlerts,
        sessionId,
        monitoringSettings,
        isRefreshingMonitoring,
        updateMonitoringSettings,
        refreshMonitoringLogs,
        logActivity,
        updateAlertStatus,
        firebaseStatus,
        notificationPopup,
        showNotification,
        closeNotification,
      }}
    >
      {children}
    </ProgramContext.Provider>
  );
};

export const useProgramContext = () => {
  const context = useContext(ProgramContext);
  if (!context) {
    throw new Error('useProgramContext must be used within a ProgramProvider');
  }
  return context;
};
