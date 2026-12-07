-- The order's pickup/delivery date now follows the scheduled appointment.
-- schedule_floor_date remembers the earliest date a customer may schedule
-- (the estimate from before they booked), so rescheduling earlier stays allowed.
alter table orders add column if not exists schedule_floor_date date;

-- Backfill: orders that already have a scheduled appointment.
with next_appt as (
  select distinct on (order_id) order_id, appointment_date
  from pickup_appointments
  where status = 'scheduled'
  order by order_id, appointment_date asc
)
update orders o
set schedule_floor_date = coalesce(o.schedule_floor_date, o.due_date),
    due_date = n.appointment_date
from next_appt n
where n.order_id = o.id and o.status <> 'picked_up' and o.due_date is distinct from n.appointment_date;
