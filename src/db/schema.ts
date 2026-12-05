import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// ---------------------------------------------------------------------------
// 1. Core Identity, Roles & Profiles
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase UID or server-generated sub-account UID
    email: text('email').notNull(),
    username: text('username'), // Unique normalized login username for independent student accounts
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('learner'), // 'admin' | 'content_manager' | 'learner' | 'guardian'
    passwordHash: text('password_hash'), // scrypt hash for local/sub-account login when used
    gradeLevel: text('grade_level').default(''),
    phone: text('phone').default(''),
    timezone: text('timezone').notNull().default('Asia/Riyadh'),
    avatarUrl: text('avatar_url').default(''),
    emailVerifiedAt: timestamp('email_verified_at'),
    onboardingCompletedAt: timestamp('onboarding_completed_at'),
    notificationsEnabled: boolean('notifications_enabled').notNull().default(true),
    themeMode: text('theme_mode').notNull().default('system'), // 'light' | 'dark' | 'system'
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_username_unique_idx').on(table.username)]
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'admin' | 'content_manager' | 'learner' | 'guardian'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_roles_user_role_idx').on(table.userId, table.role)]
);

export const guardianProfiles = pgTable('guardian_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  email: text('email').notNull(),
  phone: text('phone').notNull().default(''),
  emailStatus: text('email_status').notNull().default('unverified'), // 'unverified' | 'pending_verification' | 'verified' | 'send_failed'
  verifiedAt: timestamp('verified_at'),
  lastSentAt: timestamp('last_sent_at'),
  sendError: text('send_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailVerificationTokens = pgTable('email_verification_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  guardianProfileId: integer('guardian_profile_id').references(() => guardianProfiles.id, {
    onDelete: 'cascade',
  }),
  tokenType: text('token_type').notNull().default('link'), // 'link' | 'code'
  tokenHash: text('token_hash').notNull(), // SHA-256 hex digest, never plaintext
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailOtpTokens = pgTable('email_otp_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  email: text('email').notNull(),
  purpose: text('purpose').notNull(), // 'login' | 'reset_password'
  tokenHash: text('token_hash').notNull(), // SHA-256 hex digest
  attemptsCount: integer('attempts_count').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const gradeLevels = pgTable('grade_levels', {
  id: serial('id').primaryKey(),
  orderIndex: integer('order_index').notNull().unique(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  stage: text('stage').notNull().default('elementary'), // 'elementary' | 'middle' | 'high'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const academicTerms = pgTable(
  'academic_terms',
  {
    id: serial('id').primaryKey(),
    gradeLevelId: integer('grade_level_id')
      .references(() => gradeLevels.id, { onDelete: 'cascade' })
      .notNull(),
    termNumber: integer('term_number').notNull(), // 1 | 2
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'archived'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('academic_terms_grade_term_idx').on(table.gradeLevelId, table.termNumber)]
);

export const studentProfiles = pgTable('student_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  displayName: text('display_name').notNull(),
  gradeLevel: text('grade_level').notNull().default('الصف الخامس'),
  gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, { onDelete: 'set null' }),
  accessPinHash: text('access_pin_hash'), // Optional scrypt-hashed child PIN for device switching
  points: integer('points').notNull().default(0),
  streakDays: integer('streak_days').notNull().default(0),
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const guardianStudentLinks = pgTable(
  'guardian_student_links',
  {
    id: serial('id').primaryKey(),
    guardianId: integer('guardian_id')
      .references(() => guardianProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    relationship: text('relationship').notNull().default('ولي أمر'),
    canViewProgress: boolean('can_view_progress').notNull().default(true),
    canSwitchProfile: boolean('can_switch_profile').notNull().default(true),
    status: text('status').notNull().default('active'), // 'active' | 'revoked'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('guardian_student_unique_idx').on(table.guardianId, table.studentId)]
);

// ---------------------------------------------------------------------------
// 2. Dynamic Content Hierarchy & Sources
// ---------------------------------------------------------------------------

export const curricula = pgTable('curricula', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').default(''),
  status: text('status').notNull().default('draft'), // 'draft' | 'published' | 'archived'
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  curriculumId: integer('curriculum_id').references(() => curricula.id, { onDelete: 'set null' }),
  gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, { onDelete: 'set null' }),
  academicTermId: integer('academic_term_id').references(() => academicTerms.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').default(''),
  gradeLevel: text('grade_level').notNull().default('عام'),
  icon: text('icon').notNull().default('BookOpen'),
  color: text('color').notNull().default('#0F766E'),
  language: text('language').notNull().default('ar'),
  status: text('status').notNull().default('draft'), // 'draft' | 'in_review' | 'approved' | 'published' | 'archived'
  sortOrder: integer('sort_order').notNull().default(0),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const books = pgTable('books', {
  id: serial('id').primaryKey(),
  gradeLevelId: integer('grade_level_id')
    .references(() => gradeLevels.id, { onDelete: 'cascade' })
    .notNull(),
  academicTermId: integer('academic_term_id')
    .references(() => academicTerms.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').default(''),
  editionYear: text('edition_year').default(''),
  status: text('status').notNull().default('draft'), // 'draft' | 'published' | 'archived'
  version: integer('version').notNull().default(1),
  sortOrder: integer('sort_order').notNull().default(1),
  totalPages: integer('total_pages'),
  aiAnalysisStatus: text('ai_analysis_status').notNull().default('none'), // 'none' | 'analyzed' | 'approved' | 'split_completed'
  aiTocSummary: jsonb('ai_toc_summary')
    .$type<Array<{ title: string; startPage: number; endPage: number; unitTitle?: string }>>()
    .notNull()
    .default([]),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const levels = pgTable('levels', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').default(''),
  sortOrder: integer('sort_order').notNull().default(1),
  prerequisiteLevelId: integer('prerequisite_level_id'),
  completionRule: jsonb('completion_rule').$type<{ minScorePct?: number; requireAllLessons?: boolean }>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const units = pgTable('units', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  academicTermId: integer('academic_term_id').references(() => academicTerms.id, { onDelete: 'set null' }),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  levelId: integer('level_id').references(() => levels.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  generalObjective: text('general_objective').default(''),
  sortOrder: integer('sort_order').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contentSources = pgTable('content_sources', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  extractedText: text('extracted_text').notNull(),
  pageCount: integer('page_count').notNull().default(1),
  pagesJson: jsonb('pages_json').$type<Array<{ page: number; text: string }>>().default([]),
  aiAnalysisDraft: jsonb('ai_analysis_draft').$type<Record<string, unknown> | null>().default(null),
  uploadedBy: integer('uploaded_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const lessons = pgTable('lessons', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  unitId: integer('unit_id')
    .references(() => units.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  objectives: jsonb('objectives').$type<string[]>().notNull().default([]),
  explanation: text('explanation').notNull().default(''),
  definitions: jsonb('definitions').$type<Array<{ term: string; definition: string }>>().notNull().default([]),
  examples: jsonb('examples').$type<Array<{ title: string; content: string }>>().notNull().default([]),
  activities: jsonb('activities').$type<Array<{ title: string; prompt: string; type: string }>>().notNull().default([]),
  estimatedMinutes: integer('estimated_minutes').notNull().default(20),
  startPage: integer('start_page'),
  endPage: integer('end_page'),
  pdfAssetId: integer('pdf_asset_id'),
  splitError: text('split_error'),
  prerequisiteLessonId: integer('prerequisite_lesson_id'),
  sourceReference: jsonb('source_reference').$type<{ filename?: string; pages?: number[]; sourceId?: number } | null>().default(null),
  status: text('status').notNull().default('draft'), // 'draft' | 'in_review' | 'approved' | 'published' | 'archived'
  version: integer('version').notNull().default(1),
  sortOrder: integer('sort_order').notNull().default(1),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  approvedBy: integer('approved_by').references(() => users.id),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const lessonVersions = pgTable('lesson_versions', {
  id: serial('id').primaryKey(),
  lessonId: integer('lesson_id')
    .references(() => lessons.id, { onDelete: 'cascade' })
    .notNull(),
  version: integer('version').notNull(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  changeNote: text('change_note').default(''),
  editedBy: integer('edited_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mediaAssets = pgTable('media_assets', {
  id: serial('id').primaryKey(),
  gradeLevelId: integer('grade_level_id')
    .references(() => gradeLevels.id, { onDelete: 'cascade' })
    .notNull(),
  academicTermId: integer('academic_term_id')
    .references(() => academicTerms.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  unitId: integer('unit_id').references(() => units.id, { onDelete: 'set null' }),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  assetKind: text('asset_kind').notNull().default('lesson_file'), // 'full_book' | 'lesson_file' | 'summary' | 'worksheet' | 'exercise'
  originalFilename: text('original_filename').notNull(),
  storageKey: text('storage_key').notNull(),
  storageProvider: text('storage_provider').notNull().default('cloudsql_blob'), // 'gcs' | 'cloudsql_blob' | 'local'
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  status: text('status').notNull().default('draft'), // 'draft' | 'published' | 'archived'
  version: integer('version').notNull().default(1),
  uploadedBy: integer('uploaded_by')
    .references(() => users.id)
    .notNull(),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mediaAssetBlobs = pgTable('media_asset_blobs', {
  id: serial('id').primaryKey(),
  storageKey: text('storage_key').notNull().unique(),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  sizeBytes: integer('size_bytes').notNull().default(0),
  sha256: text('sha256').notNull().default(''),
  data: bytea('data').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const learningResources = pgTable('learning_resources', {
  id: serial('id').primaryKey(),
  gradeLevelId: integer('grade_level_id')
    .references(() => gradeLevels.id, { onDelete: 'cascade' })
    .notNull(),
  academicTermId: integer('academic_term_id')
    .references(() => academicTerms.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  unitId: integer('unit_id').references(() => units.id, { onDelete: 'set null' }),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').default(''),
  resourceType: text('resource_type').notNull().default('explanation'), // 'video' | 'explanation' | 'website' | 'helper_file' | 'external_activity'
  externalUrl: text('external_url').default(''),
  mediaAssetId: integer('media_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('draft'), // 'draft' | 'published'
  sortOrder: integer('sort_order').notNull().default(1),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const contentVersions = pgTable('content_versions', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(), // 'media_asset' | 'book' | 'lesson' | 'learning_resource'
  entityId: integer('entity_id').notNull(),
  version: integer('version').notNull(),
  changeNote: text('change_note').default(''),
  previousStorageKey: text('previous_storage_key').default(''),
  previousFilename: text('previous_filename').default(''),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
  editedBy: integer('edited_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// 3. Enrollments, Assessments & Objective Grading
// ---------------------------------------------------------------------------

export const enrollments = pgTable(
  'enrollments',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'completed'
    enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('enrollment_student_subject_idx').on(table.studentId, table.subjectId)]
);

export const studentEnrollments = pgTable('student_enrollments', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  gradeLevelId: integer('grade_level_id')
    .references(() => gradeLevels.id, { onDelete: 'cascade' })
    .notNull(),
  academicTermId: integer('academic_term_id').references(() => academicTerms.id, { onDelete: 'set null' }),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'cascade' }),
  accessType: text('access_type').notNull().default('primary'), // 'primary' | 'exception'
  status: text('status').notNull().default('active'), // 'active' | 'revoked'
  grantedBy: integer('granted_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  unitId: integer('unit_id').references(() => units.id, { onDelete: 'set null' }),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  type: text('type').notNull(), // 'mcq' | 'true_false' | 'matching' | 'ordering' | 'short_answer' | 'open_ended'
  prompt: text('prompt').notNull(),
  options: jsonb('options').$type<unknown>().default([]),
  correctAnswer: jsonb('correct_answer').$type<unknown>().notNull(),
  explanation: text('explanation').default(''),
  skillTag: text('skill_tag').notNull().default('فهم المفهوم'),
  difficulty: text('difficulty').notNull().default('medium'), // 'easy' | 'medium' | 'hard'
  marks: integer('marks').notNull().default(1),
  sourceReference: jsonb('source_reference').$type<{ filename?: string; page?: number } | null>().default(null),
  status: text('status').notNull().default('draft'), // 'draft' | 'approved' | 'published'
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assessments = pgTable('assessments', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  unitId: integer('unit_id').references(() => units.id, { onDelete: 'set null' }),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').default(''),
  instructions: text('instructions').notNull().default(''),
  durationMinutes: integer('duration_minutes').notNull().default(15),
  maxAttempts: integer('max_attempts').notNull().default(3),
  passingScore: integer('passing_score').notNull().default(60),
  dueAt: timestamp('due_at'),
  status: text('status').notNull().default('draft'), // 'draft' | 'in_review' | 'approved' | 'published'
  isPractice: boolean('is_practice').notNull().default(false),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assessmentQuestions = pgTable('assessment_questions', {
  id: serial('id').primaryKey(),
  assessmentId: integer('assessment_id')
    .references(() => assessments.id, { onDelete: 'cascade' })
    .notNull(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  sortOrder: integer('sort_order').notNull().default(1),
  marksOverride: integer('marks_override'),
});

export const attempts = pgTable('attempts', {
  id: serial('id').primaryKey(),
  assessmentId: integer('assessment_id')
    .references(() => assessments.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('graded'), // 'in_progress' | 'submitted' | 'graded'
  score: integer('score').notNull().default(0),
  maxScore: integer('max_score').notNull().default(0),
  percentage: integer('percentage').notNull().default(0),
  passed: boolean('passed').notNull().default(false),
  answersJson: jsonb('answers_json').$type<Record<string, unknown>>().notNull().default({}),
  gradingDetailsJson: jsonb('grading_details_json').$type<Array<Record<string, unknown>>>().notNull().default([]),
  aiFeedback: text('ai_feedback').default(''),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  submittedAt: timestamp('submitted_at').defaultNow(),
});

export const skillMastery = pgTable(
  'skill_mastery',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    skillTag: text('skill_tag').notNull(),
    correctCount: integer('correct_count').notNull().default(0),
    totalCount: integer('total_count').notNull().default(0),
    masteryPct: integer('mastery_pct').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('skill_mastery_student_skill_idx').on(table.studentId, table.subjectId, table.skillTag)]
);

export const learningProgress = pgTable(
  'learning_progress',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    lessonId: integer('lesson_id')
      .references(() => lessons.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('not_started'), // 'not_started' | 'in_progress' | 'completed'
    progressPct: integer('progress_pct').notNull().default(0),
    lastSection: text('last_section').default('explanation'),
    completedAt: timestamp('completed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('learning_progress_student_lesson_idx').on(table.studentId, table.lessonId)]
);

// ---------------------------------------------------------------------------
// 4. Class-Level Weekly Schedules (Shared per Grade/Term), Sessions & Progress
// ---------------------------------------------------------------------------

export const classSchedules = pgTable(
  'class_schedules',
  {
    id: serial('id').primaryKey(),
    gradeLevelId: integer('grade_level_id')
      .references(() => gradeLevels.id, { onDelete: 'cascade' })
      .notNull(),
    academicTermId: integer('academic_term_id')
      .references(() => academicTerms.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    timezone: text('timezone').notNull().default('Asia/Riyadh'),
    status: text('status').notNull().default('active'), // 'active' | 'archived'
    versionNumber: integer('version_number').notNull().default(1),
    archiveReason: text('archive_reason').notNull().default(''),
    createdBy: integer('created_by')
      .references(() => users.id)
      .notNull(),
    archivedBy: integer('archived_by').references(() => users.id, { onDelete: 'set null' }),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('class_schedules_active_unique_idx')
      .on(table.gradeLevelId, table.academicTermId)
      .where(sql`${table.status} = 'active'`),
  ]
);

export const classScheduleEntries = pgTable('class_schedule_entries', {
  id: serial('id').primaryKey(),
  scheduleId: integer('schedule_id')
    .references(() => classSchedules.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  dayOfWeek: integer('day_of_week').notNull(), // 0=Sun..6=Sat
  startTime: text('start_time').notNull(), // HH:MM
  endTime: text('end_time').notNull(), // HH:MM
  teacherName: text('teacher_name').notNull().default(''),
  notes: text('notes').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const weeklyScheduleRules = pgTable('weekly_schedule_rules', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  daysOfWeek: jsonb('days_of_week').$type<number[]>().notNull().default([0, 2]), // 0=Sun..6=Sat
  startTime: text('start_time').notNull().default('16:00'),
  endTime: text('end_time').notNull().default('17:00'),
  timezone: text('timezone').notNull().default('Asia/Riyadh'),
  earlyAccessHours: integer('early_access_hours').notNull().default(24),
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull().default('active'), // 'draft' | 'approved' | 'active'
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classSessions = pgTable('class_sessions', {
  id: serial('id').primaryKey(),
  ruleId: integer('rule_id').references(() => weeklyScheduleRules.id, { onDelete: 'set null' }),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  sessionDate: text('session_date').notNull(), // YYYY-MM-DD
  startTime: text('start_time').notNull(), // HH:MM
  endTime: text('end_time').notNull(), // HH:MM
  timezone: text('timezone').notNull().default('Asia/Riyadh'),
  earlyAccessHours: integer('early_access_hours').notNull().default(24),
  status: text('status').notNull().default('upcoming'), // 'upcoming' | 'preview_available' | 'started' | 'in_progress' | 'completed' | 'missed' | 'cancelled'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessionContentItems = pgTable('session_content_items', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => classSessions.id, { onDelete: 'cascade' })
    .notNull(),
  itemType: text('item_type').notNull(), // 'reading' | 'example' | 'activity' | 'assessment'
  title: text('title').notNull(),
  refId: integer('ref_id'),
  weight: integer('weight').notNull().default(25),
  isMandatory: boolean('is_mandatory').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(1),
});

export const sessionProgress = pgTable(
  'session_progress',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => classSessions.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    completedItemIds: jsonb('completed_item_ids').$type<number[]>().notNull().default([]),
    currentItemId: integer('current_item_id'),
    progressPct: integer('progress_pct').notNull().default(0),
    status: text('status').notNull().default('not_started'), // 'not_started' | 'previewed' | 'in_progress' | 'completed'
    lastSyncedAt: timestamp('last_synced_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('session_progress_unique_idx').on(table.sessionId, table.studentId)]
);

export const contentProgressEvents = pgTable('content_progress_events', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => classSessions.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: integer('item_id'),
  eventType: text('event_type').notNull(), // 'preview_open' | 'session_start' | 'item_complete' | 'pause' | 'resume' | 'assessment_submit' | 'session_complete'
  serverTimestamp: timestamp('server_timestamp').defaultNow().notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
});

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, {
      onDelete: 'set null',
    }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    scheduleEntryId: integer('schedule_entry_id').references(() => classScheduleEntries.id, {
      onDelete: 'set null',
    }),
    sessionId: integer('session_id').references(() => classSessions.id, { onDelete: 'set null' }),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    teacherName: text('teacher_name').notNull().default(''),
    status: text('status').notNull(), // 'present' | 'absent' | 'late' | 'excused'
    notes: text('notes').notNull().default(''),
    recordedBy: integer('recorded_by')
      .references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attendance_student_date_subject_idx').on(
      table.studentId,
      table.sessionDate,
      table.subjectId
    ),
  ]
);

// ---------------------------------------------------------------------------
// 5. AI Runs, Conversations, Achievements, Certificates, Notifications, Audit
// ---------------------------------------------------------------------------

export const aiRuns = pgTable('ai_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  studentProfileId: integer('student_profile_id'),
  agentMode: text('agent_mode').notNull(), // 'admin_agent' | 'student_agent'
  prompt: text('prompt').notNull(),
  planSummary: text('plan_summary').default(''),
  toolName: text('tool_name').default(''),
  toolArgs: jsonb('tool_args').$type<Record<string, unknown>>().default({}),
  resultDraft: jsonb('result_draft').$type<Record<string, unknown> | null>().default(null),
  status: text('status').notNull().default('draft'), // 'draft' | 'approved' | 'published' | 'rejected' | 'completed'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const studentConversations = pgTable('student_conversations', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  lessonId: integer('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const achievements = pgTable('achievements', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  badgeKey: text('badge_key').notNull(),
  title: text('title').notNull(),
  description: text('description').default(''),
  pointsAwarded: integer('points_awarded').notNull().default(10),
  earnedAt: timestamp('earned_at').defaultNow().notNull(),
});

export const certificates = pgTable('certificates', {
  id: serial('id').primaryKey(),
  verificationCode: text('verification_code').notNull().unique(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  studentName: text('student_name').notNull(),
  subjectTitle: text('subject_title').notNull(),
  scorePct: integer('score_pct').notNull(),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    type: text('type').notNull().default('system'), // 'schedule' | 'assessment' | 'review' | 'system'
    dedupeKey: text('dedupe_key'),
    targetNav: text('target_nav').notNull().default('workspace'), // 'workspace' | 'schedule' | 'assessments' | 'subjects'
    targetEntityId: integer('target_entity_id'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notifications_user_dedupe_idx').on(table.userId, table.dedupeKey),
  ]
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const guardianSupportThreads = pgTable('guardian_support_threads', {
  id: serial('id').primaryKey(),
  guardianId: integer('guardian_id')
    .references(() => guardianProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  guardianUserId: integer('guardian_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id').references(() => studentProfiles.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  category: text('category').notNull().default('general'), // 'general' | 'academic' | 'schedule' | 'technical'
  status: text('status').notNull().default('open'), // 'open' | 'replied' | 'closed'
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const guardianSupportMessages = pgTable('guardian_support_messages', {
  id: serial('id').primaryKey(),
  threadId: integer('thread_id')
    .references(() => guardianSupportThreads.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  senderRole: text('sender_role').notNull(), // 'guardian' | 'admin' | 'content_manager'
  body: text('body').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// 6. Subscriptions, Plans, Platform Settings & Mutation Idempotency
// ---------------------------------------------------------------------------

export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  priceMonthly: integer('price_monthly').notNull().default(0), // SAR halalas or whole SAR units
  currency: text('currency').notNull().default('SAR'),
  billingCycle: text('billing_cycle').notNull().default('monthly'), // 'monthly' | 'term' | 'yearly' | 'free'
  maxStudents: integer('max_students').notNull().default(1),
  aiQuotaDaily: integer('ai_quota_daily').notNull().default(50),
  featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(1),
  version: integer('version').notNull().default(1),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSubscriptions = pgTable('user_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  planId: integer('plan_id')
    .references(() => subscriptionPlans.id, { onDelete: 'restrict' })
    .notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'trial' | 'expired' | 'cancelled'
  startsAt: timestamp('starts_at').defaultNow().notNull(),
  endsAt: timestamp('ends_at'),
  autoRenew: boolean('auto_renew').notNull().default(true),
  notes: text('notes').notNull().default(''),
  version: integer('version').notNull().default(1),
  assignedBy: integer('assigned_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull().default({}),
  version: integer('version').notNull().default(1),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const idempotencyKeys = pgTable('idempotency_keys', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  actorUserId: integer('actor_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  method: text('method').notNull(),
  path: text('path').notNull(),
  statusCode: integer('status_code').notNull().default(200),
  responseJson: jsonb('response_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// 7. Smart AI Document Importer (Assessments & Shared Class Schedules)
// ---------------------------------------------------------------------------

export const smartImportJobs = pgTable('smart_import_jobs', {
  id: serial('id').primaryKey(),
  importType: text('import_type').notNull(), // 'assessment' | 'class_schedule'
  bundleSha256: text('bundle_sha256').notNull(),
  title: text('title').notNull().default(''),
  status: text('status').notNull().default('processing'), // 'processing' | 'needs_review' | 'approved' | 'failed' | 'discarded'
  modelUsed: text('model_used').notNull().default(''),
  extractedJson: jsonb('extracted_json').$type<Record<string, unknown>>().notNull().default({}),
  reviewedJson: jsonb('reviewed_json').$type<Record<string, unknown> | null>().default(null),
  issuesCount: integer('issues_count').notNull().default(0),
  errorMessage: text('error_message').notNull().default(''),
  targetAssessmentId: integer('target_assessment_id').references(() => assessments.id, {
    onDelete: 'set null',
  }),
  targetScheduleId: integer('target_schedule_id').references(() => classSchedules.id, {
    onDelete: 'set null',
  }),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const smartImportFiles = pgTable('smart_import_files', {
  id: serial('id').primaryKey(),
  jobId: integer('job_id')
    .references(() => smartImportJobs.id, { onDelete: 'cascade' })
    .notNull(),
  pageOrder: integer('page_order').notNull().default(1),
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  storageProvider: text('storage_provider').notNull().default('cloudsql_blob'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// 8. Admin Smart Assistant Conversations & Messages (Read-Only Admin Console)
// ---------------------------------------------------------------------------

export interface AdminAssistantMessageMetadata {
  toolsUsed?: string[];
  toolLabelsAr?: string[];
  periodLabels?: string[];
  dataSources?: string[];
  followUpSuggestions?: string[];
  isReadOnlyRefusal?: boolean;
  modelUsed?: string;
}

export const adminAssistantConversations = pgTable('admin_assistant_conversations', {
  id: serial('id').primaryKey(),
  adminUserId: integer('admin_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull().default('محادثة إدارية جديدة'),
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminAssistantMessages = pgTable('admin_assistant_messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => adminAssistantConversations.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  metadataJson: jsonb('metadata_json')
    .$type<AdminAssistantMessageMetadata>()
    .notNull()
    .default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// 9. Academic Certificates System (Policies, Name Confirmation, Issued PDFs & Verification)
// ---------------------------------------------------------------------------

export interface CertificateCoreSubjectSnapshot {
  subjectId: number;
  title: string;
  termNumber: number | null;
  scorePct: number | null;
  passed: boolean;
  isCore: boolean;
}

export interface CertificateEligibilitySnapshot {
  lessonCompletionPct: number | null;
  completedLessons: number;
  totalPublishedLessons: number;
  overallAveragePct: number | null;
  gradedAssessmentsCount: number;
  mandatoryAssessmentsCount: number;
  completedMandatoryAssessmentsCount: number;
  coreSubjectsPassedCount: number;
  coreSubjectsTotalCount: number;
  semester1AveragePct?: number | null;
  semester2AveragePct?: number | null;
  semester1CompletionPct?: number | null;
  semester2CompletionPct?: number | null;
}

export const certificatePolicies = pgTable(
  'certificate_policies',
  {
    id: serial('id').primaryKey(),
    version: integer('version').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    minLessonCompletionPct: integer('min_lesson_completion_pct').notNull().default(80),
    minOverallAveragePct: integer('min_overall_average_pct').notNull().default(60),
    minCoreSubjectPct: integer('min_core_subject_pct').notNull().default(50),
    requireMandatoryAssessments: boolean('require_mandatory_assessments').notNull().default(true),
    coreSubjectKeywords: jsonb('core_subject_keywords')
      .$type<string[]>()
      .notNull()
      .default([
        'القرآن',
        'الإسلامية',
        'العربية',
        'لغتي',
        'الرياضيات',
        'العلوم',
        'الإنجليزي',
        'الفيزياء',
        'الكيمياء',
        'الأحياء',
      ]),
    activeTemplateVersion: text('active_template_version').notNull().default('FAHEEM-CERT-V1'),
    currentAcademicYear: text('current_academic_year').notNull().default('2025-2026'),
    notes: text('notes').notNull().default(''),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('certificate_policies_version_unique_idx').on(table.version)]
);

export const studentCertificateNameConfirmations = pgTable(
  'student_certificate_name_confirmations',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    arabicFullName: text('arabic_full_name').notNull(),
    englishFullName: text('english_full_name').notNull(),
    correctionCount: integer('correction_count').notNull().default(0),
    isConfirmed: boolean('is_confirmed').notNull().default(false),
    confirmedAt: timestamp('confirmed_at'),
    confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    pendingCorrectionArabic: text('pending_correction_arabic'),
    pendingCorrectionEnglish: text('pending_correction_english'),
    pendingCorrectionReason: text('pending_correction_reason'),
    pendingCorrectionStatus: text('pending_correction_status').notNull().default('none'), // 'none' | 'pending' | 'approved' | 'rejected'
    pendingCorrectionRequestedAt: timestamp('pending_correction_requested_at'),
    reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at'),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  }
);

export const certificateNumberLedger = pgTable('certificate_number_ledger', {
  id: serial('id').primaryKey(),
  certificateNumber: text('certificate_number').notNull().unique(),
  studentId: integer('student_id')
    .references(() => studentProfiles.id, { onDelete: 'set null' }),
  academicYear: text('academic_year').notNull(),
  certificateType: text('certificate_type').notNull(), // 'semester_1' | 'semester_2' | 'annual'
  allocatedAt: timestamp('allocated_at').defaultNow().notNull(),
});

export const academicCertificates = pgTable(
  'academic_certificates',
  {
    id: serial('id').primaryKey(),
    certificateNumber: text('certificate_number').notNull().unique(),
    verificationToken: text('verification_token').notNull().unique(),
    studentId: integer('student_id')
      .references(() => studentProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, {
      onDelete: 'set null',
    }),
    gradeName: text('grade_name').notNull(),
    academicYear: text('academic_year').notNull(),
    certificateType: text('certificate_type').notNull(), // 'semester_1' | 'semester_2' | 'annual'
    status: text('status').notNull().default('issued'), // 'issued' | 'revoked'
    printedArabicName: text('printed_arabic_name').notNull(),
    printedEnglishName: text('printed_english_name').notNull(),
    studentCodeSnapshot: text('student_code_snapshot').notNull(),
    overallAveragePct: integer('overall_average_pct').notNull(),
    lessonCompletionPct: integer('lesson_completion_pct').notNull(),
    coreSubjectsSummaryJson: jsonb('core_subjects_summary_json')
      .$type<CertificateCoreSubjectSnapshot[]>()
      .notNull()
      .default([]),
    eligibilitySnapshotJson: jsonb('eligibility_snapshot_json')
      .$type<CertificateEligibilitySnapshot>()
      .notNull(),
    policyId: integer('policy_id').references(() => certificatePolicies.id, {
      onDelete: 'set null',
    }),
    policyVersion: integer('policy_version').notNull(),
    templateVersion: text('template_version').notNull().default('FAHEEM-CERT-V1'),
    pdfStorageKey: text('pdf_storage_key').notNull(),
    pdfStorageProvider: text('pdf_storage_provider').notNull().default('cloudsql_blob'),
    pdfSha256: text('pdf_sha256').notNull(),
    pdfSizeBytes: integer('pdf_size_bytes').notNull(),
    issuedAt: timestamp('issued_at').defaultNow().notNull(),
    approvedByAdminId: integer('approved_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedNote: text('approved_note').notNull().default(''),
    revokedAt: timestamp('revoked_at'),
    revokedByAdminId: integer('revoked_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    revocationReason: text('revocation_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('academic_cert_student_year_type_unique_idx').on(
      table.studentId,
      table.academicYear,
      table.certificateType
    ),
  ]
);

// ---------------------------------------------------------------------------
// 3D Smart Educational Library (Public + Personal + Lesson Links + Governance)
// ---------------------------------------------------------------------------

export interface Model3dPartMetadata {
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

export const models3d = pgTable(
  'models_3d',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    titleAr: text('title_ar').notNull(),
    titleEn: text('title_en').notNull().default(''),
    descriptionAr: text('description_ar').notNull(),
    scientificSummaryAr: text('scientific_summary_ar').notNull().default(''),
    scientificCategory: text('scientific_category').notNull(), // 'biology' | 'physics' | 'chemistry' | 'mathematics' | 'geography' | 'general_science'
    modelType: text('model_type').notNull().default('other'), // 'cell' | 'organ' | 'system' | 'plant' | 'atom' | 'molecule' | 'circuit' | 'mechanics' | 'geometry' | 'terrain' | 'astronomy' | 'experiment' | 'other'
    keywordsJson: jsonb('keywords_json').$type<string[]>().notNull().default([]),
    partsJson: jsonb('parts_json').$type<Model3dPartMetadata[]>().notNull().default([]),
    gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, {
      onDelete: 'set null',
    }),
    subjectId: integer('subject_id').references(() => subjects.id, {
      onDelete: 'set null',
    }),
    unitId: integer('unit_id').references(() => units.id, {
      onDelete: 'set null',
    }),
    lessonId: integer('lesson_id').references(() => lessons.id, {
      onDelete: 'set null',
    }),
    fileFormat: text('file_format').notNull().default('glb'), // 'glb' | 'gltf'
    originalFilename: text('original_filename').notNull(),
    storageKey: text('storage_key').notNull(),
    storageProvider: text('storage_provider').notNull().default('cloudsql_blob'),
    mimeType: text('mime_type').notNull().default('model/gltf-binary'),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    meshCount: integer('mesh_count').notNull().default(0),
    vertexCount: integer('vertex_count').notNull().default(0),
    libraryScope: text('library_scope').notNull().default('personal'), // 'public' | 'personal'
    sourceType: text('source_type').notNull().default('curated'), // 'curated' | 'uploaded' | 'ai_generated'
    ownerUserId: integer('owner_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ownerStudentId: integer('owner_student_id').references(() => studentProfiles.id, {
      onDelete: 'set null',
    }),
    aiPrompt: text('ai_prompt'),
    conceptFingerprint: text('concept_fingerprint').notNull().default(''),
    reviewStatus: text('review_status').notNull().default('draft'), // 'draft' | 'pending_review' | 'approved' | 'rejected'
    isPublished: boolean('is_published').notNull().default(false),
    reviewedBy: integer('reviewed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at'),
    reviewNote: text('review_note'),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  }
);

export const model3dLessonLinks = pgTable(
  'model_3d_lesson_links',
  {
    id: serial('id').primaryKey(),
    modelId: integer('model_id')
      .references(() => models3d.id, { onDelete: 'cascade' })
      .notNull(),
    lessonId: integer('lesson_id')
      .references(() => lessons.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, {
      onDelete: 'set null',
    }),
    unitId: integer('unit_id').references(() => units.id, {
      onDelete: 'set null',
    }),
    gradeLevelId: integer('grade_level_id').references(() => gradeLevels.id, {
      onDelete: 'set null',
    }),
    createdBy: integer('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('model_3d_lesson_links_model_lesson_unique_idx').on(
      table.modelId,
      table.lessonId
    ),
  ]
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ one, many }) => ({
  guardianProfile: one(guardianProfiles, { fields: [users.id], references: [guardianProfiles.userId] }),
  studentProfile: one(studentProfiles, { fields: [users.id], references: [studentProfiles.userId] }),
  roles: many(userRoles),
}));

export const subjectsRelations = relations(subjects, ({ many }) => ({
  levels: many(levels),
  units: many(units),
  lessons: many(lessons),
}));

export const unitsRelations = relations(units, ({ one, many }) => ({
  subject: one(subjects, { fields: [units.subjectId], references: [subjects.id] }),
  lessons: many(lessons),
}));

export const lessonsRelations = relations(lessons, ({ one }) => ({
  subject: one(subjects, { fields: [lessons.subjectId], references: [subjects.id] }),
  unit: one(units, { fields: [lessons.unitId], references: [units.id] }),
}));

export const classSchedulesRelations = relations(classSchedules, ({ one, many }) => ({
  gradeLevel: one(gradeLevels, {
    fields: [classSchedules.gradeLevelId],
    references: [gradeLevels.id],
  }),
  academicTerm: one(academicTerms, {
    fields: [classSchedules.academicTermId],
    references: [academicTerms.id],
  }),
  entries: many(classScheduleEntries),
}));

export const classScheduleEntriesRelations = relations(classScheduleEntries, ({ one }) => ({
  schedule: one(classSchedules, {
    fields: [classScheduleEntries.scheduleId],
    references: [classSchedules.id],
  }),
  subject: one(subjects, {
    fields: [classScheduleEntries.subjectId],
    references: [subjects.id],
  }),
  lesson: one(lessons, {
    fields: [classScheduleEntries.lessonId],
    references: [lessons.id],
  }),
}));
