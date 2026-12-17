-- 1. TABLES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'GrimyGuest',
  coins integer not null default 200 check (coins >= 0),
  avatar_id text not null default 'av-blue',
  owned_avatars jsonb not null default '["av-blue","av-rat","av-punk"]'::jsonb,
  owned_backgrounds jsonb not null default '["floor-concrete"]'::jsonb,
  owned_props jsonb not null default '["prop-couch","prop-amp","prop-trash","prop-rug"]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.rooms (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  room_code text unique not null,
  name text not null default 'Grimy Pad',
  privacy text not null default 'public' check (privacy in ('public', 'code', 'private')),
  tier integer not null default 1 check (tier between 1 and 3),
  background_id text not null default 'floor-concrete',
  props jsonb not null default '[{"uid":"starter-1","assetId":"prop-couch","x":270,"y":215,"flipX":false},{"uid":"starter-2","assetId":"prop-amp","x":410,"y":210,"flipX":false}]'::jsonb,
  banned_user_ids uuid[] not null default '{}',
  muted_user_ids uuid[] not null default '{}',
  spam_filter boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.room_visits (
  visitor_id uuid not null references public.profiles(id) on delete cascade,
  room_owner_id uuid not null references public.rooms(owner_id) on delete cascade,
  visit_date date not null default current_date,
  primary key (visitor_id, room_owner_id, visit_date)
);

-- 2. ROW LEVEL SECURITY (clients read only; mutations run through RPCs below)
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_visits enable row level security;

drop policy if exists "profiles_read_auth" on public.profiles;
create policy "profiles_read_auth" on public.profiles
  for select to authenticated using (true);

drop policy if exists "rooms_read_auth" on public.rooms;
create policy "rooms_read_auth" on public.rooms
  for select to authenticated
  using (owner_id = auth.uid() or privacy in ('public', 'code'));

-- 3. BOOTSTRAP PLAYER (creates profile + room on first login)
create or replace function public.bootstrap_player()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_room public.rooms;
  v_code text;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  insert into public.profiles (id, display_name)
  values (v_uid, 'Rat-' || upper(substr(replace(v_uid::text, '-', ''), 1, 4)))
  on conflict (id) do nothing;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.rooms (owner_id, room_code)
  values (v_uid, v_code)
  on conflict (owner_id) do nothing;

  select * into v_profile from public.profiles where id = v_uid;
  select * into v_room from public.rooms where owner_id = v_uid;

  return jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'room', to_jsonb(v_room)
  );
end;
$$;

-- 4. SET DISPLAY NAME
create or replace function public.set_display_name(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := left(trim(coalesce(p_name, '')), 18);
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if length(v_clean) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Name must be at least 2 characters.');
  end if;

  update public.profiles
  set display_name = v_clean, updated_at = now()
  where id = v_uid;

  return jsonb_build_object('ok', true, 'display_name', v_clean);
end;
$$;

-- 5. SERVER-AUTHORITATIVE SHOP & EQUIP
create or replace function public.purchase_or_equip(p_kind text, p_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_room public.rooms;
  v_cost integer;
  v_owned boolean;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  select * into v_room from public.rooms where owner_id = v_uid for update;

  if p_kind = 'avatar' then
    v_cost := case p_item_id
      when 'av-blue' then 0
      when 'av-rat' then 0
      when 'av-punk' then 0
      when 'av-toxic' then 120
      when 'av-gold' then 300
      else null
    end;
    if v_cost is null then return jsonb_build_object('ok', false, 'error', 'Unknown avatar.'); end if;

    v_owned := v_profile.owned_avatars ? p_item_id;
    if not v_owned then
      if v_profile.coins < v_cost then
        return jsonb_build_object('ok', false, 'error', 'Not enough coins.');
      end if;
      v_profile.coins := v_profile.coins - v_cost;
      v_profile.owned_avatars := v_profile.owned_avatars || to_jsonb(p_item_id);
    end if;

    update public.profiles
    set coins = v_profile.coins,
        owned_avatars = v_profile.owned_avatars,
        avatar_id = p_item_id,
        updated_at = now()
    where id = v_uid
    returning * into v_profile;

  elsif p_kind = 'background' then
    v_cost := case p_item_id
      when 'floor-concrete' then 0
      when 'floor-checker' then 100
      when 'floor-wood' then 180
      when 'floor-neon' then 320
      else null
    end;
    if v_cost is null then return jsonb_build_object('ok', false, 'error', 'Unknown floor.'); end if;

    v_owned := v_profile.owned_backgrounds ? p_item_id;
    if not v_owned then
      if v_profile.coins < v_cost then
        return jsonb_build_object('ok', false, 'error', 'Not enough coins.');
      end if;
      v_profile.coins := v_profile.coins - v_cost;
      v_profile.owned_backgrounds := v_profile.owned_backgrounds || to_jsonb(p_item_id);
      update public.profiles
      set coins = v_profile.coins,
          owned_backgrounds = v_profile.owned_backgrounds,
          updated_at = now()
      where id = v_uid
      returning * into v_profile;
    end if;

    update public.rooms
    set background_id = p_item_id, updated_at = now()
    where owner_id = v_uid
    returning * into v_room;

  elsif p_kind = 'prop' then
    v_cost := case p_item_id
      when 'prop-couch' then 0
      when 'prop-amp' then 0
      when 'prop-trash' then 0
      when 'prop-rug' then 0
      when 'prop-arcade' then 120
      when 'prop-fridge' then 150
      when 'prop-neon' then 220
      else null
    end;
    if v_cost is null then return jsonb_build_object('ok', false, 'error', 'Unknown prop.'); end if;

    v_owned := v_profile.owned_props ? p_item_id;
    if not v_owned then
      if v_profile.coins < v_cost then
        return jsonb_build_object('ok', false, 'error', 'Not enough coins.');
      end if;
      v_profile.coins := v_profile.coins - v_cost;
      v_profile.owned_props := v_profile.owned_props || to_jsonb(p_item_id);
      update public.profiles
      set coins = v_profile.coins,
          owned_props = v_profile.owned_props,
          updated_at = now()
      where id = v_uid
      returning * into v_profile;
    end if;

  elsif p_kind = 'tier' then
    if v_room.tier >= 3 then
      return jsonb_build_object('ok', false, 'error', 'Room is already max size.');
    end if;
    v_cost := case v_room.tier + 1 when 2 then 250 when 3 then 600 end;
    if v_profile.coins < v_cost then
      return jsonb_build_object('ok', false, 'error', 'Need ' || v_cost || ' coins.');
    end if;

    update public.profiles
    set coins = coins - v_cost, updated_at = now()
    where id = v_uid
    returning * into v_profile;

    update public.rooms
    set tier = tier + 1, updated_at = now()
    where owner_id = v_uid
    returning * into v_room;

  else
    return jsonb_build_object('ok', false, 'error', 'Invalid purchase kind.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'profile', to_jsonb(v_profile),
    'room', to_jsonb(v_room)
  );
end;
$$;

-- 6. SAVE OWN ROOM LAYOUT & MODERATION SETTINGS
create or replace function public.save_room_state(
  p_name text default null,
  p_privacy text default null,
  p_props jsonb default null,
  p_spam_filter boolean default null,
  p_banned uuid[] default null,
  p_muted uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_max_props integer;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_room from public.rooms where owner_id = v_uid for update;
  v_max_props := case v_room.tier when 1 then 5 when 2 then 10 else 16 end;

  if p_props is not null and jsonb_array_length(p_props) > v_max_props then
    return jsonb_build_object('ok', false, 'error', 'Prop limit exceeded.');
  end if;

  update public.rooms
  set name = coalesce(nullif(left(trim(p_name), 24), ''), name),
      privacy = coalesce(p_privacy, privacy),
      props = coalesce(p_props, props),
      spam_filter = coalesce(p_spam_filter, spam_filter),
      banned_user_ids = coalesce(p_banned, banned_user_ids),
      muted_user_ids = coalesce(p_muted, muted_user_ids),
      updated_at = now()
  where owner_id = v_uid
  returning * into v_room;

  return jsonb_build_object('ok', true, 'room', to_jsonb(v_room));
end;
$$;

-- 7. SERVER-SIDE SLOT MACHINE
create or replace function public.spin_slots(p_bet integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_coins integer;
  v_icons text[] := array['', '', ''];
  v_mults integer[] := array[0, 0, 0];
  v_r float;
  v_i integer;
  v_payout integer := 0;
  v_label text := 'No luck. Spin again!';
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if p_bet not in (10, 25, 50) then
    return jsonb_build_object('ok', false, 'error', 'Invalid bet.');
  end if;

  select coins into v_coins from public.profiles where id = v_uid for update;
  if v_coins < p_bet then
    return jsonb_build_object('ok', false, 'error', 'Not enough coins!');
  end if;

  for v_i in 1..3 loop
    v_r := random() * 100.0;
    if v_r < 30 then v_icons[v_i] := '🐀'; v_mults[v_i] := 4;
    elsif v_r < 56 then v_icons[v_i] := '🍺'; v_mults[v_i] := 6;
    elsif v_r < 76 then v_icons[v_i] := '🎸'; v_mults[v_i] := 10;
    elsif v_r < 90 then v_icons[v_i] := '💀'; v_mults[v_i] := 18;
    elsif v_r < 97 then v_icons[v_i] := '💎'; v_mults[v_i] := 35;
    else v_icons[v_i] := '7️⃣'; v_mults[v_i] := 75;
    end if;
  end loop;

  if v_icons[1] = v_icons[2] and v_icons[2] = v_icons[3] then
    v_payout := p_bet * v_mults[1];
    v_label := 'JACKPOT! 3x ' || v_icons[1] || ' (+' || v_payout || ' coins)';
  elsif v_icons[1] = v_icons[2] or v_icons[2] = v_icons[3] or v_icons[1] = v_icons[3] then
    v_payout := round(p_bet * 1.5);
    v_label := 'Pair match! (+' || v_payout || ' coins)';
  end if;

  update public.profiles
  set coins = coins - p_bet + v_payout, updated_at = now()
  where id = v_uid
  returning coins into v_coins;

  return jsonb_build_object(
    'ok', true,
    'reels', to_jsonb(v_icons),
    'payout', v_payout,
    'label', v_label,
    'coins', v_coins
  );
end;
$$;

-- 8. BROKE BONUS (< 10 coins)
create or replace function public.claim_broke_bonus()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_coins integer;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select coins into v_coins from public.profiles where id = v_uid for update;
  if v_coins >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Only available below 10 coins.');
  end if;

  update public.profiles set coins = coins + 50, updated_at = now()
  where id = v_uid returning coins into v_coins;

  return jsonb_build_object('ok', true, 'coins', v_coins);
end;
$$;

-- 9. DAILY ROOM VISIT COINS (+25 visitor, +10 host, once per unique room per day)
create or replace function public.claim_room_visit(p_room_owner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_inserted integer;
  v_coins integer;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if v_uid = p_room_owner_id then
    return jsonb_build_object('ok', false, 'awarded', false);
  end if;

  select * into v_room from public.rooms where owner_id = p_room_owner_id;
  if not found or v_room.privacy = 'private' or v_uid = any(v_room.banned_user_ids) then
    return jsonb_build_object('ok', false, 'awarded', false);
  end if;

  insert into public.room_visits (visitor_id, room_owner_id, visit_date)
  values (v_uid, p_room_owner_id, current_date)
  on conflict do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    update public.profiles set coins = coins + 25, updated_at = now()
    where id = v_uid returning coins into v_coins;

    update public.profiles set coins = coins + 10, updated_at = now()
    where id = p_room_owner_id;

    return jsonb_build_object('ok', true, 'awarded', true, 'reward', 25, 'coins', v_coins);
  end if;

  select coins into v_coins from public.profiles where id = v_uid;
  return jsonb_build_object('ok', true, 'awarded', false, 'coins', v_coins);
end;
$$;

-- 10. ROOM BROWSER QUERIES
create or replace function public.list_public_rooms()
returns table (
  owner_id uuid,
  owner_name text,
  room_code text,
  name text,
  tier integer,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select r.owner_id, p.display_name, r.room_code, r.name, r.tier, r.updated_at
  from public.rooms r
  join public.profiles p on p.id = r.owner_id
  where r.privacy = 'public'
    and not (auth.uid() = any(r.banned_user_ids))
  order by r.updated_at desc
  limit 30;
$$;

create or replace function public.get_room_for_visit(p_owner_id uuid default null, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_owner_name text;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  if p_owner_id is not null then
    select * into v_room from public.rooms where owner_id = p_owner_id;
  elsif p_code is not null then
    select * into v_room from public.rooms where upper(room_code) = upper(trim(p_code));
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Room not found.');
  end if;

  if v_room.owner_id <> v_uid then
    if v_room.privacy = 'private' then
      return jsonb_build_object('ok', false, 'error', 'This room is set to Private.');
    end if;
    if v_uid = any(v_room.banned_user_ids) then
      return jsonb_build_object('ok', false, 'error', 'You are banned from this room.');
    end if;
  end if;

  select display_name into v_owner_name from public.profiles where id = v_room.owner_id;
  return jsonb_build_object('ok', true, 'room', to_jsonb(v_room), 'owner_name', v_owner_name);
end;
$$;