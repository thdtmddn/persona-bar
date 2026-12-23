-- Allow Persona Bar drink and lemon-slice option IDs in pos_order_items
-- while keeping existing table/column structure and legacy records valid.
alter table public.pos_order_items
  drop constraint if exists pos_order_items_ramen_check,
  drop constraint if exists pos_order_items_topping_check;

alter table public.pos_order_items
  add constraint pos_order_items_ramen_check check (
    ramen in (
      'orange-grapefruit-lemon',
      'orange-tea-lemon',
      'grapefruit-lemon',
      'orange-lemon',
      'yeol',
      'sesame'
    )
  ),
  add constraint pos_order_items_topping_check check (
    topping in (
      'none',
      'lemon-slice',
      'green-onion',
      'cheese',
      'rice-cake'
    )
  );
