import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://llglgpzefsebdiverzki.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_rv5MOhmqln6iSdV6VO2mew_Vws6HwKo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
