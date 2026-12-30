-- Replace the 8-table layout with a 12-seat bar. Seats are assigned at payment.
-- Active orders are not converted from table numbers to seats, so finish them first.
-- The lock keeps new orders out until this migration commits.
lock table public.pos_orders in share row exclusive mode;
do $$
begin
  if exists (select 1 from public.pos_orders where status <> 'departed') then
    raise exception '퇴실하지 않은 주문이 있어 좌석 마이그레이션을 중단합니다. 모든 주문을 퇴실 처리한 뒤 다시 적용해 주세요.';
  end if;
end
$$;

-- table_number stays only for past records. New orders cannot set it.
drop index public.pos_one_active_table;
alter table public.pos_orders alter column table_number drop not null;
revoke insert(table_number) on public.pos_orders from anon;

-- seats[i] is the seat of guest i. It is kept after departure for history.
alter table public.pos_orders
  add column seats smallint[],
  add column cancelled_at timestamptz,
  drop constraint pos_orders_status_check;
alter table public.pos_orders
  add constraint pos_orders_status_check
    check (status in ('pending','awaiting_cook','cooking','dining','departed','cancelled')),
  -- CASE keeps a null seats value from making the check null, which would pass.
  -- Only past table orders may be paid without seats. Duplicates are rejected by pos_seats.
  add constraint pos_orders_seats_check check (
    case
      when status in ('pending','cancelled') then seats is null
      when seats is null then table_number is not null
      else cardinality(seats) = guest_count
        and array_ndims(seats) = 1
        and seats <@ array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]
    end
  );
grant update(seats) on public.pos_orders to anon;

-- One row per occupied seat. The primary key makes double assignment impossible.
create table public.pos_seats (
  seat_number smallint primary key check (seat_number between 1 and 12),
  order_id bigint not null references public.pos_orders(id) on delete cascade
);
alter table public.pos_seats enable row level security;
revoke all on public.pos_seats from public, anon, authenticated;
grant select, insert, delete on public.pos_seats to anon;

create policy pos_seats_server_access on public.pos_seats for all to anon
  using ((select pos_private.is_server()))
  with check ((select pos_private.is_server()));

-- The server role may only change occupancy through pos_orders, so the two cannot drift apart.
create function pos_private.guard_seats() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'Seats are managed through orders';
end
$$;
revoke execute on function pos_private.guard_seats() from public, anon, authenticated;

-- Depth 0 means a direct statement rather than one issued by the order trigger.
create trigger pos_seats_guard before insert or delete on public.pos_seats
  for each row
  when (current_user = 'anon' and pg_trigger_depth() = 0)
  execute function pos_private.guard_seats();

-- Allow cancelling a pending order and moving seats while the party is seated.
create or replace function pos_private.update_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if old.status = 'pending' and new.status = 'pending' then
    if new.seats is distinct from old.seats then
      raise exception 'Seats are assigned at payment';
    end if;
    return new;
  end if;
  if new.selections <> old.selections or new.guest_count <> old.guest_count then
    raise exception 'Only pending orders can be edited';
  end if;
  if new.seats is distinct from old.seats then
    -- A move keeps the status and every stage timestamp.
    if old.status = new.status and old.status in ('awaiting_cook', 'cooking', 'dining')
      and new.seats is not null then
      return new;
    end if;
    if not (old.status = 'pending' and new.status = 'awaiting_cook') then
      raise exception 'Seats can only be set at payment or moved while seated';
    end if;
  end if;
  case
    when old.status = 'pending' and new.status = 'awaiting_cook' then
      new.paid_at := new.updated_at;
    when old.status = 'pending' and new.status = 'cancelled' then
      new.cancelled_at := new.updated_at;
    when old.status = 'awaiting_cook' and new.status = 'cooking' then
      if not exists (
        select 1 from public.pos_order_items
        where order_id = new.id and status in ('cooking', 'completed')
      ) then
        raise exception 'Cannot start order cooking before an item starts';
      end if;
      new.cooking_started_at := coalesce(old.cooking_started_at, new.updated_at);
    when old.status = 'cooking' and new.status = 'dining' then
      if not exists (
        select 1 from public.pos_order_items where order_id = new.id
      ) or exists (
        select 1 from public.pos_order_items
        where order_id = new.id and status <> 'completed'
      ) then
        raise exception 'All order items must be completed before dining';
      end if;
      new.dining_started_at := new.updated_at;
    when old.status = 'dining' and new.status = 'departed' then
      new.departed_at := new.updated_at;
    else
      raise exception 'Invalid order transition';
  end case;
  return new;
end
$$;

-- Keep pos_seats in step with the order. A seat taken by another order fails with 23505
-- and rolls back the whole update.
create function pos_private.sync_seats() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.pos_seats where order_id = new.id;
  if new.status <> 'departed' then
    insert into public.pos_seats (seat_number, order_id)
    select seat, new.id from unnest(new.seats) as seat order by seat;
  end if;
  return null;
end
$$;
revoke execute on function pos_private.sync_seats() from public, anon, authenticated;
grant execute on function pos_private.sync_seats() to anon;

create trigger pos_02_sync_seats after update on public.pos_orders
  for each row
  when (old.seats is distinct from new.seats
    or (old.status <> 'departed' and new.status = 'departed'))
  execute function pos_private.sync_seats();

create or replace function public.pos_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not pos_private.is_server() then
    raise insufficient_privilege;
  end if;
  return (
    with active as (
      select
        o.*,
        coalesce((
          select jsonb_agg(i order by i.item_index)
          from public.pos_order_items i
          where i.order_id = o.id
        ), '[]'::jsonb) as items
      from public.pos_orders o
      where o.status not in ('departed', 'cancelled')
      order by o.id
    ), recent as (
      select *
      from public.pos_orders
      where paid_at is not null
      order by paid_at desc, id desc
      limit 30
    ), item_durations as (
      select
        extract(epoch from i.completed_at - o.paid_at) as wait,
        extract(epoch from i.completed_at - i.cooking_started_at) as cook
      from public.pos_order_items i
      join public.pos_orders o on o.id = i.order_id
      where o.paid_at is not null
    ), stay_durations as (
      select extract(epoch from departed_at - paid_at) as stay
      from public.pos_orders
      where paid_at is not null
    )
    select jsonb_build_object(
      'active', coalesce((select jsonb_agg(active) from active), '[]'::jsonb),
      'history', coalesce((select jsonb_agg(recent) from recent), '[]'::jsonb),
      'metrics', jsonb_build_object(
        'waitToComplete', (
          select jsonb_build_object('averageSeconds', round(avg(wait)), 'count', count(wait))
          from item_durations
        ),
        'cookingToComplete', (
          select jsonb_build_object('averageSeconds', round(avg(cook)), 'count', count(cook))
          from item_durations
        ),
        'waitToDeparture', (
          select jsonb_build_object('averageSeconds', round(avg(stay)), 'count', count(stay))
          from stay_durations
        )
      )
    )
  );
end
$$;
