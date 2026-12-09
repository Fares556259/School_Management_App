-- Reconcile objects missing after historical migration replay. Existing columns,
-- historical email data, indexes and foreign keys are preserved. No tenant
-- ownership is inferred for a record that already has a schoolId.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

CREATE TEMP TABLE "hnia_reconciliation_new_tables" (name TEXT PRIMARY KEY) ON COMMIT DROP;
INSERT INTO "hnia_reconciliation_new_tables"
SELECT name FROM (VALUES
  ('GradeSheet'),
  ('Resource'),
  ('ExamPeriodConfig'),
  ('Room'),
  ('DailyReportLog'),
  ('ReportSubscriber'),
  ('Conversation'),
  ('Attendance'),
  ('Notification'),
  ('SetupRequest'),
  ('ParentRegistrationRequest'),
  ('ProfitabilityScenario'),
  ('TelegramAccount'),
  ('AIConversation'),
  ('AIMessage'),
  ('AIToolCall'),
  ('AIKnowledge'),
  ('AIReminder')
) AS candidates(name)
WHERE to_regclass(format('%I.%I', current_schema(), name)) IS NULL;

DO $$ BEGIN
  IF to_regtype(format('%I.%I', current_schema(), 'AttendanceStatus')) IS NULL THEN
    CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE');
  END IF;
END $$;

ALTER TYPE "Day" ADD VALUE IF NOT EXISTS 'SATURDAY';

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'PARTIAL';

ALTER TABLE "Admin" ADD COLUMN IF NOT EXISTS "aiQuota" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN IF NOT EXISTS "aiUsage" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "email" TEXT,
ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "lastAiUpdate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN IF NOT EXISTS "name" TEXT,
ADD COLUMN IF NOT EXISTS "pendingSchoolName" TEXT,
ADD COLUMN IF NOT EXISTS "phone" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school',
ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN IF NOT EXISTS "surname" TEXT;

ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "description" TEXT,
ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "newValues" JSONB,
ADD COLUMN IF NOT EXISTS "oldValues" JSONB,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "examPeriod" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN IF NOT EXISTS "isDraft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Expense" ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Grade" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school',
ADD COLUMN IF NOT EXISTS "sheetId" INTEGER;

ALTER TABLE "Income" ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Institution" ALTER COLUMN "sessions" SET DEFAULT '[{"id": 1, "time": "08:00 - 10:00", "label": "Session 1"}, {"id": 2, "time": "10:00 - 12:00", "label": "Session 2"}, {"id": 3, "time": "12:00 - 14:00", "label": "Session 3"}]';

ALTER TABLE "Lesson" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Level" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school',
ADD COLUMN IF NOT EXISTS "tuitionFee" DOUBLE PRECISION NOT NULL DEFAULT 450,
ADD COLUMN IF NOT EXISTS "variations" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Notice" ADD COLUMN IF NOT EXISTS "classId" INTEGER,
ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "pdfUrl" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school',
ADD COLUMN IF NOT EXISTS "targetStudentId" TEXT;

ALTER TABLE "Parent" ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT,
ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "password" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "deferredAmount" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "deferredUntil" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "missedHours" DOUBLE PRECISION DEFAULT 0,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Result" ADD COLUMN IF NOT EXISTS "img" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school',
ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS "customTuition" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "nationalId" TEXT,
ALTER COLUMN "parentId" DROP NOT NULL,
ALTER COLUMN "classId" DROP NOT NULL;

ALTER TABLE "Subject" ADD COLUMN IF NOT EXISTS "parentId" INTEGER,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "Teacher" ADD COLUMN IF NOT EXISTS "activated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "code" TEXT,
ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT,
ADD COLUMN IF NOT EXISTS "hourlyRate" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "hoursPerMonth" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "password" TEXT,
ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';

ALTER TABLE "TimetableSlot" ADD COLUMN IF NOT EXISTS "duration" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN IF NOT EXISTS "groupId" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN IF NOT EXISTS "isDraft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "roomId" INTEGER;

CREATE TABLE IF NOT EXISTS "GradeSheet" (
    "id" SERIAL NOT NULL,
    "classId" INTEGER NOT NULL,
    "subjectId" INTEGER NOT NULL,
    "term" INTEGER NOT NULL,
    "proofUrl" TEXT NOT NULL,
    "notes" TEXT DEFAULT '',
    "teacherId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',

    CONSTRAINT "GradeSheet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Resource" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT NOT NULL,
    "lessonId" INTEGER NOT NULL,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ExamPeriodConfig" (
    "id" SERIAL NOT NULL,
    "period" INTEGER NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "pdfUrl" TEXT,
    "classId" INTEGER,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',

    CONSTRAINT "ExamPeriodConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Room" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DailyReportLog" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,

    CONSTRAINT "DailyReportLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ReportSubscriber" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportSubscriber_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Conversation" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "messages" JSONB NOT NULL,
    "userId" TEXT,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Attendance" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "studentId" TEXT NOT NULL,
    "lessonId" INTEGER,
    "note" TEXT,
    "justificationImg" TEXT,
    "justificationNote" TEXT,
    "justificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "score" INTEGER,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Notification" (
    "id" SERIAL NOT NULL,
    "parentId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "studentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SetupRequest" (
    "id" TEXT NOT NULL,
    "schoolName" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ParentRegistrationRequest" (
    "id" TEXT NOT NULL,
    "parentName" TEXT NOT NULL,
    "parentSurname" TEXT,
    "parentPhone" TEXT NOT NULL,
    "address" TEXT,
    "relation" TEXT NOT NULL DEFAULT 'Père',
    "email" TEXT,
    "studentId" TEXT,
    "studentName" TEXT,
    "classId" INTEGER NOT NULL,
    "childrenData" JSONB,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParentRegistrationRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ProfitabilityScenario" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tuitionAdjust" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "salaryAdjust" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overheadAdjust" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "targetStudents" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfitabilityScenario_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TelegramAccount" (
    "id" TEXT NOT NULL,
    "telegramId" TEXT NOT NULL,
    "telegramUsername" TEXT,
    "adminId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "linkCode" TEXT,
    "linkCodeExpiry" TIMESTAMP(3),
    "language" TEXT NOT NULL DEFAULT 'fr',
    "dailyBriefing" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AIConversation" (
    "id" TEXT NOT NULL,
    "telegramAccountId" TEXT,
    "telegramChatId" TEXT,
    "adminId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'telegram',
    "title" TEXT NOT NULL DEFAULT 'New conversation',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AIMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "toolCallId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AIMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AIToolCall" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "arguments" JSONB NOT NULL,
    "result" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requiresConfirm" BOOLEAN NOT NULL DEFAULT false,
    "confirmedAt" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AIToolCall_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AIKnowledge" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "adminId" TEXT,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "instruction" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIKnowledge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AIReminder" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "adminId" TEXT,
    "chatId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "remindAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "AIReminder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "GradeSheet_schoolId_idx" ON "GradeSheet"("schoolId");

CREATE INDEX IF NOT EXISTS "GradeSheet_teacherId_idx" ON "GradeSheet"("teacherId");

CREATE INDEX IF NOT EXISTS "GradeSheet_schoolId_classId_idx" ON "GradeSheet"("schoolId", "classId");

CREATE INDEX IF NOT EXISTS "GradeSheet_classId_updatedAt_idx" ON "GradeSheet"("classId", "updatedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "GradeSheet_classId_subjectId_term_key" ON "GradeSheet"("classId", "subjectId", "term");

CREATE INDEX IF NOT EXISTS "Resource_schoolId_idx" ON "Resource"("schoolId");

CREATE INDEX IF NOT EXISTS "Resource_lessonId_idx" ON "Resource"("lessonId");

CREATE INDEX IF NOT EXISTS "Resource_schoolId_createdAt_idx" ON "Resource"("schoolId", "createdAt");

CREATE INDEX IF NOT EXISTS "ExamPeriodConfig_schoolId_idx" ON "ExamPeriodConfig"("schoolId");

CREATE UNIQUE INDEX IF NOT EXISTS "ExamPeriodConfig_period_classId_key" ON "ExamPeriodConfig"("period", "classId");

CREATE UNIQUE INDEX IF NOT EXISTS "Room_name_schoolId_key" ON "Room"("name", "schoolId");

CREATE UNIQUE INDEX IF NOT EXISTS "ReportSubscriber_email_key" ON "ReportSubscriber"("email");

CREATE INDEX IF NOT EXISTS "Conversation_month_year_idx" ON "Conversation"("month", "year");

CREATE INDEX IF NOT EXISTS "Attendance_schoolId_idx" ON "Attendance"("schoolId");

CREATE INDEX IF NOT EXISTS "Attendance_schoolId_date_idx" ON "Attendance"("schoolId", "date");

CREATE INDEX IF NOT EXISTS "Attendance_studentId_idx" ON "Attendance"("studentId");

CREATE INDEX IF NOT EXISTS "Attendance_studentId_date_idx" ON "Attendance"("studentId", "date");

CREATE INDEX IF NOT EXISTS "Attendance_lessonId_idx" ON "Attendance"("lessonId");

CREATE UNIQUE INDEX IF NOT EXISTS "Attendance_studentId_date_lessonId_key" ON "Attendance"("studentId", "date", "lessonId");

CREATE INDEX IF NOT EXISTS "Notification_parentId_idx" ON "Notification"("parentId");

CREATE INDEX IF NOT EXISTS "Notification_schoolId_idx" ON "Notification"("schoolId");

CREATE INDEX IF NOT EXISTS "Notification_parentId_isRead_idx" ON "Notification"("parentId", "isRead");

CREATE INDEX IF NOT EXISTS "Notification_parentId_createdAt_idx" ON "Notification"("parentId", "createdAt");

CREATE INDEX IF NOT EXISTS "ParentRegistrationRequest_schoolId_idx" ON "ParentRegistrationRequest"("schoolId");

CREATE INDEX IF NOT EXISTS "ParentRegistrationRequest_classId_idx" ON "ParentRegistrationRequest"("classId");

CREATE INDEX IF NOT EXISTS "ParentRegistrationRequest_status_idx" ON "ParentRegistrationRequest"("status");

CREATE INDEX IF NOT EXISTS "ProfitabilityScenario_schoolId_idx" ON "ProfitabilityScenario"("schoolId");

CREATE UNIQUE INDEX IF NOT EXISTS "TelegramAccount_telegramId_key" ON "TelegramAccount"("telegramId");

CREATE UNIQUE INDEX IF NOT EXISTS "TelegramAccount_adminId_key" ON "TelegramAccount"("adminId");

CREATE INDEX IF NOT EXISTS "TelegramAccount_schoolId_idx" ON "TelegramAccount"("schoolId");

CREATE INDEX IF NOT EXISTS "AIConversation_telegramAccountId_idx" ON "AIConversation"("telegramAccountId");

CREATE INDEX IF NOT EXISTS "AIConversation_telegramChatId_idx" ON "AIConversation"("telegramChatId");

CREATE INDEX IF NOT EXISTS "AIConversation_adminId_idx" ON "AIConversation"("adminId");

CREATE INDEX IF NOT EXISTS "AIMessage_conversationId_idx" ON "AIMessage"("conversationId");

CREATE INDEX IF NOT EXISTS "AIToolCall_conversationId_idx" ON "AIToolCall"("conversationId");

CREATE INDEX IF NOT EXISTS "AIToolCall_status_idx" ON "AIToolCall"("status");

CREATE INDEX IF NOT EXISTS "AIKnowledge_schoolId_idx" ON "AIKnowledge"("schoolId");

CREATE INDEX IF NOT EXISTS "AIKnowledge_category_idx" ON "AIKnowledge"("category");

CREATE INDEX IF NOT EXISTS "AIKnowledge_isActive_idx" ON "AIKnowledge"("isActive");

CREATE INDEX IF NOT EXISTS "AIReminder_schoolId_idx" ON "AIReminder"("schoolId");

CREATE INDEX IF NOT EXISTS "AIReminder_status_idx" ON "AIReminder"("status");

CREATE INDEX IF NOT EXISTS "AIReminder_remindAt_idx" ON "AIReminder"("remindAt");

CREATE UNIQUE INDEX IF NOT EXISTS "Admin_email_key" ON "Admin"("email");

CREATE INDEX IF NOT EXISTS "Admin_schoolId_idx" ON "Admin"("schoolId");

CREATE INDEX IF NOT EXISTS "Assignment_schoolId_idx" ON "Assignment"("schoolId");

CREATE INDEX IF NOT EXISTS "Assignment_lessonId_idx" ON "Assignment"("lessonId");

CREATE INDEX IF NOT EXISTS "Assignment_dueDate_idx" ON "Assignment"("dueDate");

CREATE INDEX IF NOT EXISTS "Assignment_schoolId_dueDate_idx" ON "Assignment"("schoolId", "dueDate");

CREATE INDEX IF NOT EXISTS "Assignment_startDate_idx" ON "Assignment"("startDate");

CREATE INDEX IF NOT EXISTS "Assignment_schoolId_startDate_idx" ON "Assignment"("schoolId", "startDate");

CREATE INDEX IF NOT EXISTS "AuditLog_schoolId_idx" ON "AuditLog"("schoolId");

CREATE INDEX IF NOT EXISTS "AuditLog_timestamp_idx" ON "AuditLog"("timestamp");

CREATE INDEX IF NOT EXISTS "AuditLog_schoolId_timestamp_idx" ON "AuditLog"("schoolId", "timestamp");

CREATE UNIQUE INDEX IF NOT EXISTS "Class_name_schoolId_key" ON "Class"("name", "schoolId");

CREATE INDEX IF NOT EXISTS "Exam_schoolId_idx" ON "Exam"("schoolId");

CREATE INDEX IF NOT EXISTS "Exam_lessonId_idx" ON "Exam"("lessonId");

CREATE INDEX IF NOT EXISTS "Exam_startTime_idx" ON "Exam"("startTime");

CREATE INDEX IF NOT EXISTS "Exam_schoolId_startTime_idx" ON "Exam"("schoolId", "startTime");

CREATE INDEX IF NOT EXISTS "Expense_schoolId_idx" ON "Expense"("schoolId");

CREATE INDEX IF NOT EXISTS "Expense_date_idx" ON "Expense"("date");

CREATE INDEX IF NOT EXISTS "Expense_schoolId_date_idx" ON "Expense"("schoolId", "date");

CREATE INDEX IF NOT EXISTS "Grade_schoolId_idx" ON "Grade"("schoolId");

CREATE INDEX IF NOT EXISTS "Grade_sheetId_idx" ON "Grade"("sheetId");

CREATE INDEX IF NOT EXISTS "Income_schoolId_idx" ON "Income"("schoolId");

CREATE INDEX IF NOT EXISTS "Income_date_idx" ON "Income"("date");

CREATE INDEX IF NOT EXISTS "Income_schoolId_date_idx" ON "Income"("schoolId", "date");

CREATE INDEX IF NOT EXISTS "Lesson_schoolId_idx" ON "Lesson"("schoolId");

CREATE INDEX IF NOT EXISTS "Lesson_classId_idx" ON "Lesson"("classId");

CREATE INDEX IF NOT EXISTS "Lesson_teacherId_idx" ON "Lesson"("teacherId");

CREATE INDEX IF NOT EXISTS "Lesson_subjectId_idx" ON "Lesson"("subjectId");

CREATE INDEX IF NOT EXISTS "Lesson_classId_day_idx" ON "Lesson"("classId", "day");

CREATE UNIQUE INDEX IF NOT EXISTS "Level_level_schoolId_key" ON "Level"("level", "schoolId");

CREATE INDEX IF NOT EXISTS "Notice_schoolId_idx" ON "Notice"("schoolId");

CREATE INDEX IF NOT EXISTS "Notice_classId_idx" ON "Notice"("classId");

CREATE INDEX IF NOT EXISTS "Notice_targetStudentId_idx" ON "Notice"("targetStudentId");

CREATE INDEX IF NOT EXISTS "Notice_date_idx" ON "Notice"("date");

CREATE INDEX IF NOT EXISTS "Notice_schoolId_date_idx" ON "Notice"("schoolId", "date");

CREATE INDEX IF NOT EXISTS "Parent_schoolId_idx" ON "Parent"("schoolId");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_idx" ON "Payment"("schoolId");

CREATE INDEX IF NOT EXISTS "Payment_studentId_idx" ON "Payment"("studentId");

CREATE INDEX IF NOT EXISTS "Payment_teacherId_idx" ON "Payment"("teacherId");

CREATE INDEX IF NOT EXISTS "Payment_staffId_idx" ON "Payment"("staffId");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_status_paidAt_idx" ON "Payment"("schoolId", "status", "paidAt");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_userType_status_idx" ON "Payment"("schoolId", "userType", "status");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_status_deferredUntil_idx" ON "Payment"("schoolId", "status", "deferredUntil");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_month_year_idx" ON "Payment"("schoolId", "month", "year");

CREATE INDEX IF NOT EXISTS "Payment_schoolId_month_year_status_idx" ON "Payment"("schoolId", "month", "year", "status");

CREATE INDEX IF NOT EXISTS "Result_schoolId_idx" ON "Result"("schoolId");

CREATE INDEX IF NOT EXISTS "Result_studentId_idx" ON "Result"("studentId");

CREATE INDEX IF NOT EXISTS "Result_assignmentId_idx" ON "Result"("assignmentId");

CREATE INDEX IF NOT EXISTS "Result_examId_idx" ON "Result"("examId");

CREATE INDEX IF NOT EXISTS "Staff_schoolId_idx" ON "Staff"("schoolId");

CREATE INDEX IF NOT EXISTS "Staff_schoolId_createdAt_idx" ON "Staff"("schoolId", "createdAt");

CREATE INDEX IF NOT EXISTS "Student_schoolId_idx" ON "Student"("schoolId");

CREATE INDEX IF NOT EXISTS "Student_classId_idx" ON "Student"("classId");

CREATE INDEX IF NOT EXISTS "Student_parentId_idx" ON "Student"("parentId");

CREATE INDEX IF NOT EXISTS "Student_levelId_idx" ON "Student"("levelId");

CREATE INDEX IF NOT EXISTS "Student_schoolId_createdAt_idx" ON "Student"("schoolId", "createdAt");

CREATE INDEX IF NOT EXISTS "Student_nationalId_idx" ON "Student"("nationalId");

CREATE INDEX IF NOT EXISTS "Subject_schoolId_idx" ON "Subject"("schoolId");

CREATE INDEX IF NOT EXISTS "Subject_parentId_idx" ON "Subject"("parentId");

CREATE INDEX IF NOT EXISTS "Subject_schoolId_parentId_idx" ON "Subject"("schoolId", "parentId");

CREATE UNIQUE INDEX IF NOT EXISTS "Subject_name_schoolId_key" ON "Subject"("name", "schoolId");

CREATE INDEX IF NOT EXISTS "Teacher_schoolId_idx" ON "Teacher"("schoolId");

CREATE INDEX IF NOT EXISTS "Teacher_schoolId_createdAt_idx" ON "Teacher"("schoolId", "createdAt");

CREATE INDEX IF NOT EXISTS "TimetableSlot_schoolId_idx" ON "TimetableSlot"("schoolId");

CREATE INDEX IF NOT EXISTS "TimetableSlot_teacherId_idx" ON "TimetableSlot"("teacherId");

CREATE INDEX IF NOT EXISTS "TimetableSlot_classId_day_idx" ON "TimetableSlot"("classId", "day");

CREATE UNIQUE INDEX IF NOT EXISTS "TimetableSlot_classId_day_slotNumber_groupId_isDraft_key" ON "TimetableSlot"("classId", "day", "slotNumber", "groupId", "isDraft");

-- Existing constraints may have stricter delete rules or equivalent legacy names.
-- Only add a missing constraint. The transaction rolls back if historical data is invalid.
DO $$
DECLARE
  constraint_spec RECORD;
BEGIN
  FOR constraint_spec IN SELECT * FROM (VALUES
    ('Admin', 'Admin_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Staff', 'Staff_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Student', 'Student_classId_fkey', 'FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Student', 'Student_parentId_fkey', 'FOREIGN KEY ("parentId") REFERENCES "Parent"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Student', 'Student_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Teacher', 'Teacher_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Parent', 'Parent_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Level', 'Level_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Class', 'Class_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Subject', 'Subject_parentId_fkey', 'FOREIGN KEY ("parentId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Subject', 'Subject_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Grade', 'Grade_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Grade', 'Grade_sheetId_fkey', 'FOREIGN KEY ("sheetId") REFERENCES "GradeSheet"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('GradeSheet', 'GradeSheet_classId_fkey', 'FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('GradeSheet', 'GradeSheet_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('GradeSheet', 'GradeSheet_subjectId_fkey', 'FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('GradeSheet', 'GradeSheet_teacherId_fkey', 'FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Lesson', 'Lesson_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Exam', 'Exam_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Assignment', 'Assignment_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Resource', 'Resource_lessonId_fkey', 'FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Resource', 'Resource_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('ExamPeriodConfig', 'ExamPeriodConfig_classId_fkey', 'FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('ExamPeriodConfig', 'ExamPeriodConfig_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Room', 'Room_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Result', 'Result_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Expense', 'Expense_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Income', 'Income_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Payment', 'Payment_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('AuditLog', 'AuditLog_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Notice', 'Notice_classId_fkey', 'FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Notice', 'Notice_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Notice', 'Notice_targetStudentId_fkey', 'FOREIGN KEY ("targetStudentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('TimetableSlot', 'TimetableSlot_roomId_fkey', 'FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('TimetableSlot', 'TimetableSlot_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Conversation', 'Conversation_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Attendance', 'Attendance_lessonId_fkey', 'FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('Attendance', 'Attendance_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Attendance', 'Attendance_studentId_fkey', 'FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Notification', 'Notification_parentId_fkey', 'FOREIGN KEY ("parentId") REFERENCES "Parent"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('Notification', 'Notification_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('Notification', 'Notification_studentId_fkey', 'FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('ProfitabilityScenario', 'ProfitabilityScenario_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
    ('TelegramAccount', 'TelegramAccount_adminId_fkey', 'FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('TelegramAccount', 'TelegramAccount_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentServiceAssignment', 'StudentServiceAssignment_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentServiceAssignment', 'StudentServiceAssignment_studentId_schoolId_fkey', 'FOREIGN KEY ("studentId", "schoolId") REFERENCES "Student"("id", "schoolId") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentCharge', 'StudentCharge_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentCharge', 'StudentCharge_studentId_schoolId_fkey', 'FOREIGN KEY ("studentId", "schoolId") REFERENCES "Student"("id", "schoolId") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentChargePayment', 'StudentChargePayment_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('StudentChargePayment', 'StudentChargePayment_chargeId_schoolId_fkey', 'FOREIGN KEY ("chargeId", "schoolId") REFERENCES "StudentCharge"("id", "schoolId") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('AIConversation', 'AIConversation_telegramAccountId_fkey', 'FOREIGN KEY ("telegramAccountId") REFERENCES "TelegramAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('AIConversation', 'AIConversation_adminId_fkey', 'FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
    ('AIMessage', 'AIMessage_conversationId_fkey', 'FOREIGN KEY ("conversationId") REFERENCES "AIConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('AIToolCall', 'AIToolCall_conversationId_fkey', 'FOREIGN KEY ("conversationId") REFERENCES "AIConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('AIKnowledge', 'AIKnowledge_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
    ('AIReminder', 'AIReminder_schoolId_fkey', 'FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE')
  ) AS specs(table_name, constraint_name, definition)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = to_regclass(format('%I.%I', current_schema(), constraint_spec.table_name))
      AND conname = constraint_spec.constraint_name
    ) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', constraint_spec.table_name,
        constraint_spec.constraint_name, constraint_spec.definition);
    END IF;
  END LOOP;
END $$;

-- Only newly installed private tables receive this default-deny baseline.
-- Preserve existing access policies and grants on deployed tables.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOR table_name IN SELECT name FROM "hnia_reconciliation_new_tables"
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;
COMMIT;
