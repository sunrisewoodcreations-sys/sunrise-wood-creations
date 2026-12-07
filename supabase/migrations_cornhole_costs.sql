-- What the outsourced cornhole parts cost, so profit isn't counted as 100%.
-- The total is also written to material_cost_cents, which every report
-- already reads.
alter table order_items add column if not exists top_cost_cents integer;
alter table order_items add column if not exists frame_cost_cents integer;
alter table order_items add column if not exists bags_cost_cents integer;
alter table orders add column if not exists top_cost_cents integer;
alter table orders add column if not exists frame_cost_cents integer;
alter table orders add column if not exists bags_cost_cents integer;
