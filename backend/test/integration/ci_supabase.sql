-- Supabase platform objects referenced by application migrations.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text UNIQUE, public boolean);
CREATE TABLE storage.objects (bucket_id text REFERENCES storage.buckets);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
