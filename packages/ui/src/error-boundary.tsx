"use client";

import { Component, type ReactNode } from "react";

type Props = {
  /** What shows instead of `children` once they threw; `retry` renders them again. */
  fallback: (retry: () => void) => ReactNode;
  /** Told each error `children` threw, once React has caught it. */
  onError?: (error: unknown) => void;
  children: ReactNode;
};

/** Shows `fallback` when `children` fail to render, until it retries them. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
  }

  retry = () => this.setState({ failed: false });

  render() {
    return this.state.failed ? this.props.fallback(this.retry) : this.props.children;
  }
}
