-- Existing plans and drafts remain fixed. The combination of base and rate
-- uniquely determines fixed, commission or hybrid pricing.
ALTER TABLE subscription_plans
 DROP CONSTRAINT subscription_plans_amount_check,
 ADD COLUMN commission_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
 ADD CONSTRAINT plan_price CHECK (amount>=0 AND amount<'Infinity'::numeric AND (amount>0 OR commission_rate>0));

ALTER TABLE subscription_drafts
 DROP CONSTRAINT subscription_drafts_amount_check,
 ADD COLUMN commission_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
 ADD COLUMN room_sales numeric(20,2) NOT NULL DEFAULT 0 CHECK(room_sales>=0),
 ADD COLUMN commission_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(commission_amount>=0),
 ADD COLUMN charged_nights integer NOT NULL DEFAULT 0 CHECK(charged_nights>=0),
 ADD COLUMN daily_sales jsonb,
 ADD COLUMN source_digest text,
 ADD CONSTRAINT draft_price CHECK (
    amount>=commission_amount AND amount<'Infinity'::numeric AND
    commission_amount=round(room_sales*commission_rate/100,2) AND
    ((commission_rate=0 AND amount>0 AND room_sales=0 AND charged_nights=0 AND daily_sales IS NULL AND source_digest IS NULL)
      OR (commission_rate>0 AND source_digest IS NOT NULL AND daily_sales IS NOT NULL AND jsonb_typeof(daily_sales)='array')));
