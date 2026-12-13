-- ============================================================
-- Bíblia: destaques por cor e notas por versículo
-- Privados por usuário. Destaques valem por referência
-- (livro/capítulo/versículo) em TODAS as versões.
-- Rode este script no SQL Editor do Supabase.
-- ============================================================

create table if not exists public.biblia_marcacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  versao text,
  livro text not null,
  capitulo integer not null check (capitulo > 0),
  versiculo integer not null check (versiculo > 0),
  cor text check (cor is null or cor in ('amarelo', 'verde', 'azul', 'rosa', 'roxo', 'laranja')),
  nota text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint biblia_marcacoes_user_ref_key unique (user_id, livro, capitulo, versiculo)
);

create index if not exists biblia_marcacoes_user_idx
  on public.biblia_marcacoes (user_id);

-- Mantém atualizado_em sempre correto (usado para resolver conflitos no app).
create or replace function public.biblia_marcacoes_touch()
returns trigger as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists biblia_marcacoes_touch_trg on public.biblia_marcacoes;
create trigger biblia_marcacoes_touch_trg
  before update on public.biblia_marcacoes
  for each row execute function public.biblia_marcacoes_touch();

-- RLS: cada usuário só enxerga e altera as próprias marcas.
alter table public.biblia_marcacoes enable row level security;

drop policy if exists "bm_select_own" on public.biblia_marcacoes;
create policy "bm_select_own" on public.biblia_marcacoes
  for select using (auth.uid() = user_id);

drop policy if exists "bm_insert_own" on public.biblia_marcacoes;
create policy "bm_insert_own" on public.biblia_marcacoes
  for insert with check (auth.uid() = user_id);

drop policy if exists "bm_update_own" on public.biblia_marcacoes;
create policy "bm_update_own" on public.biblia_marcacoes
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "bm_delete_own" on public.biblia_marcacoes;
create policy "bm_delete_own" on public.biblia_marcacoes
  for delete using (auth.uid() = user_id);
