/**
 * Every word the editor shows, each the English text `EditorState.phrase` takes as its key: an
 * app gives them all in its own language through `EditorState.phrases`, as a
 * `Record<EditorPhrase, string>`.
 */
export type EditorPhrase = "Copy" | "Copied" | "Couldn't copy";
