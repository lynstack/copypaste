import { formatSize } from "../../format-size";

export const size = (bytes: number) => formatSize(bytes, "vi");
export const list = (items: string[]) => new Intl.ListFormat("vi").format(items);
