"use client";

import { takeDroppedFiles } from "@lynstack/gom-react/file-drop";
import { useEffect, useEffectEvent, useState, type RefObject } from "react";

/**
 * Files dropped on the element `target` holds go to `onFiles`, always, and those dropped anywhere
 * else on the page nowhere, so the browser never opens a dropped file and leaves the page.
 * `dragging` (files over the element) is set only while `highlight`; `onFiles` decides whether
 * files are taken, a folder among them, which fails as it is read. The element must be there as the
 * caller mounts: without one, every drop is left to the browser.
 */
export function useFileDrop(
  target: RefObject<HTMLElement | null>,
  onFiles: (files: File[]) => void,
  highlight: boolean,
) {
  const [over, setOver] = useState(false);
  const take = useEffectEvent(onFiles);
  useEffect(() => {
    if (!target.current) return;
    return takeDroppedFiles(target.current, {
      multiple: true,
      // The editor prevents a drop of files, to keep them from being read into the text.
      takePrevented: true,
      onDraggingChange: setOver,
      onFilesSelect: (files) => take([...files]),
      onFilesReject: (rejected) => take(rejected.map(({ file }) => file)),
    });
  }, [target]);
  return { dragging: over && highlight };
}
