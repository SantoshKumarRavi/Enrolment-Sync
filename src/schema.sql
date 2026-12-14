CREATE SCHEMA IF NOT EXISTS enrolment_sync;
REVOKE ALL ON SCHEMA enrolment_sync FROM PUBLIC;
CREATE TABLE IF NOT EXISTS enrolment_sync.enrolments (
    email text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    course_code text NOT NULL,
    role text NOT NULL CHECK (role IN ('student','teacher','assistant')),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at >= starts_at),
    status text NOT NULL CHECK (status IN ('active','suspended')),
    source_updated_at timestamptz NOT NULL,
    PRIMARY KEY (email,course_code)
);
