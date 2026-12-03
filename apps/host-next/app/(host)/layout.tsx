import type { ReactNode } from "react";

// The host's own pages beside the app's, as a host embedding it has them: the app's routes sit in
// app/copypaste-app, so a host's dynamic segments build and, below a base path, respond.
export default function HostLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
