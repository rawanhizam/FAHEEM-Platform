export type UserRole = 'admin' | 'content_manager' | 'learner' | 'guardian';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AuthUser {
  userId: number;
  uid: string;
  email: string;
  displayName: string;
  primaryRole: UserRole;
  roles: UserRole[];
  timezone: string;
  studentProfileId: number | null;
  guardianProfileId: number | null;
  linkedStudentIds: number[];
  activeStudentId: number | null;
  emailVerified?: boolean;
  onboardingCompleted?: boolean;
  notificationsEnabled?: boolean;
  themeMode?: ThemeMode;
}

export interface StudentProfilePayload {
  studentId: number;
  userId: number;
  personal: {
    displayName: string;
    email: string | null;
    gradeLevel: string;
    gradeLevelId: number | null;
    stageLabel: string;
    status: string;
    guardianName: string | null;
    hasPin: boolean;
    joinedAt: string;
  };
  academic: {
    points: number;
    streakDays: number;
    enrolledSubjectsCount: number;
    completedLessonsCount: number;
    totalPublishedLessons: number;
    completionRatePct: number;
    averageScorePct: number;
    attemptsCount: number;
    passedAssessmentsCount: number;
    certificatesCount: number;
    achievementsCount: number;
  };
  enrolledSubjects: Array<{
    id: number;
    title: string;
    gradeLevel: string;
    color: string;
    completedLessons: number;
    totalLessons: number;
    progressPct: number;
  }>;
  recentAttempts: Array<{
    id: number;
    assessmentId: number;
    assessmentTitle: string;
    percentage: number;
    score: number;
    maxScore: number;
    passed: boolean;
    submittedAt: string;
  }>;
  recentAchievements: Array<{
    id: number;
    title: string;
    description: string;
    pointsAwarded: number;
    earnedAt: string;
  }>;
  recentCertificates: Array<{
    id: number;
    verificationCode: string;
    subjectTitle: string;
    scorePct: number;
    issuedAt: string;
  }>;
}

export interface LinkedStudent {
  id: number;
  userId: number;
  displayName: string;
  gradeLevel: string;
  gradeLevelId?: number | null;
  points: number;
  relationship: string;
  hasPin: boolean;
}

export interface GuardianProfile {
  id: number;
  userId: number;
  email: string;
  phone: string;
  emailStatus: 'unverified' | 'pending_verification' | 'verified' | 'send_failed';
  verifiedAt: string | null;
  lastSentAt: string | null;
  sendError: string | null;
}

export interface GuardianAcademicLevel {
  levelKey: 'excellent' | 'very_good' | 'good' | 'needs_support' | 'new_student';
  labelAr: string;
  descriptionAr: string;
  tone: 'emerald' | 'teal' | 'amber' | 'rose' | 'slate';
}

export interface GuardianChildSummary {
  studentId: number;
  userId: number;
  displayName: string;
  username?: string | null;
  hasLoginCredentials?: boolean;
  credentialType?: 'username_password' | 'legacy_pin' | 'none';
  gradeLevel: string;
  gradeLevelId: number | null;
  stageLabel: string;
  relationship: string;
  status: string;
  joinedAt: string;
  points: number;
  streakDays: number;
  enrolledSubjectsCount: number;
  completedLessonsCount: number;
  totalPublishedLessons: number;
  completionRatePct: number;
  attemptsCount: number;
  averageScorePct: number;
  passedAssessmentsCount: number;
  upcomingExamsCount: number;
  pendingTasksCount: number;
  achievementsCount: number;
  certificatesCount: number;
  unreadNotificationsCount: number;
  academicLevel: GuardianAcademicLevel;
}

export interface GuardianOverviewPayload {
  guardianProfile: GuardianProfile;
  children: GuardianChildSummary[];
  notifications: Array<AppNotification & { studentName?: string | null }>;
  serverNow: string;
}

export interface GuardianChildReportPayload {
  child: GuardianChildSummary;
  subjectsSummary: Array<{
    id: number;
    title: string;
    color: string;
    gradeName: string;
    termName: string;
    completedLessons: number;
    totalLessons: number;
    progressPct: number;
    assessmentsTaken: number;
    averageScorePct: number | null;
  }>;
  classSchedules: Array<{
    id: number;
    title: string;
    gradeName: string;
    termName: string;
    timezone: string;
    updatedAt: string;
    entries: Array<{
      id: number;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      subjectId: number;
      subjectTitle: string;
      subjectColor: string;
      lessonTitle: string | null;
      teacherName: string;
      notes: string;
    }>;
  }>;
  examSchedule: Array<{
    id: number;
    title: string;
    description: string;
    subjectId: number;
    subjectTitle: string;
    dueAt: string | null;
    durationMinutes: number;
    passingScore: number;
    maxAttempts: number;
    isPractice: boolean;
    questionsCount: number;
    attemptsUsed: number;
    bestPercentage: number | null;
    passed: boolean;
    timingStatus: 'completed' | 'upcoming' | 'overdue' | 'available';
    timingLabelAr: string;
    daysRemaining: number | null;
  }>;
  gradesAndResults: Array<{
    id: number;
    assessmentId: number;
    assessmentTitle: string;
    subjectTitle: string;
    isPractice: boolean;
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
    aiFeedback: string;
    submittedAt: string;
  }>;
  evaluations: {
    academicLevel: GuardianAcademicLevel;
    skills: Array<{
      id: number;
      subjectId: number;
      subjectTitle: string;
      skillTag: string;
      correctCount: number;
      totalCount: number;
      masteryPct: number;
      tier: 'mastered' | 'developing' | 'needs_support';
      tierLabelAr: string;
      updatedAt: string;
    }>;
    strengths: Array<{ skillTag: string; subjectTitle: string; masteryPct: number }>;
    needsSupport: Array<{ skillTag: string; subjectTitle: string; masteryPct: number }>;
  };
  homeworkAndProgress: {
    lessonProgressItems: Array<{
      lessonId: number;
      lessonTitle: string;
      subjectId: number;
      subjectTitle: string;
      estimatedMinutes: number;
      activitiesCount: number;
      status: 'completed' | 'in_progress' | 'not_started';
      progressPct: number;
      completedAt: string | null;
    }>;
    sessionTasks: Array<{
      id: number;
      title: string;
      subjectTitle: string;
      sessionDate: string;
      startTime: string;
      endTime: string;
      computedStatus: string;
      progressPct: number;
      progressStatus: string;
    }>;
    achievements: Array<{
      id: number;
      title: string;
      description: string;
      pointsAwarded: number;
      earnedAt: string;
    }>;
    certificates: Array<{
      id: number;
      verificationCode: string;
      subjectTitle: string;
      scorePct: number;
      issuedAt: string;
    }>;
    academicCertificates?: Array<{
      id: number;
      certificateNumber: string;
      certificateType: AcademicCertificateType;
      titleAr: string;
      titleEn: string;
      academicYear: string;
      gradeName: string;
      printedArabicName: string;
      printedEnglishName: string;
      overallAveragePct: number;
      issuedAt: string;
      verificationPath: string;
    }>;
  };
  notifications: Array<AppNotification & { studentName?: string | null }>;
  generatedAt: string;
}

export interface SupportMessageItem {
  id: number;
  threadId: number;
  senderUserId: number;
  senderRole: 'guardian' | 'admin' | 'content_manager';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportThreadItem {
  id: number;
  guardianId: number;
  guardianUserId: number;
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  studentId: number | null;
  studentName: string | null;
  subject: string;
  category: 'general' | 'academic' | 'schedule' | 'technical';
  status: 'open' | 'replied' | 'closed';
  lastMessageAt: string;
  createdAt: string;
  messages: SupportMessageItem[];
}

export interface AppNotification {
  id: number;
  studentId?: number | null;
  title: string;
  body: string;
  type: string;
  dedupeKey?: string | null;
  targetNav?: 'workspace' | 'schedule' | 'assessments' | 'subjects' | 'support';
  targetEntityId?: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface AcademicTermItem {
  id: number;
  gradeLevelId: number;
  termNumber: 1 | 2;
  name: string;
  shortName: string;
  status: string;
}

export interface GradeLevelItem {
  id: number;
  orderIndex: number;
  code: string;
  name: string;
  stage: 'elementary' | 'middle' | 'high';
  terms: AcademicTermItem[];
}

export type MediaAssetKind =
  | 'full_book'
  | 'lesson_file'
  | 'summary'
  | 'worksheet'
  | 'exercise';

export interface MediaAssetItem {
  id: number;
  gradeLevelId?: number;
  academicTermId?: number;
  subjectId?: number;
  bookId: number | null;
  unitId?: number | null;
  lessonId: number | null;
  title: string;
  assetKind: MediaAssetKind;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  version: number;
  downloadUrl: string;
  gradeName?: string;
  termName?: string;
  termNumber?: number;
  subjectTitle?: string;
  bookTitle?: string;
  unitTitle?: string;
  lessonTitle?: string;
  updatedAt?: string;
}

export interface BookItem {
  id: number;
  gradeLevelId: number;
  academicTermId: number;
  subjectId: number;
  title: string;
  description: string;
  editionYear: string;
  status: string;
  version: number;
  sortOrder: number;
  totalPages?: number | null;
  aiAnalysisStatus?: 'none' | 'analyzed' | 'approved' | 'split_completed' | string;
  aiTocSummary?: Array<{ title: string; startPage: number; endPage: number; unitTitle?: string }>;
  gradeName?: string;
  termName?: string;
  termNumber?: number;
  subjectTitle?: string;
  fullBookAsset?: MediaAssetItem | null;
}

export type LearningResourceType =
  | 'video'
  | 'explanation'
  | 'website'
  | 'helper_file'
  | 'external_activity';

export interface LearningResourceItem {
  id: number;
  gradeLevelId: number;
  academicTermId: number;
  subjectId: number;
  bookId: number | null;
  unitId: number | null;
  lessonId: number | null;
  title: string;
  description: string;
  resourceType: LearningResourceType;
  externalUrl: string;
  mediaAssetId: number | null;
  status: string;
  sortOrder: number;
  downloadUrl?: string | null;
  linkedFilename?: string | null;
}

export interface StudentEnrollmentItem {
  id: number;
  studentId: number;
  gradeLevelId: number;
  academicTermId: number | null;
  subjectId: number | null;
  accessType: 'primary' | 'exception' | string;
  status: string;
  studentName?: string;
  gradeName?: string;
  termName?: string;
  subjectTitle?: string;
  createdAt?: string;
}

export interface LessonSummary {
  id: number;
  subjectId: number;
  bookId?: number | null;
  unitId: number;
  title: string;
  description?: string;
  objectives: string[];
  estimatedMinutes: number;
  startPage?: number | null;
  endPage?: number | null;
  pdfAssetId?: number | null;
  splitError?: string | null;
  lessonPdfAsset?: MediaAssetItem | null;
  prerequisiteLessonId: number | null;
  status: string;
  version: number;
  sortOrder: number;
  sourceReference: { filename?: string; pages?: number[]; sourceId?: number } | null;
  unlocked: boolean;
  completed: boolean;
  updatedAt?: string;
}

export interface LessonDetail extends LessonSummary {
  explanation: string;
  definitions: Array<{ term: string; definition: string }>;
  examples: Array<{ title: string; content: string }>;
  activities: Array<{ title: string; prompt: string; type: string }>;
}

export interface TextbookSubjectOverview {
  id: number;
  title: string;
  description: string;
  gradeLevelId: number | null;
  academicTermId: number | null;
  gradeName: string;
  termName: string;
  termNumber: number;
  status: string;
  hasTextbookPdf: boolean;
  totalPages: number | null;
  aiAnalysisStatus: string;
  lessonsCount: number;
  splitLessonsCount: number;
  publishedLessonsCount: number;
}

export interface TextbookWorkspaceLesson {
  id: number;
  subjectId: number;
  bookId: number | null;
  unitId: number;
  unitTitle: string;
  title: string;
  description: string;
  objectives: string[];
  explanation: string;
  estimatedMinutes: number;
  startPage: number | null;
  endPage: number | null;
  pdfAssetId: number | null;
  splitError: string | null;
  needsReview?: boolean;
  reviewNote?: string | null;
  lessonPdfAsset: MediaAssetItem | null;
  status: string;
  sortOrder: number;
}

export interface TextbookWorkspacePayload {
  subject: {
    id: number;
    title: string;
    description: string;
    gradeLevel: string;
    gradeLevelId: number | null;
    academicTermId: number | null;
    gradeName: string;
    termName: string;
    termNumber: number;
    status: string;
  };
  book: BookItem | null;
  fullBookAsset: MediaAssetItem | null;
  units: Array<{ id: number; title: string; sortOrder: number }>;
  lessons: TextbookWorkspaceLesson[];
}

export interface SubjectItem {
  id: number;
  gradeLevelId?: number | null;
  academicTermId?: number | null;
  gradeName?: string;
  termNumber?: number;
  termName?: string;
  title: string;
  description: string;
  gradeLevel: string;
  icon: string;
  color: string;
  status: string;
  units: Array<{
    id: number;
    subjectId: number;
    bookId?: number | null;
    academicTermId?: number | null;
    title: string;
    generalObjective: string;
    sortOrder: number;
  }>;
  books?: BookItem[];
  mediaAssets?: MediaAssetItem[];
  learningResources?: LearningResourceItem[];
  lessons: LessonSummary[];
  updatedAt?: string;
}

export interface QuestionItem {
  id: number;
  subjectId: number;
  unitId: number | null;
  lessonId: number | null;
  type: 'mcq' | 'true_false' | 'matching' | 'ordering' | 'short_answer' | 'open_ended';
  prompt: string;
  options: unknown;
  correctAnswer?: unknown;
  explanation?: string;
  skillTag: string;
  difficulty: string;
  marks: number;
  status: string;
}

export interface AssessmentItem {
  id: number;
  subjectId: number;
  unitId: number | null;
  lessonId: number | null;
  title: string;
  description: string;
  instructions?: string;
  durationMinutes: number;
  maxAttempts: number;
  passingScore: number;
  dueAt?: string | null;
  status: string;
  isPractice: boolean;
  questions: QuestionItem[];
}

export interface ClassSessionItem {
  id: number;
  ruleId: number | null;
  studentId: number;
  subjectId: number;
  lessonId: number | null;
  title: string;
  subjectTitle: string;
  lessonTitle: string;
  studentName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  earlyAccessHours: number;
  status: string;
  computedStatus: string;
  canOpenContent: boolean;
  canStartSession: boolean;
  progressPct: number;
  progressStatus: 'not_started' | 'previewed' | 'in_progress' | 'completed';
}

export interface SessionDetailPayload {
  session: ClassSessionItem;
  subject: { id: number; title: string } | null;
  lesson: LessonDetail | null;
  items: Array<{
    id: number;
    itemType: 'reading' | 'example' | 'activity' | 'assessment';
    title: string;
    refId: number | null;
    weight: number;
    isMandatory: boolean;
    sortOrder: number;
  }>;
  progress: {
    completedItemIds: number[];
    currentItemId: number | null;
    progressPct: number;
    status: string;
  };
}

export interface ClassScheduleEntryItem {
  id: number;
  scheduleId: number;
  subjectId: number;
  subjectTitle: string;
  subjectColor: string;
  lessonId: number | null;
  lessonTitle: string | null;
  dayOfWeek: number; // 0=Sun..6=Sat
  startTime: string;
  endTime: string;
  teacherName?: string;
  notes: string;
  sortOrder: number;
  updatedAt?: string;
}

export interface ClassScheduleItem {
  id: number;
  gradeLevelId: number;
  gradeName: string;
  gradeOrderIndex: number;
  academicTermId: number;
  termNumber: number;
  termName: string;
  title: string;
  timezone: string;
  status: 'active' | 'archived';
  versionNumber: number;
  archiveReason: string;
  enrolledStudentsCount: number;
  createdByName?: string;
  archivedByName?: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  entries: ClassScheduleEntryItem[];
}

export interface AiRunItem {
  id: number;
  agentMode: string;
  prompt: string;
  planSummary: string;
  toolName: string;
  resultDraft: Record<string, unknown> | null;
  status: string;
  createdAt: string;
}

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export interface SyncState {
  status: 'synced' | 'syncing' | 'error';
  lastSyncedAt: string | null;
  error: string | null;
}

export interface AuditLogItem {
  id: number;
  actorUserId: number | null;
  actorRole: string;
  actorName: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminOverviewPayload {
  kpis: {
    totalUsers: number;
    activeUsers: number;
    totalStudents: number;
    totalGrades: number;
    totalTerms: number;
    activeTerms: number;
    totalSubjects: number;
    publishedSubjects: number;
    totalLessons: number;
    publishedLessons: number;
    totalBooks: number;
    totalAssets: number;
    totalAssessments: number;
    totalAttempts: number;
    avgScore: number;
    activeSchedules: number;
    openSupportThreads: number;
    pendingAiRuns: number;
    totalPlans: number;
    activeSubscriptions: number;
  };
  roleCounts: {
    admin: number;
    content_manager: number;
    guardian: number;
    learner: number;
  };
  lessonStatusCounts: Record<string, number>;
  subjectStatusCounts: Record<string, number>;
  pendingReviewLessons: Array<{
    id: number;
    title: string;
    status: string;
    subjectId: number;
    subjectTitle: string;
    gradeName: string;
    updatedAt: string;
  }>;
  recentAuditLogs: AuditLogItem[];
  serverTime: string;
}

export interface AdminClassSummaryTerm {
  id: number;
  gradeLevelId: number;
  termNumber: 1 | 2;
  name: string;
  shortName: string;
  status: 'active' | 'archived' | string;
  subjectsCount: number;
  publishedSubjectsCount: number;
  lessonsCount: number;
  publishedLessonsCount: number;
  activeScheduleId: number | null;
  activeScheduleTitle: string | null;
  archivedSchedulesCount: number;
}

export interface AdminClassSummaryGrade {
  id: number;
  orderIndex: number;
  stage: 'elementary' | 'middle' | 'high';
  name: string;
  shortName: string;
  studentsCount: number;
  subjectsCount: number;
  terms: AdminClassSummaryTerm[];
}

export interface SubscriptionPlanItem {
  id: number;
  code: string;
  name: string;
  description: string;
  priceMonthly: number;
  currency: string;
  billingCycle: 'free' | 'monthly' | 'term' | 'yearly' | string;
  maxStudents: number;
  aiQuotaDaily: number;
  featuresJson: string[];
  isActive: boolean;
  sortOrder: number;
  version: number;
  subscribersCount?: number;
  activeSubscribersCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserSubscriptionItem {
  id: number;
  userId: number;
  planId: number;
  status: 'active' | 'trial' | 'expired' | 'cancelled' | string;
  startsAt: string;
  endsAt: string | null;
  autoRenew: boolean;
  notes: string;
  version: number;
  userName: string;
  userEmail: string;
  userRole: string;
  planName: string;
  planCode: string;
  planPriceMonthly: number;
  planCurrency: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSettingsValues {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  defaultAcademicYear: string;
  allowSelfRegistration: boolean;
  requireContentReviewBeforePublish: boolean;
  maintenanceMode: boolean;
  autoSyncIntervalSeconds: number;
  defaultAiQuotaDaily: number;
  allowExternalAiProcessing?: boolean;
}

export interface PlatformSettingsPayload {
  settings: PlatformSettingsValues;
  version: number;
  updatedAt: string | null;
  integrations: {
    database: string;
    geminiConfigured: boolean;
    liveVoiceEnabled: boolean;
    storageMode: string;
    storageDetail: string;
    email: {
      configured: boolean;
      activeProvider: string;
      fromAddress?: string;
      providers?: Array<{ id: string; label: string; configured: boolean }>;
      message?: string;
    };
  };
}

export type SmartImportType = 'assessment' | 'class_schedule';

export type SmartImportIssueSeverity = 'error' | 'warning' | 'info';

export interface SmartImportIssue {
  id: string;
  severity: SmartImportIssueSeverity;
  field: string;
  itemIndex?: number;
  message: string;
}

export interface SmartImportFileItem {
  id: number;
  jobId: number;
  pageOrder: number;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  createdAt: string;
}

export interface ExtractedAssessmentQuestion {
  orderIndex: number;
  type: 'mcq' | 'true_false' | 'matching' | 'ordering' | 'short_answer' | 'open_ended';
  prompt: string;
  options: string[];
  correctAnswer: string | boolean | null;
  hasExplicitAnswerInFile: boolean;
  marks: number | null;
  skillTag: string;
  difficulty: 'easy' | 'medium' | 'hard';
  explanation: string;
  sourcePage: number | null;
  uncertainFields: string[];
  reviewNote: string;
}

export interface ExtractedAssessmentDraft {
  title: string;
  description: string;
  instructions: string;
  subjectNameRaw: string;
  gradeNameRaw: string;
  termNameRaw: string;
  subjectId: number | null;
  gradeLevelId: number | null;
  academicTermId: number | null;
  lessonId: number | null;
  durationMinutes: number | null;
  passingScore: number;
  maxAttempts: number;
  isPractice: boolean;
  questions: ExtractedAssessmentQuestion[];
  issues: SmartImportIssue[];
  extractionNotes: string[];
}

export interface ExtractedScheduleSlot {
  orderIndex: number;
  dayOfWeek: number | null;
  dayNameRaw: string;
  periodLabel: string;
  startTime: string;
  endTime: string;
  subjectNameRaw: string;
  subjectId: number | null;
  lessonNameRaw: string;
  lessonId: number | null;
  teacherName: string;
  notes: string;
  sourcePage: number | null;
  uncertainFields: string[];
  reviewNote: string;
}

export interface ExtractedScheduleDraft {
  title: string;
  gradeNameRaw: string;
  termNameRaw: string;
  gradeLevelId: number | null;
  academicTermId: number | null;
  timezone: string;
  slots: ExtractedScheduleSlot[];
  issues: SmartImportIssue[];
  extractionNotes: string[];
}

export interface SmartImportJobItem {
  id: number;
  importType: SmartImportType;
  bundleSha256: string;
  title: string;
  status: 'processing' | 'needs_review' | 'approved' | 'failed' | 'discarded';
  modelUsed: string;
  extractedDraft: ExtractedAssessmentDraft | ExtractedScheduleDraft | null;
  reviewedDraft: ExtractedAssessmentDraft | ExtractedScheduleDraft | null;
  activeDraft: ExtractedAssessmentDraft | ExtractedScheduleDraft | null;
  issuesCount: number;
  errorMessage: string;
  targetAssessmentId: number | null;
  targetScheduleId: number | null;
  createdBy: number;
  createdByName?: string;
  approvedBy: number | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  files: SmartImportFileItem[];
}

export interface ReportMetadata {
  title: string;
  scopeRole: 'admin' | 'learner' | 'guardian';
  periodPreset: '7d' | '30d' | '90d' | 'all' | 'custom';
  periodLabelAr: string;
  fromIso: string | null;
  toIso: string;
  generatedAt: string;
  dataSource: string;
}

export interface SmartReportInsights {
  headline: string;
  strengths: string[];
  concerns: string[];
  recommendations: string[];
  methodology: string[];
}

export interface ReportScoreBucket {
  key: string;
  labelAr: string;
  min: number;
  max: number;
  count: number;
  percentage: number;
  tone: 'emerald' | 'teal' | 'sky' | 'amber' | 'rose';
}

export interface ReportTrendPoint {
  date: string;
  label: string;
  avgScorePct: number | null;
  attemptsCount: number;
  completedLessonsCount: number;
}

export interface AdminReportsPayload {
  meta: ReportMetadata;
  filters: {
    grades: Array<{ id: number; name: string }>;
    terms: Array<{ id: number; name: string }>;
    subjects: Array<{ id: number; title: string; gradeLevelId: number | null; academicTermId: number | null }>;
    students: Array<{ id: number; displayName: string; gradeLevelId: number | null; gradeName: string }>;
    assessments: Array<{ id: number; title: string; subjectId: number }>;
    teachers: string[];
  };
  insights: SmartReportInsights;
  overview: {
    totalUsers: number;
    totalStudents: number;
    totalGuardians: number;
    totalStaff: number;
    publishedLessons: number;
    draftLessons: number;
    completedLessonsEvents: number;
    publishedAssessments: number;
    attemptsCount: number;
    averageScorePct: number | null;
    passRatePct: number | null;
    performanceTimeline: ReportTrendPoint[];
    gradeProgressBars: Array<{
      gradeId: number;
      gradeName: string;
      studentsCount: number;
      avgScorePct: number | null;
      completionRatePct: number | null;
    }>;
  };
  studentPerformance: Array<{
    studentId: number;
    displayName: string;
    gradeName: string;
    points: number;
    completedLessons: number;
    remainingLessons: number;
    totalAssignedLessons: number;
    completionRatePct: number | null;
    attemptsCount: number;
    averageScorePct: number | null;
    bestScorePct: number | null;
    trendDirection: 'improving' | 'declining' | 'stable' | 'insufficient_data';
    trendDeltaPct: number | null;
    trendLabelAr: string;
  }>;
  examResults: {
    totalAttempts: number;
    averageScorePct: number | null;
    highestScorePct: number | null;
    lowestScorePct: number | null;
    passRatePct: number | null;
    scoreDistribution: ReportScoreBucket[];
    byAssessment: Array<{
      assessmentId: number;
      title: string;
      subjectTitle: string;
      gradeName: string;
      attemptsCount: number;
      averageScorePct: number | null;
      highestScorePct: number | null;
      lowestScorePct: number | null;
      passRatePct: number | null;
    }>;
    bySubject: Array<{
      subjectId: number;
      subjectTitle: string;
      gradeName: string;
      attemptsCount: number;
      averageScorePct: number | null;
      passRatePct: number | null;
    }>;
    hasQuestionAnswerData: boolean;
    hardestQuestions: Array<{
      questionId: number;
      prompt: string;
      skillTag: string;
      difficulty: string;
      subjectTitle: string;
      assessmentTitle: string;
      totalAnswers: number;
      wrongAnswers: number;
      errorRatePct: number;
      correctRatePct: number;
    }>;
  };
  curriculumCoverage: {
    summary: {
      totalUnits: number;
      totalLessons: number;
      publishedLessons: number;
      draftLessons: number;
      coveredLessonsByStudents: number;
      coverageRatePct: number | null;
    };
    rows: Array<{
      subjectId: number;
      subjectTitle: string;
      gradeName: string;
      termName: string;
      unitsCount: number;
      totalLessons: number;
      publishedLessons: number;
      remainingDraftLessons: number;
      studentsCompletedAny: number;
      completedLessonInstances: number;
      avgStudentCompletionPct: number | null;
    }>;
  };
  scheduleAndAttendance: {
    sessionsSummary: {
      totalSessions: number;
      scheduledCount: number;
      completedCount: number;
      missedCount: number;
      cancelledCount: number;
      activeWeeklyClassSchedules: number;
      weeklySlotsCount: number;
    };
    attendanceSummary: {
      hasAttendanceData: boolean;
      totalRecords: number;
      presentCount: number;
      absentCount: number;
      lateCount: number;
      excusedCount: number;
      attendanceRatePct: number | null;
    };
    attendanceByGrade: Array<{
      gradeName: string;
      total: number;
      present: number;
      absent: number;
      late: number;
      excused: number;
      attendanceRatePct: number;
    }>;
    attendanceByTeacher: Array<{
      teacherName: string;
      total: number;
      present: number;
      absent: number;
      late: number;
      attendanceRatePct: number;
    }>;
    recentAttendanceRecords: Array<{
      id: number;
      studentId: number;
      studentName: string;
      gradeName: string;
      subjectTitle: string;
      teacherName: string;
      sessionDate: string;
      status: 'present' | 'absent' | 'late' | 'excused';
      notes: string;
    }>;
  };
  atRiskStudents: Array<{
    studentId: number;
    displayName: string;
    gradeName: string;
    priority: 'high' | 'medium';
    priorityLabelAr: string;
    averageScorePct: number | null;
    completionRatePct: number | null;
    trendLabelAr: string;
    reasons: string[];
  }>;
  platformUsage: {
    activeUsersInPeriod: number;
    lessonsOpenedCount: number;
    lessonsCompletedCount: number;
    assessmentsSubmittedCount: number;
    aiInteractionsCount: number;
    certificatesIssuedCount: number;
    dailyActivity: Array<{
      date: string;
      label: string;
      lessonsCompleted: number;
      assessmentsSubmitted: number;
      aiInteractions: number;
    }>;
  };
  guardianMessages: {
    totalThreads: number;
    openThreads: number;
    repliedThreads: number;
    closedThreads: number;
    overdueThreads: number;
    avgFirstResponseHours: number | null;
    byCategory: Array<{ category: string; labelAr: string; count: number }>;
    privacyNote: string;
  };
}

export interface PersonalReportPayload {
  meta: ReportMetadata;
  periodMode: 'weekly' | 'monthly' | 'custom';
  student: {
    studentId: number;
    displayName: string;
    gradeName: string;
    stageLabel: string;
    points: number;
    streakDays: number;
  };
  filters: {
    subjects: Array<{ id: number; title: string }>;
  };
  insights: SmartReportInsights;
  summary: {
    completedLessons: number;
    remainingLessons: number;
    totalAssignedLessons: number;
    completionRatePct: number | null;
    attemptsCount: number;
    averageScorePct: number | null;
    bestScorePct: number | null;
    passRatePct: number | null;
    upcomingExamsCount: number;
    achievementsCount: number;
    certificatesCount: number;
    trendDirection: 'improving' | 'declining' | 'stable' | 'insufficient_data';
    trendDeltaPct: number | null;
    trendLabelAr: string;
  };
  performanceTimeline: ReportTrendPoint[];
  scoreDistribution: ReportScoreBucket[];
  subjectAndUnitProgress: Array<{
    subjectId: number;
    subjectTitle: string;
    color: string;
    completedLessons: number;
    totalLessons: number;
    progressPct: number | null;
    averageScorePct: number | null;
    units: Array<{
      unitId: number;
      unitTitle: string;
      completedLessons: number;
      totalLessons: number;
      progressPct: number | null;
    }>;
  }>;
  examResults: Array<{
    attemptId: number;
    assessmentId: number;
    assessmentTitle: string;
    subjectTitle: string;
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
    submittedAt: string;
  }>;
  skills: {
    strengths: Array<{ skillTag: string; subjectTitle: string; masteryPct: number; correctCount: number; totalCount: number }>;
    needsImprovement: Array<{ skillTag: string; subjectTitle: string; masteryPct: number; correctCount: number; totalCount: number }>;
  };
  upcomingExams: Array<{
    id: number;
    title: string;
    subjectTitle: string;
    dueAt: string | null;
    durationMinutes: number;
    passingScore: number;
    timingLabelAr: string;
    daysRemaining: number | null;
  }>;
}

export interface AdminAssistantMessageMetadataItem {
  toolsUsed?: string[];
  toolLabelsAr?: string[];
  periodLabels?: string[];
  dataSources?: string[];
  followUpSuggestions?: string[];
  isReadOnlyRefusal?: boolean;
  modelUsed?: string;
}

export interface AdminAssistantConversationItem {
  id: number;
  title: string;
  messageCount: number;
  lastPreview: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAssistantMessageItem {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  metadata: AdminAssistantMessageMetadataItem;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Academic Certificates System Types
// ---------------------------------------------------------------------------

export type AcademicCertificateType = 'semester_1' | 'semester_2' | 'annual';
export type CertificateEligibilityStatus = 'eligible' | 'pending_completion' | 'not_eligible';

export interface StudentNameConfirmationData {
  exists: boolean;
  arabicFullName: string;
  englishFullName: string;
  correctionCount: number;
  remainingPreConfirmCorrections: number;
  isConfirmed: boolean;
  confirmedAt: string | null;
  correctionRequestStatus: 'none' | 'pending' | 'approved' | 'rejected';
  pendingArabicFullName: string | null;
  pendingEnglishFullName: string | null;
  correctionRequestReason: string | null;
  correctionRequestedAt: string | null;
  correctionReviewNote: string | null;
}

export interface CertificateSubjectEvaluationItem {
  subjectId: number;
  title: string;
  termNumber: number | null;
  isCore: boolean;
  publishedLessonsCount: number;
  completedLessonsCount: number;
  lessonCompletionPct: number | null;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  scorePct: number | null;
  passed: boolean;
}

export interface CertificateEligibilityEvaluationData {
  certificateType: AcademicCertificateType;
  status: CertificateEligibilityStatus;
  policyVersion: number;
  lessonCompletionPct: number | null;
  completedLessons: number;
  totalPublishedLessons: number;
  overallAveragePct: number | null;
  gradedAssessmentsCount: number;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  coreSubjectsPassedCount: number;
  coreSubjectsTotalCount: number;
  subjects: CertificateSubjectEvaluationItem[];
  missingRequirements: string[];
  failedRequirements: string[];
}

export interface IssuedAcademicCertificateSummary {
  id: number;
  certificateNumber: string;
  verificationToken?: string;
  verificationPath: string;
  status: 'issued' | 'revoked';
  printedArabicName: string;
  printedEnglishName: string;
  studentCodeSnapshot: string;
  gradeName: string;
  academicYear: string;
  overallAveragePct: number;
  lessonCompletionPct: number;
  policyVersion: number;
  templateVersion: string;
  pdfSizeBytes: number;
  issuedAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
}

export interface AcademicCertificateEntryItem {
  certificateType: AcademicCertificateType;
  titleAr: string;
  titleEn: string;
  evaluation: CertificateEligibilityEvaluationData;
  certificate: IssuedAcademicCertificateSummary | null;
}

export interface StudentCertificatesPayload {
  studentId: number;
  studentCode: string;
  displayName: string;
  gradeName: string;
  nameConfirmation: StudentNameConfirmationData;
  activePolicy: {
    version: number;
    minLessonCompletionPct: number;
    minOverallAveragePct: number;
    minCoreSubjectPct: number;
    requireMandatoryAssessments: boolean;
    activeTemplateVersion: string;
    currentAcademicYear: string;
  };
  academicYears: Array<{
    academicYear: string;
    isCurrentYear: boolean;
    gradeName: string;
    entries: AcademicCertificateEntryItem[];
  }>;
  notices: {
    platformVerificationAr: string;
    governmentAccreditationAr: string;
  };
}

export interface PublicCertificateVerificationResponse {
  status: 'valid' | 'revoked' | 'not_found';
  isLegacy?: boolean;
  certificate: {
    certificateNumber: string;
    certificateType: AcademicCertificateType;
    titleAr: string;
    titleEn: string;
    printedArabicName: string;
    printedEnglishName: string;
    studentCode: string;
    gradeName: string;
    academicYear: string;
    overallAveragePct: number;
    issuedAt: string;
    revokedAt: string | null;
    revocationReason: string | null;
    templateVersion: string;
    policyVersion: number;
  } | null;
  platformVerification: {
    verifiedByFaheem: boolean;
    labelAr: string;
    labelEn: string;
  };
  governmentAccreditation: {
    available: boolean;
    labelAr: string;
    labelEn: string;
  };
}

export interface AdminCertificatePolicyRecord {
  id: number;
  version: number;
  isActive: boolean;
  minLessonCompletionPct: number;
  minOverallAveragePct: number;
  minCoreSubjectPct: number;
  requireMandatoryAssessments: boolean;
  coreSubjectKeywords: string[];
  activeTemplateVersion: string;
  currentAcademicYear: string;
  notes: string;
  createdBy: number | null;
  createdAt: string;
}

export interface AdminCertificatesOverviewPayload {
  selectedAcademicYear: string;
  availableAcademicYears: string[];
  activePolicy: AdminCertificatePolicyRecord;
  policyHistory: AdminCertificatePolicyRecord[];
  students: Array<{
    studentId: number;
    studentCode: string;
    displayName: string;
    username: string | null;
    email: string;
    gradeName: string;
    nameConfirmation: StudentNameConfirmationData;
    entries: AcademicCertificateEntryItem[];
  }>;
  certificates: Array<
    IssuedAcademicCertificateSummary & {
      studentId: number;
      certificateType: AcademicCertificateType;
      titleAr: string;
      titleEn: string;
      pdfSha256: string;
      approvedNote: string;
    }
  >;
  pendingNameCorrections: Array<{
    studentId: number;
    studentCode: string;
    displayName: string;
    gradeName: string;
    currentArabicFullName: string;
    currentEnglishFullName: string;
    pendingArabicFullName: string | null;
    pendingEnglishFullName: string | null;
    reason: string;
    requestedAt: string | null;
  }>;
  auditLogs: Array<{
    id: number;
    actorName: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string | null;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}

// ---------------------------------------------------------------------------
// 3D Smart Educational Library Types
// ---------------------------------------------------------------------------

export interface Model3dPartItem {
  id: string;
  nodeName: string;
  labelAr: string;
  labelEn?: string;
  summaryAr: string;
  functionAr?: string;
  factAr?: string;
  colorHex?: string;
  explodeOffset?: [number, number, number];
  labelAnchor?: [number, number, number];
  visibleByDefault?: boolean;
}

export interface Model3dLinkedLesson {
  lessonId: number;
  lessonTitle: string;
  unitId: number;
  unitTitle: string;
  subjectId: number;
  subjectTitle: string;
}

export interface Model3dItem {
  id: number;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  scientificSummaryAr: string;
  scientificCategory: string;
  scientificCategoryLabelAr: string;
  modelType: string;
  modelTypeLabelAr: string;
  keywords: string[];
  parts: Model3dPartItem[];
  gradeLevelId: number | null;
  gradeName: string | null;
  subjectId: number | null;
  subjectName: string | null;
  unitId: number | null;
  unitTitle: string | null;
  lessonId: number | null;
  lessonTitle: string | null;
  linkedLessonIds: number[];
  linkedLessons: Model3dLinkedLesson[];
  fileFormat: 'glb' | 'gltf' | string;
  originalFilename: string;
  fileUrl: string;
  sizeBytes: number;
  meshCount: number;
  vertexCount: number;
  libraryScope: 'public' | 'personal' | string;
  sourceType: 'curated' | 'uploaded' | 'ai_generated' | string;
  ownerUserId: number | null;
  ownerStudentId: number | null;
  ownerDisplayName: string | null;
  aiPrompt: string | null;
  reviewStatus: 'draft' | 'pending_review' | 'approved' | 'rejected' | string;
  isPublished: boolean;
  reviewNote: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lessonMatchType?: 'linked' | 'relevant' | 'personal';
}

export interface Library3dMetaPayload {
  categories: Array<{
    id: string;
    labelAr: string;
    labelEn: string;
    descriptionAr: string;
  }>;
  modelTypes: Array<{
    id: string;
    labelAr: string;
  }>;
  gradeLevels: Array<{ id: number; name: string; sortOrder: number }>;
  subjects: Array<{ id: number; title: string; gradeLevelId: number | null; gradeLevel: string }>;
  units: Array<{ id: number; title: string; subjectId: number }>;
  lessons: Array<{ id: number; title: string; subjectId: number; unitId: number; isPublished: boolean }>;
}

export interface Lesson3dModelsPayload {
  lesson: {
    id: number;
    title: string;
    unitId: number;
    unitTitle: string;
    subjectId: number;
    subjectTitle: string;
  };
  models: Model3dItem[];
  hasModels: boolean;
  suggestedAiPrompt: string;
}

export interface Manage3dLibraryPayload {
  models: Model3dItem[];
  stats: {
    totalPublic: number;
    publishedPublic: number;
    pendingReview: number;
    rejectedCount: number;
    aiApprovedCount: number;
  };
}




