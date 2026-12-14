CREATE TEMP TABLE plan ON COMMIT DROP AS
WITH valid AS (
    SELECT line,
           min(role) OVER w <> max(role) OVER w AS conflict,
           min(line) OVER w AS first_line
    FROM incoming WHERE problem IS NULL
    WINDOW w AS (PARTITION BY email,course_code)
), classified AS (
    SELECT i.*, e.source_updated_at AS stored_at, row_to_json(e)::text AS previous,
           CASE
               WHEN i.problem IS NOT NULL THEN i.problem
               WHEN v.conflict THEN 'role_conflict_in_file'
               WHEN i.line <> v.first_line THEN
                   CASE WHEN i.source_updated_at < f.source_updated_at
                        THEN 'stale_source' ELSE 'duplicate_in_file' END
               WHEN i.source_updated_at < e.source_updated_at THEN 'stale_source'
               ELSE 'ok'
           END AS reason,
           (i.first_name,i.last_name,i.role,i.starts_at,i.ends_at,i.status,i.source_updated_at)
             IS DISTINCT FROM
           (e.first_name,e.last_name,e.role,e.starts_at,e.ends_at,e.status,e.source_updated_at) AS changed
    FROM incoming i
    LEFT JOIN valid v USING (line)
    LEFT JOIN incoming f ON f.line = v.first_line
    LEFT JOIN enrolment_sync.enrolments e ON e.email=i.email AND e.course_code=i.course_code
)
SELECT *, CASE
    WHEN reason='role_conflict_in_file' THEN 'conflict'
    WHEN reason<>'ok' THEN 'skip'
    WHEN stored_at IS NULL THEN 'create'
    WHEN changed THEN 'update'
    ELSE 'unchanged'
END AS action FROM classified;

-- A damaged snapshot cannot reliably establish absence.
CREATE TEMP TABLE removals ON COMMIT DROP AS
SELECT e.email,e.course_code,e.role,row_to_json(e)::text AS previous FROM enrolment_sync.enrolments e
WHERE NOT EXISTS (SELECT FROM plan WHERE problem IS NOT NULL OR action='conflict')
AND NOT EXISTS (SELECT FROM incoming i WHERE i.email=e.email AND i.course_code=e.course_code);
