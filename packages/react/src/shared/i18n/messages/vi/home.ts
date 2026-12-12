import type { Messages } from "../en";
import { size } from "./format";
import type { HostOffers } from "../en/home";

export const home: Messages["home"] = {
  headline: "Clipboard online: dán ở đây, mở ở bất kỳ đâu",
  intro: (files: boolean): string =>
    files
      ? "Chuyển văn bản, ảnh chụp màn hình và tệp giữa các thiết bị bằng một link. Không cần tài khoản, tự xoá khi hết hạn."
      : "Chuyển văn bản giữa các thiết bị bằng một link. Không cần tài khoản, tự xoá khi hết hạn.",
  steps: {
    title: "Cách dùng",
    items: [
      {
        title: "Dán",
        body: ({ files }: HostOffers): string =>
          files
            ? "Gõ hoặc dán văn bản, hoặc thả tệp và ảnh chụp màn hình vào."
            : "Gõ hoặc dán văn bản.",
      },
      {
        title: "Chia sẻ link",
        body: (_: HostOffers): string => "Sao chép link, hoặc quét mã QR bằng thiết bị khác.",
      },
      {
        title: "Mở ở bất kỳ đâu",
        body: ({ liveSync }: HostOffers): string =>
          liveSync
            ? "Mọi thiết bị đang mở đều đồng bộ cho đến khi clip hết hạn."
            : "Mở link trên máy kia là thấy nội dung, cho đến khi clip hết hạn.",
      },
    ],
  },
  features: {
    title: "Tính năng",
    intro: "Riêng tư mặc định, không lưu lâu hơn bạn cần.",
    items: [
      {
        title: "Mã hoá đầu-cuối",
        body: "Mã hoá ngay trong trình duyệt bằng mật khẩu hoặc link bí mật. Máy chủ chỉ giữ bản mã.",
      },
      {
        title: "Đọc xong tự huỷ",
        body: "Clip bị xoá ngay khi được mở. Không ai đọc được lần thứ hai.",
      },
      {
        title: "Tự hết hạn",
        body: "Chọn clip được giữ bao lâu. Hết hạn là bị xoá hẳn.",
      },
      {
        title: "Link chỉ xem, link nhận nội dung",
        body: "Cho người khác chỉ đọc clip, hoặc chỉ gửi nội dung vào.",
      },
      {
        title: "Đồng bộ trực tiếp",
        body: "Gõ trên máy này, máy kia thấy ngay khi bạn gõ.",
      },
      {
        title: "Tệp và ảnh chụp màn hình",
        body: "Dán ảnh chụp màn hình hoặc thả tệp vào cùng văn bản.",
      },
    ],
  },
  faq: {
    title: "Câu hỏi thường gặp",
    items: [
      {
        question: "Clip được lưu bao lâu?",
        answer: "Theo thời hạn bạn chọn khi tạo. Hết hạn, clip bị xoá khỏi máy chủ.",
      },
      {
        question: "Ai đọc được clip của tôi?",
        answer:
          "Ai có link, hoặc đoán được tên. Bật mã hoá thì không có mật khẩu hay link bí mật, không ai đọc được, kể cả máy chủ.",
      },
      {
        question: "Có cần tài khoản không?",
        answer: "Không. Mở trang, dán, rồi gửi link.",
      },
      {
        question: "Đọc xong tự huỷ hoạt động thế nào?",
        answer:
          "Người mở link thấy nút Mở. Bấm vào thì clip hiện ra và bị xoá khỏi máy chủ ngay lúc đó.",
      },
      {
        question: "Dùng trên điện thoại được không?",
        answer: "Được. Mở link bằng trình duyệt bất kỳ, hoặc quét mã QR của clip thay vì gõ link.",
      },
    ],
  },
  create: {
    label: "Văn bản cần chia sẻ",
    placeholder: (files: boolean): string =>
      files ? "Dán văn bản hoặc ảnh chụp màn hình để chia sẻ…" : "Dán văn bản để chia sẻ…",
    tooLarge: (maxBytes: number, files: boolean) =>
      files
        ? `Văn bản của bạn vượt quá ${size(maxBytes)}. Hãy rút gọn, hoặc chuyển nó vào một tệp.`
        : `Văn bản của bạn vượt quá ${size(maxBytes)}. Hãy rút gọn.`,
    attached: "Tệp đính kèm",
    remove: (name: string) => `Bỏ ${name}`,
    expires: "Hết hạn",
    unused: (days: number) => `sau ${days} ngày không dùng`,
    after: (span: string) => `sau ${span}`,
    expiresAfter: (span: string) => `Hết hạn sau ${span}`,
    encryption: {
      label: "Mã hoá",
      off: "Tắt",
      passphrase: "Mật khẩu",
      secretLink: "Link bí mật",
    },
    passphraseMissing: "Hãy nhập mật khẩu, hoặc tắt mã hoá.",
    secretLinkHint: "Mã hoá bằng một khoá nằm trong link của clip: chỉ link đầy đủ mới mở được.",
    create: "Tạo clip",
    creating: "Đang tạo…",
    retrying: "Máy chủ chưa tạo xong clip. Đang thử lại…",
    hint: (files: number, eachLimit: string) =>
      `Dán hoặc thả tệp vào để đính kèm (tối đa ${files} tệp, mỗi tệp ${eachLimit}). Mẹo: nhấn Ctrl/⌘ + Enter.`,
    hintNoFiles: "Mẹo: nhấn Ctrl/⌘ + Enter.",
  },
  shared: {
    title: "Được chia sẻ từ ứng dụng khác",
    filledNote: "Chưa gửi đi cho tới khi bạn tạo clip",
    noText: "Không có văn bản",
    files: (n: number) => `${n} tệp`,
    add: "Thêm vào clip",
    discard: "Bỏ",
    added: "Đã thêm. Chọn tuỳ chọn cho clip rồi tạo.",
    notAdded: (why: string) => `Chưa thêm được gì. ${why}`,
    failed: "Nội dung bạn chia sẻ chưa tới được. Hãy chia sẻ lại.",
    tooLarge: (maxBytes: number) =>
      `Nội dung bạn chia sẻ lớn hơn ${size(maxBytes)}. Hãy đính kèm ngay trên trang này.`,
  },
};
