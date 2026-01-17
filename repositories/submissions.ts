import { supabase } from '../db/supabase';

export type SubmissionInput = {
    userId: number;
    location?: string | null;
    forDate: string; // YYYY-MM-DD
    dayOfWeek?: string; // Day of week (Monday, Tuesday, etc.)
    Totals: { sku: number; mr: number; fr: number; sale: number; amount: number };
    Payments: { cash: number; online: number; previousBalance: number; totalDue: number; remainingDue: number };
    Lines: Array<{ name: string; sku?: number; mr?: number; fr?: number; delbRate?: number; sale?: number; amount?: number; order?: string }>;
};

export async function insertSubmission(input: SubmissionInput): Promise<number> {
    // 0. Cleanup existing pending submissions for this user/date to avoid duplicates
    await supabase.from('submissions').delete()
        .eq('user_id', input.userId)
        .eq('for_date', input.forDate)
        .eq('status', 'pending');

    // 1. Insert Header
    const { data: submissionData, error: submissionError } = await supabase
        .from('submissions')
        .insert({
            user_id: input.userId,
            location: input.location ?? null,
            for_date: input.forDate,
            day_of_week: input.dayOfWeek ?? null,
            total_sku: input.Totals.sku,
            total_mr: input.Totals.mr,
            total_fr: input.Totals.fr,
            total_sale: input.Totals.sale,
            total_amount: input.Totals.amount,
            cash: input.Payments.cash,
            online: input.Payments.online,
            previous_balance: input.Payments.previousBalance,
            total_due: input.Payments.totalDue,
            remaining_due: input.Payments.remainingDue,
            status: 'pending'
        })
        .select('id')
        .single();

    if (submissionError) throw submissionError;
    if (!submissionData) throw new Error('Failed to create submission');

    const submissionId = submissionData.id;

    // 2. Insert Lines
    if (input.Lines.length > 0) {
        const linesToInsert = input.Lines.map(line => ({
            submission_id: submissionId,
            name: line.name,
            sku: line.sku ?? null,
            mr: line.mr ?? null,
            fr: line.fr ?? null,
            delb_rate: line.delbRate ?? null,
            sale: line.sale ?? null,
            amount: line.amount ?? null,
            ordering: line.order ?? null
        }));

        const { error: linesError } = await supabase
            .from('submission_lines')
            .insert(linesToInsert);

        if (linesError) {
            // Rollback header if lines fail (best effort manual rollback)
            await supabase.from('submissions').delete().eq('id', submissionId);
            throw linesError;
        }
    }

    // 3. Sync worker orders to Admin Orders table
    try {
        await syncWorkerOrdersToAdminTable(input.forDate, input.location, input.Lines);
    } catch (syncError) {
        console.error('Failed to sync worker orders to Admin Orders table:', syncError);
    }

    return submissionId;
}

export async function getSubmissionLinesForDate(
    userId: number,
    forDate: string
): Promise<Array<{ name: string; ordering: string | null }>> {
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            id,
            submission_lines ( name, ordering )
        `)
        .eq('user_id', userId)
        .eq('for_date', forDate)
        .maybeSingle(); // Changed from single to maybeSingle to handle no result

    if (error) throw error;
    if (!data) return [];

    return data.submission_lines.map((sl: any) => ({
        name: sl.name,
        ordering: sl.ordering
    }));
}

export async function fetchLastSubmissionLines(userId: number, location?: string | null): Promise<Array<{ name: string; ordering: string | null }>> {
    // Perform a joined query (nested select) to get the latest submission's lines
    // We strictly filter by user_id. If location is provided, we sort of filter by it
    // but typically we just want the *latest* submission for this user provided it matches the location context if relevant.
    // The user's SQL suggested joining on location. 
    // We will attempt to find the last submission for this user, optionally filtering by submission location if typically expected.

    let query = supabase
        .from('submissions')
        .select(`
            id,
            submission_lines (
                name,
                ordering
            )
        `)
        .eq('user_id', userId);

    // If location provided, ensure we get orders from that location context
    if (location) {
        query = query.eq('location', location);
    }

    const { data: submission } = await query
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    if (!submission || !submission.submission_lines) return [];

    return submission.submission_lines.map((sl: any) => ({
        name: sl.name,
        ordering: sl.ordering
    }));
}

export async function findSubmissionId(
    userId: number,
    forDate: string
): Promise<number | null> {
    const { data, error } = await supabase
        .from('submissions')
        .select('id')
        .eq('user_id', userId)
        .eq('for_date', forDate)
        .maybeSingle();

    if (error) throw error;
    return data?.id ?? null;
}

export async function createEmptySubmission(
    userId: number,
    forDate: string,
    location?: string | null
): Promise<number> {
    const { data, error } = await supabase
        .from('submissions')
        .insert({
            user_id: userId,
            location: location ?? null,
            for_date: forDate,
            status: 'pending'
        })
        .select('id')
        .single();

    if (error) throw error;
    return data.id;
}

export async function upsertSubmissionLineOrdering(
    submissionId: number,
    name: string,
    ordering: number // Original code passed number, but DB is text/string usually? Types say string elsewhere. Original SQL parameter `?` handles both.
): Promise<void> {
    // Check existing
    const { data: existing, error: fetchError } = await supabase
        .from('submission_lines')
        .select('id')
        .eq('submission_id', submissionId)
        .eq('name', name)
        .maybeSingle();

    if (fetchError) throw fetchError;

    if (existing) {
        const { error } = await supabase
            .from('submission_lines')
            .update({ ordering: String(ordering) })
            .eq('id', existing.id);
        if (error) throw error;
    } else {
        const { error } = await supabase
            .from('submission_lines')
            .insert({
                submission_id: submissionId,
                name,
                ordering: String(ordering)
            });
        if (error) throw error;
    }
}

export async function fetchWorkerOrdersForDate(
    forDate: string
): Promise<Array<{ user_id: number; worker: string; name: string; ordering: number | null; submission_id: number }>> {
    // Determine how to join. Supabase JS has deep filtering hurdles.
    // Easier to fetch all submissions for date, then expand lines.
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            id,
            user_id,
            users ( id, username, location, role ),
            submission_lines ( name, ordering )
        `)
        .eq('for_date', forDate); // AND users.role = 'worker'? Need to filter post-fetch or use !inner join

    if (error) throw error;

    const results: any[] = [];
    data.forEach((sub: any) => {
        const u = sub.users;
        // Filter for workers only
        if (u && u.role === 'worker') {
            const workerName = u.location || u.username;
            sub.submission_lines.forEach((sl: any) => {
                results.push({
                    user_id: u.id,
                    worker: workerName,
                    name: sl.name,
                    ordering: sl.ordering ? Number(sl.ordering) : null,
                    submission_id: sub.id
                });
            });
        }
    });

    return results;
}

export type PendingSubmission = {
    id: number;
    user_id: number;
    worker: string;
    for_date: string;
    total_amount: number;
    cash: number;
    online: number;
    total_due: number;
    remaining_due: number;
    previous_balance: number;
    adjustment: number;
};

export async function fetchPendingSubmissions(): Promise<PendingSubmission[]> {
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            id,
            user_id,
            for_date,
            total_amount,
            cash,
            online,
            total_due,
            remaining_due,
            previous_balance,
            adjustment,
            users ( username, location )
        `)
        .eq('status', 'pending')
        .order('for_date', { ascending: false }); // .order('users(location)') not straightforward in JS

    if (error) throw error;

    const formatted = data.map((s: any) => ({
        id: s.id,
        user_id: s.user_id,
        worker: s.users?.location || s.users?.username,
        for_date: s.for_date,
        total_amount: s.total_amount,
        cash: s.cash,
        online: s.online,
        total_due: s.total_due,
        remaining_due: s.remaining_due,
        previous_balance: s.previous_balance || 0,
        adjustment: s.adjustment || 0
    }));

    // Manual sort by worker name since we couldn't easily join-sort
    return formatted.sort((a, b) => {
        if (a.for_date !== b.for_date) return 0; // Already sorted by date
        return a.worker.localeCompare(b.worker);
    });
}

export async function fetchAllSubmissionsForApproval(): Promise<PendingSubmission[]> {
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            id,
            user_id,
            for_date,
            total_amount,
            cash,
            online,
            total_due,
            remaining_due,
            previous_balance,
            adjustment,
            status,
            users ( username, location )
        `)
        // .eq('status', 'pending') // REMOVED to show ALL
        .order('for_date', { ascending: false });

    if (error) throw error;

    const formatted = data.map((s: any) => ({
        id: s.id,
        user_id: s.user_id,
        worker: s.users?.location || s.users?.username,
        for_date: s.for_date,
        total_amount: s.total_amount,
        cash: s.cash,
        online: s.online,
        total_due: s.total_due,
        remaining_due: s.remaining_due,
        previous_balance: s.previous_balance || 0,
        adjustment: s.adjustment || 0,
        status: s.status // Added status so UI can maybe show it
    }));

    // Manual sort by worker name since we couldn't easily join-sort
    return formatted.sort((a, b) => {
        if (a.for_date !== b.for_date) return 0; // Already sorted by date
        return a.worker.localeCompare(b.worker);
    });
}

export async function fetchPendingCount(): Promise<number> {
    const { count, error } = await supabase
        .from('submissions')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');

    if (error) throw error;
    return count ?? 0;
}

export async function approveSubmission(id: number): Promise<void> {
    const { error } = await supabase
        .from('submissions')
        .update({ status: 'approved' })
        .eq('id', id);
    if (error) throw error;
}

export async function updateSubmissionPayments(
    id: number,
    cash: number,
    online: number,
    remainingDue: number,
    adjustment: number
): Promise<void> {
    const { error } = await supabase
        .from('submissions')
        .update({ cash, online, remaining_due: remainingDue, adjustment })
        .eq('id', id);
    if (error) throw error;
}

export type SubmissionLine = {
    id: number;
    name: string;
    sku: number | null;
    mr: number | null;
    fr: number | null;
    delb_rate: number | null;
    sale: number | null;
    amount: number | null;
    ordering: string | null;
};

export async function fetchSubmissionLines(submissionId: number): Promise<SubmissionLine[]> {
    const { data, error } = await supabase
        .from('submission_lines')
        .select('id, name, sku, mr, fr, delb_rate, sale, amount, ordering')
        .eq('submission_id', submissionId);
    if (error) throw error;
    return data;
}

export async function upsertSubmissionLineFull(
    submissionId: number,
    line: { name: string; sku?: number; mr?: number; fr?: number; delb_rate?: number; sale?: number; amount?: number; ordering?: string | null }
): Promise<void> {
    const { data: existing } = await supabase
        .from('submission_lines')
        .select('id')
        .eq('submission_id', submissionId)
        .eq('name', line.name)
        .maybeSingle();

    const payload = {
        sku: line.sku ?? null,
        mr: line.mr ?? null,
        fr: line.fr ?? null,
        delb_rate: line.delb_rate ?? null,
        sale: line.sale ?? null,
        amount: line.amount ?? null,
        ordering: line.ordering ?? null,
        submission_id: submissionId,
        name: line.name
    };

    if (existing) {
        const { error } = await supabase
            .from('submission_lines')
            .update(payload)
            .eq('id', existing.id);
        if (error) throw error;
    } else {
        const { error } = await supabase
            .from('submission_lines')
            .insert(payload);
        if (error) throw error;
    }
}

export async function updateSubmissionTotals(
    id: number,
    totals: { sku: number; mr: number; fr: number; sale: number; amount: number }
): Promise<void> {
    const { error } = await supabase
        .from('submissions')
        .update({
            total_sku: totals.sku,
            total_mr: totals.mr,
            total_fr: totals.fr,
            total_sale: totals.sale,
            total_amount: totals.amount
        })
        .eq('id', id);
    if (error) throw error;
}

export type TotalsRow = {
    name: string;
    t_sku: number;
    t_mr: number;
    t_fr: number;
    t_sale: number;
    amount: number;
};

// Complex aggregation - harder in Supabase JS without Views.
// Recommendation: Create a VIEW in Supabase `submission_totals_view`
// But for now, I will perform client-side aggregation to avoid SQL migrations dependency.
export async function fetchApprovedTotalsBySku(forDate?: string | null): Promise<TotalsRow[]> {
    let query = supabase
        .from('submission_lines')
        .select(`
           name, sku, mr, fr, sale, amount,
           submissions!inner ( status, for_date )
       `)
        .eq('submissions.status', 'approved');

    if (forDate) {
        query = query.eq('submissions.for_date', forDate);
    }

    const { data, error } = await query;
    if (error) throw error;

    const map = new Map<string, TotalsRow>();

    data.forEach((row: any) => {
        const name = row.name;
        const current = map.get(name) || {
            name, t_sku: 0, t_mr: 0, t_fr: 0, t_sale: 0, amount: 0
        };

        current.t_sku += Number(row.sku || 0);
        current.t_mr += Number(row.mr || 0);
        current.t_fr += Number(row.fr || 0);
        current.t_sale += Number(row.sale || 0);
        current.amount += Number(row.amount || 0);

        map.set(name, current);
    });

    return Array.from(map.values());
}

export async function fetchSubmissionsInRange(
    startIso: string,
    endIso: string
): Promise<Array<any>> {
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            *,
            users ( location, username )
        `)
        .gte('for_date', startIso)
        .lte('for_date', endIso)
        .order('for_date');

    if (error) throw error;

    return data.map((s: any) => ({
        ...s,
        worker: s.users?.location || s.users?.username
    })).sort((a: any, b: any) => {
        if (a.for_date !== b.for_date) return 0;
        return (a.worker || '').localeCompare(b.worker || '');
    });
}

export async function fetchTodaySubmissionStatus(forDate: string): Promise<Array<{ id: number; worker: string; submitted: number }>> {
    // Get all workers
    const { data: workers } = await supabase.from('users').select('id, location, username').eq('role', 'worker');
    if (!workers) return [];

    // Get all submissions for today
    const { data: submissions } = await supabase.from('submissions').select('user_id').eq('for_date', forDate);
    const submittedSet = new Set(submissions?.map((s: any) => s.user_id));

    return workers.map((u: any) => ({
        id: u.id,
        worker: u.location || u.username,
        submitted: submittedSet.has(u.id) ? 1 : 0
    })).sort((a, b) => a.worker.localeCompare(b.worker));
}

export async function clearPendingSubmissions(forDate?: string | null): Promise<void> {
    let query = supabase.from('submissions').delete().eq('status', 'pending');
    if (forDate) {
        query = query.eq('for_date', forDate);
    }
    // Delete cascades to lines automatically if FK is set up with ON DELETE CASCADE (Assumed in Postgres schema plan)
    const { error } = await query;
    if (error) throw error;
}

export async function fetchDetailedSubmissionForApproval(
    submissionId: number
): Promise<Array<{
    sku_name: string;
    mrp: number;
    aw_rate: number;
    retail_rate: number;
    db_rate: number;
    shop_com: number;
    db_com: number;
    self: number;
    sku: number;
    mr: number;
    fr: number;
    sale: number;
    mr_value: number;
    fr_value: number;
    sale_amount: number;
    percentage: number;
}>> {
    // 1. Get Submission info
    const { data: sub } = await supabase.from('submissions').select('user_id').eq('id', submissionId).single();
    if (!sub) return [];

    // 2. Get Rates, Lines, Sequence
    const { data: lines } = await supabase.from('submission_lines').select('*').eq('submission_id', submissionId);
    const { data: rates } = await supabase.from('worker_rates').select('*').eq('worker_id', sub.user_id);
    const { data: seqData } = await supabase.from('sku_sequence').select('*').order('seq');

    const ratesMap = new Map();
    rates?.forEach((r: any) => ratesMap.set(r.name, r));

    const seqMap = new Map();
    seqData?.forEach((s: any) => seqMap.set(s.name, s.seq));

    // 3. Join in memory
    const result = (lines || []).map((line: any) => {
        const rate = ratesMap.get(line.name) || {};
        const mrp = rate.mrp || 0;
        const aw_rate = rate.aw_rate || 0;
        const retail_rate = rate.delb_rate || 0; // delb used as retail in local code
        const db_rate = rate.db_rate || 0;

        const sku = Number(line.sku || 0);
        const mr = Number(line.mr || 0);

        // Match Formula: (MR Value * 100) / Amount
        // MR Value = MR * DB Rate
        const mrValue = mr * db_rate;
        const lineAmount = line.amount || 0; // The stored 'amount' from worker submission

        // Calculate DB Commission Value = DB Com Rate * Sale
        // db_com (rate) is (retail_rate - db_rate)
        const dbComRate = Number((retail_rate - db_rate).toFixed(2));
        const sale = line.sale || 0;
        const dbCommValue = Number((dbComRate * sale).toFixed(2));

        // Calculate Self Value = Self Rate * Sale
        // Self Rate = (db_rate - aw_rate)
        const selfRate = Number((db_rate - aw_rate).toFixed(2));
        const selfCommValue = Number((selfRate * sale).toFixed(2));

        let percentage = 0;
        if (lineAmount !== 0) {
            percentage = Number(((mrValue * 100.0) / lineAmount).toFixed(2));
        }

        return {
            sku_name: line.name,
            mrp,
            aw_rate,
            retail_rate,
            db_rate,
            shop_com: Number((mrp - retail_rate).toFixed(2)),
            db_com: dbComRate,
            self: selfRate,
            sku,
            mr,
            fr: line.fr || 0,
            sale: sale,
            mr_value: Number((mr * db_rate).toFixed(2)),
            fr_value: Number(((line.fr || 0) * db_rate).toFixed(2)),
            sale_amount: line.amount || 0,
            db_comm_value: dbCommValue,
            self_comm_value: selfCommValue,
            percentage,
            order_qty: line.ordering || '',
            _seq: seqMap.get(line.name) ?? 9999
        };
    });

    return result.sort((a: any, b: any) => {
        if (a._seq !== b._seq) return a._seq - b._seq;
        return a.sku_name.localeCompare(b.sku_name);
    });
}

export async function expireOldPending(beforeDateIso: string): Promise<void> {
    const { error } = await supabase
        .from('submissions')
        .delete()
        .eq('status', 'pending')
        .lt('for_date', beforeDateIso);
    if (error) throw error;
}

export type MrRankingRow = {
    user_id: number;
    worker: string;
    mr_total: number;
    sku_total: number;
    mr_percent: number;
};

export async function fetchMrRanking(forDate?: string | null): Promise<MrRankingRow[]> {
    let query = supabase
        .from('submission_lines')
        .select(`
           sku, mr,
           submissions!inner ( user_id, status, for_date, users ( location, username ) )
       `)
        .eq('submissions.status', 'approved');

    if (forDate) {
        query = query.eq('submissions.for_date', forDate);
    }

    const { data, error } = await query;
    if (error) throw error;

    const map = new Map<number, { user_id: number, worker: string, mr: number, sku: number }>();

    data.forEach((row: any) => {
        const uid = row.submissions.user_id;
        const u = row.submissions.users;
        const worker = u.location || u.username;

        const current = map.get(uid) || { user_id: uid, worker, mr: 0, sku: 0 };
        current.mr += Number(row.mr || 0);
        current.sku += Number(row.sku || 0);
        map.set(uid, current);
    });

    return Array.from(map.values()).map(item => ({
        user_id: item.user_id,
        worker: item.worker,
        mr_total: item.mr,
        sku_total: item.sku,
        mr_percent: item.sku === 0 ? 0 : (item.mr / item.sku) * 100
    })).sort((a, b) => a.mr_percent - b.mr_percent);
}

export async function upsertOrderTotal(
    forDate: string,
    name: string,
    totalQty: number,
    carryover: number
): Promise<void> {


    const { error } = await supabase
        .from('order_totals')
        .upsert({
            date: forDate,
            name,
            total_qty: totalQty,
            carryover
        }, { onConflict: 'date, name' });

    if (error) throw error;
}

export async function getCarryoverForDate(forDate: string): Promise<Record<string, number>> {
    const prev = new Date(forDate);
    prev.setDate(prev.getDate() - 1);
    const y = prev.toISOString().slice(0, 10);

    const { data } = await supabase
        .from('order_totals')
        .select('name, carryover')
        .eq('date', y);

    const map: Record<string, number> = {};
    if (data) {
        data.forEach((r: any) => { map[r.name] = Number(r.carryover) || 0; });
    }
    return map;
}

export async function fetchOrderTotalsByDate(forDate: string): Promise<Record<string, number>> {
    const { data } = await supabase
        .from('order_totals')
        .select('name, total_qty')
        .eq('date', forDate);

    const map: Record<string, number> = {};
    if (data) {
        data.forEach((r: any) => { map[r.name] = Number(r.total_qty) || 0; });
    }
    return map;
}

export async function getYesterdayRemarkPlusData(): Promise<Record<string, number>> {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayDate = yesterday.toISOString().slice(0, 10);

    const { data } = await supabase
        .from('remark_plus_data')
        .select('sku_name, plus_data')
        .eq('date', yesterdayDate)
        .gt('plus_data', 0);

    const remarkPlusData: Record<string, number> = {};
    if (data) {
        data.forEach((row: any) => {
            remarkPlusData[row.sku_name] = Number(row.plus_data);
        });
    }
    return remarkPlusData;
}

// Helper: Map user readable location to snake_case column key
function mapLocationToColumnKey(location: string | null | undefined): string | null {
    if (!location) return null;
    const normalizedLocation = location.toLowerCase().trim().replace(/[^a-z0-9]/g, '_');

    // Direct matches first
    if (LOCATION_COLUMNS.includes(normalizedLocation)) return normalizedLocation;

    const locationMap: Record<string, string> = {
        'prabhadevi_1': 'prabhadevi_1',
        'prabhadevi1': 'prabhadevi_1',
        'prabhadevi_2': 'prabhadevi_2',
        'prabhadevi2': 'prabhadevi_2',
        'parel': 'parel',
        'saat_rasta': 'saat_rasta',
        'saatrasta': 'saat_rasta',
        'satrasta': 'saat_rasta', // Common variation
        'sea_face': 'sea_face',
        'seaface': 'sea_face',
        'worli_bdd': 'worli_bdd',
        'worlibdd': 'worli_bdd',
        'worli_bd_d': 'worli_bdd', // Common variation
        'worli_mix': 'worli_mix',
        'worlimix': 'worli_mix',
        'matunga': 'matunga',
        'mahim': 'mahim',
        'koli_wada': 'koli_wada',
        'koliwada': 'koli_wada'
    };
    return locationMap[normalizedLocation] || null;
}

export async function syncWorkerOrdersToAdminTable(
    forDate: string,
    location: string | null | undefined,
    lines: Array<{ name: string; order?: string }>
): Promise<void> {
    if (!location) {
        console.log('[SyncOrders] No location provided, skipping sync');
        return;
    }
    const columnKey = mapLocationToColumnKey(location);
    if (!columnKey) {
        console.log(`[SyncOrders] Could not map location "${location}" to a column key`);
        return;
    }

    console.log(`[SyncOrders] Syncing orders for ${location} (col: ${columnKey}) on ${forDate}`);

    for (const line of lines) {
        // Parse order value: handle potential non-numeric characters if needed
        const orderStr = String(line.order || '').trim();
        if (!orderStr) continue;

        const orderValue = Number(orderStr);
        if (isNaN(orderValue) || orderValue <= 0) continue;

        // Dynamic column updates in Supabase are tricky. 
        // We will optimistically Insert or Update.

        // 1. Try to find existing
        const { data: existing, error: fetchError } = await supabase
            .from('location_orders')
            .select('id')
            .eq('date', forDate)
            .eq('sku_name', line.name)
            .maybeSingle();




        if (fetchError) {
            console.error('[SyncOrders] Error converting fetch existing:', fetchError);
            continue;
        }

        if (existing) {
            await supabase
                .from('location_orders')
                .update({ [columnKey]: orderValue })
                .eq('id', existing.id);
        } else {
            await supabase
                .from('location_orders')
                .insert({
                    date: forDate,
                    sku_name: line.name,
                    [columnKey]: orderValue
                });
        }

        // 2. Recalculate total for this SKU and update order_totals
        const { data: updatedRow } = await supabase
            .from('location_orders')
            .select('*')
            .eq('date', forDate)
            .eq('sku_name', line.name)
            .single();

        if (updatedRow) {
            const totalQty = LOCATION_COLUMNS.reduce((sum, col) => sum + (Number(updatedRow[col]) || 0), 0);
            await upsertOrderTotal(forDate, line.name, totalQty, 0);
            console.log(`[SyncOrders] Updated order_totals for ${line.name}: ${totalQty}`);
        }
    }
}

export async function fetchLocationOrdersForDate(
    forDate: string
): Promise<Array<{
    sku_name: string;
    prabhadevi_1: number;
    prabhadevi_2: number;
    parel: number;
    saat_rasta: number;
    sea_face: number;
    worli_bdd: number;
    worli_mix: number;
    matunga: number;
    mahim: number;
    koli_wada: number;
    previous_balance: number;
    manual_total_order?: number;
}>> {
    const { data, error } = await supabase
        .from('location_orders')
        .select('*')
        .eq('date', forDate);

    if (error) {
        console.error('[FetchLocationOrders] Error:', error);
    }
    console.log(`[FetchLocationOrders] Raw data for ${forDate}:`, data?.length, 'rows');
    // console.log(JSON.stringify(data, null, 2)); 
    return (data || []) as any;
}

export async function updateLocationOrder(
    forDate: string,
    skuName: string,
    locationColumn: string,
    orderValue: number
): Promise<void> {
    const { data: existing } = await supabase
        .from('location_orders')
        .select('id')
        .eq('date', forDate)
        .eq('sku_name', skuName)
        .maybeSingle();

    if (existing) {
        await supabase
            .from('location_orders')
            .update({ [locationColumn]: orderValue })
            .eq('id', existing.id);
    } else {
        await supabase
            .from('location_orders')
            .insert({
                date: forDate,
                sku_name: skuName,
                [locationColumn]: orderValue
            });
    }
}

export const LOCATION_COLUMNS = [
    'prabhadevi_1', 'prabhadevi_2', 'parel', 'saat_rasta', 'sea_face',
    'worli_bdd', 'worli_mix', 'matunga', 'mahim', 'koli_wada'
];

export async function syncAdminOrdersToWorkerSku(
    forDate: string,
    location: string | null | undefined
): Promise<void> {
    if (!location) return;
    const columnKey = mapLocationToColumnKey(location);
    if (!columnKey) return;

    // 1. Get admin orders for this location
    const { data: adminOrders } = await supabase
        .from('location_orders')
        .select(`sku_name, ${columnKey}`)
        .eq('date', forDate);

    if (!adminOrders || adminOrders.length === 0) return;

    // 2. Get all worker rates for this location (users with same location) -> Actually we need specific worker? 
    // The previous logic wasn't clear on WHICH worker. It seems "Sync Admin Orders" implies 
    // pushing the admin's "Order" column to the worker's "Order" input (which is stored where? In submission lines or loose?)
    // Ah, earlier we saw "order_qty" in submission lines.
    // The logic seems to be: For every worker at this location, find their submission (or create one?) and update the line ordering.
    // ... (This function seems incomplete in my previous view, but I will leave it be for now and just add the new functions below)
}

export async function upsertLocationOrderPreviousBalance(
    forDate: string,
    skuName: string,
    balance: number
): Promise<void> {
    const { data: existing } = await supabase
        .from('location_orders')
        .select('id')
        .eq('date', forDate)
        .eq('sku_name', skuName)
        .maybeSingle();

    if (existing) {
        await supabase
            .from('location_orders')
            .update({ previous_balance: balance })
            .eq('id', existing.id);
    } else {
        await supabase
            .from('location_orders')
            .insert({
                date: forDate,
                sku_name: skuName,
                previous_balance: balance
            });
    }
}

export async function getPendingSubmissionId(userId: number, forDate: string): Promise<number | null> {
    const { data } = await supabase
        .from('submissions')
        .select('id')
        .eq('user_id', userId)
        .eq('for_date', forDate)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    return data?.id ?? null;
}

export async function resetDatabase(keepAdmin: boolean = true): Promise<void> {
    // 1. Submission Lines
    await supabase.from('submission_lines').delete().neq('id', 0);
    // 2. Submissions
    await supabase.from('submissions').delete().neq('id', 0);
    // 3. Worker Rates
    await supabase.from('worker_rates').delete().neq('id', 0);
    // 4. Users (except admin)
    if (keepAdmin) {
        await supabase.from('users').delete().neq('role', 'admin');
    } else {
        await supabase.from('users').delete().neq('id', 0);
    }
}



export async function updateLocationOrderWithSync(
    forDate: string,
    skuName: string,
    location: string,
    quantity: number
): Promise<void> {
    const columnKey = mapLocationToColumnKey(location);
    if (!columnKey) return;

    const date = new Date(forDate);
    const dayOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()];

    const { data: existing } = await supabase
        .from('location_orders')
        .select('id')
        .eq('for_date', forDate)
        .eq('sku_name', skuName)
        .maybeSingle();

    if (existing) {
        await supabase
            .from('location_orders')
            .update({ [columnKey]: quantity, day_of_week: dayOfWeek })
            .eq('id', existing.id);
    } else {
        await supabase
            .from('location_orders')
            .insert({
                for_date: forDate,
                day_of_week: dayOfWeek,
                sku_name: skuName,
                [columnKey]: quantity
            });
    }

    await syncAdminOrdersToWorkerSku(forDate, location);
}

export async function updateLocationTotalOrder(
    forDate: string,
    skuName: string,
    totalOrder: number
): Promise<void> {
    const { data: existing } = await supabase
        .from('location_orders')
        .select('id')
        .eq('date', forDate)
        .eq('sku_name', skuName)
        .maybeSingle();

    if (existing) {
        await supabase
            .from('location_orders')
            .update({ manual_total_order: totalOrder })
            .eq('id', existing.id);
    } else {
        await supabase
            .from('location_orders')
            .insert({
                date: forDate,
                sku_name: skuName,
                manual_total_order: totalOrder
            });
    }
}

export async function getAdminOrdersForLocation(
    forDate: string,
    location: string
): Promise<Record<string, number>> {
    const locationMap: Record<string, string> = {
        'PRABHADEVI 1': 'prabhadevi_1',
        'PRABHADEVI 2': 'prabhadevi_2',
        'PAREL': 'parel',
        'SAAT RASTA': 'saat_rasta',
        'SEA FACE': 'sea_face',
        'WORLI B.D.D': 'worli_bdd',
        'WORLI MIX': 'worli_mix',
        'MATUNGA': 'matunga',
        'MAHIM': 'mahim',
        'KOLI WADA': 'koli_wada'
    };

    const normalizedLoc = location.toUpperCase();
    const columnKey = locationMap[normalizedLoc];
    console.log('[getAdminOrdersForLocation] Input:', { forDate, location, normalizedLoc, resolvedKey: columnKey });

    if (!columnKey) {
        console.warn(`[getAdminOrdersForLocation] Unknown location: ${location} (norm: ${normalizedLoc})`);
        return {};
    }

    const { data, error } = await supabase
        .from('location_orders')
        .select(`sku_name, ${columnKey}`)
        .eq('date', forDate);

    if (error) console.error('[getAdminOrdersForLocation] DB Error:', error);
    console.log('[getAdminOrdersForLocation] Data found:', data?.length);
    // console.log('[getAdminOrdersForLocation] First row:', data?.[0]);

    const result: Record<string, number> = {};
    if (data) {
        data.forEach((row: any) => {
            result[row.sku_name] = row[columnKey] || 0;
        });
    }
    return result;
}

export function getLocationFromColumnKey(columnKey: string): string | null {
    const locationMap: Record<string, string> = {
        'prabhadevi_1': 'PRABHADEVI 1',
        'prabhadevi_2': 'PRABHADEVI 2',
        'parel': 'PAREL',
        'saat_rasta': 'SAAT RASTA',
        'sea_face': 'SEA FACE',
        'worli_bdd': 'WORLI B.D.D',
        'worli_mix': 'WORLI MIX',
        'matunga': 'MATUNGA',
        'mahim': 'MAHIM',
        'koli_wada': 'KOLI WADA'
    };
    return locationMap[columnKey] || null;
}
export async function upsertExtraOrder(
    date: string,
    skuName: string,
    extraOrder: number
): Promise<void> {
    const { error } = await supabase
        .from('extra_orders')
        .upsert({
            date: date,
            sku_name: skuName,
            extra_order: extraOrder
        }, { onConflict: 'date,sku_name' });

    if (error) throw error;
}

export async function upsertRemarkPlusData(
    date: string,
    skuName: string,
    remarkPlusData: number
): Promise<void> {
    const { error } = await supabase
        .from('remark_plus_data')
        .upsert({
            date: date,
            sku_name: skuName,
            plus_data: remarkPlusData
        }, { onConflict: 'date,sku_name' });

    if (error) throw error;
}

export async function fetchDetailedWorkerSubmission(
    userId: number,
    forDate: string
): Promise<{
    id: number;
    total_sku: number;
    total_mr: number;
    total_fr: number;
    total_sale: number;
    total_amount: number;
    cash: number;
    online: number;
    previous_balance: number;
    total_due: number;
    remaining_due: number;
    lines: Array<{
        name: string;
        sku: number | null;
        mr: number | null;
        fr: number | null;
        delb_rate: number | null;
        sale: number | null;
        amount: number | null;
        ordering: string | null;
    }>;
} | null> {
    const { data, error } = await supabase
        .from('submissions')
        .select(`
            id, total_sku, total_mr, total_fr, total_sale, total_amount, 
            cash, online, previous_balance, total_due, remaining_due,
            submission_lines ( name, sku, mr, fr, delb_rate, sale, amount, ordering )
        `)
        .eq('user_id', userId)
        .eq('for_date', forDate)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
        ...data,
        lines: data.submission_lines
    };
}

export async function fetchLastClosingBalance(userId: number, beforeDate: string): Promise<number> {
    const { data } = await supabase
        .from('submissions')
        .select('remaining_due')
        .eq('user_id', userId)
        .lt('for_date', beforeDate)
        .order('for_date', { ascending: false })
        .limit(1)
        .maybeSingle();

    return Number(data?.remaining_due || 0);
}

export async function fetchMasterTableData(forDate: string): Promise<Record<number, Record<string, { sku: number; mr: number; id: number; submission_id: number }>>> {
    // 1. Get all submissions for this date
    const { data: submissions, error: subError } = await supabase
        .from('submissions')
        .select('id, user_id')
        .eq('for_date', forDate);

    if (subError) throw subError;
    if (!submissions || submissions.length === 0) return {};

    const submissionIds = submissions.map(s => s.id);

    // 2. Get all lines for these submissions
    const { data: lines, error: linesError } = await supabase
        .from('submission_lines')
        .select('submission_id, name, sku, mr, id')
        .in('submission_id', submissionIds);

    if (linesError) throw linesError;

    // 3. Structure data: userId -> skuName -> { sku, mr, id, submissionId }
    const result: Record<number, Record<string, { sku: number; mr: number; id: number; submission_id: number }>> = {};

    submissions.forEach(sub => {
        result[sub.user_id] = {};
    });

    lines?.forEach((line: any) => {
        const sub = submissions.find(s => s.id === line.submission_id);
        if (sub) {
            result[sub.user_id][line.name] = {
                sku: line.sku || 0,
                mr: line.mr || 0,
                id: line.id,
                submission_id: line.submission_id
            };
        }
    });

    return result;
}

export async function updateSubmissionLineCell(
    submissionId: number,
    name: string,
    field: 'sku' | 'mr',
    value: number
): Promise<void> {
    // Check if line exists
    const { data: existing, error: fetchError } = await supabase
        .from('submission_lines')
        .select('id')
        .eq('submission_id', submissionId)
        .eq('name', name)
        .maybeSingle();

    if (fetchError) throw fetchError;

    if (existing) {
        // Update
        const { error: updateError } = await supabase
            .from('submission_lines')
            .update({ [field]: value })
            .eq('id', existing.id);
        if (updateError) throw updateError;
    } else {
        // Insert new line
        const { error: insertError } = await supabase
            .from('submission_lines')
            .insert({
                submission_id: submissionId,
                name: name,
                [field]: value
            });
        if (insertError) throw insertError;
    }
}

