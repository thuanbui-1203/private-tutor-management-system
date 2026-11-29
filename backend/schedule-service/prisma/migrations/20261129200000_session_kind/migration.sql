-- docs/08 P4 (§4.2, C3): Session.kind (REGULAR, TRIAL, MAKEUP) and the kind of each Class copy.
--
-- Data already there: every Class is REGULAR (no trial existed before P4). A Session is MAKEUP
-- when it replaces a cancelled or missed one (makeup_of points at a Session that is not
-- RESCHEDULED); a Session made by moving another (makeup_of points at a RESCHEDULED one) keeps
-- the kind of the one it replaced, along the whole chain of moves.

-- CreateEnum
CREATE TYPE "ClassKind" AS ENUM ('REGULAR', 'TRIAL');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('REGULAR', 'TRIAL', 'MAKEUP');

-- AlterTable
ALTER TABLE "class_view" ADD COLUMN     "kind" "ClassKind" NOT NULL DEFAULT 'REGULAR';

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "kind" "SessionKind" NOT NULL DEFAULT 'REGULAR';

-- Backfill.
WITH RECURSIVE chain AS (
  SELECT s.id,
         CASE WHEN s.makeup_of IS NULL THEN 'REGULAR' ELSE 'MAKEUP' END AS kind
    FROM sessions s
    LEFT JOIN sessions p ON p.id = s.makeup_of
   WHERE s.makeup_of IS NULL OR p.status <> 'RESCHEDULED'
  UNION ALL
  SELECT s.id, c.kind
    FROM sessions s
    JOIN sessions p ON p.id = s.makeup_of AND p.status = 'RESCHEDULED'
    JOIN chain c ON c.id = p.id
)
UPDATE sessions
   SET kind = 'MAKEUP'
  FROM chain
 WHERE sessions.id = chain.id AND chain.kind = 'MAKEUP';
