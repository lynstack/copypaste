import { createContext } from "react";

/**
 * Gives the page the element its notices show in while the clip's sheet is open (null: none, the
 * notices over the page): the sheet, a modal, keeps focus and screen readers in it, and covers
 * the page. A page without a sheet gives none.
 */
export const NoticeHostContext = createContext<(host: HTMLElement | null) => void>(() => {});
