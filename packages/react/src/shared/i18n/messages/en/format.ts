import { formatSize } from "../../format-size";

export const size = (bytes: number) => formatSize(bytes, "en");
/** `n` of `unit`, the unit plural but for one: "1 day", "3 days". */
export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
export const list = (items: string[]) => new Intl.ListFormat("en").format(items);
