// Browser-side Supabase setup.
// Publishable keys are intended for public client apps.
// Database access is protected by Row Level Security.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://llglgpzefsebdiverzki.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_rv5MOhmqln6iSdV6VO2mew_Vws6HwKo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

export async function checkSupabase() {
  // Client initialization is local; the database table is enabled separately
  // with the SQL script in supabase/schema.sql.
  return {
    ok: true,
    message: 'Supabase-Client geladen · Datenbank-Tabelle noch einzurichten'
  };
}
