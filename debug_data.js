
const { createClient } = require('@supabase/supabase-js');

// Hardcoded for speed
const SUPABASE_URL = 'https://upuciukktqnwjtirubxa.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_S4deb-y8PtU3aTi4lur39A_yFq1iEcH';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function checkData() {
    console.log("Fetching latest submission...");
    const { data: sub, error } = await supabase
        .from('submissions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

    if (error) {
        console.error("Error fetching submission:", error);
        return;
    }

    if (!sub) {
        console.log("No submissions found.");
        return;
    }

    console.log("Latest Submission ID:", sub.id);

    const { data: lines, error: linesError } = await supabase
        .from('submission_lines')
        .select('*')
        .eq('submission_id', sub.id);

    if (linesError) {
        console.error("Error fetching lines:", linesError);
        return;
    }

    console.log(`Found ${lines?.length} lines.`);
    if (lines && lines.length > 0) {
        console.log("Sample Line:", lines[0]);
        const nonZeroRequest = lines.filter(l => Number(l.sku) > 0 || Number(l.mr) > 0);
        console.log("Lines with non-zero SKU/MR/FR:", nonZeroRequest.length);
        if (nonZeroRequest.length > 0) {
            console.log("First non-zero line:", nonZeroRequest[0]);
        } else {
            console.log("ALL LINES ARE ZERO.");
        }
    }
}

checkData();
