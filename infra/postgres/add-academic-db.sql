-- Adds academic-service's role and database to a data volume created before it existed
-- (init.sql only runs on an empty volume). Safe to run more than once:
--   docker compose exec -T postgres psql -U tms -d postgres < infra/postgres/add-academic-db.sql
SELECT 'CREATE ROLE academic LOGIN CREATEDB PASSWORD ''academic'''
 WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'academic') \gexec
SELECT 'CREATE DATABASE academic_db OWNER academic'
 WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'academic_db') \gexec
REVOKE CONNECT ON DATABASE academic_db FROM PUBLIC;
