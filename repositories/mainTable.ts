import { supabase } from '../db/supabase';

export type MainTableData = {
    sku_name: string;
    jali: number;
    jali_qua: number;
    previous_qua: number;
    total_qua: number;
};

export async function saveMainTableData(
    data: MainTableData
): Promise<void> {
    const { error } = await supabase
        .from('main_table_data')
        .upsert({
            sku_name: data.sku_name,
            jali: data.jali,
            jali_qua: data.jali_qua,
            previous_qua: data.previous_qua,
            total_qua: data.total_qua,
            updated_at: Math.floor(Date.now() / 1000) // unix seconds
        }, { onConflict: 'sku_name' });

    if (error) throw error;
}

export async function loadMainTableData(): Promise<Record<string, MainTableData>> {
    const { data, error } = await supabase
        .from('main_table_data')
        .select('sku_name, jali, jali_qua, previous_qua, total_qua');

    if (error) throw error;

    const dataMap: Record<string, MainTableData> = {};
    if (data) {
        for (const row of data) {
            dataMap[row.sku_name] = {
                sku_name: row.sku_name,
                jali: Number(row.jali) || 0,
                jali_qua: Number(row.jali_qua) || 0,
                previous_qua: Number(row.previous_qua) || 0,
                total_qua: Number(row.total_qua) || 0,
            };
        }
    }

    return dataMap;
}

export async function saveAllMainTableData(
    dataArray: MainTableData[]
): Promise<void> {
    const formatted = dataArray.map(data => ({
        sku_name: data.sku_name,
        jali: data.jali,
        jali_qua: data.jali_qua,
        previous_qua: data.previous_qua,
        total_qua: data.total_qua,
        updated_at: Math.floor(Date.now() / 1000)
    }));

    // upsert supports arrays
    const { error } = await supabase
        .from('main_table_data')
        .upsert(formatted, { onConflict: 'sku_name' });

    if (error) throw error;
}
