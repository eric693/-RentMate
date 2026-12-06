import { useEffect, useState } from 'react';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import api from '../api/client';

// 總覽頁的經營圖表。顏色：類別用固定順序的分類色；狀態（已收／逾期…）用保留的狀態色，並一律附文字標籤。

const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', neutral: '#c2c2c2' };
const INK2 = '#666666';
const GRID = '#e7e7e7';

type Slice = { name: string; value: number };
interface ChartData {
  occupancy: Slice[];
  rentStatus: Slice[];
  byProperty: { name: string; 應收: number; 已收: number }[];
  incomeExpense: { month: string; 收入: number; 支出: number }[];
  expenseByCategory: Slice[];
  maintenance: Slice[];
  lineBinding: Slice[];
  contractExpiry: { month: string; 到期: number }[];
}

const money = (v: number) => `NT$${Math.round(v).toLocaleString()}`;
const short = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000) / 10}萬` : v.toLocaleString());

function Card({ title, sub, children, className = '' }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-white rounded-2xl border border-gray-100 p-4 ${className}`}>
      <div className="mb-2">
        <div className="text-sm font-semibold text-gray-700">{title}</div>
        {sub && <div className="text-xs text-gray-400">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

const Empty = () => <div className="h-[180px] flex items-center justify-center text-xs text-gray-300">尚無資料</div>;

/** 甜甜圈圖＋右側圖例（名稱、數值、百分比），不只靠顏色辨識 */
function Donut({ data, colors, format = (v: number) => v.toLocaleString(), center }: {
  data: Slice[]; colors: string[]; format?: (v: number) => string; center?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <Empty />;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-[140px] h-[140px] flex-shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data.filter((d) => d.value > 0)} dataKey="value" nameKey="name" innerRadius={44} outerRadius={66}
              paddingAngle={data.filter((d) => d.value > 0).length > 1 ? 1.5 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
              {data.filter((d) => d.value > 0).map((d) => <Cell key={d.name} fill={colors[data.indexOf(d)]} />)}
            </Pie>
            <Tooltip formatter={(v: number, n: string) => [`${format(v)}（${Math.round((v / total) * 100)}%）`, n]} />
          </PieChart>
        </ResponsiveContainer>
        {center && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="text-base font-bold text-gray-800 leading-tight">{center}</div>
          </div>
        )}
      </div>
      <ul className="text-xs space-y-1.5 w-full">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: colors[i] }} />
            <span className="text-gray-600 whitespace-nowrap">{d.name}</span>
            <span className="ml-auto text-gray-800 font-medium whitespace-nowrap">{format(d.value)}</span>
            <span className="text-gray-400 w-9 text-right">{Math.round((d.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const legendText = (v: string) => <span style={{ color: INK2 }}>{v}</span>;

const axis = { tick: { fontSize: 11, fill: INK2 }, axisLine: { stroke: '#c2c2c2' }, tickLine: false } as const;

export default function DashboardCharts() {
  const [d, setD] = useState<ChartData | null>(null);
  useEffect(() => { api.get('/dashboard/charts').then((r) => setD(r.data)).catch(() => {}); }, []);
  if (!d) return null;

  const occ = d.occupancy;
  const occRate = occ[0].value + occ[1].value ? Math.round((occ[0].value / (occ[0].value + occ[1].value)) * 100) : 0;
  const rentTotal = d.rentStatus.reduce((s, x) => s + x.value, 0);
  const rentRate = rentTotal ? Math.round((d.rentStatus[0].value / rentTotal) * 100) : 0;
  const lineTotal = d.lineBinding[0].value + d.lineBinding[1].value;
  const maintColor: Record<string, string> = { 待處理: STATUS.critical, 處理中: STATUS.warning, 已完成: STATUS.good, 已取消: STATUS.neutral };
  const hasIE = d.incomeExpense.some((x) => x.收入 || x.支出);
  const hasExpiry = d.contractExpiry.some((x) => x.到期);

  return (
    <div className="mb-6">
      <h2 className="text-sm font-semibold text-gray-700 mb-3">經營圖表</h2>
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <Card title="房間出租狀況" sub={`共 ${occ[0].value + occ[1].value} 間`}>
          <Donut data={occ} colors={[SERIES[0], STATUS.neutral]} format={(v) => `${v} 間`} center={`${occRate}%`} />
        </Card>
        <Card title="本月租金收款" sub={`應收 ${money(rentTotal)}`}>
          <Donut data={d.rentStatus} colors={[STATUS.good, STATUS.warning, STATUS.critical]} format={money} center={`${rentRate}%`} />
        </Card>
        <Card title="支出類別" sub="近 12 個月">
          <Donut data={d.expenseByCategory} colors={SERIES} format={money} />
        </Card>
        <Card title="租客 LINE 綁定" sub={`在租 ${lineTotal} 位・綁定後才收得到通知`}>
          <Donut data={d.lineBinding} colors={[SERIES[2], STATUS.neutral]} format={(v) => `${v} 位`}
            center={lineTotal ? `${Math.round((d.lineBinding[0].value / lineTotal) * 100)}%` : undefined} />
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Card title="每月租金收入與支出" sub="近 12 個月（收入依租金期別）">
          {hasIE ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={d.incomeExpense} barGap={2} barCategoryGap="22%" margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} axisLine={false} tickFormatter={short} />
                <Tooltip formatter={(v: number) => money(v)} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                <Bar dataKey="收入" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="支出" fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty />}
        </Card>
        <Card title="各物件本月應收與已收">
          {d.byProperty.length ? (
            <ResponsiveContainer width="100%" height={Math.max(160, d.byProperty.length * 46 + 50)}>
              <BarChart data={d.byProperty} layout="vertical" barGap={2} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
                <CartesianGrid stroke={GRID} horizontal={false} />
                <XAxis type="number" {...axis} tickFormatter={short} />
                <YAxis type="category" dataKey="name" {...axis} width={90} />
                <Tooltip formatter={(v: number) => money(v)} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                <Bar dataKey="應收" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
                <Bar dataKey="已收" fill={SERIES[2]} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty />}
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card title="未來 12 個月合約到期" sub="提早安排續約或招租" className="lg:col-span-2">
          {hasExpiry ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={d.contractExpiry} margin={{ top: 15, right: 5, left: -25, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} axisLine={false} allowDecimals={false} />
                <Tooltip formatter={(v: number) => [`${v} 份`, '到期合約']} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                <Bar dataKey="到期" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false}
                  label={{ position: 'top', fontSize: 11, fill: INK2, formatter: (v: number) => (v ? v : '') }} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty />}
        </Card>
        <Card title="報修狀態" sub="近 12 個月">
          <Donut data={d.maintenance} colors={d.maintenance.map((x) => maintColor[x.name] ?? STATUS.neutral)} format={(v) => `${v} 件`} />
        </Card>
      </div>
    </div>
  );
}
