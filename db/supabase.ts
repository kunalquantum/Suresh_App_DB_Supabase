import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

// TODO: Replace with your actual Supabase URL and Anon Key
// NOTE: Your Anon Key should look like a long string starting with 'eyJ'.
const SUPABASE_URL = 'https://upuciukktqnwjtirubxa.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_S4deb-y8PtU3aTi4lur39A_yFq1iEcH'; // Please paste your "anon" / "public" key here

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
    },
});
