CREATE TABLE staff_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  membership_id TEXT NOT NULL,
  employee_code TEXT,
  phone TEXT,
  job_title TEXT,
  employment_type TEXT CHECK (employment_type IS NULL OR employment_type IN ('full_time','part_time','contract','temporary')),
  start_date TEXT CHECK (start_date IS NULL OR (length(start_date) = 10 AND start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  notes TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT staff_profiles_membership_fk FOREIGN KEY (business_id, membership_id)
    REFERENCES memberships (business_id, id) ON DELETE CASCADE,
  CONSTRAINT staff_profiles_membership_unique UNIQUE (business_id, membership_id)
);
CREATE UNIQUE INDEX staff_profiles_employee_code_unique
  ON staff_profiles (business_id, lower(employee_code)) WHERE employee_code IS NOT NULL;
