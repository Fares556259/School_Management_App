-- The October migrations assumed tenant columns and configuration tables
-- that were introduced outside the checked-in migration chain.
CREATE TABLE IF NOT EXISTS "School" (
    "id" TEXT PRIMARY KEY,
    "name" TEXT NOT NULL,
    "logo" TEXT,
    "subdomain" TEXT NOT NULL UNIQUE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "plan" TEXT NOT NULL DEFAULT 'FREE',
    "activatedAt" TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS "Institution" (
    "id" SERIAL PRIMARY KEY,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school' UNIQUE REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "schoolName" TEXT NOT NULL DEFAULT 'Ecole Supérieure de la Statistique et de l''Analyse de l''Information',
    "schoolLogo" TEXT,
    "ministryName" TEXT NOT NULL DEFAULT 'Ministère de l''Enseignement Supérieur et de la Recherche Scientifique',
    "ministryLogo" TEXT,
    "universityName" TEXT NOT NULL DEFAULT 'Université de Carthage',
    "universityLogo" TEXT,
    "phone" TEXT NOT NULL DEFAULT '+216 71 000 000',
    "address" TEXT NOT NULL DEFAULT '123 Education Ave, Tunis',
    "academicYear" TEXT NOT NULL DEFAULT '2025-2026',
    "currentSemester" INTEGER NOT NULL DEFAULT 2,
    "sessions" JSONB DEFAULT '[{"id":1,"start":"08:00","end":"10:00"},{"id":2,"start":"10:00","end":"12:00"},{"id":3,"start":"12:00","end":"14:00"}]',
    "holidays" JSONB DEFAULT '[]',
    "dayStartTime" TEXT NOT NULL DEFAULT '08:00',
    "dayEndTime" TEXT NOT NULL DEFAULT '14:00',
    "yearStart" TIMESTAMP(3) NOT NULL DEFAULT '2025-09-01 00:00:00',
    "yearEnd" TIMESTAMP(3) NOT NULL DEFAULT '2026-06-30 00:00:00',
    "updatedAt" TIMESTAMP(3) NOT NULL
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'Class' AND column_name = 'schoolId') THEN
    INSERT INTO "School" ("id", "name", "subdomain", "updatedAt")
    VALUES ('default_school', 'Default school', 'default-school', CURRENT_TIMESTAMP)
    ON CONFLICT ("id") DO NOTHING;
  END IF;
END $$;

ALTER TABLE "Class" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';
ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';
ALTER TABLE "TimetableSlot" ADD COLUMN IF NOT EXISTS "schoolId" TEXT NOT NULL DEFAULT 'default_school';
