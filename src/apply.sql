DELETE FROM enrolment_sync.enrolments e USING removals r
WHERE (e.email,e.course_code)=(r.email,r.course_code);

INSERT INTO enrolment_sync.enrolments
(email,first_name,last_name,course_code,role,starts_at,ends_at,status,source_updated_at)
SELECT email,first_name,last_name,course_code,role,starts_at,ends_at,status,source_updated_at
FROM plan WHERE action IN ('create','update')
ON CONFLICT (email,course_code) DO UPDATE SET
    first_name=excluded.first_name, last_name=excluded.last_name, role=excluded.role,
    starts_at=excluded.starts_at, ends_at=excluded.ends_at, status=excluded.status,
    source_updated_at=excluded.source_updated_at;
