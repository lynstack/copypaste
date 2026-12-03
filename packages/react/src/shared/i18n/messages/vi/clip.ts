import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import type { Messages } from "../en";
import { size } from "./format";

export const clip: Messages["clip"] = {
  title: "Trang clip",
  editor: {
    dropFiles: "Thả tệp vào để đính kèm",
    copyLink: "Sao chép link",
    filesDownloadableFor: "Tệp còn tải về được trong",
    filesDownloadableShort: "Tệp còn",
    notSavedYet: "Chưa lưu · gõ để tạo clip",
    shortName:
      "Tên ngắn rất dễ đoán. Ai thử {name} cũng đọc được clip này, trừ khi bạn bật Link bí mật.",
    burned: "Clip này đã được mở và đã bị xoá. Hãy sao chép những gì bạn cần trước khi rời trang.",
    endedTextKept: (why: string) => `${why} Văn bản của bạn vẫn còn ở đây.`,
    saveAsNew: "Lưu thành clip mới",
    removeFilesToEncrypt: "Hãy xoá các tệp đính kèm để thay đổi mã hoá",
    delete: "Xoá clip",
    confirmDelete: "Xác nhận xoá",
    deleteConfirm: "Xoá clip này khỏi máy chủ? Mọi thiết bị sẽ mất nó.",
    turnOnSecretLink: "Bật Link bí mật",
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
      "Máy chủ này chưa bật đồng bộ trực tiếp. Thay đổi vẫn được lưu; trang này sẽ cập nhật khi bạn quay lại.",
  },
  panel: {
    title: "Cài đặt clip",
    open: "Cài đặt",
    encryption: "Mã hoá",
    expiry: "Thời hạn",
    devices: "Thiết bị",
  },
  expiry: {
    expiresIn: "Hết hạn sau",
    soon: "sắp hết",
    soonAnnouncement: "Clip này sẽ hết hạn trong chưa đầy một phút.",
    summary: "Còn {remaining} · lúc {at}",
    addTime: "Thêm thời gian",
    deletedAt: (time: string) => `xoá lúc ${time}`,
    endsAt: (time: string) => `lúc ${time}`,
    orSetTimer: "Hoặc hẹn giờ xoá",
    resetTimer: "Đặt lại, tính từ bây giờ",
    keepingNoLongerOffered:
      "Trang này không còn cho giữ clip khi còn dùng, nên khi đã đặt thời hạn thì không giữ lại được nữa.",
    keepWhileUsed: "Giữ khi còn dùng",
    keptWhileUsedMore: "Khi nào clip tự xoá",
    keptWhileUsedHint: (days: number) => `Tự xoá sau ${days} ngày không ai mở hay sửa`,
    onlyCreatorChanges: "Chỉ người tạo đổi được thời hạn",
    change: "Đổi",
    done: "Xong",
  },
  encryption: {
    off: "Tắt",
    passphraseChoice: "Người mở phải nhập mật khẩu mà bạn gửi riêng.",
    encryptShort: "Mã hoá",
    remove: "Bỏ mã hoá",
    removeShort: "Bỏ",
    removeHint: "Tắt hẳn: máy chủ lưu clip dưới dạng văn bản thường.",
    removeConfirm: "Bỏ mã hoá? Máy chủ sẽ lưu clip này dưới dạng văn bản thường.",
    passphrase: "Mật khẩu",
    earlierPassphrase: "Mật khẩu cũ",
    wrong: "Sai mật khẩu. Hãy thử lại.",
    secretLink: "Link bí mật",
    secretLinkChoice: "Khoá nằm trong link: ai có link đầy đủ là mở được.",
    secretLinkConfirm:
      "Mã hoá bằng một khoá nằm trong link của clip? Chỉ link mới mở được clip: các link đã chia sẻ trước sẽ không mở được nữa.",
    secretLinkShort: "Bật",
    opensWith: "Mở bằng",
    setPassphrase: "Đặt",
    changePassphrase: "Đổi",
    changePassphraseHint: "Mật khẩu cũ sẽ không mở được clip này nữa.",
    changePassphraseHintWithLink:
      "Mật khẩu cũ và các link đã chia sẻ trước đó sẽ không mở được clip này nữa: clip sẽ có link bí mật mới.",
    removePassphrase: "Bỏ",
    removePassphraseConfirm:
      "Bỏ mật khẩu? Chỉ một link bí mật mới mở được clip này: các link đã chia sẻ trước đó sẽ không dùng được nữa.",
    addSecretLink: "Bật",
    addSecretLinkConfirm:
      "Bật link bí mật? Link đầy đủ của nó cũng sẽ mở được clip này, bên cạnh mật khẩu.",
    revokeSecretLink: "Thu hồi",
    revokeSecretLinkConfirm:
      "Thu hồi link bí mật? Các link đã chia sẻ sẽ ngừng hoạt động; mật khẩu vẫn mở được clip này.",
    revokeNeedsPassphrase: "Nhập mật khẩu để nó vẫn mở được clip này.",
    linksRenewed:
      "Bật hoặc tắt mã hoá, đổi hay gỡ mật khẩu, hoặc thu hồi Link bí mật sẽ cấp cho mỗi link chỉ xem và link nhận nội dung một link mới: các link đã chia sẻ trước đó sẽ ngừng hoạt động.",
  },
  remember: {
    label: "Ghi nhớ trên thiết bị này",
    hint: `Mở không cần mật khẩu hay link đầy đủ, tối đa ${REMEMBERED_KEY_DAYS} ngày. Ai dùng trình duyệt này cũng mở được.`,
    more: "Thêm về việc ghi nhớ khoá",
    details: `Khoá được giữ trong trình duyệt này tối đa ${REMEMBERED_KEY_DAYS} ngày, và thôi mở được clip sớm hơn nếu mật khẩu hoặc link bí mật tạo ra nó bị bỏ hoặc bị đổi. Tắt mục này để quên khoá ngay.`,
    on: "Đã ghi nhớ khoá",
    off: "Chưa ghi nhớ khoá",
    cantRemember:
      "Không ghi nhớ được khoá trong trình duyệt này. Sau khi tải lại trang, bạn sẽ cần lại mật khẩu hoặc link đầy đủ.",
    cantForget: "Không xoá được khoá đã ghi nhớ trong trình duyệt này. Hãy thử lại.",
  },
  devices: {
    count: (n: number) => `${n} thiết bị`,
    onlyThisDevice: "Chỉ máy này",
    title: "Đang mở clip này",
    unknown: "Thiết bị không rõ",
    you: "Bạn",
    owner: "Người tạo",
    justNow: "vừa xong",
    joined: (ago: string) => `mở ${ago}`,
    typing: "đang gõ…",
    othersTyping: (names: string[]) =>
      names.length === 1
        ? `${names[0]} đang gõ…`
        : names.length === 2
          ? `${names[0]} và ${names[1]} đang gõ…`
          : `${names.length} thiết bị đang gõ…`,
    arrived: (name: string) => `${name} vừa mở clip này.`,
    departed: (name: string) => `${name} đã rời clip này.`,
    footnote: "Tên thiết bị do từng trình duyệt cung cấp. Người tạo được máy chủ xác nhận.",
    namesFrom: "Tên thiết bị lấy từ đâu",
    alone: "Mở clip trên máy khác để sửa cùng lúc. Thiết bị đó sẽ hiện ở đây.",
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
    dropHint: (files: number, eachLimit: string) =>
      `Kéo thả hoặc dán tệp để đính kèm · tối đa ${files} tệp, mỗi tệp ${eachLimit}`,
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
    linkRenewed:
      "Clip này đã có link bí mật mới, trên thanh địa chỉ: các link đã chia sẻ trước đó không mở được nữa. Hãy sao chép link để chia sẻ lại.",
    encryptionMadeAgain:
      "Clip này đã bị xoá và được tạo lại trên thiết bị khác, nên mã hoá của nó chưa được thay đổi.",
    attachWhileEncrypting: "Hãy đợi bật mã hoá xong rồi đính kèm lại tệp.",
    copyNeedsUnlock:
      "Khoá nhớ trên thiết bị này không mã hoá được bản sao. Hãy tắt ghi nhớ, tải lại trang và mở khoá bằng mật khẩu hoặc link đầy đủ, rồi sao chép lại.",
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
