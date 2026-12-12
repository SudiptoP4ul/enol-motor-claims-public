-- The vehicle a motor policy insures (the same fields as the ENOL "vehicle" block).
-- Customers enter it once when they set up their profile; every claim they report
-- is then made against this vehicle.
alter table public.policies
    add column vehicle_make           text,
    add column vehicle_model          text,
    add column vehicle_year           smallint,
    add column vehicle_commercial_use boolean not null default false;
