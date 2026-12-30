-- Orders are confirmed in one step and go straight to the kitchen. Payment is not recorded yet.
-- Pending orders have no path forward after this, so finish every active order first.
-- The lock keeps new orders out until this migration commits.
lock table public.pos_orders in share row exclusive mode;
do $$
begin
  if exists (select 1 from public.pos_orders where status not in ('departed', 'cancelled')) then
    raise exception '퇴실하지 않은 주문이 있어 주문 확정 마이그레이션을 중단합니다. 모든 주문을 퇴실 처리한 뒤 다시 적용해 주세요.';
  end if;
end
$$;

-- paid_at stays for past records and a later payment step. confirmed_at is what starts the order.
alter table public.pos_orders add column confirmed_at timestamptz;

-- Past orders were confirmed by paying. The transition trigger rejects updates to departed
-- orders and would overwrite updated_at, so it is off only for this backfill.
alter table public.pos_orders disable trigger pos_transition;
alter table public.pos_orders disable trigger pos_changed;
update public.pos_orders set confirmed_at = paid_at where paid_at is not null;
alter table public.pos_orders enable trigger pos_transition;
alter table public.pos_orders enable trigger pos_changed;

-- One guest per seat, so a party is limited only by the 20 seats.
alter table public.pos_orders
  drop constraint pos_orders_guest_count_check,
  add constraint pos_orders_guest_count_check check (guest_count between 1 and 20),
  add constraint pos_orders_confirmed_at_check
    check (status in ('pending','cancelled') or confirmed_at is not null);
alter table public.pos_order_items
  drop constraint pos_order_items_item_index_check,
  add constraint pos_order_items_item_index_check check (item_index between 0 and 19);

-- The server role sends seats and drinks. Status and timestamps are decided here,
-- and neither drinks nor party size can change afterwards.
alter table public.pos_orders alter column status set default 'awaiting_cook';
grant insert(seats) on public.pos_orders to anon;
revoke update(guest_count, selections) on public.pos_orders from anon;

create function pos_private.confirm_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- The seats check still allows the table orders of the past, which new orders must not use.
  if new.seats is null then
    raise exception 'Seats are required to confirm an order';
  end if;
  new.status := 'awaiting_cook';
  new.confirmed_at := clock_timestamp();
  new.updated_at := new.confirmed_at;
  new.paid_at := null;
  return new;
end
$$;
revoke execute on function pos_private.confirm_order() from public, anon, authenticated;
grant execute on function pos_private.confirm_order() to anon;

create trigger pos_confirm before insert on public.pos_orders
  for each row execute function pos_private.confirm_order();

-- Kitchen items and seats are created by the insert itself, so a taken seat rolls back
-- the whole order. The numbered names run before pos_changed sends the signal.
drop trigger pos_01_create_items on public.pos_orders;
create trigger pos_01_create_items after insert on public.pos_orders
  for each row execute function pos_private.create_order_items();
create trigger pos_02_seat_guests after insert on public.pos_orders
  for each row execute function pos_private.sync_seats();

-- There is no pending stage any more. Seat moves and cooking to departure are unchanged.
create or replace function pos_private.update_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if new.selections <> old.selections or new.guest_count <> old.guest_count
    or new.confirmed_at is distinct from old.confirmed_at then
    raise exception 'Confirmed orders cannot be edited';
  end if;
  if new.seats is distinct from old.seats then
    -- A move keeps the status and every stage timestamp.
    if old.status = new.status and old.status in ('awaiting_cook', 'cooking', 'dining')
      and new.seats is not null then
      return new;
    end if;
    raise exception 'Seats can only be moved while seated';
  end if;
  case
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

-- History and waiting times now start at confirmation.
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
      where confirmed_at is not null
      order by confirmed_at desc, id desc
      limit 30
    ), item_durations as (
      select
        extract(epoch from i.completed_at - o.confirmed_at) as wait,
        extract(epoch from i.completed_at - i.cooking_started_at) as cook
      from public.pos_order_items i
      join public.pos_orders o on o.id = i.order_id
      where o.confirmed_at is not null
    ), stay_durations as (
      select extract(epoch from departed_at - confirmed_at) as stay
      from public.pos_orders
      where confirmed_at is not null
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
revoke execute on function public.pos_state() from public, anon, authenticated;
grant execute on function public.pos_state() to anon;

create index pos_recent_orders on public.pos_orders(confirmed_at desc, id desc)
  where confirmed_at is not null;
