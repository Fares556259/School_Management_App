-- The reconciliation installed scoped unique indexes before removing only
-- their older global counterparts. No rows or indexed values are removed.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE
  spec RECORD;
  legacy_oid OID;
  scoped_oid OID;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('Level', 'Level_level_key', 'Level_level_schoolId_key', ARRAY['level'], ARRAY['level','schoolId']),
    ('Class', 'Class_name_key', 'Class_name_schoolId_key', ARRAY['name'], ARRAY['name','schoolId']),
    ('Subject', 'Subject_name_key', 'Subject_name_schoolId_key', ARRAY['name'], ARRAY['name','schoolId']),
    ('TimetableSlot', 'TimetableSlot_classId_day_slotNumber_key', 'TimetableSlot_classId_day_slotNumber_groupId_isDraft_key',
      ARRAY['classId','day','slotNumber'], ARRAY['classId','day','slotNumber','groupId','isDraft'])
  ) AS indexes(table_name, legacy_name, scoped_name, legacy_columns, scoped_columns)
  LOOP
    legacy_oid := to_regclass(format('%I.%I', current_schema(), spec.legacy_name));
    IF legacy_oid IS NULL THEN CONTINUE; END IF;
    scoped_oid := to_regclass(format('%I.%I', current_schema(), spec.scoped_name));
    IF (SELECT COUNT(*) FROM pg_index i
        WHERE i.indexrelid IN (legacy_oid, scoped_oid)
          AND i.indrelid = to_regclass(format('%I.%I', current_schema(), spec.table_name))
          AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NULL AND i.indexprs IS NULL
          AND (SELECT array_agg(a.attname::text ORDER BY key.ordinality)
               FROM unnest(i.indkey) WITH ORDINALITY key(attnum, ordinality)
               JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=key.attnum)
              = CASE WHEN i.indexrelid = legacy_oid THEN spec.legacy_columns ELSE spec.scoped_columns END
       ) <> 2
       OR EXISTS (SELECT 1 FROM pg_constraint WHERE conindid = legacy_oid) THEN
      RAISE EXCEPTION 'Cannot retire legacy index % until its scoped replacement is verified', spec.legacy_name;
    END IF;
    EXECUTE format('DROP INDEX %I.%I', current_schema(), spec.legacy_name);
  END LOOP;
END $$;
COMMIT;
