-- Prices are always whole rupees. Rounds every price the owner has set to the nearest rupee
-- (₹53.26 → ₹53, ₹53.50 → ₹54). Orders, payments, subscriptions and invoices already made keep
-- their amounts. Supplier bills, stock costs and expenses are not prices and stay as entered.

CREATE OR REPLACE FUNCTION nnt_round_prices(j jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  k text;
  v jsonb;
  out jsonb;
BEGIN
  IF j IS NULL THEN RETURN NULL; END IF;
  IF jsonb_typeof(j) = 'array' THEN
    SELECT COALESCE(jsonb_agg(nnt_round_prices(e) ORDER BY i), '[]'::jsonb) INTO out
      FROM jsonb_array_elements(j) WITH ORDINALITY AS t(e, i);
    RETURN out;
  END IF;
  IF jsonb_typeof(j) <> 'object' THEN RETURN j; END IF;
  out := '{}'::jsonb;
  FOR k, v IN SELECT * FROM jsonb_each(j) LOOP
    IF k IN ('price', 'mealPrice', 'deliveryFeePerDay', 'rewardAmount', 'friendDiscount') AND jsonb_typeof(v) = 'number' THEN
      out := out || jsonb_build_object(k, (round((v #>> '{}')::numeric / 100) * 100)::int);
    ELSE
      out := out || jsonb_build_object(k, nnt_round_prices(v));
    END IF;
  END LOOP;
  RETURN out;
END $$;

-- Dishes: one-price dishes, weight-band meal prices and delivery fee, add-on prices (per size too).
UPDATE products
   SET price = (round(price / 100.0) * 100)::int,
       sizing = nnt_round_prices(sizing),
       addons = nnt_round_prices(addons),
       updated_at = now();

-- A sized dish's menu price is its cheapest day of food on offer: work it out again from the rounded meal prices.
UPDATE products p
   SET price = COALESCE((
         SELECT MIN((z->'options'->st->>'mealPrice')::int * COALESCE((p.sizing->>'mealsPerDay')::int, 2))
           FROM jsonb_array_elements(p.sizing->'sizes') z,
                jsonb_array_elements_text(COALESCE(p.sizing->'offeredStyles', '["GRAVY_RICE","GRAVY"]'::jsonb)) st
          WHERE z->'options'->st ? 'mealPrice'), p.price)
 WHERE p.sizing IS NOT NULL;

UPDATE meal_plans SET price = (round(price / 100.0) * 100)::int, updated_at = now();

-- Coupons: a flat amount is at least ₹1.
UPDATE coupons
   SET value = CASE WHEN kind = 'FLAT' THEN GREATEST(100, (round(value / 100.0) * 100)::int) ELSE value END,
       max_discount = CASE WHEN max_discount IS NULL THEN NULL ELSE GREATEST(100, (round(max_discount / 100.0) * 100)::int) END,
       min_order = (round(min_order / 100.0) * 100)::int;

-- Community dog meal price and referral amounts.
UPDATE settings SET value = nnt_round_prices(value) WHERE key IN ('community_meal', 'referral');

DROP FUNCTION nnt_round_prices(jsonb);
