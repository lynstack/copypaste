import type { Messages } from "../en";

export const status: Messages["clip"]["status"] = {
  encrypted: "Đã mã hoá",
  burnAfterRead: "Đọc xong tự huỷ",
  deletedFromServer: "Đã xoá khỏi máy chủ",
  deletedShort: "Đã xoá",
  liveSyncFull: "Đồng bộ trực tiếp đã đầy",
  liveSyncOff: "Đồng bộ trực tiếp đang tắt",
  liveSyncShort: { full: "Đồng bộ đầy", offline: "Mất đồng bộ", unavailable: "Không đồng bộ" },
  connecting: "Đang kết nối…",
  live: (devices: number) => (devices > 1 ? `Trực tiếp · ${devices} thiết bị` : "Trực tiếp"),
  liveShort: (devices: number) => (devices > 1 ? `Trực tiếp · ${devices}` : "Trực tiếp"),
  liveSyncFullHint: (devices: number) =>
    `Đã có ${devices} thiết bị đang đồng bộ. Thay đổi vẫn được lưu; trang này sẽ cập nhật khi bạn quay lại.`,
  liveSyncOffHint:
    "Thay đổi vẫn được lưu. Đang kết nối lại; trang này sẽ cập nhật khi bạn quay lại.",
  retrying: {
    burn: "Máy chủ chưa xác nhận việc đổi chế độ đọc xong tự huỷ. Đang thử lại.",
    expiry: "Máy chủ chưa xác nhận việc đổi thời hạn. Đang thử lại.",
    encryption: "Máy chủ chưa xác nhận việc đổi mã hoá. Đang thử lại.",
    delete: "Máy chủ chưa xác nhận việc xoá. Đang thử lại.",
    reveal: "Máy chủ chưa mở được clip. Đang thử lại.",
  },
  liveSyncUnavailableHint:
    "Máy chủ này không đồng bộ trực tiếp. Thay đổi vẫn được lưu; thay đổi từ thiết bị khác hiện ra khi bạn bấm Kiểm tra thay đổi hoặc quay lại trang này.",
  checkForChanges: "Kiểm tra thay đổi",
  checkingForChanges: "Đang kiểm tra…",
  checkedForChanges: "Đã kiểm tra thay đổi.",
  checkForChangesFailed: "Chưa kiểm tra được. Hãy xem lại kết nối rồi thử lại.",
  loadedAt: (time: string) => `Tải lúc ${time}`,
  nothingNew: "Không có gì mới",
  checkFailedShort: "Chưa kiểm tra được",
};
