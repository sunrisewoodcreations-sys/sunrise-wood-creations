alter table order_items add column if not exists design_cost_cents integer;
alter table orders add column if not exists design_cost_cents integer;
