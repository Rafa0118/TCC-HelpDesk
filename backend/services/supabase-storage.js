const { createClient } = require("@supabase/supabase-js");

function createSupabaseStorage({ url, secretKey }) {
  if (!url || !secretKey) {
    throw new Error("Supabase URL and secret key are required.");
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

async function checkSupabaseStorage(storage, bucket) {
  const { data, error } = await storage.storage.getBucket(bucket);
  if (error) throw error;
  if (data?.public !== false) {
    const bucketError = new Error("The configured Supabase Storage bucket must be private.");
    bucketError.code = "BUCKET_NOT_PRIVATE";
    throw bucketError;
  }
}

module.exports = { checkSupabaseStorage, createSupabaseStorage };
