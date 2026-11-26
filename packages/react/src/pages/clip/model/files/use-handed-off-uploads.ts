"use client";

import { useEffect, useEffectEvent } from "react";
import { takeHandedOffFiles } from "#/entities/clip";

/**
 * Uploads the files attached on the home page through `uploadFiles` as soon as the new clip
 * `slug` is open (`clipOpen`), once: taking them clears them.
 */
export function useHandedOffUploads(
  slug: string,
  clipOpen: boolean,
  uploadFiles: (files: File[]) => Promise<boolean>,
) {
  const uploadHandedOff = useEffectEvent(() => {
    const handedOff = takeHandedOffFiles(slug);
    if (handedOff.length > 0) void uploadFiles(handedOff);
  });
  useEffect(() => {
    if (clipOpen) uploadHandedOff();
  }, [clipOpen]);
}
