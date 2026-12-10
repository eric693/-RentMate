export interface User {
  id: string;
  /** 登入帳號（Email 或自訂帳號） */
  email: string;
  name: string;
  role?: 'ADMIN' | 'STAFF';
  permissions?: string[];
  propertyIds?: string[]; // 員工可管理的物件；空 = 全部
  ownerId?: string | null;
  active?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface Property {
  id: string;
  name: string;
  address: string;
  description?: string;
  elecRate?: number | string | null;
  elecSummerRate?: number | string | null;
  feeSettings?: Record<string, FeeSetting> | null;
  units: Unit[];
}

export interface FeeSetting { bearer: 'LANDLORD' | 'TENANT' | 'SPLIT'; collect: 'SELF' | 'LANDLORD'; billing: 'ACTUAL' | 'FIXED'; note?: string }
export interface Equipment { id: string; name: string; category: string; qty: number; condition: string; photos: string[]; note: string }
export interface FeeDefault { name: string; amount: number }
export interface ContractFee { name: string; amount: number; kind: 'INCOME' | 'PASS' }
export interface CoTenant { name: string; phone: string; idNumber: string; relation: string; signer: boolean }
export interface Subsidy { status: string; amount: number | null; start: string | null; end: string | null; payout: string; disclose: boolean; note: string }
export interface ContractNote { id: string; at: string; by: string; text: string }

export interface Unit {
  id: string;
  propertyId: string;
  unitNumber: string;
  floor?: number;
  type?: string;
  monthlyRent: number;
  status: 'VACANT' | 'OCCUPIED';
  areaPing?: number | string | null;
  deposit?: number | string | null;
  feeDefaults?: FeeDefault[] | null;
  equipment?: Equipment[] | null;
  description?: string | null;
  contracts?: Contract[];
  maintenanceRequests?: MaintenanceRequest[];
}

export interface Tenant {
  id: string;
  name: string;
  phone: string;
  email?: string;
  idNumber?: string;
  emergencyContact?: string;
  emergencyPhone?: string | null;
  tenantType?: 'PERSON' | 'COMPANY';
  companyName?: string | null;
  companyTaxId?: string | null;
  birthday?: string | null;
  mailingAddress?: string | null;
  registeredAddress?: string | null;
  lineUserId?: string;
  lineDisplayName?: string;
  lineBindingCode?: string;
  lineBindingCodeExpiry?: string;
  lineBoundAt?: string;
  contracts?: Array<Contract & { unit?: { unitNumber: string } }>;
}

export interface Contract {
  virtualAccount?: { provider: string; bankName: string | null; bankCode: string; accountNumber: string } | null;
  id: string;
  unitId: string;
  tenantId: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  depositAmount: number;
  depositPaid: boolean;
  rentDueDay: number;
  openEnded?: boolean;
  billingCycle?: number;
  fees?: ContractFee[] | null;
  coTenants?: CoTenant[] | null;
  coSigners?: { name: string; phone: string; signedAt: string | null }[];
  subsidy?: Subsidy | null;
  noteLog?: ContractNote[] | null;
  creditBalance?: number | string;
  terminatedAt?: string | null;
  terminationNote?: string | null;
  originalEndDate?: string | null;
  status: 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
  renewalStatus?: 'ASKED' | 'RENEWED' | 'DECLINED' | null;
  renewedFromId?: string | null;
  renewal?: { id: string; startDate: string; endDate: string; monthlyRent: number; status: string; signedAt: string | null; signToken: string | null } | null;
  notes?: string;
  signToken?: string;
  signedAt?: string;
  signViewedAt?: string | null;
  documentSentAt?: string | null;
  signerName?: string;
  unit?: Unit & { property?: Property };
  tenant?: Tenant;
  rentRecords?: RentRecord[];
  depositRefund?: DepositRefund;
}

export interface RentRecord {
  id: string;
  contractId: string;
  year: number;
  month: number;
  dueDate: string;
  amount: number;
  paidDate?: string;
  paidAmount?: number;
  status: 'PENDING' | 'PAID' | 'OVERDUE' | 'PARTIAL';
  paymentMethod?: string;
  notes?: string;
  months?: number;
  items?: { name: string; amount: number; kind: string }[] | null;
  contract?: Contract & { tenant?: Tenant; unit?: Unit & { property?: Property } };
}

export interface MaintenanceRequest {
  id: string;
  unitId: string;
  tenantId?: string;
  title: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  reportedAt: string;
  resolvedAt?: string;
  cost?: number;
  notes?: string;
  photos?: string[];
  category?: string | null;
  source?: string;
  scheduledAt?: string | null;
  rating?: number | null;
  unit?: Unit & { property?: Property };
  tenant?: Tenant;
}

export interface Expense {
  id: string;
  chargeTo?: 'SELF' | 'OWNER';
  propertyId?: string;
  unitId?: string;
  category: 'WATER' | 'ELECTRICITY' | 'GAS' | 'MANAGEMENT' | 'REPAIR' | 'INSURANCE' | 'INTERNET' | 'OTHER';
  amount: number;
  date: string;
  description?: string;
  confirmedAt?: string;
  property?: { name: string };
  unit?: { unitNumber: string };
}

export type DepositRefundStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED';

export interface DepositDeduction {
  id: string;
  description: string;
  amount: number;
  category: 'REPAIR' | 'CLEANING' | 'UTILITY' | 'OTHER';
}

export interface DepositRefund {
  id: string;
  contractId: string;
  depositAmount: number;
  totalDeductions: number;
  refundAmount: number;
  status: DepositRefundStatus;
  refundDate?: string;
  notes?: string;
  notifiedAt?: string;
  deductions: DepositDeduction[];
}

export interface DashboardData {
  rentSummary: {
    year: number;
    month: number;
    totalRent: number;
    collectedRent: number;
    collectionRate: number;
    paidCount: number;
    pendingCount: number;
    overdueCount: number;
    overdueAmount: number;
    overdueTotal: number;
  };
  occupancy: { total: number; occupied: number; rate: number };
  pendingMaintenance: number;
  totalTodos: number;
  operationSummary: string;
  autoNotifyEnabled: boolean;
  trendData: Array<{ month: string; expected: number; collected: number }>;
  expiringContracts: Array<{ id: string; tenantName: string; unitNumber: string; endDate: string; daysLeft: number }>;
  overdueRecords: Array<{ id: string; tenantName: string; unitNumber: string; amount: number; daysOverdue: number }>;
}
