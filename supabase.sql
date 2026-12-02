-- Friends Monopoly: username accounts and shared rooms.
-- Run once in Supabase Dashboard > SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  username_key text generated always as (lower(trim(username))) stored unique,
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id),
  game_state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;

drop policy if exists "Players read their own profile" on public.profiles;
create policy "Players read their own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "Room members read their rooms" on public.rooms;
create policy "Room members read their rooms" on public.rooms
  for select to authenticated using (
    exists (select 1 from public.room_members m where m.room_id = id and m.user_id = (select auth.uid()))
  );

drop policy if exists "Players read their memberships" on public.room_members;
create policy "Players read their memberships" on public.room_members
  for select to authenticated using (user_id = (select auth.uid()));

grant select on public.profiles, public.rooms, public.room_members to authenticated;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'username'), ''), split_part(new.email, '@', 1)), 18);
  if length(v_name) < 2 then v_name := 'Игрок'; end if;
  if exists (select 1 from public.profiles where username_key = lower(trim(v_name))) then
    v_name := left(v_name, 11) || '-' || left(new.id::text, 6);
  end if;
  insert into public.profiles(id, username) values (new.id, v_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

create or replace function public.create_room(p_room_code text, p_title text, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_room public.rooms;
begin
  if v_uid is null then raise exception 'Войди в аккаунт'; end if;
  if p_room_code !~ '^[A-Z0-9]{6}$' then raise exception 'Неверный код комнаты'; end if;
  if jsonb_typeof(p_state -> 'players') <> 'array' or jsonb_array_length(p_state -> 'players') <> 1 then
    raise exception 'Некорректное состояние игры';
  end if;
  p_state := jsonb_set(p_state, '{players,0,userId}', to_jsonb(v_uid::text), true);
  insert into public.rooms(code, host_id, game_state)
    values (p_room_code, v_uid, p_state) returning * into v_room;
  insert into public.room_members(room_id, user_id) values (v_room.id, v_uid);
  return to_jsonb(v_room);
end;
$$;

create or replace function public.join_room(p_room_code text, p_player jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_room public.rooms; v_name text; v_players jsonb;
begin
  if v_uid is null then raise exception 'Войди в аккаунт'; end if;
  select username into v_name from public.profiles where id = v_uid;
  if v_name is null then raise exception 'Профиль не найден'; end if;
  select * into v_room from public.rooms where code = upper(trim(p_room_code)) for update;
  if not found then raise exception 'Комната не найдена'; end if;
  if exists (select 1 from public.room_members where room_id = v_room.id and user_id = v_uid) then
    return to_jsonb(v_room);
  end if;
  v_players := v_room.game_state -> 'players';
  if jsonb_array_length(v_players) >= 6 then raise exception 'В комнате уже 6 игроков'; end if;
  p_player := jsonb_build_object(
    'userId', v_uid::text, 'name', v_name, 'money', 1500, 'pos', 0,
    'props', '[]'::jsonb, 'color', coalesce(p_player ->> 'color', '#bb765e'),
    'token', coalesce(p_player ->> 'token', '🛋'), 'jail', false
  );
  v_room.game_state := jsonb_set(v_room.game_state, '{players}', v_players || jsonb_build_array(p_player), true);
  v_room.game_state := jsonb_set(v_room.game_state, '{log}',
    jsonb_build_array(jsonb_build_object('text', v_name || ' присоединился(ась) к игре', 'time', to_char(now(), 'HH24:MI'))) || coalesce(v_room.game_state -> 'log', '[]'::jsonb), true);
  update public.rooms set game_state = v_room.game_state, updated_at = now() where id = v_room.id returning * into v_room;
  insert into public.room_members(room_id, user_id) values (v_room.id, v_uid);
  return to_jsonb(v_room);
end;
$$;

create or replace function public.save_game(p_room_id uuid, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_room public.rooms; v_turn integer; v_turn_uid text; v_previous_uid text; v_previous_turn integer;
begin
  if v_uid is null then raise exception 'Войди в аккаунт'; end if;
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not exists (
    select 1 from public.room_members where room_id = p_room_id and user_id = v_uid
  ) then raise exception 'Нет доступа к комнате'; end if;
  v_previous_turn := (v_room.game_state ->> 'turn')::integer;
  v_previous_uid := v_room.game_state -> 'players' -> v_previous_turn ->> 'userId';
  if jsonb_typeof(p_state -> 'players') <> 'array' or jsonb_array_length(p_state -> 'players') < 1 then
    raise exception 'Некорректное состояние игры';
  end if;
  v_turn := (p_state ->> 'turn')::integer;
  if v_turn < 0 or v_turn >= jsonb_array_length(p_state -> 'players') then raise exception 'Некорректный ход'; end if;
  v_turn_uid := p_state -> 'players' -> v_turn ->> 'userId';
  if v_turn_uid is distinct from v_uid::text and v_previous_uid is distinct from v_uid::text then
    raise exception 'Сейчас ход другого игрока';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_state -> 'players') p
    where p ->> 'userId' is null
  ) then raise exception 'В игре есть неизвестный игрок'; end if;
  update public.rooms set game_state = p_state, updated_at = now() where id = p_room_id;
end;
$$;

revoke all on function public.create_room(text, text, jsonb) from public;
revoke all on function public.join_room(text, jsonb) from public;
revoke all on function public.save_game(uuid, jsonb) from public;
grant execute on function public.create_room(text, text, jsonb) to authenticated;
grant execute on function public.join_room(text, jsonb) to authenticated;
grant execute on function public.save_game(uuid, jsonb) to authenticated;

-- Atomic bank operations. Re-run this file after the initial schema is installed.
create or replace function public.bank_transaction(
  p_room_id uuid,
  p_kind text,
  p_amount bigint,
  p_recipient_id uuid default null,
  p_request_id text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_players jsonb;
  v_new_players jsonb := '[]'::jsonb;
  v_player jsonb;
  v_actor_name text;
  v_recipient_name text;
  v_balance bigint;
  v_next_balance bigint;
  v_actor_found boolean := false;
  v_recipient_found boolean := false;
  v_target uuid;
  v_requests jsonb;
  v_request jsonb;
  v_new_requests jsonb := '[]'::jsonb;
  v_request_found boolean := false;
  v_log jsonb;
  v_entry jsonb;
  v_time text := to_char(now() at time zone 'UTC', 'HH24:MI');
  v_text text;
  v_kind text := lower(trim(p_kind));
  i integer;
begin
  if v_uid is null then raise exception 'Войди в аккаунт'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Сумма должна быть больше нуля'; end if;
  if v_kind not in ('receive','return','transfer','request','pay_request','reject_request') then
    raise exception 'Неизвестная операция';
  end if;
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not exists (
    select 1 from public.room_members where room_id = p_room_id and user_id = v_uid
  ) then raise exception 'Нет доступа к комнате'; end if;
  v_players := v_room.game_state -> 'players';
  v_requests := coalesce(v_room.game_state -> 'requests', '[]'::jsonb);
  v_log := coalesce(v_room.game_state -> 'log', '[]'::jsonb);

  if v_kind in ('request','pay_request','reject_request') and coalesce(trim(p_request_id),'') = '' then
    raise exception 'Не найден запрос';
  end if;

  if v_kind = 'request' then
    if p_recipient_id is null or p_recipient_id = v_uid then raise exception 'Выбери другого игрока'; end if;
    if not exists (select 1 from public.room_members where room_id = p_room_id and user_id = p_recipient_id) then
      raise exception 'Игрок не состоит в этой комнате';
    end if;
    if exists (select 1 from jsonb_array_elements(v_requests) as x(value) where value ->> 'id' = p_request_id) then
      raise exception 'Такой запрос уже существует';
    end if;
  elsif v_kind = 'pay_request' or v_kind = 'reject_request' then
    for i in 0..greatest(jsonb_array_length(v_requests) - 1, 0) loop
      v_request := v_requests -> i;
      if v_request ->> 'id' = p_request_id and v_request ->> 'status' = 'pending' and v_request ->> 'to' = v_uid::text then
        v_request_found := true;
        v_target := (v_request ->> 'from')::uuid;
        if v_kind = 'pay_request' and (v_request ->> 'amount')::bigint <> p_amount then raise exception 'Сумма запроса изменилась'; end if;
        v_request := jsonb_set(v_request, '{status}', to_jsonb(case when v_kind = 'pay_request' then 'paid' else 'declined' end), true);
      end if;
      v_new_requests := v_new_requests || jsonb_build_array(v_request);
    end loop;
    if not v_request_found then raise exception 'Запрос уже обработан или недоступен'; end if;
    v_requests := v_new_requests;
    if v_kind = 'pay_request' then p_recipient_id := v_target; end if;
  end if;

  for i in 0..greatest(jsonb_array_length(v_players) - 1, 0) loop
    v_player := v_players -> i;
    if v_player ->> 'userId' = v_uid::text then
      v_actor_found := true;
      v_actor_name := v_player ->> 'name';
      v_balance := coalesce((v_player ->> 'money')::bigint, 0);
      if v_kind in ('return','transfer','pay_request') and v_balance < p_amount then
        raise exception 'Недостаточно денег на балансе';
      end if;
      if v_kind = 'receive' then v_next_balance := v_balance + p_amount;
      elsif v_kind in ('return','transfer','pay_request') then v_next_balance := v_balance - p_amount;
      else v_next_balance := v_balance; end if;
      v_player := jsonb_set(v_player, '{money}', to_jsonb(v_next_balance), true);
    elsif p_recipient_id is not null and v_player ->> 'userId' = p_recipient_id::text then
      v_recipient_found := true;
      v_recipient_name := v_player ->> 'name';
      v_balance := coalesce((v_player ->> 'money')::bigint, 0);
      if v_kind in ('transfer','pay_request') then
        v_player := jsonb_set(v_player, '{money}', to_jsonb(v_balance + p_amount), true);
      end if;
    end if;
    v_new_players := v_new_players || jsonb_build_array(v_player);
  end loop;
  if not v_actor_found then raise exception 'Игрок не найден в комнате'; end if;

  if v_kind in ('transfer','pay_request') and not v_recipient_found then raise exception 'Получатель не найден'; end if;
  if v_kind = 'request' then
    select username into v_recipient_name from public.profiles where id = p_recipient_id;
    if v_recipient_name is null then raise exception 'Игрок не найден'; end if;
    v_requests := v_requests || jsonb_build_array(jsonb_build_object(
      'id', p_request_id, 'from', v_uid::text, 'to', p_recipient_id::text,
      'amount', p_amount, 'status', 'pending', 'time', v_time
    ));
    v_text := v_actor_name || ' попросил(а) ' || v_recipient_name || ' перевести деньги';
  elsif v_kind = 'receive' then v_text := v_actor_name || ' получил(а) деньги из банка';
  elsif v_kind = 'return' then v_text := v_actor_name || ' вернул(а) деньги в банк';
  elsif v_kind = 'transfer' then v_text := v_actor_name || ' перевёл(а) деньги игроку ' || v_recipient_name;
  elsif v_kind = 'pay_request' then v_text := v_actor_name || ' оплатил(а) запрос ' || v_recipient_name;
  else v_text := v_actor_name || ' отклонил(а) запрос';
  end if;

  v_entry := jsonb_build_object('text', v_text, 'time', v_time, 'kind', v_kind, 'amount', p_amount);
  v_log := jsonb_build_array(v_entry) || v_log;
  v_room.game_state := jsonb_set(v_room.game_state, '{players}', v_new_players, true);
  v_room.game_state := jsonb_set(v_room.game_state, '{requests}', v_requests, true);
  v_room.game_state := jsonb_set(v_room.game_state, '{log}', v_log, true);
  update public.rooms set game_state = v_room.game_state, updated_at = now()
    where id = p_room_id returning * into v_room;
  return to_jsonb(v_room);
end;
$$;

revoke all on function public.bank_transaction(uuid,text,bigint,uuid,text) from public;
grant execute on function public.bank_transaction(uuid,text,bigint,uuid,text) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.rooms;
exception when duplicate_object then null;
end $$;

