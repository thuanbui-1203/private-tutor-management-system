-- Staff (Giáo vụ, docs/08 C2): runs the centre's daily operations; only an Admin grants or
-- revokes it (PATCH /users/{id}). Existing users keep their role, so there is nothing to backfill.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STAFF' AFTER 'ADMIN';
