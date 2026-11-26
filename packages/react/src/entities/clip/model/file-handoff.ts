"use client";

// In-memory handoff of files from the home page to the new clip's page; a reload drops them.
const pending = new Map<string, File[]>();

/** Queues files for the clip page to upload once it opens. */
export function handOffFiles(slug: string, files: File[]) {
  if (files.length > 0) pending.set(slug, files);
}

/** Returns (once) the files handed off for this clip. */
export function takeHandedOffFiles(slug: string): File[] {
  const files = pending.get(slug) ?? [];
  pending.delete(slug);
  return files;
}
