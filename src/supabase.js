import { createClient } from "@supabase/supabase-js";

const supabaseUrl =
  process.env.PARCEL_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey =
  process.env.PARCEL_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Supabase configuratie ontbreekt. Controleer je .env.");
}

export const supabase = createClient(supabaseUrl, supabaseKey);
