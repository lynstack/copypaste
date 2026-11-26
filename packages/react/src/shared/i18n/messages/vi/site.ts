import { SITE_NAME } from "#/shared/config";
import { minuteSpan, type SpanUnit } from "../../minute-span";
import type { Messages } from "../en";
import { size, list } from "./format";

const UNITS: Record<SpanUnit, string> = { day: "ngày", hour: "giờ", minute: "phút" };

export const language: Messages["language"] = {
  name: "Tiếng Việt",
};

export const site: Messages["site"] = {
  title: `${SITE_NAME}: chia sẻ văn bản và tệp giữa các thiết bị`,
  description:
    "Bộ nhớ tạm trực tuyến. Dán văn bản hoặc tệp, nhận một link riêng, mở ở bất kỳ đâu. Clip tự xoá khi hết hạn.",
  newClip: "Clip mới",
  footer: "Clip tự động bị xoá khi hết hạn. Ai có link đều mở được clip.",
  reportAbuse: "Báo lạm dụng hoặc yêu cầu gỡ nội dung:",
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
};

export const clipCommon: Messages["clipCommon"] = {
  keptWhileUsed: "Đang giữ khi còn dùng",
  shareSeparately: "Hãy gửi mật khẩu riêng, không gửi kèm link.",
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
