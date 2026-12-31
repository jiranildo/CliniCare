/** Postgres em memória com o schema do CliniCare e um ambiente mínimo do Supabase. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const arquivo = process.env.RLS_SCHEMA || new URL('../../supabase/schema.sql', import.meta.url);
// gen_random_uuid() já é nativo; a extensão pgcrypto não existe no PGlite.
export const SCHEMA = readFileSync(arquivo, 'utf8').replace(/create extension[^;]*pgcrypto[^;]*;/i, '');

/** `antes`: SQL executado antes do schema, para simular um banco já existente. */
export async function criarBanco(antes = '') {
  const db = new PGlite();
  // Imita o ambiente do Supabase: schema auth, papéis e grants padrão.
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select coalesce(nullif(current_setting('app.uid', true), ''), nullif(current_setting('request.jwt.claim.sub', true), ''))::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create role anon; create role authenticated;
    grant usage on schema public, auth, storage to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  await db.exec('grant all on storage.objects to anon, authenticated');
  if (antes) await db.exec(antes);
  await db.exec(SCHEMA);
  return db;
}
