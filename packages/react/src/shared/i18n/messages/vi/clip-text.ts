import type { Messages } from "../en";
import { size } from "./format";
import { common } from "./site";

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
  /** The choice of how the text shows: formatted (Live Preview), or as typed (Source mode). */
  views: { label: "Cách hiện văn bản", live: "Định dạng", source: "Mã nguồn" },
  hideKeyboard: "Ẩn bàn phím",
  /** The menu that holds the toolbar's last buttons where it has no room for them. */
  moreFormats: "Định dạng khác",
  formatting: "Định dạng chữ",
  editor: {
    Copy: "Sao chép mã",
    Copied: common.copied,
    "Couldn't copy": common.copyFailed,
  },
  /** Each format's name, as its button reads. */
  formats: {
    bold: "Đậm",
    italic: "Nghiêng",
    strike: "Gạch ngang",
    code: "Mã trong dòng",
    quote: "Trích dẫn",
    bulletList: "Danh sách gạch đầu dòng",
    orderedList: "Danh sách đánh số",
    taskList: "Danh sách việc cần làm",
    link: "Liên kết",
    codeBlock: "Khối mã",
  },
  /** The button that sets a heading's level, and the heading of its choices. */
  heading: "Tiêu đề",
  headingLevels: "Cấp tiêu đề",
  /** A heading's level as its choice reads, 0 being text that is no heading. */
  headingLevel: (level: number) => (level === 0 ? "Không tiêu đề" : `Tiêu đề ${level}`),
  /** Each edit's name, as its button reads. */
  edits: {
    undo: "Hoàn tác",
    redo: "Làm lại",
    indent: "Thụt lề mục",
    outdent: "Bỏ thụt lề mục",
  },
  /**
   * A table: the button that inserts one, the menu of what to do in one and its name, the menus
   * of a row's and a column's commands, and each command as its entry reads.
   */
  table: {
    insert: "Chèn bảng",
    menu: "Bảng",
    row: "Hàng",
    column: "Cột",
    commands: {
      rowAbove: "Thêm hàng phía trên",
      rowBelow: "Thêm hàng phía dưới",
      rowUp: "Chuyển hàng lên",
      rowDown: "Chuyển hàng xuống",
      duplicateRow: "Nhân đôi hàng",
      deleteRow: "Xoá hàng",
      columnLeft: "Thêm cột bên trái",
      columnRight: "Thêm cột bên phải",
      columnToLeft: "Chuyển cột sang trái",
      columnToRight: "Chuyển cột sang phải",
      alignLeft: "Căn trái",
      alignCenter: "Căn giữa",
      alignRight: "Căn phải",
      resetAlign: "Bỏ căn lề của cột",
      duplicateColumn: "Nhân đôi cột",
      deleteColumn: "Xoá cột",
      sortAscending: "Sắp xếp theo cột (A đến Z)",
      sortDescending: "Sắp xếp theo cột (Z đến A)",
    },
  },
};
