import type { Messages } from "../en";
import { size } from "./format";

export const home: Messages["home"] = {
  headline: "Dán ở đây. Mở ở bất kỳ đâu.",
  intro:
    "Bộ nhớ tạm giữa các thiết bị của bạn và những người bạn làm việc cùng. Đừng để đoạn mã, tệp và thông tin bí mật nằm lại trong lịch sử chat.",
  steps: {
    title: "Cách dùng",
    items: [
      { title: "Dán", body: "Gõ hoặc dán văn bản, hoặc thả tệp và ảnh chụp màn hình vào." },
      { title: "Chia sẻ link", body: "Sao chép link, hoặc quét mã QR bằng thiết bị khác." },
      {
        title: "Mở ở bất kỳ đâu",
        body: "Mọi thiết bị đang mở đều đồng bộ cho đến khi clip hết hạn.",
      },
    ],
  },
  create: {
    label: "Văn bản cần chia sẻ",
    placeholder: "Dán văn bản hoặc ảnh chụp màn hình để chia sẻ…",
    tooLarge: (maxBytes: number) =>
      `Văn bản của bạn vượt quá ${size(maxBytes)}. Hãy rút gọn, hoặc chuyển nó vào một tệp.`,
    attached: "Tệp đính kèm",
    remove: (name: string) => `Bỏ ${name}`,
    options: "Tuỳ chọn",
    expires: "Hết hạn",
    unused: (days: number) => `sau ${days} ngày không dùng`,
    after: (span: string) => `sau ${span}`,
    expiresAfter: (span: string) => `Hết hạn sau ${span}`,
    passphraseSet: "Có mật khẩu",
    passphrase: "Mật khẩu (không bắt buộc)",
    secretLink: "Link bí mật",
    secretLinkHint: "Mã hoá bằng một khoá nằm trong link của clip: chỉ link đầy đủ mới mở được.",
    create: "Tạo clip",
    creating: "Đang tạo…",
    retrying: "Máy chủ chưa tạo xong clip. Đang thử lại…",
    hint: (files: number, eachLimit: string) =>
      `Dán hoặc thả tệp vào để đính kèm (tối đa ${files} tệp, mỗi tệp ${eachLimit}). Mẹo: nhấn Ctrl/⌘ + Enter.`,
  },
  open: {
    label: "Mở theo tên",
    open: "Mở",
    hint: "Chữ cái, số và dấu gạch ngang. Nếu clip chưa có, bạn sẽ tạo nó.",
    invalid: "Hãy dùng chữ cái, số và dấu gạch ngang.",
    opens: "Mở {name}",
    opensShort: "Mở {name}. Tên ngắn rất dễ đoán: ai thử tên này cũng đọc được clip.",
  },
};
