package database

// SpecialPricingSQL is for calendar price reads. Keep booked night snapshots independent.
// Sites awaiting migration 32 continue to honor scheduled prices.
const SpecialPricingSQL = `NOT EXISTS (
 SELECT 1 FROM hotels pricing_hotel WHERE pricing_hotel.tenant_id=$1 AND pricing_hotel.id=$2
 AND coalesce(to_jsonb(pricing_hotel)->'disabled_modules','[]'::jsonb) ? 'SPECIAL_PRICING'
)`
