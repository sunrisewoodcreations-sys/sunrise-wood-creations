-- Cost estimated from the cut list when it is generated for an order. Replaced
-- by the real cost as each built piece is assigned to the order.
alter table order_items add column if not exists material_cost_planned boolean not null default false;
alter table orders add column if not exists material_cost_planned boolean not null default false;
