-- Paid Starter annual offer and approved monthly prices for Growth and Scale.
ALTER TABLE saas_plans ADD COLUMN billing_interval TEXT NOT NULL DEFAULT 'monthly';
ALTER TABLE saas_plans ADD COLUMN annual_price_minor INTEGER CHECK (annual_price_minor IS NULL OR annual_price_minor >= 0);
ALTER TABLE saas_plans ADD COLUMN annual_months_paid INTEGER CHECK (annual_months_paid IS NULL OR annual_months_paid > 0);
ALTER TABLE saas_plans ADD COLUMN annual_access_months INTEGER CHECK (annual_access_months IS NULL OR annual_access_months > 0);

UPDATE saas_plans
SET billing_mode='contact_sales', billing_interval='yearly', monthly_price_minor=49900,
    annual_price_minor=598800, annual_months_paid=12, annual_access_months=13,
    description='Core retail operations for a single-store business. ₹499/month billed annually; pay for 12 months and receive 13 months of access.'
WHERE code='starter';

UPDATE saas_plans
SET billing_mode='contact_sales', billing_interval='monthly', monthly_price_minor=149900,
    annual_price_minor=NULL, annual_months_paid=NULL, annual_access_months=NULL,
    description='Multi-store operations, advanced team capacity and AI business intelligence. ₹1,499 per month.'
WHERE code='growth';

UPDATE saas_plans
SET billing_mode='contact_sales', billing_interval='monthly', monthly_price_minor=399900,
    annual_price_minor=NULL, annual_months_paid=NULL, annual_access_months=NULL,
    description='Higher-volume operations with expanded limits and platform support. ₹3,999 per month.'
WHERE code='scale';

-- The previous Starter tier was free. Unpaid Starter subscriptions are expired;
-- owners can start the one-time Growth trial or request paid Starter activation.
UPDATE business_subscriptions
SET status='expired', current_period_start=NULL, current_period_end=NULL,
    cancel_at_period_end=0, updated_at=unixepoch() * 1000
WHERE plan_id='plan_starter' AND status='active' AND current_period_end IS NULL;
