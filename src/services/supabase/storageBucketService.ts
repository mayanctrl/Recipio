import { supabase } from "@/lib/supabaseClient";

export const RECEIPTS_BUCKET = "receipts";

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

/**
 * Private Supabase Storage helper for the `receipts` bucket.
 * Always stores objects under `${userId}/${receiptId}/${timestamp}_${fileName}` so
 * folder-ownership RLS policies (`(storage.foldername(name))[1] = auth.uid()::text`)
 * strictly isolate every user's receipt files.
 */
export const storageBucketService = {
  async uploadReceiptFile(
    userId: string,
    receiptId: string,
    file: File
  ): Promise<string> {
    const objectPath = `${userId}/${receiptId}/${Date.now()}_${sanitizeFileName(file.name)}`;
    const { error } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .upload(objectPath, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type || undefined,
      });

    if (error) {
      if (/bucket not found/i.test(error.message)) {
        throw new Error(
          `Storage upload failed: Private bucket "${RECEIPTS_BUCKET}" was not found in Supabase Storage. Create a private bucket named "${RECEIPTS_BUCKET}" in Supabase Dashboard -> Storage.`
        );
      }
      if (/row-level security/i.test(error.message) || /accessdenied/i.test(error.message)) {
        throw new Error(
          `Storage upload failed: Permission denied by Storage RLS policies on bucket "${RECEIPTS_BUCKET}". Ensure authenticated users can INSERT into their own user-ID folder.`
        );
      }
      throw new Error(`Storage upload failed: ${error.message}`);
    }
    return objectPath;
  },

  async createSignedReceiptUrl(
    objectPath: string,
    expiresInSeconds = 3600
  ): Promise<string> {
    const { data, error } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .createSignedUrl(objectPath, expiresInSeconds);

    if (error || !data?.signedUrl) {
      throw new Error(`Could not generate signed URL: ${error?.message ?? "Unknown error"}`);
    }
    return data.signedUrl;
  },

  async downloadReceiptBlob(objectPath: string): Promise<Blob> {
    const { data, error } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .download(objectPath);

    if (error || !data) {
      throw new Error(`Storage download failed: ${error?.message ?? "File not found"}`);
    }
    return data;
  },

  async deleteReceiptFile(objectPath: string): Promise<void> {
    if (!objectPath) return;
    const { error } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .remove([objectPath]);

    if (error) {
      throw new Error(`Storage delete failed: ${error.message}`);
    }
  },
};
