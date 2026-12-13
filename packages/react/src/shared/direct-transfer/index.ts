// Client only: a file sent straight from one device on a clip to another, over WebRTC, set up
// through the clip's channel and checked by a code both people compare.
export { describedFile, describeFile } from "./invite-info";
export { browserPeers, hasPeerConnections, type PeerFactory } from "./peer";
export { receiveDirect, type FileSaving, type ReceivingTransfer } from "./receive-transfer";
export { sendDirect, type SendingTransfer } from "./send-transfer";
export {
  RECOVER_MS,
  type SignalLink,
  type TransferEnd,
  type TransferState,
} from "./transfer-state";
