-- Add four 2-seat tables next to the 12-seat bar.
-- Seats 13-20 are tables T1-T4 (13-14 is T1). Existing orders are unaffected.
alter table public.pos_orders drop constraint pos_orders_seats_check;
alter table public.pos_orders
  add constraint pos_orders_seats_check check (
    case
      when status in ('pending','cancelled') then seats is null
      when seats is null then table_number is not null
      else cardinality(seats) = guest_count
        and array_ndims(seats) = 1
        and seats <@ array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]::smallint[]
    end
  );

alter table public.pos_seats drop constraint pos_seats_seat_number_check;
alter table public.pos_seats
  add constraint pos_seats_seat_number_check check (seat_number between 1 and 20);

-- A table belongs to one party at a time. Bar seats map to null, which never conflicts.
create extension if not exists btree_gist with schema extensions;
alter table public.pos_seats
  add constraint pos_seats_one_party_per_table exclude using gist (
    (case when seat_number > 12 then (seat_number - 11) / 2 end) with =,
    order_id with <>
  );
