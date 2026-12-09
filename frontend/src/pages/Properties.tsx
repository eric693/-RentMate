import { useEffect, useState } from 'react';
import { X, Plus, Building2, Home, TrendingUp, Users, Upload } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import { Property, Unit, Tenant, Contract } from '../types';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import PropertyFiles from '../components/PropertyFiles';
import { ApplySettingsModal, BatchAddUnitsModal, BatchEditUnitsModal, EquipmentModal, FeeDefaultsEditor, PropertyExtraFields, propertyExtraOf } from '../components/UnitTools';
import { endLabel, errMsg } from '../lib/lease';
import { FeeDefault } from '../types';

type Tool = { kind: 'batchAdd' | 'batchEdit'; property: Property } | { kind: 'equip' | 'apply'; property: Property; unit: Unit };

export default function Properties() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);
  const [showAddProperty, setShowAddProperty] = useState(false);
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [editUnit, setEditUnit] = useState<Unit | null>(null);
  const [editProperty, setEditProperty] = useState<Property | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VACANT' | 'OCCUPIED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [filesFor, setFilesFor] = useState<{ property: Property; unitId: string | null } | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3000); };
  const fullProperty = (id: string) => properties.find((p) => p.id === id)!;
  const navigate = useNavigate();

  useEffect(() => { fetchAll(); }, []);
  useEffect(() => {
    if (properties.length > 0 && !selectedProperty) setSelectedProperty(properties[0]);
  }, [properties]);

  async function fetchAll() {
    setLoading(true);
    const [p, c] = await Promise.all([
      api.get('/properties'),
      api.get('/contracts'),
    ]);
    setProperties(p.data);
    setContracts(c.data);
    setLoading(false);
  }

  async function deleteProperty(id: string) {
    if (!confirm('確定刪除此物業？\n底下所有房間、合約、租金紀錄、支出、水電帳單與報修都會一併刪除，無法復原。')) return;
    await api.delete(`/properties/${id}`);
    setSelectedProperty(null);
    fetchAll();
  }

  // 搜尋：物業名／地址命中則整棟顯示；否則只留房號、類型或租客符合的房間
  const tenantOf = (unitId: string) => contracts.find((c) => c.unitId === unitId && c.status === 'ACTIVE')?.tenant;
  const shownProperties = properties
    .map((p) => {
      const propHit = matches(search, p.name, p.address);
      const units = p.units.filter((u) =>
        (statusFilter === 'ALL' || u.status === statusFilter)
        && (propHit || matches(search, u.unitNumber, u.type, tenantOf(u.id)?.name, tenantOf(u.id)?.phone)));
      return { ...p, units };
    })
    .filter((p) => p.units.length > 0 || (statusFilter === 'ALL' && matches(search, p.name, p.address)));

  const units = selectedProperty?.units ?? [];
  const totalUnits = properties.reduce((s, p) => s + p.units.length, 0);
  const occupiedUnits = properties.reduce((s, p) => s + p.units.filter((u) => u.status === 'OCCUPIED').length, 0);
  const totalRent = properties.reduce((s, p) => s + p.units.filter((u) => u.status === 'OCCUPIED').reduce((ss, u) => ss + Number(u.monthlyRent), 0), 0);

  return (
    <div className="px-6 py-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-800">房務管理</h1>
          <p className="text-xs text-gray-400 mt-0.5">管理物業與房間資訊</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/import')} className="btn-secondary text-sm flex items-center gap-1.5">
            <Upload className="w-4 h-4" />匯入 Excel
          </button>
          <button onClick={() => setShowAddProperty(true)} className="btn-primary text-sm flex items-center gap-1.5">
            <Plus className="w-4 h-4" />新增物業
          </button>
        </div>
      </div>

      <HowTo module="properties" />

      {/* Overall stats */}
      {totalUnits > 0 && (
        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-center gap-2 mb-2">
              <Building2 className="w-4 h-4 text-brand" />
              <span className="text-xs text-gray-400">物業 / 房間</span>
            </div>
            <div className="text-lg font-bold text-gray-800">{properties.length} 棟 / {totalUnits} 間</div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-center gap-2 mb-2">
              <Home className="w-4 h-4 text-green-500" />
              <span className="text-xs text-gray-400">入住率</span>
            </div>
            <div className="text-lg font-bold text-gray-800">
              {totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0}%
              <span className="text-xs text-gray-400 font-normal ml-1">{occupiedUnits}/{totalUnits} 間</span>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-center gap-2 mb-2">
              <TrendingUp className="w-4 h-4 text-blue-500" />
              <span className="text-xs text-gray-400">月收租總額</span>
            </div>
            <div className="text-lg font-bold text-brand">NT${totalRent.toLocaleString()}</div>
          </div>
        </div>
      )}

      {/* Quick links */}
      <div className="flex gap-2 mb-5">
        <button onClick={() => navigate('/tenants')} className="flex items-center gap-1.5 text-xs border border-gray-200 rounded-lg px-3 py-1.5 text-gray-600 hover:border-brand hover:text-brand transition-colors">
          <Users className="w-3.5 h-3.5" />管理租客
        </button>
        <button onClick={() => navigate('/contracts')} className="flex items-center gap-1.5 text-xs border border-gray-200 rounded-lg px-3 py-1.5 text-gray-600 hover:border-brand hover:text-brand transition-colors">
          管理合約
        </button>
      </div>

      {properties.length > 0 && (
        <div className="flex items-center gap-3 mb-4 flex-wrap">
          <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm border border-gray-100">
            {([['ALL', '全部房間'], ['VACANT', '空房'], ['OCCUPIED', '已出租']] as const).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${statusFilter === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <SearchBox value={search} onChange={setSearch} placeholder="搜尋物業、地址、房號、租客" />
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-400">載入中...</div>
      ) : properties.length > 0 && shownProperties.length === 0 ? (
        <div className="text-center py-12 text-gray-400 text-sm">找不到符合的物業或房間</div>
      ) : properties.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 text-center py-16">
          <Building2 className="w-12 h-12 text-gray-200 mx-auto mb-3" />
          <div className="text-gray-500 font-medium mb-1">尚未建立任何物業</div>
          <div className="text-xs text-gray-400 mb-4">新增第一個物業以開始管理您的房源</div>
          <button onClick={() => setShowAddProperty(true)} className="btn-primary text-sm">新增物業</button>
        </div>
      ) : (
        <div className="space-y-4">
          {shownProperties.map((property) => (
            <PropertyCard
              key={property.id}
              property={property}
              contracts={contracts}
              isSelected={selectedProperty?.id === property.id}
              onSelect={() => setSelectedProperty(property)}
              onDelete={() => deleteProperty(property.id)}
              onEdit={() => setEditProperty(properties.find((p) => p.id === property.id) ?? null)}
              onAddUnit={() => { setSelectedProperty(property); setShowAddUnit(true); }}
              onEditUnit={(unit) => { setSelectedProperty(property); setEditUnit(unit); }}
              onRefresh={fetchAll}
              onFiles={(unitId) => setFilesFor({ property, unitId })}
              onMessage={(q) => navigate(`/messages?${q}`)}
              onTool={(kind, unit) => setTool(unit ? { kind: kind as 'equip' | 'apply', property: fullProperty(property.id), unit } : { kind: kind as 'batchAdd' | 'batchEdit', property: fullProperty(property.id) })}
            />
          ))}
        </div>
      )}

      {toast && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg">{toast}</div>}
      {tool?.kind === 'batchAdd' && <BatchAddUnitsModal property={tool.property} onClose={() => setTool(null)} onSaved={(n) => { setTool(null); flash(`已建立 ${n} 間房間`); fetchAll(); }} />}
      {tool?.kind === 'batchEdit' && <BatchEditUnitsModal property={tool.property} onClose={() => setTool(null)} onSaved={() => { setTool(null); flash('已儲存'); fetchAll(); }} />}
      {tool?.kind === 'equip' && (
        <EquipmentModal unit={tool.unit} locked={tool.unit.status === 'OCCUPIED'} onClose={() => setTool(null)} onSaved={() => { setTool(null); flash('設備清單已儲存'); fetchAll(); }} />
      )}
      {tool?.kind === 'apply' && <ApplySettingsModal unit={tool.unit} property={tool.property} onClose={() => setTool(null)} onSaved={(n) => { setTool(null); flash(`已套用到 ${n} 間`); fetchAll(); }} />}
      {filesFor && <PropertyFiles property={filesFor.property} unitId={filesFor.unitId} onClose={() => setFilesFor(null)} />}
      {showAddProperty && <AddPropertyModal onClose={() => setShowAddProperty(false)} onSaved={fetchAll} />}
      {editProperty && <AddPropertyModal property={editProperty} onClose={() => setEditProperty(null)} onSaved={fetchAll} />}
      {showAddUnit && selectedProperty && (
        <AddUnitModal
          propertyId={selectedProperty.id}
          onClose={() => setShowAddUnit(false)}
          onSaved={() => { setShowAddUnit(false); fetchAll(); }}
        />
      )}
      {editUnit && (
        <EditUnitModal
          unit={editUnit}
          onClose={() => setEditUnit(null)}
          onSaved={() => { setEditUnit(null); fetchAll(); }}
        />
      )}
    </div>
  );
}

function PropertyCard({
  property, contracts, isSelected, onSelect, onDelete, onEdit, onAddUnit, onEditUnit, onRefresh, onFiles, onMessage, onTool
}: {
  onTool: (kind: string, unit?: Unit) => void;
  onFiles: (unitId: string | null) => void;
  onMessage: (query: string) => void;
  onEdit: () => void;
  property: Property;
  contracts: Contract[];
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onAddUnit: () => void;
  onEditUnit: (unit: Unit) => void;
  onRefresh: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const units = property.units;
  const occupied = units.filter((u) => u.status === 'OCCUPIED').length;
  const totalRent = units.filter((u) => u.status === 'OCCUPIED').reduce((s, u) => s + Number(u.monthlyRent), 0);

  async function deleteUnit(unitId: string) {
    if (!confirm('確定刪除此房間？\n這間房的合約、租金紀錄、報修、電費紀錄都會一併刪除，無法復原。')) return;
    await api.delete(`/units/${unitId}`);
    onRefresh();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      {/* Property header */}
      <div
        className="flex items-center justify-between px-5 py-4 cursor-pointer hover:bg-warm/50 transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-brand/10 rounded-xl flex items-center justify-center flex-shrink-0">
            <Building2 className="w-4 h-4 text-brand" />
          </div>
          <div>
            <div className="font-semibold text-gray-800">{property.name}</div>
            <div className="text-xs text-gray-400 mt-0.5">{property.address}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 text-right">
          <div>
            <div className="text-xs text-gray-400">入住 {occupied}/{units.length} 間</div>
            {totalRent > 0 && <div className="text-xs font-medium text-brand">NT${totalRent.toLocaleString()}/月</div>}
          </div>
          <div className="flex gap-1">
            <button
              onClick={(e) => { e.stopPropagation(); onAddUnit(); }}
              className="text-xs px-2 py-1 bg-brand text-white rounded-lg hover:bg-brand-dark transition-colors"
            >
              + 房間
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onTool('batchAdd'); }}
              className="text-xs px-2 py-1 text-brand border border-brand/30 rounded-lg hover:bg-brand/5 transition-colors"
              title="樓層 × 房號一次建好多間"
            >
              批次新增
            </button>
            {units.length > 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); onTool('batchEdit'); }}
                className="text-xs px-2 py-1 text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                title="用表格一次改月租、押金、坪數"
              >
                批次編輯
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onFiles(null); }}
              className="text-xs px-2 py-1 text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
              title="照片、公告、文件，可用 LINE 傳給租客"
            >
              檔案
            </button>
            {occupied > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); onMessage(`property=${property.id}`); }}
                className="text-xs px-2 py-1 text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                title="用 LINE 發訊息給這棟的租客"
              >
                通知住戶
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onEdit(); }}
              className="text-xs px-2 py-1 text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
            >
              編輯
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              className="text-xs px-2 py-1 text-red-400 border border-red-100 rounded-lg hover:bg-red-50 transition-colors"
            >
              刪除
            </button>
          </div>
          <span className={`text-gray-400 text-sm transition-transform ${expanded ? 'rotate-180' : ''}`}>▾</span>
        </div>
      </div>

      {/* Units */}
      {expanded && (
        <div className="border-t border-gray-100">
          {units.length === 0 ? (
            <div className="px-5 py-6 text-center text-gray-400 text-sm">
              尚無房間，<button onClick={onAddUnit} className="text-brand hover:underline">新增第一間房間</button>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {units.map((unit) => {
                const activeContract = contracts.find((c) => c.unitId === unit.id && c.status === 'ACTIVE');
                return (
                  <div key={unit.id} className="flex items-center justify-between px-5 py-3 hover:bg-warm/30 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${unit.status === 'OCCUPIED' ? 'bg-green-400' : 'bg-gray-300'}`} />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-700 text-sm">{unit.unitNumber}</span>
                          {unit.floor && <span className="text-xs text-gray-400">{unit.floor}F</span>}
                          {unit.type && <span className="text-xs text-gray-400">{unit.type}</span>}
                          {unit.areaPing != null && <span className="text-xs text-gray-400">{Number(unit.areaPing)} 坪</span>}
                          <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${unit.status === 'OCCUPIED' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {unit.status === 'OCCUPIED' ? '已出租' : '空房'}
                          </span>
                        </div>
                        {activeContract?.tenant && (
                          <div className="text-xs text-gray-400 mt-0.5">
                            租客：{activeContract.tenant.name} · {activeContract.tenant.phone}
                          </div>
                        )}
                        {(unit.equipment?.length || unit.feeDefaults?.length) ? (
                          <div className="text-xs text-gray-400 mt-0.5">
                            {unit.equipment?.length ? `設備 ${unit.equipment.length} 項` : ''}
                            {unit.equipment?.length && unit.feeDefaults?.length ? '・' : ''}
                            {unit.feeDefaults?.length ? `預設費用 ${unit.feeDefaults.map((f) => f.name).join('、')}` : ''}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="font-semibold text-gray-700 text-sm">NT${Number(unit.monthlyRent).toLocaleString()}</div>
                        {activeContract ? (
                          <div className="text-xs text-gray-400">{activeContract.openEnded ? '不定期' : `到期 ${endLabel(activeContract)}`}</div>
                        ) : unit.deposit != null ? (
                          <div className="text-xs text-gray-400">押金 NT${Number(unit.deposit).toLocaleString()}</div>
                        ) : null}
                      </div>
                      <div className="flex gap-1 flex-wrap justify-end">
                        <button onClick={() => onTool('equip', unit)} className="text-xs px-2 py-1 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors" title="設備、鑰匙、門禁，點交時可帶入">
                          設備
                        </button>
                        {units.length > 1 && (
                          <button onClick={() => onTool('apply', unit)} className="text-xs px-2 py-1 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors" title="把這間的設備、預設費用、租金套用到其他房間">
                            套用
                          </button>
                        )}
                        <button onClick={() => onFiles(unit.id)} className="text-xs px-2 py-1 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors">
                          檔案
                        </button>
                        {activeContract?.tenant && (
                          <button onClick={() => onMessage(`tenant=${activeContract.tenantId}`)} className="text-xs px-2 py-1 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors">
                            傳訊息
                          </button>
                        )}
                        <button onClick={() => onEditUnit(unit)} className="text-xs px-2 py-1 border border-gray-200 rounded-lg text-gray-500 hover:border-brand hover:text-brand transition-colors">
                          編輯
                        </button>
                        <button onClick={() => deleteUnit(unit.id)} className="text-xs px-2 py-1 border border-red-100 rounded-lg text-red-400 hover:bg-red-50 transition-colors">
                          刪除
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-sm max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AddPropertyModal({ property, onClose, onSaved }: { property?: Property; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: property?.name ?? '', address: property?.address ?? '', description: property?.description ?? '',
  });
  const [extra, setExtra] = useState(propertyExtraOf(property));
  const [error, setError] = useState('');
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (property) await api.put(`/properties/${property.id}`, { ...form, ...extra });
      else await api.post('/properties', { ...form, ...extra });
      onSaved(); onClose();
    } catch (err) { setError(errMsg(err)); }
  }
  return (
    <Modal title={property ? '編輯物業' : '新增物業'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div><label className="block text-sm font-medium mb-1">物業名稱 <span className="text-red-400">*</span></label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></div>
        <div><label className="block text-sm font-medium mb-1">地址 <span className="text-red-400">*</span></label><input className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} required /></div>
        <div><label className="block text-sm font-medium mb-1">說明</label><textarea className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={2} /></div>
        <PropertyExtraFields value={extra} onChange={setExtra} />
        {error && <div className="text-sm text-red-500">{error}</div>}
        <div className="flex gap-2"><button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button><button type="submit" className="btn-primary flex-1">{property ? '儲存' : '新增'}</button></div>
      </form>
    </Modal>
  );
}

function UnitForm({ unit, propertyId, onClose, onSaved }: { unit?: Unit; propertyId?: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    unitNumber: unit?.unitNumber ?? '',
    floor: unit?.floor != null ? String(unit.floor) : '',
    type: unit?.type ?? '',
    monthlyRent: unit ? String(Number(unit.monthlyRent)) : '',
    deposit: unit?.deposit != null ? String(Number(unit.deposit)) : '',
    areaPing: unit?.areaPing != null ? String(Number(unit.areaPing)) : '',
  });
  const [fees, setFees] = useState<FeeDefault[]>(unit?.feeDefaults ?? []);
  const [error, setError] = useState('');
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const body = { ...form, feeDefaults: fees.filter((f) => f.name || f.amount) };
      if (unit) await api.put(`/units/${unit.id}`, body);
      else await api.post(`/properties/${propertyId}/units`, body);
      onSaved(); onClose();
    } catch (err) { setError(errMsg(err)); }
  }
  const field = (k: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label className="block text-sm font-medium mb-1">{label}</label><input className="input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} /></div>
  );
  return (
    <Modal title={unit ? '編輯房間' : '新增房間'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {field('unitNumber', '房號 *', { required: true })}
        <div className="grid grid-cols-2 gap-2">
          {field('floor', '樓層', { type: 'number' })}
          {field('type', '類型', { placeholder: '套房、兩房...' })}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {field('monthlyRent', '月租金 *', { type: 'number', required: true })}
          {field('deposit', '押金', { type: 'number', placeholder: form.monthlyRent ? String(Number(form.monthlyRent) * 2) : '' })}
          {field('areaPing', '坪數', { type: 'number', step: '0.1' })}
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">每月預設費用 <span className="text-xs text-gray-400 font-normal">（新合約自動帶入）</span></label>
          <FeeDefaultsEditor value={fees} onChange={setFees} />
        </div>
        {error && <div className="text-sm text-red-500">{error}</div>}
        <div className="flex gap-2"><button type="button" onClick={onClose} className="btn-secondary flex-1">取消</button><button type="submit" className="btn-primary flex-1">{unit ? '儲存' : '新增'}</button></div>
      </form>
    </Modal>
  );
}

function AddUnitModal({ propertyId, onClose, onSaved }: { propertyId: string; onClose: () => void; onSaved: () => void }) {
  return <UnitForm propertyId={propertyId} onClose={onClose} onSaved={onSaved} />;
}

function EditUnitModal({ unit, onClose, onSaved }: { unit: Unit; onClose: () => void; onSaved: () => void }) {
  return <UnitForm unit={unit} onClose={onClose} onSaved={onSaved} />;
}
