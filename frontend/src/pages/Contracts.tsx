import { useEffect, useState } from 'react';
import { X, Plus, Search, AlertTriangle, Calendar, User, Home, FileSignature, CheckCircle2, Send, Copy, Check, Wallet, ShieldCheck, ClipboardCheck, FileText, Pencil, Trash2, Landmark, Receipt, RefreshCw, DoorOpen } from 'lucide-react';
import api from '../api/client';
import { Contract, Property, Tenant, Unit } from '../types';
import DepositRefundModal from '../components/DepositRefundModal';
import ComplianceModal from '../components/ComplianceModal';
import HandoverModal from '../components/HandoverModal';
import ContractDocumentModal from '../components/ContractDocumentModal';
import HowTo from '../components/HowTo';
import SigningModal, { SIGN_STATUS, signStatusOf } from '../components/SigningModal';
import { BankAccountModal, StatementModal, SendAllStatementsButton } from '../components/BillingModals';
import RenewModal from '../components/RenewModal';
import { BackfillModal, CoTenantsEditor, CreditModal, FeesEditor, NotesModal, SubsidyEditor, TerminateModal, emptySubsidy } from '../components/LeaseModals';
import { Modal } from '../components/UnitTools';
import { CYCLES, SUBSIDY_STATUS, cycleLabel, endLabel, errMsg, money } from '../lib/lease';
import { CoTenant, ContractFee, FeeSetting, Subsidy } from '../types';

type FilterType = 'all' | 'active' | 'expiring' | 'expired' | 'terminated';

export default function Contracts() {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [filter, setFilter] = useState<FilterType>('active');
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [showAdd, setShowAdd] = useState(false);
  const [loading, setLoading] = useState(true);
  const [signResult, setSignResult] = useState<{ contractId: string; signUrl: string; sent: boolean } | null>(null);
  const [signingId, setSigningId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [depositModal, setDepositModal] = useState<Contract | null>(null);
  const [complianceModal, setComplianceModal] = useState<Contract | null>(null);
  const [handoverModal, setHandoverModal] = useState<Contract | null>(null);
  const [documentModal, setDocumentModal] = useState<Contract | null>(null);
  const [editContract, setEditContract] = useState<Contract | null>(null);
  const [bankModal, setBankModal] = useState<Contract | null>(null);
  const [signingModal, setSigningModal] = useState<string | null>(null);
  const [statementModal, setStatementModal] = useState<Contract | null>(null);
  const [renewModal, setRenewModal] = useState<Contract | null>(null);
  const [terminateModal, setTerminateModal] = useState<Contract | null>(null);
  const [creditModal, setCreditModal] = useState<Contract | null>(null);
  const [notesModal, setNotesModal] = useState<Contract | null>(null);
  const [backfillModal, setBackfillModal] = useState<Contract | null>(null);
  const [openEndedPick, setOpenEndedPick] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 4000); };

  useEffect(() => { fetchAll(); }, []);

  async function fetchAll() {
    setLoading(true);
    const [c, p, t] = await Promise.all([
      api.get('/contracts'),
      api.get('/properties'),
      api.get('/tenants'),
    ]);
    setContracts(c.data);
    // LINE 續約卡片「自訂條件續約」→ /contracts?renew=<id>
    const renewId = new URLSearchParams(window.location.search).get('renew');
    if (renewId) {
      const target = (c.data as Contract[]).find((x) => x.id === renewId);
      if (target && !target.renewal) setRenewModal(target);
      window.history.replaceState(null, '', window.location.pathname);
    }
    setProperties(p.data);
    setTenants(t.data);
    setLoading(false);
  }

  async function toOpenEnded(c: Contract) {
    if (!confirm(`把 ${c.unit?.unitNumber ?? ''} ${c.tenant?.name ?? ''} 的租約轉為不定期？\n房客繼續住、繼續收租，原到期日之後的帳單會補開。`)) return;
    try { await api.post(`/contracts/${c.id}/open-ended`); flash('已轉為不定期租約'); fetchAll(); } catch (e) { alert(errMsg(e)); }
  }

  async function removeContract(c: Contract) {
    if (!confirm(`確定刪除 ${c.unit?.unitNumber ?? ''} ${c.tenant?.name ?? ''} 的合約？\n會一併刪除這份合約的租金單、點交與退押紀錄，無法復原。\n（正常到期或退租請用「終止合約」）`)) return;
    await api.delete(`/contracts/${c.id}`);
    fetchAll();
  }

  async function sendSignInvite(id: string) {
    setSigningId(id);
    try {
      const r = await api.post(`/contracts/${id}/sign-invite`);
      setSignResult({ contractId: id, signUrl: r.data.signUrl, sent: r.data.sent });
      fetchAll();
    } catch (e: any) {
      alert(e.response?.data?.error ?? '發送失敗');
    } finally {
      setSigningId(null);
    }
  }

  function copySignUrl(url: string) {
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  }

  const now = Date.now();
  const thirtyDays = 30 * 86400000;

  const filtered = contracts
    .filter((c) => {
      const end = new Date(c.endDate).getTime();
      const daysLeft = (end - now) / 86400000;
      if (filter === 'active') return c.status === 'ACTIVE' || c.status === 'PENDING';
      if (filter === 'expiring') return c.status === 'ACTIVE' && !c.renewal && daysLeft <= 30 && daysLeft > 0;
      if (filter === 'expired') return c.status === 'EXPIRED';
      if (filter === 'terminated') return c.status === 'TERMINATED';
      return true;
    })
    .filter((c) => {
      if (!search) return true;
      const tenantName = c.tenant?.name ?? '';
      const unit = c.unit?.unitNumber ?? '';
      return tenantName.includes(search) || unit.includes(search);
    });

  const counts = {
    all: contracts.length,
    active: contracts.filter((c) => c.status === 'ACTIVE' || c.status === 'PENDING').length,
    expiring: contracts.filter((c) => {
      const d = (new Date(c.endDate).getTime() - now) / 86400000;
      return c.status === 'ACTIVE' && !c.renewal && d <= 30 && d > 0;
    }).length,
    expired: contracts.filter((c) => c.status === 'EXPIRED').length,
    terminated: contracts.filter((c) => c.status === 'TERMINATED').length,
  };

  const statusLabel = (s: string) => ({ PENDING: '待生效（續約）', ACTIVE: '進行中', EXPIRED: '已到期', TERMINATED: '已終止' }[s] ?? s);
  const statusClass = (s: string) => ({
    PENDING: 'bg-blue-100 text-blue-700',
    ACTIVE: 'bg-green-100 text-green-700',
    EXPIRED: 'bg-orange-100 text-orange-600',
    TERMINATED: 'bg-gray-100 text-gray-500',
  }[s] ?? 'bg-gray-100 text-gray-500');

  const allUnits = properties.flatMap((p) => p.units.map((u) => ({ ...u, propertyName: p.name, feeSettings: p.feeSettings ?? null })));
  const busyUnits = new Set(contracts.filter((c) => c.status === 'ACTIVE' || c.status === 'PENDING').map((c) => c.unitId));
  const convertible = contracts.filter((c) => c.status === 'EXPIRED' && !c.renewal && !c.terminatedAt && !busyUnits.has(c.unitId));

  return (
    <div className="px-6 py-6 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">合約管理</h1>
          <p className="text-xs text-gray-400 mt-0.5">共 {contracts.length} 份合約，{counts.active} 份進行中</p>
        </div>
        <div className="flex gap-2">
        <SendAllStatementsButton />
        <button onClick={() => setShowAdd(true)} className="btn-primary text-sm flex items-center gap-1.5">
          <Plus className="w-4 h-4" />新增合約
        </button>
        </div>
      </div>

      <HowTo module="contracts" />

      {/* Expiring alerts */}
      {counts.expiring > 0 && (
        <div className="mb-4 bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-4 h-4 text-orange-500 flex-shrink-0" />
          <span className="text-sm text-orange-700">有 <strong>{counts.expiring}</strong> 份合約將在 30 天內到期，請及時處理續租或到期事宜。</span>
          <button onClick={() => setFilter('expiring')} className="ml-auto text-xs text-orange-600 underline whitespace-nowrap">查看</button>
        </div>
      )}

      {convertible.length > 0 && (
        <div className="mb-4 bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 flex items-center gap-3">
          <RefreshCw className="w-4 h-4 text-blue-500 flex-shrink-0" />
          <span className="text-sm text-blue-700">有 <strong>{convertible.length}</strong> 份租約已過到期日、房客還沒搬走嗎？可以轉為不定期租約繼續收租。</span>
          <button onClick={() => setOpenEndedPick(true)} className="ml-auto text-xs text-blue-600 underline whitespace-nowrap">處理</button>
        </div>
      )}

      {/* Filters + Search */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm border border-gray-100">
          {([
            { key: 'all', label: '全部' },
            { key: 'active', label: '進行中' },
            { key: 'expiring', label: '即將到期' },
            { key: 'expired', label: '已到期' },
            { key: 'terminated', label: '已終止' },
          ] as const).map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors relative ${filter === f.key ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {f.label} ({counts[f.key]})
              {f.key === 'expiring' && counts.expiring > 0 && filter !== 'expiring' && (
                <span className="absolute -top-1 -right-1 w-2 h-2 bg-orange-500 rounded-full" />
              )}
            </button>
          ))}
        </div>
        <div className="relative flex-1 max-w-xs">
          <input
            type="text"
            placeholder="搜尋租客姓名或房號"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 outline-none focus:border-brand bg-white"
          />
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-400">載入中...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-12 text-gray-400 text-sm">
          {search ? `找不到「${search}」的相關合約` : '暫無符合條件的合約'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((c) => {
            const end = new Date(c.endDate).getTime();
            const daysLeft = Math.ceil((end - now) / 86400000);
            const isExpiringSoon = c.status === 'ACTIVE' && daysLeft <= 30 && daysLeft > 0;

            return (
              <div key={c.id} className={`bg-white rounded-2xl border p-4 ${isExpiringSoon ? 'border-orange-200' : 'border-gray-100'}`}>
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-warm rounded-xl flex items-center justify-center flex-shrink-0">
                      <Home className="w-4 h-4 text-brand" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-gray-800">{c.unit?.unitNumber}</span>
                        <span className="text-xs text-gray-400">{c.unit?.property?.name}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusClass(c.status)}`}>
                          {statusLabel(c.status)}
                        </span>
                        {isExpiringSoon && (
                          <span className="text-xs bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full flex items-center gap-0.5">
                            <AlertTriangle className="w-3 h-3" />{daysLeft} 天後到期
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-gray-400 mt-0.5">
                        <User className="w-3 h-3" />{c.tenant?.name} · {c.tenant?.phone}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-gray-800">NT${Number(c.monthlyRent).toLocaleString()}</div>
                    <div className="text-xs text-gray-400">/月{(c.billingCycle ?? 1) > 1 ? `・${cycleLabel(c.billingCycle)}` : ''}</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 bg-warm rounded-xl p-3 mb-3 text-xs text-center">
                  <div>
                    <div className="text-gray-400 mb-0.5">開始日期</div>
                    <div className="font-medium text-gray-700">{new Date(c.startDate).toLocaleDateString('zh-TW')}</div>
                  </div>
                  <div>
                    <div className="text-gray-400 mb-0.5">結束日期</div>
                    <div className={`font-medium ${isExpiringSoon ? 'text-orange-600' : 'text-gray-700'}`}>
                      {endLabel(c)}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-400 mb-0.5">押金</div>
                    <div className="font-medium text-gray-700">NT${Number(c.depositAmount).toLocaleString()}</div>
                  </div>
                </div>

                {c.notes && (
                  <p className="text-xs text-gray-400 mb-3">備註：{c.notes}</p>
                )}

                {/* 附加資訊：固定費用、其他承租人、補貼、預繳餘額、解約 */}
                {(c.fees?.length || c.coTenants?.length || (c.subsidy && c.subsidy.status !== 'NONE') || Number(c.creditBalance ?? 0) > 0 || c.terminatedAt) ? (
                  <div className="flex flex-wrap gap-1.5 mb-2 text-xs">
                    {c.fees?.length ? <span className="bg-gray-50 text-gray-600 rounded-lg px-2 py-1">每月另收 {c.fees.map((f) => `${f.name} ${money(f.amount)}${f.kind === 'PASS' ? '（代收）' : ''}`).join('、')}</span> : null}
                    {c.coTenants?.length ? <span className="bg-gray-50 text-gray-600 rounded-lg px-2 py-1">其他承租人：{c.coTenants.map((t) => t.name).join('、')}</span> : null}
                    {c.subsidy && c.subsidy.status !== 'NONE' && <span className="bg-purple-50 text-purple-700 rounded-lg px-2 py-1">租金補貼 {SUBSIDY_STATUS[c.subsidy.status]}{c.subsidy.amount ? ` ${money(c.subsidy.amount)}/月` : ''}</span>}
                    {Number(c.creditBalance ?? 0) > 0 && <button onClick={() => setCreditModal(c)} className="bg-green-50 text-green-700 rounded-lg px-2 py-1 hover:bg-green-100">預繳餘額 {money(c.creditBalance)}</button>}
                    {c.terminatedAt && <span className="bg-red-50 text-red-600 rounded-lg px-2 py-1">提前解約・退租日 {new Date(c.terminatedAt).toLocaleDateString('zh-TW')}{c.terminationNote ? `（${c.terminationNote}）` : ''}</span>}
                  </div>
                ) : null}

                {/* Sign status */}
                {(() => {
                  const st = signStatusOf(c);
                  return (
                    <button onClick={() => setSigningModal(c.id)} title="查看簽約紀錄、簽名與存證"
                      className={`flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit hover:opacity-80 ${SIGN_STATUS[st].cls}`}>
                      {st === 'SIGNED' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <FileSignature className="w-3.5 h-3.5" />}
                      {st === 'SIGNED' ? `已電子簽署 · ${new Date(c.signedAt!).toLocaleDateString('zh-TW')}` : SIGN_STATUS[st].label}
                      {(() => {
                        const want = (c.coTenants ?? []).filter((t) => t.signer !== false).length;
                        if (!want) return null;
                        const done = (c.coSigners ?? []).filter((x) => x.signedAt && (c.coTenants ?? []).some((t) => t.signer !== false && t.name === x.name)).length;
                        return <span className="ml-1">・共同承租人 {done}/{want} 已簽</span>;
                      })()}
                      <span className="underline underline-offset-2 ml-1">紀錄</span>
                    </button>
                  );
                })()}

                {/* 續約 */}
                {c.renewal ? (
                  <div className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit bg-blue-50 text-blue-700">
                    <RefreshCw className="w-3.5 h-3.5" />
                    已續約：{new Date(c.renewal.startDate).toLocaleDateString('zh-TW')} 起・NT${Number(c.renewal.monthlyRent).toLocaleString()}・{c.renewal.signedAt ? '租客已簽署' : '租客尚未簽署'}
                  </div>
                ) : c.terminatedAt ? (
                  c.status === 'ACTIVE' ? (
                    <div className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit bg-gray-50 text-gray-600">
                      <DoorOpen className="w-3.5 h-3.5" />提前解約・退租點交已排入行事曆，退租日隔天轉為已終止
                    </div>
                  ) : null
                ) : c.renewalStatus === 'DECLINED' ? (
                  <div className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit bg-gray-50 text-gray-600">
                    <DoorOpen className="w-3.5 h-3.5" />不續約・點交與刊登提醒已排入行事曆
                  </div>
                ) : c.status === 'ACTIVE' && daysLeft <= 60 && daysLeft > 0 ? (
                  <button onClick={() => setRenewModal(c)} className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit bg-orange-50 text-orange-700 hover:bg-orange-100">
                    <RefreshCw className="w-3.5 h-3.5" />{daysLeft} 天後到期，要續約嗎？<span className="underline underline-offset-2 ml-1">決定</span>
                  </button>
                ) : null}
                {c.status === 'PENDING' && (
                  <div className="text-xs text-blue-700 mb-2">起租日 {new Date(c.startDate).toLocaleDateString('zh-TW')} 自動生效，屆時舊約轉為到期並開始產生帳單。</div>
                )}

                {/* Deposit refund status badge */}
                {c.depositRefund && (
                  <div className={`flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 mb-2 w-fit ${
                    c.depositRefund.status === 'COMPLETED'
                      ? 'bg-green-50 text-green-600'
                      : 'bg-yellow-50 text-yellow-700'
                  }`}>
                    <Wallet className="w-3.5 h-3.5" />
                    {c.depositRefund.status === 'COMPLETED'
                      ? `押金已退 NT$${Number(c.depositRefund.refundAmount).toLocaleString()}`
                      : `退押進行中・應退 NT$${Number(c.depositRefund.refundAmount).toLocaleString()}`}
                  </div>
                )}

                {c.status === 'PENDING' && !c.signedAt && (
                  <div className="flex gap-2 flex-wrap mb-2">
                    <button
                      onClick={() => sendSignInvite(c.id)}
                      disabled={signingId === c.id}
                      className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1 disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />{signingId === c.id ? '發送中...' : '邀請簽署續約'}
                    </button>
                  </div>
                )}
                {c.status === 'ACTIVE' && (
                  <div className="flex gap-2 flex-wrap">
                    {!c.renewal && c.renewalStatus !== 'DECLINED' && (
                      <button
                        onClick={() => setRenewModal(c)}
                        className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />續約
                      </button>
                    )}
                    {!c.signedAt && (
                      <button
                        onClick={() => sendSignInvite(c.id)}
                        disabled={signingId === c.id}
                        className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1 disabled:opacity-50"
                      >
                        <Send className="w-3 h-3" />
                        {signingId === c.id ? '發送中...' : '邀請簽署'}
                      </button>
                    )}
                    <button
                      onClick={() => setStatementModal(c)}
                      className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1"
                    >
                      <Receipt className="w-3 h-3" />帳單
                    </button>
                    <button
                      onClick={() => setBankModal(c)}
                      className={`text-xs px-3 py-1.5 border rounded-lg transition-colors flex items-center gap-1 ${
                        c.virtualAccount && c.virtualAccount.provider !== 'SANDBOX'
                          ? 'border-green-200 text-green-700 bg-green-50 hover:bg-green-100'
                          : 'border-brand/30 text-brand hover:bg-brand/5'
                      }`}
                      title="銀行配發的虛擬帳號"
                    >
                      <Landmark className="w-3 h-3" />
                      {c.virtualAccount && c.virtualAccount.provider !== 'SANDBOX'
                        ? `${c.virtualAccount.bankName ?? ''} ${c.virtualAccount.accountNumber}`
                        : '收款帳號'}
                    </button>
                    <button
                      onClick={() => setDocumentModal(c)}
                      className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1"
                    >
                      <FileText className="w-3 h-3" />租約書
                    </button>
                    <button
                      onClick={() => setHandoverModal(c)}
                      className="text-xs px-3 py-1.5 border border-brand/30 rounded-lg text-brand hover:bg-brand/5 transition-colors flex items-center gap-1"
                    >
                      <ClipboardCheck className="w-3 h-3" />點交
                    </button>
                    <button
                      onClick={() => setComplianceModal(c)}
                      className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors flex items-center gap-1"
                    >
                      <ShieldCheck className="w-3 h-3" />合規檢查
                    </button>
                    <button
                      onClick={() => setDepositModal(c)}
                      className="text-xs px-3 py-1.5 border border-orange-200 rounded-lg text-orange-600 hover:bg-orange-50 transition-colors flex items-center gap-1"
                    >
                      <Wallet className="w-3 h-3" />辦理退押
                    </button>
                    {!c.terminatedAt && !c.renewal && (
                      <button
                        onClick={() => setTerminateModal(c)}
                        className="text-xs px-3 py-1.5 border border-red-100 rounded-lg text-red-400 hover:bg-red-50 transition-colors"
                      >
                        提前解約
                      </button>
                    )}
                    <div className="flex items-center gap-1 text-xs text-gray-400 ml-auto">
                      <Calendar className="w-3 h-3" />
                      {(c.billingCycle ?? 1) > 1 ? `${cycleLabel(c.billingCycle)}・每期第一個月 ${c.rentDueDay} 日繳` : `每月 ${c.rentDueDay} 日繳租`}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 mt-2 flex-wrap">
                  <button
                    onClick={() => setEditContract(c)}
                    className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />編輯
                  </button>
                  <button onClick={() => setNotesModal(c)} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors">
                    備註紀錄{c.noteLog?.length ? `（${c.noteLog.length}）` : ''}
                  </button>
                  <button onClick={() => setCreditModal(c)} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors">
                    預繳餘額
                  </button>
                  <button onClick={() => setBackfillModal(c)} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors" title="接手前已收過的租金一次記成已收">
                    補登已繳
                  </button>
                  {c.status === 'EXPIRED' && !c.renewal && !c.terminatedAt && !busyUnits.has(c.unitId) && (
                    <button onClick={() => toOpenEnded(c)} className="text-xs px-3 py-1.5 border border-blue-200 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors">
                      轉不定期
                    </button>
                  )}
                  <button
                    onClick={() => removeContract(c)}
                    className="text-xs px-3 py-1.5 border border-red-100 rounded-lg text-red-400 hover:bg-red-50 transition-colors flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />刪除
                  </button>
                </div>

                {/* Terminated/Expired: show deposit button */}
                {(c.status === 'TERMINATED' || c.status === 'EXPIRED') && c.depositPaid && (
                  <button
                    onClick={() => setDepositModal(c)}
                    className="text-xs px-3 py-1.5 border border-orange-200 rounded-lg text-orange-600 hover:bg-orange-50 transition-colors flex items-center gap-1 w-fit mt-1"
                  >
                    <Wallet className="w-3 h-3" />
                    {c.depositRefund ? '查看退押明細' : '辦理退押'}
                  </button>
                )}

                {/* Sign link result */}
                {signResult?.contractId === c.id && (
                  <div className="mt-2 bg-blue-50 border border-blue-100 rounded-xl p-3">
                    <div className="text-xs text-blue-700 font-medium mb-2">
                      {signResult.sent ? '✅ 已透過 LINE 發送簽署連結給租客' : '⚠️ 租客尚未綁定 LINE，請複製連結手動發送'}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={signResult.signUrl}
                        className="flex-1 text-xs bg-white border border-blue-100 rounded-lg px-2 py-1 text-blue-800 truncate"
                      />
                      <button onClick={() => copySignUrl(signResult.signUrl)} className="p-1.5 bg-white border border-blue-100 rounded-lg hover:border-blue-300 transition-colors">
                        {copiedUrl ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5 text-blue-500" />}
                      </button>
                    </div>
                    <button onClick={() => setSignResult(null)} className="text-xs text-blue-400 mt-1.5 hover:text-blue-600">關閉</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showAdd && (
        <AddContractModal
          units={allUnits}
          tenants={tenants}
          onClose={() => setShowAdd(false)}
          onSaved={() => { setShowAdd(false); fetchAll(); }}
        />
      )}

      {editContract && (
        <AddContractModal
          contract={editContract}
          units={[]}
          tenants={[]}
          onClose={() => setEditContract(null)}
          onSaved={() => { setEditContract(null); fetchAll(); }}
        />
      )}
      {depositModal && (
        <DepositRefundModal
          contract={depositModal}
          onClose={() => setDepositModal(null)}
          onSaved={() => { fetchAll(); }}
        />
      )}

      {complianceModal && (
        <ComplianceModal contract={complianceModal} onClose={() => setComplianceModal(null)} />
      )}

      {documentModal && (
        <ContractDocumentModal contract={documentModal} onClose={() => setDocumentModal(null)} />
      )}

      {signingModal && (
        <SigningModal
          contractId={signingModal}
          onClose={() => setSigningModal(null)}
          onResend={async () => { const id = signingModal; setSigningModal(null); await sendSignInvite(id); }}
        />
      )}
      {bankModal && (
        <BankAccountModal
          contractId={bankModal.id}
          title={`${bankModal.unit?.property?.name ?? ''} ${bankModal.unit?.unitNumber ?? ''} ${bankModal.tenant?.name ?? ''}`}
          current={bankModal.virtualAccount ?? null}
          onClose={() => setBankModal(null)}
          onSaved={() => { setBankModal(null); fetchAll(); }}
        />
      )}
      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg max-w-[90vw]">{toast}</div>}
      {terminateModal && <TerminateModal contract={terminateModal} onClose={() => setTerminateModal(null)} onDone={(m) => { setTerminateModal(null); flash(m); fetchAll(); }} />}
      {creditModal && <CreditModal contract={creditModal} onClose={() => setCreditModal(null)} onChanged={fetchAll} />}
      {notesModal && <NotesModal contract={notesModal} onClose={() => setNotesModal(null)} onChanged={fetchAll} />}
      {backfillModal && <BackfillModal contract={backfillModal} onClose={() => setBackfillModal(null)} onDone={(m) => { setBackfillModal(null); flash(m); fetchAll(); }} />}
      {openEndedPick && <OpenEndedModal list={convertible} onClose={() => setOpenEndedPick(false)} onDone={(m) => { setOpenEndedPick(false); flash(m); fetchAll(); }} />}
      {renewModal && <RenewModal contract={renewModal} onClose={() => setRenewModal(null)} onDone={fetchAll} />}
      {statementModal && <StatementModal contractId={statementModal.id} onClose={() => setStatementModal(null)} />}

      {handoverModal && (
        <HandoverModal contract={handoverModal} onClose={() => setHandoverModal(null)} />
      )}
    </div>
  );
}

function OpenEndedModal({ list, onClose, onDone }: { list: Contract[]; onClose: () => void; onDone: (m: string) => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(list.map((c) => c.id)));
  const [error, setError] = useState('');
  async function submit() {
    try {
      const r = await api.post('/contracts-open-ended', { ids: [...picked] });
      onDone(`已轉 ${r.data.converted} 份為不定期${r.data.errors.length ? `；${r.data.errors.join('、')}` : ''}`);
    } catch (e) { setError(errMsg(e)); }
  }
  return (
    <Modal title="已到期的租約要轉為不定期嗎？" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-gray-500">轉為不定期後，租約持續有效到任一方依法終止，繼續照月租收租（原到期日之後的帳單會補開）。沒勾的維持「已到期」。</p>
        <div className="space-y-1 max-h-72 overflow-y-auto">
          {list.map((c) => (
            <label key={c.id} className="flex items-center gap-2 border border-gray-100 rounded-xl px-3 py-2">
              <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(c.id); else n.delete(c.id); setPicked(n); }} />
              <span className="flex-1">{c.unit?.property?.name} {c.unit?.unitNumber}・{c.tenant?.name}</span>
              <span className="text-xs text-gray-400">到期 {new Date(c.endDate).toLocaleDateString('zh-TW')}</span>
            </label>
          ))}
        </div>
        {error && <div className="text-red-500">{error}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">暫不轉換</button>
          <button type="button" onClick={submit} disabled={!picked.size} className="btn-primary flex-1 disabled:opacity-50">轉換 {picked.size} 份</button>
        </div>
      </div>
    </Modal>
  );
}

type UnitOption = Unit & { propertyName: string; feeSettings: Record<string, FeeSetting> | null };
const kindFor = (settings: Record<string, FeeSetting> | null | undefined, name: string): ContractFee['kind'] => {
  const s = settings?.[name];
  return s && s.bearer === 'TENANT' && s.collect === 'LANDLORD' && s.billing === 'ACTUAL' ? 'PASS' : 'INCOME';
};

function AddContractModal({ contract, units, tenants, onClose, onSaved }: {
  contract?: Contract;
  units: UnitOption[];
  tenants: Tenant[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const day = (v?: string) => (v ? String(v).split('T')[0] : '');
  const [form, setForm] = useState({
    unitId: contract?.unitId ?? '',
    tenantId: contract?.tenantId ?? '',
    startDate: day(contract?.startDate) || new Date().toISOString().split('T')[0],
    endDate: contract?.openEnded ? '' : day(contract?.endDate),
    openEnded: contract?.openEnded ?? false,
    monthlyRent: contract ? String(contract.monthlyRent) : '',
    depositAmount: contract ? String(contract.depositAmount ?? '') : '',
    rentDueDay: String(contract?.rentDueDay ?? 5),
    billingCycle: String(contract?.billingCycle ?? 1),
    notes: contract?.notes ?? '',
  });
  const [fees, setFees] = useState<ContractFee[]>(contract?.fees ?? []);
  const [coTenants, setCoTenants] = useState<CoTenant[]>(contract?.coTenants ?? []);
  const [subsidy, setSubsidy] = useState<Subsidy>(contract?.subsidy ?? emptySubsidy());
  const [more, setMore] = useState(!!(contract?.coTenants?.length || (contract?.subsidy && contract.subsidy.status !== 'NONE')));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // 換房間：帶入房間的月租、押金、預設費用（費用分類照物業的費用負擔設定）
  function pickUnit(id: string) {
    const u = units.find((x) => x.id === id);
    setForm({ ...form, unitId: id, monthlyRent: u ? String(Number(u.monthlyRent)) : form.monthlyRent, depositAmount: u?.deposit != null ? String(Number(u.deposit)) : form.depositAmount });
    if (u) setFees((u.feeDefaults ?? []).map((f) => ({ name: f.name, amount: f.amount, kind: kindFor(u.feeSettings, f.name) })));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const payload = {
      ...form,
      endDate: form.openEnded ? undefined : form.endDate,
      billingCycle: Number(form.billingCycle),
      fees: fees.filter((f) => f.name || f.amount),
      coTenants: coTenants.filter((t) => t.name || t.phone),
      subsidy: subsidy.status === 'NONE' && !subsidy.amount && !subsidy.note ? null : subsidy,
    };
    setSaving(true);
    try {
      if (contract) {
        const { unitId: _u, tenantId: _t, ...rest } = payload;
        const r = await api.put(`/contracts/${contract.id}`, rest);
        const rb = r.data.rebuilt;
        if (rb && (rb.removed || rb.created)) alert(`帳單已照新條件重新產生：重開 ${rb.created} 張${rb.kept ? `，已收過錢或有電費的 ${rb.kept} 張保留不動` : ''}。`);
      } else {
        await api.post('/contracts', payload);
      }
      onSaved();
    } catch (err) { setError(errMsg(err)); } finally { setSaving(false); }
  }

  const perPeriod = (Number(form.monthlyRent) || 0) + fees.reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const cycle = Number(form.billingCycle);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg">{contract ? '編輯合約' : '新增合約'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          {contract ? (
            <div className="text-sm text-gray-600 bg-warm rounded-xl px-3 py-2">
              {contract.unit?.unitNumber}・{contract.tenant?.name}
              <div className="text-xs text-gray-400">房間與租客建立後不可更換，需更換請終止後重新簽約</div>
            </div>
          ) : (<>
          <div>
            <label className="block text-sm font-medium mb-1">房間 <span className="text-red-400">*</span></label>
            <select className="input" value={form.unitId} onChange={(e) => pickUnit(e.target.value)} required>
              <option value="">請選擇房間</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.propertyName} — {u.unitNumber} (NT${Number(u.monthlyRent).toLocaleString()})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">租客 <span className="text-red-400">*</span></label>
            <select className="input" value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })} required>
              <option value="">請選擇租客</option>
              {tenants.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.phone}</option>)}
            </select>
          </div>
          </>)}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-sm font-medium mb-1">開始日期 <span className="text-red-400">*</span></label>
              <input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">結束日期 {!form.openEnded && <span className="text-red-400">*</span>}</label>
              {form.openEnded
                ? <div className="input bg-gray-50 text-gray-400">不定期</div>
                : <input type="date" className="input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600 -mt-1">
            <input type="checkbox" checked={form.openEnded} onChange={(e) => setForm({ ...form, openEnded: e.target.checked })} />
            不定期租約（只設開始日，沒有固定終止日）
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-sm font-medium mb-1">月租金 <span className="text-red-400">*</span></label>
              <input type="number" className="input" value={form.monthlyRent} onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })} required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">押金</label>
              <input type="number" className="input" value={form.depositAmount} onChange={(e) => setForm({ ...form, depositAmount: e.target.value })} placeholder="0" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-sm font-medium mb-1">繳費週期</label>
              <select className="input" value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}>
                {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{cycle > 1 ? '每期繳租日' : '每月繳租日'}</label>
              <input type="number" min="1" max="31" className="input" value={form.rentDueDay} onChange={(e) => setForm({ ...form, rentDueDay: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">每月固定費用 <span className="text-xs text-gray-400 font-normal">（管理費、網路費…，跟租金一起開帳單）</span></label>
            <FeesEditor value={fees} onChange={setFees} />
          </div>
          {perPeriod > 0 && (
            <div className="text-xs text-gray-500 bg-warm rounded-xl px-3 py-2">
              每期帳單 {money(perPeriod * cycle)}{cycle > 1 ? `（${money(perPeriod)} × ${cycle} 個月）` : ''}，每{cycle > 1 ? '期第一個月' : '月'} {form.rentDueDay} 日繳
            </div>
          )}
          <button type="button" onClick={() => setMore(!more)} className="text-xs text-brand hover:underline">{more ? '收起' : '＋ 其他承租人、租金補貼'}</button>
          {more && (
            <>
              <div>
                <label className="block text-sm font-medium mb-1">其他承租人</label>
                <CoTenantsEditor value={coTenants} onChange={setCoTenants} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">租金補貼</label>
                <SubsidyEditor value={subsidy} onChange={setSubsidy} />
              </div>
            </>
          )}
          <div>
            <label className="block text-sm font-medium mb-1">備註</label>
            <textarea className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} placeholder="選填" />
          </div>
          {contract && <p className="text-xs text-gray-400">改起租日、繳租日、租金、費用或繳費週期時，還沒收過錢的帳單會照新條件重新產生；已收款的帳單不會動。</p>}
          {error && <div className="text-sm text-red-500">{error}</div>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
            <button type="submit" disabled={saving} className="btn-primary flex-1 disabled:opacity-50">{saving ? '儲存中…' : contract ? '儲存' : '新增合約'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
