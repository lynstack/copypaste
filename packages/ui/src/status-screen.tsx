"use client";

import {
  StatusScreen as GomStatusScreen,
  type StatusScreenProps,
} from "@lynstack/gom-react/status-screen";
import type { ReactNode } from "react";

/** gom's StatusScreen in the middle of the whole page: not found, gone, sealed, locked, failed. */
export function StatusScreen({
  icon,
  title,
  titleId,
  description,
  descriptionId,
  ...props
}: Omit<StatusScreenProps, "icon"> & {
  /** Decorative: the title says what happened. */
  icon: ReactNode;
  /** Ids of its words, for a field among the actions that they describe. */
  titleId?: string;
  descriptionId?: string;
}) {
  return (
    <main className="flex flex-1 flex-col">
      <GomStatusScreen
        {...props}
        icon={<span className="flex [&>svg]:size-6">{icon}</span>}
        title={<span id={titleId}>{title}</span>}
        description={description && <span id={descriptionId}>{description}</span>}
      />
    </main>
  );
}
