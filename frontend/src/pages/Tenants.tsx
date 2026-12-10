import { useEffect, useState } from 'react';
import { X, Plus, Search, MessageCircle, Phone, Mail, Home, CheckCircle2, History, Gauge, Users, Link2, Upload, Building2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import { Tenant, Property, Contract, RentRecord } from '../types';
import HowTo from '../components/HowTo';

type FilterType = 'all' | 'active' | 'no_contract' | 'line_bound';

interface CreditOverview {
  tenantId: string;
  score: number;
  grade: string;
  onTimeRate: number;
  totalRecords: number;
  crossLandlord: boolean;
}
const GRADE_CLASS: Record<string, string> = {
  'A+': 'bg-green-100 text-green-700',
  A: 'bg-green-100 text-green-700',
  B: 'bg-blue-100 text-blue-700',
  C: 'bg-amber-100 text-amber-700',
  D: 'bg-red-100 text-red-600',
};

export default function Tenants() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [historyTenant, setHistoryTenant] = useState<Tenant | null>(null);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editTenant, setEditTenant] = useState<Tenant | null>(null);
  const [creditTenant, setCreditTenant] = useState<Tenant | null>(null);
  const [credits, setCredits] = useState<Record<string, CreditOverview>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => { fetchAll(); }, []);

  async function fetchAll() {
    setLoading(true);
    const [t, p, c, cr] = await Promise.all([
      api.get('/tenants'),
      api.get('/properties'),
      api.get('/contracts'),
      api.get('/tenant-credit'),
    ]);
    setTenants(t.data);
    setProperties(p.data);
    setContracts(c.data);
    setCredits(Object.fromEntries((cr.data as CreditOverview[]).map((x) => [x.tenantId, x])));
    setLoading(false);
  }

  async function copyPayLink(tenant: Tenant) {
    try {
      const { data } = await api.get(`/tenants/${tenant.id}/pay-link`);
      const text = `${tenant.name} 您好，這是您的繳租連結，可查看應繳金額與匯款帳戶，轉帳後請點「我已轉帳」回報：\n${data.url}`;
      try {
        await navigator.clipboard.writeText(text);
        alert(`已複製 ${tenant.name} 的付款連結，貼到 LINE 傳給租客即可：\n\n${data.url}`);
      } catch {
        prompt('請複製以下內容傳給租客：', text);
      }
    } catch {
      alert('無法取得付款連結，請稍後再試');
    }
  }

  async function deleteTenant(id: string) {
    if (!confirm('確定要刪除此租客？\n會一併刪除這位租客的合約與租金紀錄，無法復原。')) return;
    await api.delete(`/tenants/${id}`);
    fetchAll();
  }

  const filtered = tenants
    .filter((t) => {
      const hasActive = contracts.some((c) => c.tenantId === t.id && c.status === 'ACTIVE');
      if (filter === 'active') return hasActive;
      if (filter === 'no_contract') return !hasActive;
      if (filter === 'line_bound') return !!t.lineUserId;
      return true;
    })
    .filter((t) => {
      if (!search) return true;
      return t.name.includes(search) || t.phone.includes(search) || (t.email ?? '').includes(search) || (t.companyName ?? '').includes(search);
    });

  const filterCounts = {
    all: tenants.length,
    active: tenants.filter((t) => contracts.some((c) => c.tenantId === t.id && c.status === 'ACTIVE')).length,
    no_contract: tenants.filter((t) => !contracts.some((c) => c.tenantId === t.id && c.status === 'ACTIVE')).length,
    line_bound: tenants.filter((t) => !!t.lineUserId).length,
  };

  const allUnits = properties.flatMap((p) => p.units);

  return (
    <div className="px-6 py-6 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">租客管理</h1>
          <p className="text-xs text-gray-400 mt-0.5">共 {tenants.length} 位租客</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/import')} className="btn-secondary text-sm flex items-center gap-1.5">
            <Upload className="w-4 h-4" />匯入 Excel
          </button>
          <button onClick={() => navigate('/messages')} className="btn-secondary text-sm flex items-center gap-1.5">
            <MessageCircle className="w-4 h-4" />群發訊息
          </button>
          <button onClick={() => setShowAdd(true)} className="btn-primary text-sm flex items-center gap-1.5">
            <Plus className="w-4 h-4" />新增租客
          </button>
        </div>
      </div>

      <HowTo module="tenants" />

      {/* Filters + Search */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm border border-gray-100">
          {([
            { key: 'all', label: '全部' },
            { key: 'active', label: '租住中' },
            { key: 'no_contract', label: '無合約' },
            { key: 'line_bound', label: 'LINE 已綁定' },
          ] as const).map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${filter === f.key ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {f.label} ({filterCounts[f.key]})
            </button>
          ))}
        </div>
        <div className="relative flex-1 max-w-xs">
          <input
            type="text"
            placeholder="搜尋姓名、電話或 Email"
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
          {search ? `找不到「${search}」的相關租客` : '尚無租客，請新增'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((tenant) => {
            const activeContract = contracts.find((c) => c.tenantId === tenant.id && c.status === 'ACTIVE');
            const activeCount = contracts.filter((c) => c.tenantId === tenant.id && c.status === 'ACTIVE').length;
            const multi = activeCount > 1 || tenant.tenantType === 'COMPANY';
            const unit = activeContract ? allUnits.find((u) => u.id === activeContract.unitId) : null;
            const property = unit ? properties.find((p) => p.id === unit.propertyId) : null;

            return (
              <div key={tenant.id} className="bg-white rounded-2xl border border-gray-100 p-4 hover:shadow-sm transition-shadow">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-brand/10 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-brand font-bold text-sm">{tenant.name.charAt(0)}</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-gray-800">{tenant.name}</span>
                        {tenant.tenantType === 'COMPANY' && tenant.companyName && (
                          <span className="text-xs bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full">{tenant.companyName}</span>
                        )}
                        {tenant.lineUserId && (
                          <span className="flex items-center gap-0.5 text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3 h-3" />LINE
                          </span>
                        )}
                        {credits[tenant.id] && credits[tenant.id].totalRecords > 0 && (
                          <button
                            onClick={() => setCreditTenant(tenant)}
                            className={`flex items-center gap-0.5 text-xs px-1.5 py-0.5 rounded-full ${GRADE_CLASS[credits[tenant.id].grade] ?? 'bg-gray-100 text-gray-500'}`}
                          >
                            <Gauge className="w-3 h-3" />信用 {credits[tenant.id].grade}
                            {credits[tenant.id].crossLandlord && <Users className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-gray-400 mt-0.5">
                        <Phone className="w-3 h-3" />{tenant.phone}
                        {tenant.birthday && <span className="ml-1">・生日 {tenant.birthday.slice(5, 10).replace('-', '/')}</span>}
                        {tenant.emergencyContact && <span className="ml-1">・緊急聯絡 {tenant.emergencyContact}{tenant.emergencyPhone ? ` ${tenant.emergencyPhone}` : ''}</span>}
                      </div>
                    </div>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${activeContract ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {activeContract ? '租住中' : '無合約'}
                  </span>
                </div>

                {tenant.email && (
                  <div className="flex items-center gap-1 text-xs text-gray-400 mb-2">
                    <Mail className="w-3 h-3" />{tenant.email}
                  </div>
                )}

                {activeCount > 1 && (
                  <button onClick={() => navigate(`/tenants/${tenant.id}/overview`)} className="w-full flex items-center gap-1 text-xs text-gray-600 mb-2 bg-blue-50/60 rounded-lg px-3 py-1.5 hover:bg-blue-50">
                    <Building2 className="w-3 h-3 text-blue-600" />
                    <span>承租 {activeCount} 間：{contracts.filter((c) => c.tenantId === tenant.id && c.status === 'ACTIVE').slice(0, 3).map((c) => allUnits.find((u) => u.id === c.unitId)?.unitNumber).filter(Boolean).join('、')}{activeCount > 3 ? '…' : ''}</span>
                    <span className="ml-auto text-blue-600">看總覽 ›</span>
                  </button>
                )}
                {activeCount <= 1 && activeContract && unit && property && (
                  <div className="flex items-center gap-1 text-xs text-gray-500 mb-2 bg-warm rounded-lg px-3 py-1.5">
                    <Home className="w-3 h-3 text-brand" />
                    <span>{property.name} — 房號 {unit.unitNumber}</span>
                    <span className="ml-auto text-gray-400">
                      到期：{new Date(activeContract.endDate).toLocaleDateString('zh-TW')}
                    </span>
                  </div>
                )}

                {tenant.lineDisplayName && (
                  <div className="flex items-center gap-1 text-xs text-gray-400 mb-2">
                    <MessageCircle className="w-3 h-3 text-green-500" />LINE：{tenant.lineDisplayName}
                  </div>
                )}

                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-50">
                  <button
                    onClick={() => setHistoryTenant(tenant)}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors"
                  >
                    <History className="w-3.5 h-3.5" />繳租紀錄
                  </button>
                  {multi && (
                    <button
                      onClick={() => navigate(`/tenants/${tenant.id}/overview`)}
                      title="多間合約總覽：各間收租、批次加簽、合併報表"
                      className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors"
                    >
                      <Building2 className="w-3.5 h-3.5" />多間總覽
                    </button>
                  )}
                  <button
                    onClick={() => copyPayLink(tenant)}
                    title="複製這位租客的專屬付款連結，傳給租客；租客轉帳後可在連結裡按「我已轉帳」"
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5" />付款連結
                  </button>
                  <button
                    onClick={() => navigate(`/messages?tenant=${tenant.id}`)}
                    title="用 LINE 傳訊息、照片或文件給這位租客"
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />傳訊息
                  </button>
                  <button
                    onClick={() => setEditTenant(tenant)}
                    className="flex-1 text-xs text-center py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:border-brand hover:text-brand transition-colors"
                  >
                    編輯
                  </button>
                  <button
                    onClick={() => deleteTenant(tenant.id)}
                    className="text-xs px-3 py-1.5 border border-red-100 rounded-lg text-red-400 hover:bg-red-50 transition-colors"
                  >
                    刪除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAdd && <TenantModal onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); fetchAll(); }} />}
      {editTenant && <TenantModal tenant={editTenant} onClose={() => setEditTenant(null)} onSaved={() => { setEditTenant(null); fetchAll(); }} />}
      {historyTenant && <TenantHistoryDrawer tenant={historyTenant} onClose={() => setHistoryTenant(null)} />}
      {creditTenant && <CreditModal tenant={creditTenant} onClose={() => setCreditTenant(null)} />}
    </div>
  );
}

function CreditModal({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  const [data, setData] = useState<{
    score: number; grade: string; onTimeRate: number; avgDelayDays: number;
    totalRecords: number; crossLandlord: boolean;
    breakdown: { onTime: number; late: number; overdue: number; partial: number };
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/tenants/${tenant.id}/credit`).then((r) => { setData(r.data); setLoading(false); });
  }, [tenant.id]);

  const scoreColor = (s: number) => (s >= 740 ? 'text-green-500' : s >= 670 ? 'text-blue-500' : s >= 580 ? 'text-amber-500' : 'text-red-500');

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg flex items-center gap-2"><Gauge className="w-5 h-5 text-brand" />租客信用分</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-gray-400 mb-4">{tenant.name}</p>

        {loading ? (
          <div className="text-center py-10 text-gray-400 text-sm">計算中...</div>
        ) : data && (
          <>
            <div className="flex items-center gap-4 bg-warm rounded-2xl p-4 mb-4">
              <div className="text-center">
                <div className={`text-4xl font-bold ${scoreColor(data.score)}`}>{data.score}</div>
                <div className={`text-xs font-semibold mt-0.5 inline-block px-2 py-0.5 rounded-full ${GRADE_CLASS[data.grade] ?? 'bg-gray-100 text-gray-500'}`}>等級 {data.grade}</div>
              </div>
              <div className="flex-1 text-xs text-gray-600 space-y-1">
                <div className="flex justify-between"><span className="text-gray-400">準時繳納率</span><span className="font-medium">{Math.round(data.onTimeRate * 100)}%</span></div>
                <div className="flex justify-between"><span className="text-gray-400">平均逾期</span><span className="font-medium">{data.avgDelayDays.toFixed(1)} 天</span></div>
                <div className="flex justify-between"><span className="text-gray-400">納入紀錄</span><span className="font-medium">{data.totalRecords} 筆</span></div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 mb-4 text-center">
              <div><div className="text-lg font-bold text-green-500">{data.breakdown.onTime}</div><div className="text-xs text-gray-400">準時</div></div>
              <div><div className="text-lg font-bold text-amber-500">{data.breakdown.late}</div><div className="text-xs text-gray-400">遲繳</div></div>
              <div><div className="text-lg font-bold text-orange-500">{data.breakdown.partial}</div><div className="text-xs text-gray-400">部分</div></div>
              <div><div className="text-lg font-bold text-red-500">{data.breakdown.overdue}</div><div className="text-xs text-gray-400">逾期</div></div>
            </div>

            {data.crossLandlord && (
              <div className="flex items-center gap-1.5 text-xs text-brand bg-brand/5 rounded-lg px-3 py-2">
                <Users className="w-3.5 h-3.5" />此分數已整合該租客在多位房東的繳租歷史
              </div>
            )}
            {data.totalRecords === 0 && (
              <div className="text-xs text-gray-400 text-center">尚無已到期的繳租紀錄，分數為中性基準。</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function TenantModal({ tenant, onClose, onSaved }: {
  tenant?: Tenant;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!tenant;
  const [form, setForm] = useState({
    tenantType: tenant?.tenantType ?? 'PERSON',
    name: tenant?.name ?? '',
    phone: tenant?.phone ?? '',
    email: tenant?.email ?? '',
    idNumber: tenant?.idNumber ?? '',
    companyName: tenant?.companyName ?? '',
    companyTaxId: tenant?.companyTaxId ?? '',
    birthday: tenant?.birthday ? tenant.birthday.slice(0, 10) : '',
    registeredAddress: tenant?.registeredAddress ?? '',
    mailingAddress: tenant?.mailingAddress ?? '',
    emergencyContact: tenant?.emergencyContact ?? '',
    emergencyPhone: tenant?.emergencyPhone ?? '',
  });
  const [error, setError] = useState('');
  const company = form.tenantType === 'COMPANY';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (isEdit) await api.put(`/tenants/${tenant!.id}`, form);
      else await api.post('/tenants', form);
      onSaved();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? '儲存失敗，請稍後再試');
    }
  }
  const field = (k: keyof typeof form, label: React.ReactNode, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      <input className="input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg">{isEdit ? '編輯租客' : '新增租客'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-1 bg-gray-100 rounded-xl p-1">
            {([['PERSON', '個人'], ['COMPANY', '公司／機構']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setForm({ ...form, tenantType: k })} className={`py-1.5 rounded-lg text-sm ${form.tenantType === k ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}>{l}</button>
            ))}
          </div>
          {company && (
            <div className="grid grid-cols-2 gap-2">
              {field('companyName', <>公司／機構名稱 <span className="text-red-400">*</span></>, { required: true })}
              {field('companyTaxId', '統一編號', { inputMode: 'numeric', maxLength: 8 })}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {field('name', <>{company ? '代表人／聯絡人' : '姓名'} <span className="text-red-400">*</span></>, { required: true })}
            {field('phone', <>電話 <span className="text-red-400">*</span></>, { required: true })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {field('idNumber', '身分證字號')}
            {field('birthday', '生日', { type: 'date' })}
          </div>
          {field('email', 'Email', { type: 'email' })}
          {field('registeredAddress', company ? '登記地址' : '戶籍地址')}
          {field('mailingAddress', '通訊地址', { placeholder: '同戶籍地址可不填' })}
          <div className="grid grid-cols-2 gap-2">
            {field('emergencyContact', '緊急聯絡人', { placeholder: '姓名／關係' })}
            {field('emergencyPhone', '緊急聯絡電話')}
          </div>
          <p className="text-xs text-gray-400">地址、身分證字號會帶入租約書的承租人欄位。</p>
          {error && <div className="text-sm text-red-500">{error}</div>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button>
            <button type="submit" className="btn-primary flex-1">{isEdit ? '儲存' : '新增'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function TenantHistoryDrawer({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  const [records, setRecords] = useState<RentRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get('/rent-records').then((r) => {
      const filtered = r.data.filter((rec: RentRecord) =>
        rec.contract?.tenant?.id === tenant.id || rec.contract?.tenantId === tenant.id
      );
      setRecords(filtered.sort((a: RentRecord, b: RentRecord) => {
        if (b.year !== a.year) return b.year - a.year;
        return b.month - a.month;
      }));
      setLoading(false);
    });
  }, [tenant.id]);

  const statusLabel = (s: string) => ({ PAID: '已繳', PENDING: '待繳', OVERDUE: '逾期', PARTIAL: '部分' }[s] ?? s);
  const statusClass = (s: string) => ({
    PAID: 'bg-green-100 text-green-700',
    PENDING: 'bg-blue-50 text-blue-600',
    OVERDUE: 'bg-red-100 text-red-600',
    PARTIAL: 'bg-orange-100 text-orange-600',
  }[s] ?? 'bg-gray-100 text-gray-500');

  const totalPaid = records.filter(r => r.status === 'PAID').reduce((s, r) => s + Number(r.paidAmount ?? r.amount), 0);
  const totalOverdue = records.filter(r => r.status === 'OVERDUE').reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="font-bold text-lg text-gray-800">{tenant.name}</h3>
            <p className="text-xs text-gray-400">繳租歷史記錄</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-3 gap-3 px-5 py-3 border-b border-gray-100">
          <div className="text-center">
            <div className="text-xs text-gray-400 mb-0.5">總記錄</div>
            <div className="font-bold text-gray-800">{records.length} 筆</div>
          </div>
          <div className="text-center">
            <div className="text-xs text-gray-400 mb-0.5">累計已繳</div>
            <div className="font-bold text-brand">NT${totalPaid.toLocaleString()}</div>
          </div>
          <div className="text-center">
            <div className="text-xs text-gray-400 mb-0.5">欠款</div>
            <div className={`font-bold ${totalOverdue > 0 ? 'text-red-500' : 'text-gray-500'}`}>
              NT${totalOverdue.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Records list */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div className="text-center py-8 text-gray-400 text-sm">載入中...</div>
          ) : records.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-sm">尚無繳租記錄</div>
          ) : (
            <div className="space-y-2">
              {records.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2.5 border-b border-gray-50">
                  <div>
                    <div className="text-sm font-medium text-gray-700">
                      {r.year} 年 {r.month} 月
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5">
                      {r.contract?.unit?.unitNumber && `房號 ${r.contract.unit.unitNumber} · `}
                      到期 {new Date(r.dueDate).toLocaleDateString('zh-TW')}
                    </div>
                    {r.paidDate && (
                      <div className="text-xs text-gray-400">
                        繳納 {new Date(r.paidDate).toLocaleDateString('zh-TW')}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-gray-700">
                      NT${Number(r.status === 'PAID' ? (r.paidAmount ?? r.amount) : r.amount).toLocaleString()}
                    </div>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${statusClass(r.status)}`}>
                      {statusLabel(r.status)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
