import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';

// 各頁共用的小圖表：甜甜圈（附圖例、數值、百分比）與長條圖。配色與總覽頁一致。
// 類別用固定順序的分類色；狀態用保留的狀態色，一律附文字標籤，不只靠顏色辨識。

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', neutral: '#c2c2c2' };
const INK2 = '#666666';
const GRID = '#e7e7e7';

export type Slice = { name: string; value: number };
export const money = (v: number) => `NT$${Math.round(v).toLocaleString()}`;
export const short = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000) / 10}萬` : Math.round(v).toLocaleString());

export function ChartCard({ title, sub, children, className = '' }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-white rounded-2xl border border-gray-100 p-4 min-w-0 ${className}`}>
      <div className="mb-2">
        <div className="text-sm font-semibold text-gray-700">{title}</div>
        {sub && <div className="text-xs text-gray-400">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

const Empty = ({ h = 180 }: { h?: number }) => <div className="flex items-center justify-center text-xs text-gray-300" style={{ height: h }}>尚無資料</div>;

/** 甜甜圈圖＋圖例（名稱、數值、百分比） */
export function Donut({ data, colors = SERIES, format = (v: number) => v.toLocaleString(), center, horizontal = false }: {
  data: Slice[]; colors?: string[]; format?: (v: number) => string; center?: string; horizontal?: boolean;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <Empty />;
  const shown = data.filter((d) => d.value > 0);
  return (
    <div className={`flex ${horizontal ? 'flex-row items-center' : 'flex-col items-center'} gap-3`}>
      <div className="relative w-[140px] h-[140px] flex-shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={shown} dataKey="value" nameKey="name" innerRadius={44} outerRadius={66}
              paddingAngle={shown.length > 1 ? 1.5 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
              {shown.map((d) => <Cell key={d.name} fill={colors[data.indexOf(d) % colors.length]} />)}
            </Pie>
            <Tooltip formatter={(v: number, n: string) => [`${format(v)}（${Math.round((v / total) * 100)}%）`, n]} />
          </PieChart>
        </ResponsiveContainer>
        {center && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-base font-bold text-gray-800 leading-tight text-center">{center}</div>
          </div>
        )}
      </div>
      <ul className="text-xs space-y-1.5 w-full min-w-0">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: colors[i % colors.length] }} />
            <span className="text-gray-600 truncate">{d.name}</span>
            <span className="ml-auto text-gray-800 font-medium whitespace-nowrap">{format(d.value)}</span>
            <span className="text-gray-400 w-9 text-right flex-shrink-0">{Math.round((d.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const legendText = (v: string) => <span style={{ color: INK2 }}>{v}</span>;

/** 長條圖：keys 為要畫的欄位；stacked 時疊在一起；layout="vertical" 為橫向長條（類別名較長時用） */
export function Bars({ data, xKey, keys, colors = SERIES, format = short, tipFormat = money, stacked = false, height = 220, vertical = false }: {
  data: Record<string, any>[]; xKey: string; keys: string[]; colors?: string[]; format?: (v: number) => string; tipFormat?: (v: number) => string;
  stacked?: boolean; height?: number; vertical?: boolean;
}) {
  if (!data.length || data.every((d) => keys.every((k) => !Number(d[k])))) return <Empty h={height} />;
  const h = vertical ? Math.max(height, data.length * 30 + 50) : height;
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={vertical ? 'vertical' : 'horizontal'} margin={{ top: 4, right: 12, left: vertical ? 8 : -8, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid stroke={GRID} vertical={vertical} horizontal={!vertical} />
          {vertical ? (
            <>
              <XAxis type="number" tickFormatter={format} tick={{ fontSize: 11, fill: INK2 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey={xKey} width={96} tick={{ fontSize: 11, fill: INK2 }} axisLine={false} tickLine={false} />
            </>
          ) : (
            <>
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: INK2 }} axisLine={false} tickLine={false} interval={0} />
              <YAxis tickFormatter={format} tick={{ fontSize: 11, fill: INK2 }} axisLine={false} tickLine={false} allowDecimals={false} />
            </>
          )}
          <Tooltip formatter={(v: number, n: string) => [tipFormat(v), n]} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
          {keys.length > 1 && <Legend iconType="square" iconSize={10} formatter={legendText} wrapperStyle={{ fontSize: 11 }} />}
          {keys.map((k, i) => (
            <Bar key={k} dataKey={k} stackId={stacked ? 's' : undefined} fill={colors[i % colors.length]} isAnimationActive={false}
              radius={stacked ? (i === keys.length - 1 ? (vertical ? [0, 3, 3, 0] : [3, 3, 0, 0]) : 0) : (vertical ? [0, 3, 3, 0] : [3, 3, 0, 0])} maxBarSize={vertical ? 18 : 36} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
