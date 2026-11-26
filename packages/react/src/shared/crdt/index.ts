// The clip text as a Yjs doc is @copypaste/crdt's; the pages load it apart from the rest.
export {
  applyStored,
  eitherDeletesOthersWords,
  deletesOf,
  docFromState,
  docOfStored,
  encodeChangesSince,
  encodeState,
  hasOwnChangesBeyond,
  holdsDeletes,
  holdsSnapshot,
  removeUnstorable,
  replaceText,
  rootOf,
  seedClientId,
  seedDoc,
  textOf,
  updateFromStored,
  vectorOf,
  type DeleteSet,
} from "@copypaste/crdt/text-state";
export { decodeCursor, encodeCursor, type Cursor } from "@copypaste/crdt/cursor";
