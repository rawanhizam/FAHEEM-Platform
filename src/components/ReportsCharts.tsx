import React, { useState } from 'react';
import { ReportScoreBucket, ReportTrendPoint } from '../types';

interface PerformanceTrendChartProps {
  points: ReportTrendPoint[];
  emptyMessage?: string;
}

export const PerformanceTrendChart: React.FC<PerformanceTrendChartProps> = ({
  points,
  emptyMessage = 'لا توجد بيانات زمنية كافية لرسم تطور الأداء خلال هذه الفترة.',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const scoredPoints = points.filter((p) => p.avgScorePct !== null);

  if (points.length === 0) {
    return (
      <div className="h-[220px] flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
        {emptyMessage}
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padLeft = 40;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxLessons = Math.max(1, ...points.map((p) => p.completedLessonsCount));
  const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;

  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX;
    const scoreY =
      p.avgScorePct !== null
        ? padTop + plotH - (Math.max(0, Math.min(100, p.avgScorePct)) / 100) * plotH
        : null;
    const lessonBarH = (p.completedLessonsCount / maxLessons) * (plotH * 0.45);
    return { x, scoreY, lessonBarH, point: p, idx };
  });

  const lineCoords = coords.filter((c) => c.scoreY !== null);
  const linePath =
    lineCoords.length > 0
      ? lineCoords
          .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${(c.scoreY as number).toFixed(1)}`)
          .join(' ')
      : '';
  const areaPath =
    lineCoords.length > 1
      ? `${linePath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(
          1
        )} L ${lineCoords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const active = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" />
            متوسط الدرجات (%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-200 border border-sky-400 inline-block" />
            الدروس المكتملة
          </span>
        </div>
        {active ? (
          <div className="text-slate-700 font-semibold tabular-nums">
            {active.point.label}:{' '}
            {active.point.avgScorePct !== null
              ? `متوسط ${active.point.avgScorePct}% (${active.point.attemptsCount} محاولة)`
              : 'دون اختبارات'}{' '}
            · {active.point.completedLessonsCount} درس مكتمل
          </div>
        ) : (
          <span className="text-slate-400">
            {scoredPoints.length > 0
              ? 'مرّر المؤشر فوق أي نقطة لعرض التفاصيل'
              : 'تُعرض حركة إكمال الدروس لعدم وجود اختبارات في الفترة'}
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[340px] h-[220px] select-none"
          role="img"
          aria-label="رسم بياني لتطور الأداء وإكمال الدروس عبر الزمن"
        >
          {[0, 25, 50, 75, 100].map((val) => {
            const y = padTop + plotH - (val / 100) * plotH;
            return (
              <g key={val}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray={val === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] tabular-nums"
                >
                  {val}%
                </text>
              </g>
            );
          })}

          {/* Completed lessons bars */}
          {coords.map((c) => {
            if (c.point.completedLessonsCount <= 0) return null;
            const barW = Math.min(20, Math.max(8, plotW / Math.max(points.length * 2.5, 8)));
            return (
              <rect
                key={`bar-${c.point.date}`}
                x={c.x - barW / 2}
                y={padTop + plotH - c.lessonBarH}
                width={barW}
                height={c.lessonBarH}
                rx={3}
                fill="#BAE6FD"
                opacity={hoveredIdx === c.idx ? 1 : 0.75}
              />
            );
          })}

          {/* Area & Line for average score */}
          {areaPath && <path d={areaPath} fill="#0F766E" opacity={0.1} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#0F766E"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Points & X-axis labels */}
          {coords.map((c, idx) => {
            const showLabel =
              points.length <= 7 ||
              idx === 0 ||
              idx === points.length - 1 ||
              idx % Math.ceil(points.length / 6) === 0;
            return (
              <g
                key={c.point.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={c.x - 16}
                  y={padTop}
                  width={32}
                  height={plotH}
                  fill="transparent"
                />
                {c.scoreY !== null && (
                  <circle
                    cx={c.x}
                    cy={c.scoreY}
                    r={hoveredIdx === idx ? 5.5 : 4}
                    fill="#FFFFFF"
                    stroke="#0F766E"
                    strokeWidth={2.5}
                  />
                )}
                {showLabel && (
                  <text
                    x={c.x}
                    y={height - 12}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px]"
                  >
                    {c.point.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

interface ComparisonBarItem {
  label: string;
  sublabel?: string;
  value: number | null;
  secondaryValue?: number | null;
  secondaryLabel?: string;
  maxValue?: number;
  unit?: string;
  tone?: 'teal' | 'sky' | 'emerald' | 'amber' | 'rose';
}

interface ComparisonBarChartProps {
  items: ComparisonBarItem[];
  emptyMessage?: string;
  unit?: string;
}

const TONE_BAR_BG: Record<NonNullable<ComparisonBarItem['tone']>, string> = {
  teal: 'bg-teal-600',
  sky: 'bg-sky-600',
  emerald: 'bg-emerald-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-600',
};

export const ComparisonBarChart: React.FC<ComparisonBarChartProps> = ({
  items,
  emptyMessage = 'لا توجد بيانات كافية للعرض.',
  unit = '%',
}) => {
  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const max = item.maxValue ?? 100;
        const pct =
          item.value !== null ? Math.max(0, Math.min(100, Math.round((item.value / max) * 100))) : 0;
        const barColor = TONE_BAR_BG[item.tone ?? 'teal'];
        return (
          <div key={`${item.label}-${idx}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-semibold text-slate-800">{item.label}</span>
                {item.sublabel && (
                  <span className="text-slate-400 text-[11px] mr-1.5">· {item.sublabel}</span>
                )}
              </div>
              <div className="shrink-0 font-bold text-slate-800 tabular-nums">
                {item.value !== null ? `${item.value}${item.unit ?? unit}` : 'لا توجد بيانات'}
                {item.secondaryValue !== undefined && item.secondaryValue !== null && (
                  <span className="text-[11px] font-normal text-slate-500 mr-2">
                    ({item.secondaryLabel ? `${item.secondaryLabel}: ` : ''}
                    {item.secondaryValue}%)
                  </span>
                )}
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                style={{ width: `${item.value !== null ? Math.max(pct, item.value > 0 ? 3 : 0) : 0}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface ScoreDistributionChartProps {
  buckets: ReportScoreBucket[];
  totalAttempts: number;
}

const BUCKET_COLORS: Record<ReportScoreBucket['tone'], string> = {
  emerald: 'bg-emerald-600',
  teal: 'bg-teal-600',
  sky: 'bg-sky-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-600',
};

export const ScoreDistributionChart: React.FC<ScoreDistributionChartProps> = ({
  buckets,
  totalAttempts,
}) => {
  if (totalAttempts === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
        لم تُسجل درجات اختبارات بعد لعرض التوزيع الإحصائي.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {buckets.map((b) => (
        <div key={b.key} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700">{b.labelAr}</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {b.count} محاولة ({b.percentage}%)
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full ${BUCKET_COLORS[b.tone]}`}
              style={{ width: `${b.count > 0 ? Math.max(b.percentage, 3) : 0}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

interface DailyUsageChartProps {
  days: Array<{
    date: string;
    label: string;
    lessonsCompleted: number;
    assessmentsSubmitted: number;
    aiInteractions: number;
  }>;
}

export const DailyUsageChart: React.FC<DailyUsageChartProps> = ({ days }) => {
  if (days.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
        لا توجد أنشطة استخدام مسجلة خلال الفترة المحددة.
      </div>
    );
  }

  const maxTotal = Math.max(
    1,
    ...days.map((d) => d.lessonsCompleted + d.assessmentsSubmitted + d.aiInteractions)
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" />
          إكمال الدروس
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" />
          تسليم الاختبارات
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-violet-500 inline-block" />
          تفاعلات الذكاء الاصطناعي
        </span>
      </div>

      <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 items-end h-[180px] pt-4 border-b border-slate-100 pb-2">
        {days.map((d) => {
          const total = d.lessonsCompleted + d.assessmentsSubmitted + d.aiInteractions;
          const totalH = Math.max(6, Math.round((total / maxTotal) * 130));
          const lPct = total > 0 ? (d.lessonsCompleted / total) * 100 : 0;
          const aPct = total > 0 ? (d.assessmentsSubmitted / total) * 100 : 0;
          const aiPct = total > 0 ? (d.aiInteractions / total) * 100 : 0;
          return (
            <div
              key={d.date}
              className="flex flex-col items-center justify-end gap-1.5 h-full"
              title={`${d.label}: ${d.lessonsCompleted} دروس، ${d.assessmentsSubmitted} اختبارات، ${d.aiInteractions} تفاعل ذكي`}
            >
              <span className="text-[10px] font-semibold text-slate-500 tabular-nums">{total}</span>
              <div
                className="w-full max-w-[22px] rounded-t-md overflow-hidden flex flex-col justify-end bg-slate-100"
                style={{ height: `${totalH}px` }}
              >
                {aiPct > 0 && <div className="bg-violet-500 w-full" style={{ height: `${aiPct}%` }} />}
                {aPct > 0 && <div className="bg-sky-500 w-full" style={{ height: `${aPct}%` }} />}
                {lPct > 0 && <div className="bg-teal-600 w-full" style={{ height: `${lPct}%` }} />}
              </div>
              <span className="text-[10px] text-slate-400 truncate max-w-full">{d.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
