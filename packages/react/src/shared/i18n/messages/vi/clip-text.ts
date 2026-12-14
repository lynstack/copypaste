import type { Messages } from "../en";
import { size } from "./format";

export const text: Messages["clip"]["text"] = {
  tooLarge: (maxBytes: number, files: boolean) =>
    files
      ? `Văn bản của bạn vượt quá ${size(maxBytes)}, nên chưa được lưu. Hãy rút gọn, hoặc chuyển nó vào một tệp.`
      : `Văn bản của bạn vượt quá ${size(maxBytes)}, nên chưa được lưu. Hãy rút gọn.`,
  moving: "Đang chuyển văn bản vào tệp…",
  placeholder: (files: boolean): string =>
    files
      ? "Gõ hoặc dán vào đây. Ảnh chụp màn hình và văn bản quá dài được đính kèm thành tệp."
      : "Gõ hoặc dán vào đây.",
  label: "Nội dung clip",
  characters: (count: string) => `${count} ký tự`,
  copy: "Sao chép văn bản",
  openLink: (site: string) => `Mở ${site}`,
  view: "Cách hiển thị",
  formatted: "Có định dạng",
  raw: "Văn bản gốc",
  formatting: "Định dạng chữ",
  /** Each format's name, as its button reads. */
  formats: {
    bold: "Đậm",
    italic: "Nghiêng",
    strike: "Gạch ngang",
    code: "Mã trong dòng",
    heading: "Tiêu đề",
    quote: "Trích dẫn",
    bulletList: "Danh sách gạch đầu dòng",
    orderedList: "Danh sách đánh số",
    taskList: "Danh sách việc cần làm",
    link: "Liên kết",
    codeBlock: "Khối mã",
  },
};
