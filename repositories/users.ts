import * as Crypto from 'expo-crypto';
import { supabase } from '../db/supabase';

export type UserRole = 'worker' | 'supervisor' | 'admin';

export type User = {
    id: number;
    username: string;
    password_hash: string;
    password?: string | null;
    role: UserRole;
    location: string | null;
    created_at: number;
    last_login?: number | null;
};

export async function hashPassword(password: string): Promise<string> {
    return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, password);
}

export async function createUser(
    params: { username: string; password: string; role: UserRole; location?: string }
): Promise<void> {
    const { username, password, role, location } = params;
    if (!username.trim()) {
        throw new Error('Username is required');
    }
    if (!['worker', 'supervisor', 'admin'].includes(role)) {
        throw new Error('Invalid role');
    }
    const password_hash = await hashPassword(password);

    const { error } = await supabase.from('users').insert({
        username: username.trim(),
        password_hash,
        role,
        location: role === 'worker' ? (location ?? null) : null
    });

    if (error) throw error;
}

export async function getUserByUsername(username: string): Promise<User | null> {
    const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('username', username)
        .maybeSingle(); // Use maybeSingle to return null if not found

    if (error) throw error;
    if (!data) return null;

    // Map Postgres date to timestamp if needed, or keep as string. 
    // The type User expects created_at: number (unix timestamp).
    // Supabase returns ISO string for timestamptz.
    // If the schema was just replicated, created_at might be ISO. 
    // Let's coerce it to number for compatibility.
    return {
        ...data,
        created_at: new Date(data.created_at).getTime()
    } as User;
}

export async function authenticate(
    username: string,
    password: string
): Promise<User | null> {
    const user = await getUserByUsername(username);
    if (!user) return null;
    const hash = await hashPassword(password);
    if (user.password_hash === hash) {
        // Fire and forget update last_login
        supabase.from('users').update({ last_login: new Date() }).eq('id', user.id).then();
        return user;
    }
    return null;
}

export async function getWorkers(): Promise<Array<{ id: number; label: string }>> {
    const { data, error } = await supabase
        .from('users')
        .select('id, location, username')
        .eq('role', 'worker');

    if (error) throw error;

    const rows = data.map((u: any) => ({
        id: u.id,
        label: u.location || u.username
    }));

    // Define the desired sequence for workers
    const workerSequence = [
        'prabhadevi 1',
        'prabhadevi 2',
        'parel',
        'saat rasta',
        'sea face',
        'worli bdd',
        'worli mix',
        'matunga',
        'mahim',
        'koliwada',
        'Mix'
    ];

    // Create a map for quick lookup of sequence index
    const sequenceMap = new Map<string, number>();
    workerSequence.forEach((name, index) => {
        sequenceMap.set(name.toLowerCase(), index);
    });

    // Sort workers based on the predefined sequence
    const sorted = rows.sort((a: { label: string }, b: { label: string }) => {
        const aLabel = a.label.trim().toLowerCase();
        const bLabel = b.label.trim().toLowerCase();

        const aIndex = sequenceMap.get(aLabel);
        const bIndex = sequenceMap.get(bLabel);

        // If both are in the sequence, sort by their index
        if (aIndex !== undefined && bIndex !== undefined) {
            return aIndex - bIndex;
        }
        // If only a is in the sequence, it comes first
        if (aIndex !== undefined) {
            return -1;
        }
        // If only b is in the sequence, it comes first
        if (bIndex !== undefined) {
            return 1;
        }
        // If neither is in the sequence, sort alphabetically
        return aLabel.localeCompare(bLabel);
    });

    return sorted;
}

export async function getWorkerDetails(): Promise<Array<{ id: number; username: string; location: string | null }>> {
    const { data, error } = await supabase
        .from('users')
        .select('id, username, location')
        .eq('role', 'worker')
        .order('location', { ascending: true, nullsFirst: false });

    if (error) throw error;
    // Client-side sort fallback if needed, but DB sort is better. 
    // The original SQL was ORDER BY COALESCE(location, username). 
    // Supabase/Postgres: order by location, username works too.
    return data;
}

export async function updateUserLocation(id: number, location: string | null): Promise<void> {
    const { error } = await supabase
        .from('users')
        .update({ location: location ?? null })
        .eq('id', id);
    if (error) throw error;
}

export async function deleteUser(id: number): Promise<void> {
    const { error } = await supabase.from('users').delete().eq('id', id);
    if (error) throw error;
}

export async function getAllUsers(): Promise<User[]> {
    const { data, error } = await supabase.from('users').select('id, username, password_hash, role, location, created_at').order('id');
    if (error) throw error;
    return data.map((u: any) => ({ ...u, created_at: new Date(u.created_at).getTime() }));
}

export async function deleteAllUsers(): Promise<void> {
    const { error } = await supabase.from('users').delete().neq('id', 0); // Delete all rows. neq id 0 is a hack to allow delete without where if safe updates on.
    if (error) throw error;
}


