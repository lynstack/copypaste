// The words of a clip's read-only and write-only links: the clip one shows, and its panel row.
export const links = {
  view: {
    title: "Clip chỉ xem",
    viewOnly: "Chỉ xem",
    about: (liveSync: boolean) =>
      liveSync
        ? "Bạn đọc và sao chép được clip này, và thấy thay đổi ngay khi người khác gõ. Bạn không sửa được nó."
        : "Bạn đọc và sao chép được clip này. Bạn không sửa được nó.",
    textLabel: "Nội dung clip",
    files: "Tệp",
    live: "Cập nhật ngay khi gõ",
    notLive: {
      offline:
        "Không cập nhật trực tiếp. Đang kết nối lại; trang này sẽ cập nhật khi bạn quay lại.",
      unavailable:
        "Máy chủ này chưa bật đồng bộ trực tiếp. Trang này sẽ cập nhật khi bạn quay lại.",
      addressFull:
        "Đồng bộ trực tiếp tạm dừng: mạng của bạn đang mở quá nhiều trang đồng bộ với trang web này. Hãy đóng bớt trang không dùng. Trang này sẽ cập nhật khi bạn quay lại.",
      addressSpent: (back: string) =>
        `Đồng bộ trực tiếp tạm dừng: mạng của bạn đã dùng hết lượng trang web này cho một mạng trong một ngày. Muộn nhất ${back} sẽ chạy lại. Trong lúc chờ, hãy bấm Kiểm tra thay đổi (mũi tên vòng dưới văn bản).`,
      siteSpent: (back: string) =>
        `Đồng bộ trực tiếp tạm dừng: trang web này đã dùng hết lượng của hôm nay. Muộn nhất ${back} sẽ chạy lại. Trong lúc chờ, hãy bấm Kiểm tra thay đổi (mũi tên vòng dưới văn bản).`,
    },
    gone: {
      title: "Link không còn dùng được",
      heading: "Link này không còn dùng được",
      body: "Link đã bị tắt, hoặc clip đã hết hạn hay bị xoá. Hãy xin người gửi một link mới.",
    },
    failed: {
      title: "Chưa mở được clip",
      heading: "Chưa mở được clip này",
      body: "Hãy kiểm tra kết nối mạng rồi thử lại.",
      retry: "Thử lại",
    },
  },
  send: {
    title: "Gửi vào một clip",
    sendOnly: "Chỉ gửi, không xem được",
    about:
      "Những gì bạn gửi ở đây sẽ vào một clip mà bạn không xem được. Người đưa bạn link này đọc được; người khác có link thì không.",
    label: "Nội dung gửi",
    hint: "Được gửi đúng như bạn viết, thành một đoạn riêng trong clip.",
    tooLong: "Quá dài để gửi một lần. Hãy chia nhỏ ra để gửi.",
    send: "Gửi",
    sending: "Đang gửi…",
    retrying: "Chưa kết nối được với trang. Đang thử lại…",
    notSent: {
      full: "Clip này tạm thời không nhận thêm được. Hãy thử lại sau khi clip được mở.",
      unknownKey:
        "Chưa gửi: link này không kiểm tra được nội dung của bạn sẽ đến đâu. Hãy xin người đưa link một link mới.",
      failed: "Chưa gửi được. Hãy kiểm tra kết nối rồi thử lại.",
    },
    unknownKey: {
      title: "Link không dùng được",
      heading: "Không gửi được bằng link này",
      body: "Link không kiểm tra được nội dung của bạn sẽ đến đâu. Có thể link bị thiếu một phần: hãy sao chép lại cả link, hoặc xin người đưa link một link mới.",
    },
    sentList: "Đã gửi từ tab này",
    goneUnsent:
      "Link đã bị tắt, hoặc clip đã hết hạn hay bị xoá. Nội dung của bạn chưa được gửi: hãy sao chép để giữ lại.",
    copyUnsent: "Sao chép nội dung",
  },
  entries: {
    full: (n: number) =>
      `Có ${n} mục được gửi vào clip này đang chờ: văn bản của clip đã đầy. Rút gọn văn bản để nhận, hoặc sao chép rồi bỏ chúng.`,
    failed: (n: number) => `Chưa nhận được ${n} mục được gửi vào clip này.`,
    copy: "Sao chép",
    retry: "Thử lại",
    discard: "Bỏ",
    discardConfirm: (n: number) => `Bỏ hẳn ${n} mục?`,
    lostWithLink: (n: number) =>
      `Còn ${n} mục được gửi vào clip này đang chờ. Hãy sao chép trước: khi link này ngừng hoạt động, nội dung đang chờ có thể bị mất.`,
  },
  panel: {
    loading: "Đang tải…",
    off: "Tắt",
    on: (links: number) => (links === 1 ? "Bật" : `${links} link`),
    giveAnew: "Đổi link",
    giveAnewConfirm: "Link đã chia sẻ trước đó sẽ ngừng hoạt động.",
    turnOff: "Tắt",
    copyShort: "Sao chép",
    failed: "Chưa tải được các link của clip này.",
    of: {
      read: {
        title: "Link chỉ xem",
        numbered: (n: number) => `Link chỉ xem ${n}`,
        full: (most: number) =>
          `Trên trang này, mỗi clip có tối đa ${most} link chỉ xem cùng lúc. Tắt bớt một link để tạo link khác.`,
        overFull: (most: number) =>
          `Trên trang này, mỗi clip có tối đa ${most} link chỉ xem cùng lúc, ít hơn số link clip này đang có. Tắt bớt vài link để tạo link khác.`,
        about: (liveSync: boolean) =>
          liveSync
            ? "Ai có link này đọc được clip và thấy nó thay đổi ngay khi gõ. Họ không sửa được, và link không để lộ tên clip."
            : "Ai có link này đọc được clip. Họ không sửa được, và link không để lộ tên clip.",
        give: "Tạo link chỉ xem",
        turnOffConfirm: "Ai có link này sẽ không mở được clip nữa.",
      },
      write: {
        title: "Link nhận nội dung",
        numbered: (n: number) => `Link nhận nội dung ${n}`,
        full: (most: number) =>
          `Trên trang này, mỗi clip có tối đa ${most} link nhận nội dung cùng lúc. Tắt bớt một link để tạo link khác.`,
        overFull: (most: number) =>
          `Trên trang này, mỗi clip có tối đa ${most} link nhận nội dung cùng lúc, ít hơn số link clip này đang có. Tắt bớt vài link để tạo link khác.`,
        about: () =>
          "Ai có link này gửi được chữ vào clip. Họ không thấy clip, tên clip hay những gì người khác đã gửi.",
        give: "Tạo link nhận nội dung",
        turnOffConfirm: "Ai có link này sẽ không gửi vào clip được nữa.",
      },
    },
  },
};
