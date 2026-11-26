import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import type { Messages } from "../en";
import { size } from "./format";

export const clip: Messages["clip"] = {
  title: "Trang clip",
  editor: {
    dropFiles: "Thả tệp vào để đính kèm",
    copyLink: "Sao chép link",
    filesDownloadableFor: "Tệp còn tải về được trong",
    notSavedYet: "Chưa lưu. Bắt đầu gõ để tạo clip này.",
    shortName:
      "Tên ngắn rất dễ đoán. Ai thử {name} cũng đọc được clip này, trừ khi bạn bật Link bí mật.",
    burned: "Clip này đã được mở và đã bị xoá. Hãy sao chép những gì bạn cần trước khi rời trang.",
    endedTextKept: (why: string) => `${why} Văn bản của bạn vẫn còn ở đây.`,
    saveAsNew: "Lưu thành clip mới",
    removeFilesToEncrypt: "Hãy xoá các tệp đính kèm để thay đổi mã hoá",
    delete: "Xoá clip",
    confirmDelete: "Xác nhận xoá",
  },
  save: {
    copyMine: "Sao chép thay đổi của tôi",
    notSavedTooLarge: "Chưa lưu: văn bản quá lớn",
    saved: "Đã lưu",
    notSaved: "Chưa lưu",
    notSavedRetry: "Chưa lưu · Thử lại",
    editing: "Đang sửa…",
    saving: "Đang lưu…",
  },
  lockedDraft: {
    body: "Trang đã đóng trước khi một số thay đổi của bạn được lưu. Chúng được mã hoá bằng mật khẩu cũ: nhập mật khẩu đó để xem lại.",
    unlock: "Xem thay đổi của tôi",
    discard: "Bỏ",
    confirmDiscard: "Bỏ hẳn",
  },
  screens: {
    loadFailed: "Không tải được clip này",
    createNew: "Tạo clip mới",
    renderFailed: "Đã xảy ra lỗi khi hiển thị clip này",
    renderFailedTextKept: "Văn bản của bạn vẫn còn ở đây. Hãy sao chép trước khi thử lại.",
    renderFailedHint: "Hãy thử lại, hoặc tải lại trang.",
    copyMyText: "Sao chép văn bản của tôi",
  },
  sealed: {
    title: "Clip này sẽ tự huỷ",
    body: "Clip chỉ mở được đúng một lần. Sau khi bạn mở, nó bị xoá khỏi máy chủ và không ai, kể cả bạn, mở lại được nữa.",
    needPassphrase: "Bạn cũng sẽ cần mật khẩu.",
    reveal: "Mở clip",
    keyChanged: "Mã hoá của clip vừa được thay đổi trên thiết bị khác nên clip chưa được mở.",
  },
  locked: {
    title: "Clip này đã được mã hoá",
    body: "Nhập mật khẩu để giải mã ngay trong trình duyệt của bạn.",
    burnedKeepOpen: "Clip này đã bị xoá khỏi máy chủ, nên đừng đóng trang này.",
    unlock: "Mở khoá",
    cantDerive:
      "Trình duyệt này không giải mã được clip. Hãy mở link bằng một trình duyệt mới hơn.",
  },
  linkKey: {
    missing: {
      title: "Clip này chỉ mở được bằng link đầy đủ",
      body: "Clip được mã hoá bằng một khoá nằm trong link đầy đủ, ngay sau tên clip. Hãy xin người gửi toàn bộ link.",
    },
    wrong: {
      title: "Khoá trong link này không mở được clip",
      body: "Clip đã được mã hoá lại sau khi link này được tạo, hoặc link đã bị sửa. Hãy xin người gửi link hiện tại.",
    },
  },
  status: {
    encrypted: "Đã mã hoá",
    burnAfterRead: "Đọc xong tự huỷ",
    deletedFromServer: "Đã xoá khỏi máy chủ",
    liveSyncFull: "Đồng bộ trực tiếp đã đầy",
    liveSyncOff: "Đồng bộ trực tiếp đang tắt",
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
      "Máy chủ này chưa bật đồng bộ trực tiếp. Thay đổi vẫn được lưu; trang này sẽ cập nhật khi bạn quay lại.",
  },
  panel: {
    title: "Clip này",
    expiry: "Thời hạn",
    security: "Bảo mật",
  },
  expiry: {
    expiresIn: "Hết hạn sau",
    soon: "sắp hết",
    soonAnnouncement: "Clip này sẽ hết hạn trong chưa đầy một phút.",
    expiresAt: (at: string) => `Hết hạn lúc ${at}`,
    addTime: "Thêm thời gian",
    lifetimeFromNow: "Hết hạn sau, tính từ bây giờ",
    makeExpireIn: "Đổi sang hết hạn sau, tính từ bây giờ",
    keepingNoLongerOffered:
      "Trang này không còn cho giữ clip khi còn dùng, nên khi đã đặt thời hạn thì không giữ lại được nữa.",
    keepWhileUsed: "Giữ khi còn dùng",
    keptWhileUsedHint: (days: number) => `Tự xoá sau ${days} ngày không ai mở hay sửa`,
    onlyCreatorChanges: "Chỉ người tạo mới đặt lại thời hạn hoặc giữ clip này khi còn dùng được.",
  },
  encryption: {
    encrypt: "Mã hoá bằng mật khẩu",
    encryptShort: "Mã hoá",
    remove: "Bỏ mã hoá",
    removeShort: "Bỏ",
    removeConfirm: "Bỏ mã hoá? Máy chủ sẽ lưu clip này dưới dạng văn bản thường.",
    passphrase: "Mật khẩu",
    earlierPassphrase: "Mật khẩu cũ",
    wrong: "Sai mật khẩu. Hãy thử lại.",
    secretLink: "Link bí mật",
    secretLinkConfirm:
      "Mã hoá bằng một khoá nằm trong link của clip? Chỉ link mới mở được clip: các link đã chia sẻ trước sẽ không mở được nữa.",
    secretLinkShort: "Bật",
  },
  remember: {
    label: "Ghi nhớ trên thiết bị này",
    hint: `Mở clip này không cần mật khẩu trong ${REMEMBERED_KEY_DAYS} ngày. Ai dùng trình duyệt này cũng mở được.`,
    cantRemember:
      "Không ghi nhớ được mật khẩu trong trình duyệt này. Sau khi tải lại trang, bạn sẽ cần nhập lại.",
    cantForget: "Không xoá được mật khẩu đã ghi nhớ trong trình duyệt này. Hãy thử lại.",
  },
  devices: {
    count: (n: number) => `${n} thiết bị`,
    title: "Đang mở clip này",
    unknown: "Thiết bị không rõ",
    thisDevice: "Thiết bị này",
    owner: "Người tạo",
    justNow: "vừa xong",
    joined: (ago: string) => `Tham gia ${ago}`,
    typing: "Đang gõ…",
    othersTyping: (names: string[]) =>
      names.length === 1
        ? `${names[0]} đang gõ…`
        : names.length === 2
          ? `${names[0]} và ${names[1]} đang gõ…`
          : `${names.length} thiết bị đang gõ…`,
    arrived: (name: string) => `${name} vừa mở clip này.`,
    departed: (name: string) => `${name} đã rời clip này.`,
    footnote: "Tên thiết bị do từng trình duyệt cung cấp. Người tạo được máy chủ xác nhận.",
  },
  share: {
    title: "Chia sẻ clip này",
    toApp: "Chia sẻ qua ứng dụng…",
  },
  qr: {
    title: "Quét để mở trên thiết bị khác",
    alt: "Mã QR của clip này",
  },
  loading: "Đang tải clip",
  invalidName: {
    title: "Không phải clip",
    heading: "Tên clip này không hợp lệ",
    body: "Tên clip gồm chữ thường, số và dấu gạch ngang, ví dụ {example}.",
  },
  incompleteLink: {
    title: "Link chưa đầy đủ",
    heading: "Link này chưa đầy đủ",
    body: "Link bị thiếu một phần khoá ở cuối nên không mở được clip. Hãy sao chép lại toàn bộ link, hoặc nhờ người gửi gửi lại.",
  },
  newerLink: {
    title: "Link chưa được hỗ trợ",
    heading: "Link này cần phiên bản mới hơn của trang",
    body: "Link được tạo bởi một phiên bản CopyPaste mới hơn. Hãy nhờ chủ trang cập nhật, hoặc xin người gửi một link thường.",
  },
  text: {
    tooLarge: (maxBytes: number) =>
      `Văn bản của bạn vượt quá ${size(maxBytes)}, nên chưa được lưu. Hãy rút gọn, hoặc chuyển nó vào một tệp.`,
    moving: "Đang chuyển văn bản vào tệp…",
    placeholder:
      "Gõ hoặc dán vào đây. Ảnh chụp màn hình và văn bản quá dài được đính kèm thành tệp.",
    label: "Nội dung clip",
    characters: (count: string) => `${count} ký tự`,
    copy: "Sao chép văn bản",
    openLink: (site: string) => `Mở ${site}`,
    view: "Cách hiển thị",
    formatted: "Có định dạng",
    raw: "Văn bản gốc",
  },
  files: {
    title: "Tệp",
    unnamed: "tai-xuong",
    attach: "Đính kèm tệp",
    empty: (files: number, eachLimit: string) =>
      `Thả tệp vào bất kỳ đâu trên trang, hoặc dán ảnh chụp màn hình vào ô soạn thảo. Tối đa ${files} tệp, mỗi tệp ${eachLimit}.`,
    uploads: "Đang tải lên",
    uploadFailed: (why: string) => `Tải lên thất bại: ${why}`,
    uploading: (name: string) => `Đang tải lên ${name}`,
    waiting: "Đang chờ…",
    downloadFailed: "Tải về thất bại. Hãy thử lại.",
    undecryptable: "(tệp không giải mã được)",
    decrypting: "Đang giải mã…",
    hide: "Ẩn",
    preview: "Xem trước",
    download: "Tải về",
    remove: "Xoá",
    confirmRemove: "Xác nhận",
    truncated: (shown: string) => `Đang hiện ${shown} đầu tiên. Tải tệp về để xem toàn bộ.`,
    deletesIn: "Tự xoá sau",
    deletedAfter: (days: number) => `Đã tự xoá sau ${days} ngày`,
  },
  unsaved: {
    encryptionChanged:
      "Thiết bị khác đã thay đổi mã hoá, nên thay đổi gần nhất của bạn chưa được lưu.",
    createdElsewhere:
      "Thiết bị khác đã tạo clip này trước, nên văn bản của bạn chưa được thêm vào.",
    filesCreatedElsewhere:
      "Thiết bị khác đã tạo clip này trước, nên văn bản và các tệp của bạn chưa được thêm vào.",
    tooLarge: (maxBytes: number) =>
      `Văn bản của bạn vượt quá ${size(maxBytes)}, nên thay đổi gần nhất chưa được lưu.`,
    gone: "Clip đã hết hạn hoặc bị xoá, nên thay đổi gần nhất của bạn chưa được lưu.",
    refused: (why: string) => `${why} Thay đổi gần nhất của bạn chưa được lưu.`,
    failed: "Không lưu được thay đổi gần nhất của bạn.",
    samePart:
      "Thiết bị khác đã sửa cùng đoạn văn bản này trước, nên những thay đổi này của bạn chưa được thêm vào.",
    newerFirst: "Có thay đổi mới hơn được lưu trước, nên thay đổi gần nhất của bạn chưa được lưu.",
    changedWhileSaving:
      "Thiết bị khác đã sửa văn bản trong lúc văn bản của bạn đang được lưu, nên những thay đổi mới nhất của bạn chưa được thêm vào.",
    burnOn: "Chế độ đọc xong tự huỷ vừa được bật, nên thay đổi gần nhất của bạn chưa được lưu.",
    pageClosed: "Trang đã đóng trước khi thay đổi gần nhất của bạn được lưu.",
  },
  notice: {
    fileExpired: (days: number) => `Một tệp đã tự xoá, ${days} ngày sau khi được đính kèm.`,
    samePartKept:
      "Thiết bị khác đã sửa cùng đoạn văn bản trước, nên một số chỉnh sửa của bạn ở đó không được giữ lại.",
    burnNotOn: "Thiết bị khác đã tạo clip này trước, nên chế độ đọc xong tự huỷ chưa được bật.",
    filesCreatedElsewhere: "Thiết bị khác đã tạo clip này trước, nên các tệp chưa được đính kèm.",
    filesNoClip: "Không tạo được clip, nên các tệp chưa được đính kèm. Hãy thử lại.",
    attachedKeptEdits: (name: string) =>
      `Văn bản đã được đính kèm thành ${name}. Những gì bạn sửa sau đó vẫn còn ở đây.`,
    removedUnstorable: (count: number) =>
      `Đã xoá ${count} ký tự ẩn không lưu được. Phần chữ bạn thấy không đổi.`,
    encryptionOff: "Người tạo đã tắt mã hoá cho clip này.",
    encryptionMadeAgain:
      "Clip này đã bị xoá và được tạo lại trên thiết bị khác, nên mã hoá của nó chưa được thay đổi.",
    attachWhileEncrypting: "Hãy đợi bật mã hoá xong rồi đính kèm lại tệp.",
  },
  ended: {
    expired: "Clip này đã hết hạn.",
    opened: "Có người đã mở clip này, nên nó đã bị xoá.",
    deleted: "Clip này đã bị xoá.",
    goneOrDeleted: "Clip này đã hết hạn hoặc bị xoá.",
    youDeleted: "Bạn đã xoá clip này.",
    deletedElsewhere: "Clip này đã bị xoá trên thiết bị khác.",
    linkGone: "Link này không còn clip nào: clip đã hết hạn, bị xoá hoặc chưa từng được lưu.",
  },
};
