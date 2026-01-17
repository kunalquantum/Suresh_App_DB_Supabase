import { supabase } from '../db/supabase';

// We assume a bucket named 'assets' exists and is public.
// If not, this might fail unless we can create it or it already exists.
const BUCKET = 'assets';
const FILE_PATH = 'popup_bg.png';

export async function uploadPopupBackground(uri: string): Promise<string | null> {
    try {
        const response = await fetch(uri);
        const blob = await response.blob();

        const { data, error } = await supabase.storage
            .from(BUCKET)
            .upload(FILE_PATH, blob, { upsert: true, contentType: 'image/png' });

        if (error) {
            console.error('Storage upload error:', error);
            throw error;
        }

        const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(FILE_PATH);
        // Append timestamp to force refresh
        return `${publicUrl}?t=${Date.now()}`;
    } catch (e) {
        console.error('Upload failed:', e);
        throw e;
    }
}

export function getPopupBackgroundUrl(): string {
    const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(FILE_PATH);
    return publicUrl;
}
