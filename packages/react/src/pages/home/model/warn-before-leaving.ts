"use client";

import { useEffect } from "react";
import { guardLeaving } from "#/shared/lib";

/** While `unsaved`, the browser asks before the page is closed or reloaded (`guardLeaving`). */
export function useWarnBeforeLeaving(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    return guardLeaving(() => true);
  }, [unsaved]);
}
