import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Home, Plus, Copy, Check, ExternalLink, Trash2, X, RefreshCw,
  Building2, MapPin, Tag, Calendar, ChevronDown, ChevronUp,
} from 'lucide-react';
import api from '../api/client';
import HowTo from '../components/HowTo';
import SearchBox, { matches } from '../components/SearchBox';
import Listing591Kit from '../components/Listing591Kit';

interface ListingRecord {
  id: string;
  platform: string;
  url?: string;
  notes?: string;
  status: string;
  listedAt: string;
  expiresAt?: string;
}

interface VacantUnit {
  id: string;
  unitNumber: string;
  floor?: number;
  type?: string;
  monthlyRent: number;
  description?: string;
  propertyName: string;
  propertyAddress: string;
  listings: ListingRecord[];
  // 合約 60 天內到期、沒續約的出租中房間：可提前招租
  upcoming?: { availableFrom: string; endDate: string; tenantName: string; declined: boolean; contractId: string } | null;
}

// 台北時間 M/D
function md(iso: string) {
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000);
  return { m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
function availLabel(iso: string) { const x = md(iso); return `${x.m} 月 ${x.d} 日可入住`; }

const PLATFORMS = [
  { key: '591', label: '591 房屋交易', color: 'bg-red-100 text-red-700', url: 'https://house.591.com.tw/' },
  { key: 'facebook', label: 'Facebook 社團', color: 'bg-blue-100 text-blue-700', url: 'https://www.facebook.com/' },
  { key: 'dcard', label: 'Dcard', color: 'bg-green-100 text-green-700', url: 'https://www.dcard.tw/' },
  { key: 'line', label: 'LINE 社群', color: 'bg-green-100 text-green-700', url: '' },
  { key: 'other', label: '其他平台', color: 'bg-gray-100 text-gray-700', url: '' },
];

function generateCopy(unit: VacantUnit): string {
  const lines = [
    `🏠【出租】${unit.propertyName} ${unit.unitNumber}`,
    ``,
    `📍 地址：${unit.propertyAddress}`,
    unit.floor ? `🏢 樓層：${unit.floor} 樓` : '',
    unit.type ? `🛋 格局：${unit.type}` : '',
    `💰 月租：NT$${Number(unit.monthlyRent).toLocaleString()}（含管理費）`,
    ``,
    `✅ 特色：`,
    `  • 近捷運站，交通便利`,
    `  • 環境整潔，管理良好`,
    unit.upcoming ? `  • ${md(unit.upcoming.availableFrom).m}/${md(unit.upcoming.availableFrom).d} 起可入住，歡迎預約看房` : `  • 即租即住`,
    unit.description ? `\n📝 備注：${unit.description}` : '',
    ``,
    `📞 請私訊洽詢，謝謝！`,
  ].filter((l) => l !== undefined && l !== null);
  return lines.join('\n').replace(/\n\n\n/g, '\n\n').trim();
}

export default function Listings() {
  const [units, setUnits] = useState<VacantUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [addingListing, setAddingListing] = useState<string | null>(null);
  const [listingForm, setListingForm] = useState({ platform: '591', url: '', notes: '', expiresAt: '' });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [listFilter, setListFilter] = useState<'ALL' | 'SOON' | 'LISTED' | 'UNLISTED'>('ALL');
  const [kitUnit, setKitUnit] = useState<string | null>(null);
  // 沒有空房時，區分「還沒建房間」和「房間都租出去了」
  const [roomStats, setRoomStats] = useState<{ total: number; occupied: number } | null>(null);

  useEffect(() => { fetchUnits(); }, []);

  async function fetchUnits() {
    setLoading(true);
    const r = await api.get('/listings/vacant');
    setUnits(r.data);
    if (r.data.length === 0) {
      const p = await api.get('/properties').catch(() => null);
      const all = (p?.data ?? []).flatMap((x: { units?: { status: string }[] }) => x.units ?? []);
      setRoomStats({ total: all.length, occupied: all.filter((u: { status: string }) => u.status === 'OCCUPIED').length });
    }
    setLoading(false);
  }

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  function copyText(text: string, key: string) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
    showToast('已複製到剪貼簿');
  }

  async function submitListing(unitId: string) {
    setSaving(true);
    try {
      await api.post(`/listings/units/${unitId}`, listingForm);
      setAddingListing(null);
      setListingForm({ platform: '591', url: '', notes: '', expiresAt: '' });
      fetchUnits();
      showToast('刊登紀錄已新增');
    } catch { showToast('新增失敗'); }
    setSaving(false);
  }

  async function removeListing(id: string) {
    if (!confirm('確定刪除此刊登紀錄？')) return;
    await api.delete(`/listings/${id}`);
    fetchUnits();
    showToast('已刪除');
  }

  async function toggleListingStatus(listing: ListingRecord) {
    const next = listing.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await api.put(`/listings/${listing.id}`, { status: next });
    fetchUnits();
  }

  const platformInfo = (key: string) => PLATFORMS.find((p) => p.key === key) ?? PLATFORMS[4];

  return (
    <div className="px-6 py-6 max-w-4xl relative">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-gray-800 text-white text-sm px-4 py-2 rounded-xl shadow-lg">
          {toast}
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">空房刊登</h1>
          <p className="text-xs text-gray-400 mt-0.5">
            {units.filter((u) => !u.upcoming).length} 間空房
            {units.some((u) => u.upcoming) && ` · ${units.filter((u) => u.upcoming).length} 間即將空出`}
            {' · 管理招租文案與刊登狀態'}
          </p>
        </div>
      </div>

      <HowTo module="listings" />

      {kitUnit && (
        <Listing591Kit
          unitId={kitUnit}
          onClose={() => { setKitUnit(null); fetchUnits(); }}
          onListed={() => { setKitUnit(null); fetchUnits(); showToast('已記錄 591 刊登'); }}
        />
      )}

      {units.length > 0 && (
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <div className="flex gap-1 bg-white rounded-xl p-1 border border-gray-100">
            {([['ALL', '全部'], ...(units.some((u) => u.upcoming) ? [['SOON', '即將空出']] as const : []), ['LISTED', '刊登中'], ['UNLISTED', '尚未刊登']] as const).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setListFilter(k)}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${listFilter === k ? 'bg-brand text-white' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <SearchBox value={search} onChange={setSearch} placeholder="搜尋物業、地址、房號、平台" />
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-gray-400">載入中...</div>
      ) : units.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-12 px-6 text-center" data-testid="listings-empty">
          <Home className="w-12 h-12 text-gray-200 mx-auto mb-3" />
          <div className="text-gray-700 font-semibold">目前沒有空房可以刊登</div>
          <p className="text-sm text-gray-500 mt-2 max-w-md mx-auto leading-relaxed">
            這頁列出「空房」，以及合約 {60} 天內到期、還沒續約的房間（可以先招租）。
            {roomStats && (roomStats.total === 0
              ? '您還沒有建立任何房間，先到「房務」新增物業和房間。'
              : `您的 ${roomStats.total} 間房${roomStats.occupied === roomStats.total ? '都在出租中' : `有 ${roomStats.occupied} 間出租中，其餘不是空房狀態`}；有房客退租、或新增空房後，就會出現在這裡。`)}
          </p>
          <div className="flex items-center justify-center gap-2 mt-5 flex-wrap">
            <Link to="/properties" className="btn-primary text-sm flex items-center gap-1.5"><Plus className="w-4 h-4" />到房務新增房間</Link>
            {!!roomStats?.occupied && <Link to="/contracts" className="btn-secondary text-sm">看合約（辦退租）</Link>}
          </div>
          <p className="text-xs text-gray-400 mt-4">房間出租後，原本的刊登會自動下架並提醒您到平台關閉。</p>
        </div>
      ) : (
        <div className="space-y-4">
          {units
            .filter((u) => {
              const listed = u.listings.some((l) => l.status === 'ACTIVE');
              return (listFilter === 'ALL' || (listFilter === 'SOON' ? !!u.upcoming : listFilter === 'LISTED' ? listed : !listed))
                && matches(search, u.propertyName, u.propertyAddress, u.unitNumber, u.type, ...u.listings.map((l) => `${l.platform} ${l.notes ?? ''}`));
            })
            .map((unit) => {
            const isOpen = expanded === unit.id;
            const copyText_ = generateCopy(unit);
            const activeListings = unit.listings.filter((l) => l.status === 'ACTIVE');

            return (
              <div key={unit.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
                {/* Unit header */}
                <div className="p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 bg-warm rounded-xl flex items-center justify-center flex-shrink-0">
                        <Home className="w-5 h-5 text-brand" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-gray-800">{unit.unitNumber}</span>
                          {unit.type && (
                            <span className="text-xs bg-brand/10 text-brand px-2 py-0.5 rounded-full">{unit.type}</span>
                          )}
                          {unit.floor && (
                            <span className="text-xs text-gray-400">{unit.floor} 樓</span>
                          )}
                          {unit.upcoming ? (
                            <span className="text-xs bg-sky-100 text-sky-700 px-2 py-0.5 rounded-full font-medium" data-testid="upcoming-badge">{availLabel(unit.upcoming.availableFrom)}</span>
                          ) : (
                            <span className="text-xs bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full font-medium">空房</span>
                          )}
                        </div>
                        {unit.upcoming && (
                          <div className="text-xs text-sky-700 mt-1">
                            {unit.upcoming.tenantName} 的合約 {md(unit.upcoming.endDate).m}/{md(unit.upcoming.endDate).d} 到期
                            {unit.upcoming.declined ? '・房客已表示不續約' : '・尚未續約'}
                          </div>
                        )}
                        <div className="flex items-center gap-1 text-xs text-gray-400 mt-1">
                          <Building2 className="w-3 h-3" />{unit.propertyName}
                        </div>
                        <div className="flex items-center gap-1 text-xs text-gray-400 mt-0.5">
                          <MapPin className="w-3 h-3" />{unit.propertyAddress}
                        </div>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="font-bold text-brand text-lg">NT${Number(unit.monthlyRent).toLocaleString()}</div>
                      <div className="text-xs text-gray-400">/月</div>
                    </div>
                  </div>

                  {/* Active listing badges */}
                  {activeListings.length > 0 && (
                    <div className="flex gap-1.5 mt-3 flex-wrap">
                      {activeListings.map((l) => {
                        const p = platformInfo(l.platform);
                        return (
                          <span key={l.id} className={`text-xs px-2 py-0.5 rounded-full font-medium flex items-center gap-1 ${p.color}`}>
                            <Tag className="w-3 h-3" />{p.label}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Action buttons */}
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => copyText(copyText_, unit.id)}
                      className="flex items-center gap-1.5 text-xs border border-gray-200 rounded-lg px-3 py-1.5 hover:bg-gray-50 transition-colors"
                    >
                      {copied === unit.id ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
                      複製招租文案
                    </button>
                    <button
                      onClick={() => { setAddingListing(unit.id); setExpanded(unit.id); }}
                      className="flex items-center gap-1.5 text-xs border border-brand/30 rounded-lg px-3 py-1.5 text-brand hover:bg-brand/5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />新增刊登
                    </button>
                    <button
                      onClick={() => setKitUnit(unit.id)}
                      className="flex items-center gap-1.5 text-xs border border-red-200 rounded-lg px-3 py-1.5 text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Tag className="w-3.5 h-3.5" />591 刊登包
                    </button>
                    <button
                      onClick={() => setExpanded(isOpen ? null : unit.id)}
                      className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 ml-auto transition-colors"
                    >
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      {isOpen ? '收合' : '展開'}
                    </button>
                  </div>
                </div>

                {/* Expanded section */}
                {isOpen && (
                  <div className="border-t border-gray-50 px-4 pb-4 pt-3 space-y-4">
                    {/* Generated copy preview */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-gray-600">招租文案預覽</span>
                        <button
                          onClick={() => copyText(copyText_, unit.id + '_text')}
                          className="flex items-center gap-1 text-xs text-brand hover:underline"
                        >
                          {copied === unit.id + '_text' ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
                          複製
                        </button>
                      </div>
                      <pre className="bg-warm rounded-xl p-3 text-xs text-gray-600 whitespace-pre-wrap leading-relaxed font-sans border border-gray-100">
                        {copyText_}
                      </pre>
                    </div>

                    {/* Add listing form */}
                    {addingListing === unit.id && (
                      <div className="bg-brand/5 border border-brand/20 rounded-xl p-3">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-semibold text-brand">新增刊登紀錄</span>
                          <button onClick={() => setAddingListing(null)} className="text-gray-400 hover:text-gray-600">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="space-y-2">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">刊登平台</label>
                            <select
                              value={listingForm.platform}
                              onChange={(e) => setListingForm({ ...listingForm, platform: e.target.value })}
                              className="w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand bg-white"
                            >
                              {PLATFORMS.map((p) => (
                                <option key={p.key} value={p.key}>{p.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">刊登連結（選填）</label>
                            <input
                              type="url"
                              placeholder="https://..."
                              value={listingForm.url}
                              onChange={(e) => setListingForm({ ...listingForm, url: e.target.value })}
                              className="w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand bg-white"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-xs text-gray-500 mb-1">下架日期（選填）</label>
                              <input
                                type="date"
                                value={listingForm.expiresAt}
                                onChange={(e) => setListingForm({ ...listingForm, expiresAt: e.target.value })}
                                className="w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-gray-500 mb-1">備注</label>
                              <input
                                type="text"
                                placeholder="選填"
                                value={listingForm.notes}
                                onChange={(e) => setListingForm({ ...listingForm, notes: e.target.value })}
                                className="w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand bg-white"
                              />
                            </div>
                          </div>
                          <div className="flex gap-2 pt-1">
                            <button
                              onClick={() => submitListing(unit.id)}
                              disabled={saving}
                              className="flex-1 btn-primary text-sm flex items-center justify-center gap-1 disabled:opacity-50"
                            >
                              {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                              {saving ? '儲存中...' : '確認新增'}
                            </button>
                            {(() => {
                              const pInfo = platformInfo(listingForm.platform);
                              return pInfo.url ? (
                                <a
                                  href={pInfo.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-xs border border-gray-200 rounded-lg px-3 py-2 text-gray-500 hover:bg-gray-50 transition-colors whitespace-nowrap"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />前往刊登
                                </a>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Existing listings */}
                    {unit.listings.length > 0 && (
                      <div>
                        <div className="text-xs font-semibold text-gray-600 mb-2">刊登紀錄</div>
                        <div className="space-y-2">
                          {unit.listings.map((l) => {
                            const p = platformInfo(l.platform);
                            const isActive = l.status === 'ACTIVE';
                            return (
                              <div
                                key={l.id}
                                className={`flex items-center justify-between border rounded-xl px-3 py-2.5 ${isActive ? 'border-gray-100 bg-white' : 'border-gray-100 bg-gray-50 opacity-60'}`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${p.color}`}>{p.label}</span>
                                  <div className="text-xs text-gray-400">
                                    <div className="flex items-center gap-1">
                                      <Calendar className="w-3 h-3" />
                                      {new Date(l.listedAt).toLocaleDateString('zh-TW')}
                                      {l.expiresAt && ` ～ ${new Date(l.expiresAt).toLocaleDateString('zh-TW')}`}
                                    </div>
                                    {l.notes && <div className="mt-0.5">{l.notes}</div>}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                  {l.url && (
                                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="p-1 text-gray-400 hover:text-brand transition-colors">
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <button
                                    onClick={() => toggleListingStatus(l)}
                                    className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${isActive ? 'border-green-200 text-green-600 hover:bg-red-50 hover:text-red-500 hover:border-red-200' : 'border-gray-200 text-gray-400 hover:bg-green-50 hover:text-green-600 hover:border-green-200'}`}
                                  >
                                    {isActive ? '刊登中' : '已下架'}
                                  </button>
                                  <button onClick={() => removeListing(l.id)} className="p-1 text-gray-300 hover:text-red-400 transition-colors">
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
