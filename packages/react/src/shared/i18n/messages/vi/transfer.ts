import type { Messages } from "../en";

export const transfer: Messages["clip"]["transfer"] = {
  sendDirectly: "Gửi trực tiếp",
  pickTitle: "Gửi tới máy nào?",
  notUploaded: (size: string) => `${size} · không tải lên đâu cả`,
  tooLargeTitle: (name: string) => `${name} quá lớn để đính kèm`,
  tooLargeBody: (size: string, maxFile: string) =>
    `${size} · đính kèm tối đa ${maxFile}. Gửi thẳng tới một máy đang mở clip?`,
  moreFiles: (count: number) => `và ${count} tệp khác`,
  sendInvite: "Gửi lời mời",
  aloneTitle: "Chưa có máy nào khác mở clip này",
  aloneBody: "Quét mã hoặc mở link clip trên máy nhận. Máy đó hiện ở đây ngay khi vào.",
  /** The files card's column of what was sent directly, while it holds none. */
  emptyHint:
    "Gửi tệp lớn thẳng sang máy khác đang mở clip này: không qua máy chủ, không giới hạn cỡ.",
  aloneHint:
    "Chưa có máy nào khác mở clip này. Bấm Gửi trực tiếp để lấy mã QR mở clip trên máy kia.",
  /** Why sending directly waits, where the page offers it. */
  blocked: {
    notSaved: "Gửi trực tiếp dùng được khi clip đã lưu.",
    offline: "Gửi trực tiếp chờ đồng bộ trực tiếp kết nối lại.",
  },
  clearHistory: "Xoá lịch sử",
  historyNote:
    "Chỉ máy này thấy lịch sử, chỉ có tên và cỡ tệp, không có nội dung. Tự xoá cùng clip.",
  historyTo: (device: string) => `tới ${device}`,
  historyFrom: (device: string) => `từ ${device}`,
  outcomeSent: "Đã gửi",
  outcomeSaved: "Đã lưu",
  outcomeNotSent: "Không gửi được",
  outcomeNotSaved: "Không nhận được",
  listTitle: "Gửi trực tiếp",
  send: "Gửi tệp",
  sendTo: (device: string) => `Gửi tệp tới ${device}`,
  noStunHint: "Gửi tệp chỉ chạy khi hai máy cùng một mạng: trang này không có máy chủ STUN.",
  noWebRtc: "Trình duyệt này không hỗ trợ kết nối trực tiếp (WebRTC).",
  notDirect: {
    noWebRtc:
      "Cũng không gửi trực tiếp được: trình duyệt này không kết nối thẳng tới máy khác được.",
    burnAfterRead:
      "Cũng không gửi trực tiếp được: clip tự huỷ sau khi đọc không cho gửi trực tiếp.",
    offline: "Cũng không gửi trực tiếp được khi đồng bộ trực tiếp chưa kết nối.",
  },
  inviteTitle: "Nhận tệp trực tiếp?",
  from: "Từ",
  decline: "Không nhận",
  accept: "Nhận",
  compareTitle: "So mã với máy kia",
  otherDevice: "Máy kia:",
  whichCode: "Máy kia đang hiện mã nào?",
  pickHint: "Chọn đúng mã thì máy kia mới biết địa chỉ IP của bạn và tệp mới bắt đầu gửi.",
  noneMatch: "Không có mã nào giống",
  codeHint:
    "Máy gửi phải chọn đúng mã này. Bấm Giống nhau thì máy kia mới biết địa chỉ IP của bạn.",
  same: "Giống nhau",
  different: "Không giống",
  youConfirmed: "Bạn đã xác nhận. Chờ máy kia…",
  senderPicked: "Máy gửi đã chọn đúng mã này.",
  mismatchTitle: "Mã không khớp, đã huỷ",
  mismatchBody:
    "Không có gì được gửi. Có thể có ai đó đang chen giữa hai máy. Hãy kiểm tra lại link clip, rồi thử lại; nếu mã vẫn khác, đừng gửi qua mạng này.",
  noRouteTitle: "Không nối thẳng được hai máy",
  noRouteBody: (maxFile: string) =>
    `Mạng của một trong hai máy chặn kết nối trực tiếp, thường là 4G hoặc wifi công ty. Thử cho hai máy dùng chung một Wi-Fi, hoặc đính kèm tệp nếu dưới ${maxFile}.`,
  sameNetworkTitle: "Hai máy phải dùng chung một mạng",
  sameNetworkBody:
    "Trang này chỉ nối thẳng được hai máy trong cùng một mạng (cùng Wi-Fi hoặc mạng nội bộ). Cho hai máy dùng chung một Wi-Fi rồi thử lại.",
  unsupportedTitle: "Trình duyệt này không nhận được tệp trực tiếp",
  unsupportedBody:
    "Nhận trực tiếp cần ghi tệp thẳng xuống thư mục Tải về, mà trình duyệt này không làm được ở đây (ví dụ cửa sổ riêng tư của Firefox). Mở clip trong cửa sổ thường hoặc một trình duyệt khác để nhận.",
  close: "Đóng",
  retry: "Thử lại",
  cancel: "Huỷ",
  hide: "Ẩn",
  inviting: (device: string) => `Đang mời ${device}…`,
  comparing: (device: string) => `Đang so mã với ${device}…`,
  sending: (device: string) => `Đang gửi tới ${device} · giữ tab này mở`,
  receiving: (device: string) => `Đang nhận từ ${device} · lưu vào Tải về`,
  reconnecting: "Mất kết nối, đang nối lại…",
  reconnectingDetail: (seconds: number) =>
    `Nối lại được trong ${seconds} giây thì gửi tiếp từ chỗ dừng.`,
  held: (device: string) => `Tạm dừng · ${device} rời clip`,
  heldDetail: (device: string, seconds: number) =>
    `Gửi tiếp khi ${device} mở lại clip; huỷ nếu sau ${seconds} giây máy đó vẫn không vào lại.`,
  sent: (device: string, size: string) => `Đã gửi tới ${device} · ${size}`,
  saved: (size: string) => `Đã lưu vào Tải về · ${size}`,
  declined: (device: string) => `${device} không nhận`,
  unsupported: (device: string) => `${device} không nhận được: trình duyệt không hỗ trợ`,
  lost: (device: string) => `Không nối lại được với ${device} · chưa gửi xong`,
  lostHere: "Mất kết nối với máy gửi · đã huỷ phần nhận dở",
  canceledThere: (device: string) => `${device} đã dừng`,
  canceledBySender: "Máy gửi đã dừng · đã huỷ phần nhận dở",
  canceled: "Đã huỷ",
  failed: "Không gửi được",
  failedHere: "Không lưu được · đã huỷ phần nhận dở",
  mismatch: "Mã không khớp · đã huỷ",
  noRoute: "Không nối thẳng được · đã huỷ",
};
