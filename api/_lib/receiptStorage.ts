function bucketName(): string {
  return process.env.SUPABASE_RECEIPTS_BUCKET || 'receipts'
}

// Best-effort: a storage failure must not block deleting the trip row itself.
export async function deleteTripReceipts(supabase: {
  storage: {
    from: (bucket: string) => {
      list: (prefix: string) => Promise<{ data: { name: string }[] | null; error: unknown }>
      remove: (paths: string[]) => Promise<{ error: unknown }>
    }
  }
}, tripId: string): Promise<void> {
  try {
    const bucket = supabase.storage.from(bucketName())
    const { data } = await bucket.list(tripId)
    const paths = (data ?? []).map(file => `${tripId}/${file.name}`)
    if (paths.length) await bucket.remove(paths)
  } catch {
    // leave orphans rather than failing the trip delete
  }
}

export async function deleteReceiptObject(supabase: {
  storage: {
    from: (bucket: string) => {
      remove: (paths: string[]) => Promise<{ error: unknown }>
    }
  }
}, path: string): Promise<boolean> {
  const { error } = await supabase.storage.from(bucketName()).remove([path])
  return !error
}
