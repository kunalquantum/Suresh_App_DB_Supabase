import { supabase } from '../db/supabase';

export async function getWorkerRates(workerId: number): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('worker_rates')
    .select('name, delb_rate')
    .eq('worker_id', workerId);

  if (error) throw error;

  const map: Record<string, number> = {};
  data?.forEach((r: any) => { map[r.name] = Number(r.delb_rate) || 0; });
  return map;
}

export async function setWorkerRate(workerId: number, name: string, rate: number): Promise<void> {
  const { error } = await supabase
    .from('worker_rates')
    .upsert(
      { worker_id: workerId, name, delb_rate: rate },
      { onConflict: 'worker_id, name' }
    );
  if (error) throw error;
}

export async function setWorkerDbRate(workerId: number, name: string, dbRate: number): Promise<void> {
  const { error } = await supabase
    .from('worker_rates')
    .upsert(
      { worker_id: workerId, name, db_rate: dbRate },
      { onConflict: 'worker_id, name' }
    );
  if (error) throw error;
}

export async function getWorkerDbRates(workerId: number): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('worker_rates')
    .select('name, db_rate')
    .eq('worker_id', workerId);

  if (error) throw error;

  const map: Record<string, number> = {};
  data?.forEach((r: any) => {
    const rate = r.db_rate !== null && r.db_rate !== undefined ? Number(r.db_rate) : 0;
    map[r.name] = isNaN(rate) ? 0 : rate;
  });
  console.log(`[getWorkerDbRates] Loaded ${Object.keys(map).length} rates for worker ${workerId}:`, map);
  return map;
}

export async function setWorkerMrp(workerId: number, name: string, mrp: number): Promise<void> {
  const { error } = await supabase
    .from('worker_rates')
    .upsert(
      { worker_id: workerId, name, mrp },
      { onConflict: 'worker_id, name' }
    );
  if (error) throw error;
}

export async function getWorkerMrp(workerId: number): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('worker_rates')
    .select('name, mrp')
    .eq('worker_id', workerId);

  if (error) throw error;

  const map: Record<string, number> = {};
  data?.forEach((r: any) => {
    const val = r.mrp !== null && r.mrp !== undefined ? Number(r.mrp) : 0;
    map[r.name] = isNaN(val) ? 0 : val;
  });
  return map;
}

export async function setWorkerAwRate(workerId: number, name: string, awRate: number): Promise<void> {
  const { error } = await supabase
    .from('worker_rates')
    .upsert(
      { worker_id: workerId, name, aw_rate: awRate },
      { onConflict: 'worker_id, name' }
    );
  if (error) throw error;
}

export async function getWorkerAwRates(workerId: number): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('worker_rates')
    .select('name, aw_rate')
    .eq('worker_id', workerId);

  if (error) throw error;

  const map: Record<string, number> = {};
  data?.forEach((r: any) => {
    const val = r.aw_rate !== null && r.aw_rate !== undefined ? Number(r.aw_rate) : 0;
    map[r.name] = isNaN(val) ? 0 : val;
  });
  return map;
}

// Apply rates to all workers, but only if they don't already have a specific rate
export async function applyRateToAllWorkers(workerIds: number[], name: string, rate: number, preserveExisting: boolean = true): Promise<void> {
  // Optimization: Parallel requests possible but keeping it sequential to verify logic
  for (const workerId of workerIds) {
    if (preserveExisting) {
      const { data: existing } = await supabase
        .from('worker_rates')
        .select('delb_rate')
        .eq('worker_id', workerId)
        .eq('name', name);

      // Only apply if no existing rate. Note: Supabase returns [] if not found
      if (!existing || existing.length === 0) {
        await setWorkerRate(workerId, name, rate);
      }
    } else {
      await setWorkerRate(workerId, name, rate);
    }
  }
}

export async function applyDbRateToAllWorkers(workerIds: number[], name: string, dbRate: number, preserveExisting: boolean = true): Promise<void> {
  for (const workerId of workerIds) {
    if (preserveExisting) {
      const { data: existing } = await supabase
        .from('worker_rates')
        .select('db_rate')
        .eq('worker_id', workerId)
        .eq('name', name);

      if (!existing || existing.length === 0 || existing[0].db_rate === null || existing[0].db_rate === 0) {
        await setWorkerDbRate(workerId, name, dbRate);
      }
    } else {
      await setWorkerDbRate(workerId, name, dbRate);
    }
  }
}

export async function applyMrpToAllWorkers(workerIds: number[], name: string, mrp: number, preserveExisting: boolean = true): Promise<void> {
  for (const workerId of workerIds) {
    if (preserveExisting) {
      const { data: existing } = await supabase
        .from('worker_rates')
        .select('mrp')
        .eq('worker_id', workerId)
        .eq('name', name);

      if (!existing || existing.length === 0 || existing[0].mrp === null || existing[0].mrp === 0) {
        await setWorkerMrp(workerId, name, mrp);
      }
    } else {
      await setWorkerMrp(workerId, name, mrp);
    }
  }
}

export async function applyAwRateToAllWorkers(workerIds: number[], name: string, awRate: number, preserveExisting: boolean = true): Promise<void> {
  for (const workerId of workerIds) {
    if (preserveExisting) {
      const { data: existing } = await supabase
        .from('worker_rates')
        .select('aw_rate')
        .eq('worker_id', workerId)
        .eq('name', name);

      if (!existing || existing.length === 0 || existing[0].aw_rate === null || existing[0].aw_rate === 0) {
        await setWorkerAwRate(workerId, name, awRate);
      }
    } else {
      await setWorkerAwRate(workerId, name, awRate);
    }
  }
}

export async function getSkuSequence(): Promise<Array<{ name: string; seq: number }>> {
  const { data, error } = await supabase.from('sku_sequence').select('name, seq').order('seq', { ascending: true });
  if (error) throw error;
  return data;
}

export async function setSkuSequence(name: string, seq: number): Promise<void> {
  const { error } = await supabase
    .from('sku_sequence')
    .upsert({ name, seq }, { onConflict: 'name' });
  if (error) throw error;
}

export async function cleanupSkuNames(): Promise<void> {
  // Define mapping and removal lists
  const skuNameMapping: Record<string, string> = {
    'BR200': 'BR 200',
    'MG200': 'MG 200'
  };

  const skuNamesToRemove = [
    'VV 250',
    'VV 450',
    'VV350',
    'AT 400',
    'BUM70',
    'AK',
    'MK',
    'BUR200',
    'BUR190',
    'PAV250',
    'GAP300',
    'B.BRW250',
    'V450',
    'CHD50',
    'MP150',
    'W D/DRY'
  ];

  // Manual cleanup - no transactions.

  // 1. Rename logic
  for (const [oldName, newName] of Object.entries(skuNameMapping)) {
    const { data: existingOld } = await supabase.from('sku_sequence').select('seq').eq('name', oldName).maybeSingle();
    if (existingOld) {
      // Check if new exists
      const { data: existingNew } = await supabase.from('sku_sequence').select('seq').eq('name', newName).maybeSingle();
      if (existingNew) {
        if (existingOld.seq > existingNew.seq) {
          // Delete new, rename old? No, new name exists, so we keep new and update sequence?
          // Original logic: "UPDATE sku_sequence SET name = new WHERE name = old"
          // But "new" already exists, so update will fail on Unique constraint.
          // Logic was:
          // If both exist: 
          //   if oldSeq > newSeq: update new -> old? wait. `UPDATE sku_sequence SET name = ? WHERE name = ?`
          //   If new exists, UPDATE fails. So we must DELETE old and UPDATE new?

          // Simplified interpretation: Just ensure New Name exists and Old Name is gone.
          await supabase.from('sku_sequence').delete().eq('name', oldName);
          // Assuming newName is correct.
        } else {
          await supabase.from('sku_sequence').delete().eq('name', oldName);
        }
      } else {
        // Rename: Update name
        await supabase.from('sku_sequence').update({ name: newName }).eq('name', oldName);
      }
    }
  }

  // 2. Remove unwanted
  if (skuNamesToRemove.length > 0) {
    await supabase.from('sku_sequence').delete().in('name', skuNamesToRemove);
    await supabase.from('worker_rates').delete().in('name', skuNamesToRemove);
    await supabase.from('main_table_data').delete().in('sku_name', skuNamesToRemove);
    await supabase.from('order_totals').delete().in('name', skuNamesToRemove);
    await supabase.from('extra_orders').delete().in('sku_name', skuNamesToRemove);
    await supabase.from('remark_plus_data').delete().in('sku_name', skuNamesToRemove);
    await supabase.from('submission_lines').delete().in('name', skuNamesToRemove);
  }

  // 3. Rename in other tables (Updates)
  for (const [oldName, newName] of Object.entries(skuNameMapping)) {
    await supabase.from('worker_rates').update({ name: newName }).eq('name', oldName);
    await supabase.from('main_table_data').update({ sku_name: newName }).eq('sku_name', oldName);
    await supabase.from('order_totals').update({ name: newName }).eq('name', oldName);
    await supabase.from('extra_orders').update({ sku_name: newName }).eq('sku_name', oldName);
    await supabase.from('remark_plus_data').update({ sku_name: newName }).eq('sku_name', oldName);
    await supabase.from('submission_lines').update({ name: newName }).eq('name', oldName);
  }
}
