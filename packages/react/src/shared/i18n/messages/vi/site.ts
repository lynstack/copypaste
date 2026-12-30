import { minuteSpan, type SpanUnit } from "../../minute-span";
import type { Messages } from "../en";
import { size, list } from "./format";

const UNITS: Record<SpanUnit, string> = { day: "ngày", hour: "giờ", minute: "phút" };

export const language: Messages["language"] = {
  name: "Tiếng Việt",
  code: "VI",
};

export const site: Messages["site"] = {
  title: (name: string, files: boolean): string =>
    files
      ? `${name}: clipboard online, chia sẻ văn bản và tệp giữa các thiết bị`
      : `${name}: clipboard online, chia sẻ văn bản giữa các thiết bị`,
  description:
    "Bộ nhớ tạm trực tuyến. Dán văn bản, nhận một link riêng, mở trên thiết bị bất kỳ. Mã hoá ngay trong trình duyệt, đọc xong tự huỷ, tự xoá khi hết hạn. Không cần tài khoản.",
  newClip: "Clip mới",
  languageMenu: "Ngôn ngữ",
  languageButton: (code: string, name: string) => `${code} · Ngôn ngữ: ${name}`,
  menu: "Tuỳ chọn",
  openClip: {
    label: "Mở clip theo tên",
    question: "Đã có tên clip?",
    search: "Mở clip theo tên",
    open: "Mở",
    hint: "Chữ cái, số và dấu gạch ngang. Nếu clip chưa có, bạn sẽ tạo nó.",
    invalid: "Hãy dùng chữ cái, số và dấu gạch ngang.",
    opens: "Mở {name}",
    opensShort: "Mở {name}. Tên ngắn rất dễ đoán: ai thử tên này cũng đọc được clip.",
  },
  legal: { label: "Pháp lý", privacy: "Quyền riêng tư", terms: "Điều khoản" },
  reportAbuse: {
    button: "Báo lạm dụng",
    title: "Báo lạm dụng hoặc yêu cầu gỡ nội dung",
    how: "Gửi tên clip và điều sai phạm tới địa chỉ này. Chỉ cần tên: đừng gửi passphrase hay link bí mật.",
    copy: "Sao chép",
    openMail: "Mở ứng dụng mail",
    subject: "Báo lạm dụng",
  },
  newVersion: {
    available: "Trang đã có phiên bản mới. Tải lại trang để dùng.",
    reload: "Tải lại",
  },
};

export const theme: Messages["theme"] = {
  label: "Giao diện",
  button: (choice: string) => `Giao diện: ${choice}`,
  light: "Sáng",
  dark: "Tối",
  system: "Theo hệ thống",
};

export const common: Messages["common"] = {
  exampleClipName: "clip-cua-toi",
  copied: "Đã sao chép",
  copyFailed: "Không sao chép được",
  dismiss: "Đóng",
  dismissAll: "Đóng tất cả",
  notices: "Thông báo",
  showPassphrase: "Hiện mật khẩu",
  hidePassphrase: "Ẩn mật khẩu",
  share: "Chia sẻ",
  somethingWrong: "Đã xảy ra lỗi",
  cancel: "Huỷ",
  close: "Đóng",
  retry: "Thử lại",
  tryAgain: "Thử lại",
  createClip: "Tạo clip",
  noFreeName: "Không tìm được tên clip còn trống. Hãy thử lại.",
};

export const errorPage: Messages["errorPage"] = {
  hint: "Hãy thử lại. Nếu vẫn lỗi, hãy tải lại trang.",
};

export const time: Messages["time"] = {
  daysHours: (d: number, h: number) => `${d} ngày ${h} giờ`,
  hoursMinutes: (h: number, m: number) => `${h} giờ ${m} phút`,
  span: (minutes: number) => {
    const { count, unit } = minuteSpan(minutes);
    return `${count} ${UNITS[unit]}`;
  },
  added: (minutes: number) => {
    const { count, unit } = minuteSpan(minutes);
    return `+${count} ${UNITS[unit]}`;
  },
};

export const files: Messages["files"] = {
  skippedEmpty: (names: string[]) => `Đã bỏ qua ${list(names)}: không thể đính kèm tệp rỗng.`,
  skippedTooBig: (names: string[], maxBytes: number) =>
    `Đã bỏ qua ${list(names)}: mỗi tệp tối đa ${size(maxBytes)}.`,
  skippedOverLimit: (count: number, maxFiles: number) =>
    `Mỗi clip chứa tối đa ${maxFiles} tệp, nên ${count} tệp đã bị bỏ qua.`,
  filesOff: "Trang này không nhận tệp.",
};

export const clipCommon: Messages["clipCommon"] = {
  keptWhileUsed: "Đang giữ khi còn dùng",
  shareSeparately: "Hãy gửi mật khẩu riêng, không gửi kèm link.",
  newPassphrase: {
    advice: (characters: number) => `Nên dùng từ ${characters} ký tự trở lên.`,
    short: (characters: number) => `Ngắn, dễ bị đoán. Nên dùng từ ${characters} ký tự.`,
    generate: "Tạo ngẫu nhiên",
    generateAnother: "Tạo cái khác",
    copyNow: "Sao chép ngay: sẽ không hiện lại.",
    copy: "Sao chép",
  },
  moveToFile: "Chuyển văn bản vào tệp",
  sizeOf: (used: string, limit: string) => `${used} / ${limit}`,
  sizeOver: (used: string, limit: string) => `${used}, vượt giới hạn ${limit}`,
  pastedAsFile: (name: string, maxBytes: number) =>
    `Văn bản vừa dán vượt quá ${size(maxBytes)}, nên đã được đính kèm thành ${name}.`,
  movedToFile: (name: string) => `Văn bản đã được chuyển vào ${name}.`,
  burn: {
    label: "Đọc xong tự huỷ",
    hint: "Bị xoá ngay lần đầu có người khác mở.",
  },
};
