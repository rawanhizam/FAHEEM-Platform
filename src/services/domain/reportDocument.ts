import type { AdminReportsPayload, PersonalReportPayload } from '../../types.ts';

export interface StructuredReportKpi {
  label: string;
  value: string;
  sub?: string;
}

export interface StructuredReportTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface StructuredReportDocument {
  title: string;
  subtitle: string;
  periodLabel: string;
  generatedAtLabel: string;
  dataSource: string;
  filenameBase: string;
  kpis: StructuredReportKpi[];
  insights: {
    headline: string;
    strengths: string[];
    concerns: string[];
    recommendations: string[];
  };
  tables: StructuredReportTable[];
}

export function formatReportArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatReportArabicDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildAdminReportDocument(data: AdminReportsPayload): StructuredReportDocument {
  const dateSlug = new Date(data.meta.generatedAt || Date.now()).toISOString().slice(0, 10);

  const kpis: StructuredReportKpi[] = [
    {
      label: 'الطلاب / إجمالي المستخدمين',
      value: `${data.overview.totalStudents} / ${data.overview.totalUsers}`,
      sub: `${data.overview.totalGuardians} ولي أمر · ${data.overview.totalStaff} إدارة ومحتوى`,
    },
    {
      label: 'الدروس المنشورة والمكتملة',
      value: `${data.overview.publishedLessons} منشور`,
      sub: `${data.overview.completedLessonsEvents} إكمال مسجل · ${data.overview.draftLessons} مسودة`,
    },
    {
      label: 'متوسط أداء الاختبارات',
      value:
        data.overview.averageScorePct !== null
          ? `${data.overview.averageScorePct}%`
          : 'لا توجد بيانات كافية',
      sub: `${data.overview.attemptsCount} محاولة · النجاح: ${
        data.overview.passRatePct !== null ? `${data.overview.passRatePct}%` : '—'
      }`,
    },
    {
      label: 'الاختبارات والمتابعة',
      value: `${data.overview.publishedAssessments} اختبار`,
      sub: `${data.atRiskStudents.length} طالب بحاجة متابعة`,
    },
  ];

  const tables: StructuredReportTable[] = [];

  if (data.studentPerformance.length > 0) {
    tables.push({
      title: 'أداء الطلاب وتقدمهم الدراسي',
      columns: ['الطالب', 'الصف', 'الدروس المكتملة', 'الإنجاز', 'متوسط الاختبارات', 'النقاط', 'المسار'],
      rows: data.studentPerformance.slice(0, 30).map((s) => [
        s.displayName,
        s.gradeName,
        `${s.completedLessons}/${s.totalAssignedLessons}`,
        s.completionRatePct !== null ? `${s.completionRatePct}%` : 'لا توجد بيانات',
        s.averageScorePct !== null ? `${s.averageScorePct}%` : 'لم يُسجل بعد',
        String(s.points),
        s.trendLabelAr,
      ]),
    });
  }

  if (data.examResults.byAssessment.length > 0) {
    tables.push({
      title: 'ملخص نتائج الاختبارات',
      columns: ['الاختبار', 'المادة', 'المحاولات', 'المتوسط', 'أعلى درجة', 'أقل درجة', 'نسبة النجاح'],
      rows: data.examResults.byAssessment.slice(0, 20).map((a) => [
        a.title,
        a.subjectTitle,
        String(a.attemptsCount),
        a.averageScorePct !== null ? `${a.averageScorePct}%` : '—',
        a.highestScorePct !== null ? `${a.highestScorePct}%` : '—',
        a.lowestScorePct !== null ? `${a.lowestScorePct}%` : '—',
        a.passRatePct !== null ? `${a.passRatePct}%` : '—',
      ]),
    });
  }

  if (data.curriculumCoverage.rows.length > 0) {
    tables.push({
      title: 'تغطية المناهج والدروس',
      columns: ['المادة', 'الصف', 'الفصل', 'الوحدات', 'المنشور / الكلي', 'متوسط الإكمال'],
      rows: data.curriculumCoverage.rows.slice(0, 25).map((r) => [
        r.subjectTitle,
        r.gradeName,
        r.termName,
        String(r.unitsCount),
        `${r.publishedLessons} / ${r.totalLessons}`,
        r.avgStudentCompletionPct !== null ? `${r.avgStudentCompletionPct}%` : 'لا توجد بيانات',
      ]),
    });
  }

  if (data.atRiskStudents.length > 0) {
    tables.push({
      title: 'طلاب يحتاجون متابعة',
      columns: ['الطالب', 'الصف', 'الأولوية', 'متوسط الدرجات', 'نسبة الإنجاز', 'السبب'],
      rows: data.atRiskStudents.slice(0, 20).map((r) => [
        r.displayName,
        r.gradeName,
        r.priorityLabelAr,
        r.averageScorePct !== null ? `${r.averageScorePct}%` : 'لم يُسجل بعد',
        r.completionRatePct !== null ? `${r.completionRatePct}%` : 'لا توجد بيانات',
        r.reasons.join(' · '),
      ]),
    });
  }

  tables.push({
    title: 'الحضور والجدول وتواصل أولياء الأمور',
    columns: ['المؤشر', 'القيمة الفعلية المسجلة'],
    rows: [
      [
        'نسبة الحضور الفعلية',
        data.scheduleAndAttendance.attendanceSummary.hasAttendanceData &&
        data.scheduleAndAttendance.attendanceSummary.attendanceRatePct !== null
          ? `${data.scheduleAndAttendance.attendanceSummary.attendanceRatePct}% (${data.scheduleAndAttendance.attendanceSummary.totalRecords} سجل)`
          : 'لم يُسجل بعد',
      ],
      [
        'جداول الفصول النشطة والحصص الأسبوعية',
        `${data.scheduleAndAttendance.sessionsSummary.activeWeeklyClassSchedules} جدول · ${data.scheduleAndAttendance.sessionsSummary.weeklySlotsCount} حصة`,
      ],
      [
        'استخدام المنصة (المستخدمون النشطون)',
        `${data.platformUsage.activeUsersInPeriod} مستخدم · ${data.platformUsage.lessonsCompletedCount} درس مكتمل · ${data.platformUsage.aiInteractionsCount} تفاعل ذكي`,
      ],
      [
        'رسائل أولياء الأمور (إحصائيات دون نصوص)',
        `${data.guardianMessages.totalThreads} محادثة · ${data.guardianMessages.openThreads} مفتوحة · ${data.guardianMessages.overdueThreads} متأخرة أكثر من 24 ساعة`,
      ],
    ],
  });

  return {
    title: data.meta.title || 'التقرير التحليلي الشامل — إدارة منصة فَهيم',
    subtitle: 'منصة فَهيم التعليمية الذكية (FAHEEM AI)',
    periodLabel: data.meta.periodLabelAr,
    generatedAtLabel: formatReportArabicDateTime(data.meta.generatedAt),
    dataSource: data.meta.dataSource,
    filenameBase: `faheem-admin-report-${dateSlug}`,
    kpis,
    insights: {
      headline: data.insights.headline,
      strengths: data.insights.strengths,
      concerns: data.insights.concerns,
      recommendations: data.insights.recommendations,
    },
    tables,
  };
}

export function buildPersonalReportDocument(data: PersonalReportPayload): StructuredReportDocument {
  const dateSlug = new Date(data.meta.generatedAt || Date.now()).toISOString().slice(0, 10);

  const kpis: StructuredReportKpi[] = [
    {
      label: 'إنجاز الدروس',
      value:
        data.summary.completionRatePct !== null
          ? `${data.summary.completionRatePct}%`
          : 'لا توجد بيانات',
      sub: `${data.summary.completedLessons} مكتمل من ${data.summary.totalAssignedLessons} درس`,
    },
    {
      label: 'متوسط نتائج الاختبارات',
      value:
        data.summary.averageScorePct !== null
          ? `${data.summary.averageScorePct}%`
          : 'لم يُسجل بعد',
      sub: `${data.summary.attemptsCount} محاولة · أعلى درجة: ${
        data.summary.bestScorePct !== null ? `${data.summary.bestScorePct}%` : '—'
      }`,
    },
    {
      label: 'مسار التطور عبر الزمن',
      value: data.summary.trendLabelAr,
      sub: `النقاط: ${data.student.points} · الأوسمة: ${data.summary.achievementsCount}`,
    },
    {
      label: 'الاختبارات القادمة والشهادات',
      value: `${data.summary.upcomingExamsCount} قادم`,
      sub: `الشهادات المعتمدة: ${data.summary.certificatesCount}`,
    },
  ];

  const tables: StructuredReportTable[] = [];

  if (data.subjectAndUnitProgress.length > 0) {
    tables.push({
      title: 'التقدم في المواد الدراسية',
      columns: ['المادة', 'الدروس المكتملة', 'الإجمالي', 'نسبة الإنجاز', 'متوسط الاختبارات'],
      rows: data.subjectAndUnitProgress.map((s) => [
        s.subjectTitle,
        String(s.completedLessons),
        String(s.totalLessons),
        s.progressPct !== null ? `${s.progressPct}%` : 'لا توجد بيانات',
        s.averageScorePct !== null ? `${s.averageScorePct}%` : 'لم يُسجل بعد',
      ]),
    });
  }

  if (data.examResults.length > 0) {
    tables.push({
      title: 'سجل نتائج الاختبارات',
      columns: ['الاختبار', 'المادة', 'الدرجة', 'النسبة', 'الحالة', 'التاريخ'],
      rows: data.examResults.slice(0, 25).map((r) => [
        r.assessmentTitle,
        r.subjectTitle,
        `${r.score}/${r.maxScore}`,
        `${r.percentage}%`,
        r.passed ? 'اجتياز' : 'يحتاج مراجعة',
        formatReportArabicDate(r.submittedAt),
      ]),
    });
  }

  if (data.skills.strengths.length > 0 || data.skills.needsImprovement.length > 0) {
    tables.push({
      title: 'تحليل المهارات (نقاط القوة والتحسين)',
      columns: ['المهارة', 'المادة', 'التصنيف', 'نسبة الإتقان'],
      rows: [
        ...data.skills.strengths.map((s) => [
          s.skillTag,
          s.subjectTitle,
          'نقطة قوة',
          `${s.masteryPct}%`,
        ]),
        ...data.skills.needsImprovement.map((s) => [
          s.skillTag,
          s.subjectTitle,
          'يحتاج تحسين',
          `${s.masteryPct}%`,
        ]),
      ],
    });
  }

  if (data.upcomingExams.length > 0) {
    tables.push({
      title: 'الاختبارات القادمة والمتاحة',
      columns: ['الاختبار', 'المادة', 'الحالة', 'الموعد'],
      rows: data.upcomingExams.slice(0, 15).map((e) => [
        e.title,
        e.subjectTitle,
        e.timingLabelAr,
        e.dueAt ? formatReportArabicDate(e.dueAt) : 'بدون موعد نهائي',
      ]),
    });
  }

  return {
    title: data.meta.title || `التقرير التعليمي — ${data.student.displayName}`,
    subtitle: `${data.student.displayName} · ${data.student.gradeName} · ${data.student.stageLabel}`,
    periodLabel: data.meta.periodLabelAr,
    generatedAtLabel: formatReportArabicDateTime(data.meta.generatedAt),
    dataSource: data.meta.dataSource,
    filenameBase: `faheem-report-${data.student.studentId}-${dateSlug}`,
    kpis,
    insights: {
      headline: data.insights.headline,
      strengths: data.insights.strengths,
      concerns: data.insights.concerns,
      recommendations: data.insights.recommendations,
    },
    tables,
  };
}

export function buildPrintableHtml(doc: StructuredReportDocument): string {
  const kpiHtml = doc.kpis
    .map(
      (k) => `
      <div class="kpi">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-value">${escapeHtml(k.value)}</div>
        ${k.sub ? `<div class="kpi-sub">${escapeHtml(k.sub)}</div>` : ''}
      </div>`
    )
    .join('');

  const listOrEmpty = (items: string[], emptyText: string) =>
    items.length === 0
      ? `<p class="muted">${escapeHtml(emptyText)}</p>`
      : `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;

  const tablesHtml = doc.tables
    .map(
      (tbl) => `
      <section class="section">
        <h2>${escapeHtml(tbl.title)}</h2>
        <table>
          <thead>
            <tr>${tbl.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${
              tbl.rows.length === 0
                ? `<tr><td colspan="${tbl.columns.length}" class="muted">لا توجد بيانات مسجلة.</td></tr>`
                : tbl.rows
                    .map(
                      (row) =>
                        `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </section>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Cairo", "Segoe UI", Tahoma, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 20px;
      line-height: 1.6;
      direction: rtl;
    }
    .header {
      border-bottom: 3px solid #0f766e;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .brand {
      font-size: 12px;
      font-weight: 700;
      color: #0f766e;
      margin-bottom: 4px;
    }
    h1 {
      font-size: 20px;
      margin: 0 0 4px 0;
      color: #0f172a;
    }
    .subtitle {
      font-size: 13px;
      color: #475569;
      margin: 0 0 8px 0;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-size: 11px;
      color: #64748b;
    }
    .meta strong { color: #1e293b; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .kpi-label { font-size: 11px; color: #64748b; }
    .kpi-value { font-size: 16px; font-weight: 700; color: #0f766e; margin-top: 4px; }
    .kpi-sub { font-size: 10px; color: #64748b; margin-top: 4px; }
    .insights {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 14px;
      margin-bottom: 18px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .insights h2 { margin: 0 0 6px 0; font-size: 14px; color: #0f172a; }
    .insights-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .insight-col {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #ffffff;
      padding: 10px;
    }
    .insight-col h3 { margin: 0 0 6px 0; font-size: 12px; }
    .insight-col ul { margin: 0; padding-right: 16px; font-size: 11px; color: #334155; }
    .insight-col li { margin-bottom: 4px; }
    .section { margin-bottom: 18px; break-inside: avoid; }
    .section h2 { font-size: 14px; margin: 0 0 8px 0; color: #0f172a; border-right: 3px solid #0f766e; padding-right: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
    th { background: #0f766e; color: #ffffff; font-weight: 700; }
    tr:nth-child(even) td { background: #f8fafc; }
    .muted { color: #64748b; font-size: 11px; margin: 0; }
    .footer {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      font-size: 10px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">فَهيم | FAHEEM AI</div>
    <h1>${escapeHtml(doc.title)}</h1>
    <p class="subtitle">${escapeHtml(doc.subtitle)}</p>
    <div class="meta">
      <span>الفترة: <strong>${escapeHtml(doc.periodLabel)}</strong></span>
      <span>تاريخ الإنشاء: <strong>${escapeHtml(doc.generatedAtLabel)}</strong></span>
      <span>المصدر: <strong>${escapeHtml(doc.dataSource)}</strong></span>
    </div>
  </div>

  <div class="kpis">${kpiHtml}</div>

  <div class="insights">
    <h2>الملخص التحليلي الذكي</h2>
    <p class="muted">${escapeHtml(doc.insights.headline)}</p>
    <div class="insights-grid">
      <div class="insight-col">
        <h3 style="color:#047857;">نقاط القوة</h3>
        ${listOrEmpty(doc.insights.strengths, 'لا توجد بيانات كافية بعد.')}
      </div>
      <div class="insight-col">
        <h3 style="color:#b45309;">جوانب تحتاج إلى انتباه</h3>
        ${listOrEmpty(doc.insights.concerns, 'لا توجد ملاحظات مسجلة حالياً.')}
      </div>
      <div class="insight-col">
        <h3 style="color:#0f766e;">التوصيات</h3>
        ${listOrEmpty(doc.insights.recommendations, 'ستظهر توصيات مخصصة فور تسجيل بيانات كافية.')}
      </div>
    </div>
  </div>

  ${tablesHtml}

  <div class="footer">
    <span>منصة فَهيم التعليمية الذكية — FAHEEM AI</span>
    <span>تاريخ الإصدار: ${escapeHtml(doc.generatedAtLabel)}</span>
  </div>
</body>
</html>`;
}
