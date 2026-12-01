'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DreStudioChartType,
  DreStudioDimensionKey,
  DreStudioHeatmapRow,
  DreStudioPivotRow,
  DreStudioSerieMensalPoint,
  DreStudioWaterfallPoint,
} from '@/types/dre-studio';
import {
  buildUniqueAxisLabels,
  CHART_CATALOG,
  DIMENSION_LABELS,
  formatBrl,
  formatIsoDateBr,
} from './formatters';

interface ChartFactoryProps {
  chartType: DreStudioChartType;
  onChangeChartType: (type: DreStudioChartType) => void;
  dimension: DreStudioDimensionKey;
  waterfall: DreStudioWaterfallPoint[];
  seriesMensal: DreStudioSerieMensalPoint[];
  pivotRows: DreStudioPivotRow[];
  heatmap: { periodos: string[]; rows: DreStudioHeatmapRow[] };
  dateStart: string;
  dateEnd: string;
  onDrillValue?: (value: string) => void;
}

const EDITORIAL_PALETTE = [
  '#1E293B',
  '#047857',
  '#D97706',
  '#0369A1',
  '#B91C1C',
  '#475569',
];

function TreemapTile(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  value?: number;
  index?: number;
}) {
  const { x = 0, y = 0, width = 0, height = 0, name = '', value = 0, index = 0 } = props;
  if (width < 6 || height < 6) return null;
  const fill = EDITORIAL_PALETTE[index % EDITORIAL_PALETTE.length];
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        stroke="#FAFAF8"
        strokeWidth={2}
        rx={4}
      />
      {width > 74 && height > 38 && (
        <>
          <text
            x={x + 8}
            y={y + 18}
            fill="#FFFFFF"
            fontSize={11}
            fontWeight={600}
          >
            {name.length > 20 ? `${name.slice(0, 18)}…` : name}
          </text>
          <text x={x + 8} y={y + 34} fill="#E7E5E4" fontSize={10}>
            {formatBrl(value, true)}
          </text>
        </>
      )}
    </g>
  );
}

export function ChartFactory({
  chartType,
  onChangeChartType,
  dimension,
  waterfall,
  seriesMensal,
  pivotRows,
  heatmap,
  dateStart,
  dateEnd,
  onDrillValue,
}: ChartFactoryProps) {
  const periodContext = `${formatIsoDateBr(dateStart)} até ${formatIsoDateBr(dateEnd)}`;
  const activeMeta = CHART_CATALOG.find((c) => c.type === chartType) || CHART_CATALOG[0];

  const barRows = pivotRows.slice(0, 10);
  const axisLabelMap = buildUniqueAxisLabels(
    barRows.map((r) => r.label),
    22
  );
  const barData = barRows.map((r) => ({
    fullName: r.label,
    Entradas: r.entradas,
    Saídas: r.saidas,
    Líquido: r.liquido,
  }));

  const donutSource = pivotRows
    .map((r) => ({
      name: r.label,
      value: Math.max(r.saidas, r.entradas),
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);

  const top5Donut = donutSource.slice(0, 5);
  const outrosDonut = donutSource.slice(5).reduce((acc, it) => acc + it.value, 0);
  const donutData =
    outrosDonut > 0 ? [...top5Donut, { name: 'Outros', value: Math.round(outrosDonut * 100) / 100 }] : top5Donut;
  const donutTotal = donutData.reduce((acc, d) => acc + d.value, 0);

  const treemapData = pivotRows
    .slice(0, 12)
    .map((r) => ({
      name: r.label,
      size: Math.max(r.saidas, r.entradas),
    }))
    .filter((d) => d.size > 0);

  let heatmapMax = 0;
  for (const row of heatmap.rows) {
    for (const p of heatmap.periodos) {
      const v = row.valores[p] || 0;
      if (v > heatmapMax) heatmapMax = v;
    }
  }

  return (
    <div className="rounded-lg border border-stone-200 bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2 border-b border-stone-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {activeMeta.label} — {DIMENSION_LABELS[dimension]}
          </h3>
          <p className="text-[11px] text-stone-500">
            Período: {periodContext} · Unidade: R$ · {activeMeta.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CHART_CATALOG.map((ch) => (
            <button
              key={ch.type}
              type="button"
              onClick={() => onChangeChartType(ch.type)}
              className={`min-h-[36px] rounded border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                chartType === ch.type
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
            >
              {ch.label.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {chartType === 'waterfall' && (
        <div className="h-[310px] w-full sm:h-[340px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={waterfall} margin={{ top: 10, right: 12, left: 4, bottom: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
              <XAxis
                dataKey="step"
                tick={{ fontSize: 10, fill: '#475569' }}
                interval={0}
                angle={-20}
                textAnchor="end"
                height={48}
              />
              <YAxis
                tickFormatter={(v) => formatBrl(Number(v ?? 0), true)}
                tick={{ fontSize: 10, fill: '#475569' }}
                width={76}
              />
              <Tooltip
                formatter={(_, __, item) => {
                  const payload = item?.payload as DreStudioWaterfallPoint | undefined;
                  return [formatBrl(payload?.valorReal ?? 0), payload?.step ?? 'Valor'];
                }}
              />
              <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
              <Bar dataKey="valor" stackId="wf" radius={[3, 3, 0, 0]}>
                {waterfall.map((entry, index) => {
                  const color =
                    entry.tipo === 'subtotal'
                      ? entry.valorReal >= 0
                        ? '#1E293B'
                        : '#B91C1C'
                      : entry.tipo === 'positivo'
                        ? '#047857'
                        : '#B91C1C';
                  return <Cell key={index} fill={color} />;
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {chartType === 'bar' && (
        barData.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Sem dados agrupados para exibir em barras.
          </div>
        ) : (
          <div className="h-[310px] w-full sm:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 10, right: 12, left: 4, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
                <XAxis
                  dataKey="fullName"
                  tickFormatter={(val) => axisLabelMap.get(String(val ?? '')) ?? String(val ?? '')}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  interval={0}
                  angle={-18}
                  textAnchor="end"
                  height={56}
                />
                <YAxis
                  tickFormatter={(v) => formatBrl(Number(v ?? 0), true)}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  width={76}
                />
                <Tooltip
                  labelFormatter={(label) => String(label ?? '')}
                  formatter={(v, name) => [formatBrl(Number(v ?? 0)), String(name ?? '')]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="Entradas"
                  fill="#047857"
                  radius={[3, 3, 0, 0]}
                  onClick={(_d, idx) => {
                    const item = barData[idx];
                    if (onDrillValue && item?.fullName) onDrillValue(item.fullName);
                  }}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="Saídas"
                  fill="#B91C1C"
                  radius={[3, 3, 0, 0]}
                  onClick={(_d, idx) => {
                    const item = barData[idx];
                    if (onDrillValue && item?.fullName) onDrillValue(item.fullName);
                  }}
                  className="cursor-pointer"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )
      )}

      {chartType === 'line' && (
        seriesMensal.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Sem série temporal para o período selecionado.
          </div>
        ) : (
          <div className="h-[310px] w-full sm:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={seriesMensal} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
                <XAxis dataKey="periodo" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => formatBrl(Number(v ?? 0), true)}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  width={76}
                />
                <Tooltip
                  formatter={(v, name) => [formatBrl(Number(v ?? 0)), String(name ?? '')]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="receitaOp"
                  name="Receita Op."
                  stroke="#0369A1"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="lucroAntesFcl"
                  name="Lucro antes FCL"
                  stroke="#1E293B"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="fcl"
                  name="FCL"
                  stroke="#047857"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="fclAposRetiradas"
                  name="FCL Pós-Retiradas"
                  stroke="#D97706"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )
      )}

      {chartType === 'treemap' && (
        treemapData.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Sem volume positivo para compor o Treemap.
          </div>
        ) : (
          <div className="h-[310px] w-full sm:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <Treemap
                data={treemapData}
                dataKey="size"
                aspectRatio={4 / 3}
                content={<TreemapTile />}
              >
                <Tooltip
                  formatter={(v, _name, item) => [
                    formatBrl(Number(v ?? 0)),
                    String((item?.payload as { name?: string } | undefined)?.name || 'Volume'),
                  ]}
                />
              </Treemap>
            </ResponsiveContainer>
          </div>
        )
      )}

      {chartType === 'donut' && (
        donutData.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Sem dados suficientes para exibir participação percentual.
          </div>
        ) : (
          <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-2">
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={92}
                    paddingAngle={2}
                  >
                    {donutData.map((_, idx) => (
                      <Cell key={idx} fill={EDITORIAL_PALETTE[idx % EDITORIAL_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => [formatBrl(Number(v ?? 0)), 'Valor']} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2">
              {donutData.map((d, idx) => {
                const pct = donutTotal > 0 ? (d.value / donutTotal) * 100 : 0;
                return (
                  <button
                    key={d.name}
                    type="button"
                    disabled={!onDrillValue || d.name === 'Outros'}
                    onClick={() => onDrillValue && d.name !== 'Outros' && onDrillValue(d.name)}
                    className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded border border-stone-200 bg-stone-50/50 px-3 py-1.5 text-left text-xs hover:bg-stone-100 disabled:cursor-default"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm"
                        style={{ backgroundColor: EDITORIAL_PALETTE[idx % EDITORIAL_PALETTE.length] }}
                      />
                      <span className="truncate font-medium text-slate-800">{d.name}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-slate-900 tabular-nums">
                      {formatBrl(d.value, true)} ({pct.toFixed(1)}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )
      )}

      {chartType === 'heatmap' && (
        heatmap.rows.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500">
            Sem matriz de saídas para exibir no Heatmap.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-stone-600">
                  <th className="sticky left-0 z-10 min-w-[200px] bg-stone-50 px-3 py-2 text-left font-semibold">
                    Top 10 Saídas (Categoria)
                  </th>
                  <th className="min-w-[100px] px-2.5 py-2 text-right font-semibold">Total</th>
                  {heatmap.periodos.map((p) => (
                    <th key={p} className="min-w-[82px] px-2 py-2 text-right font-semibold">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {heatmap.rows.map((r) => (
                  <tr key={r.categoria} className="hover:bg-stone-50">
                    <td className="sticky left-0 z-10 max-w-[240px] truncate bg-white px-3 py-2 font-medium text-slate-900">
                      {r.categoria}
                    </td>
                    <td className="px-2.5 py-2 text-right font-bold text-slate-900 tabular-nums">
                      {formatBrl(r.total, true)}
                    </td>
                    {heatmap.periodos.map((p) => {
                      const val = r.valores[p] || 0;
                      const intensity = heatmapMax > 0 ? val / heatmapMax : 0;
                      const bg =
                        val <= 0
                          ? 'bg-white text-stone-300'
                          : intensity >= 0.7
                            ? 'bg-red-700 text-white font-semibold'
                            : intensity >= 0.4
                              ? 'bg-red-200 text-red-950 font-medium'
                              : intensity >= 0.15
                                ? 'bg-amber-100 text-amber-950'
                                : 'bg-stone-100 text-stone-700';
                      return (
                        <td
                          key={p}
                          className={`border border-stone-100 px-2 py-2 text-right tabular-nums ${bg}`}
                          title={`${r.categoria} (${p}): ${formatBrl(val)}`}
                        >
                          {val > 0 ? formatBrl(val, true) : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
