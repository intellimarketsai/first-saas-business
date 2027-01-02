ALTER TABLE businesses ADD COLUMN referral_code TEXT;
CREATE INDEX businesses_referral_code_idx ON businesses (referral_code) WHERE referral_code IS NOT NULL;
