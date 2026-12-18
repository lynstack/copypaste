import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type ChangeSpec, type Transaction } from "@codemirror/state";

/** A node of the syntax tree, typed through the language package that hands it out. */
export type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;
type Tree = ReturnType<typeof syntaxTree>;

/** How long a key may wait for the parser to reach the lists it works on, in ms. */
export const PARSE_BUDGET_MS = 50;

/** The innermost list item around `pos`, looking to its `side`; null outside lists. */
export function itemAround(tree: Tree, pos: number, side: -1 | 1): SyntaxNode | null {
  for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
    if (node.name === "ListItem") return node;
  }
  return null;
}

/** The changes that number `list`'s items on from its first, each keeping its `.` or `)`. */
function numbered(state: EditorState, list: SyntaxNode): ChangeSpec[] {
  // An ordered item's marker is its number and one delimiter: `12.` or `3)`.
  const marks = list.getChildren("ListItem").flatMap((item) => item.getChildren("ListMark"));
  const numbers = marks.map((mark) => Number(state.sliceDoc(mark.from, mark.to - 1)));
  const [first = 0] = numbers;
  return marks.flatMap((mark, n) =>
    numbers[n] === first + n ? [] : [{ from: mark.from, to: mark.to - 1, insert: `${first + n}` }],
  );
}

/**
 * The ordered lists an edit of this device's reaches: the list of the item it is in, before it
 * and after, and the list of each item that starts in what it wrote.
 */
function listsReached(tr: Transaction, tree: Tree): Map<number, SyntaxNode> {
  const before = syntaxTree(tr.startState);
  const lists = new Map<number, SyntaxNode>();
  const add = (list: SyntaxNode | null | undefined) => {
    if (list?.name === "OrderedList") lists.set(list.from, list);
  };
  const { doc } = tr.state;
  tr.changes.iterChangedRanges((fromA, _toA, fromB, toB) => {
    const old = itemAround(before, tr.startState.doc.lineAt(fromA).to, -1)?.parent;
    if (old?.name === "OrderedList") {
      add(itemAround(tree, tr.changes.mapPos(old.from, 1), 1)?.parent);
    }
    const line = doc.lineAt(fromB);
    add(itemAround(tree, line.to, -1)?.parent);
    tree.iterate({
      from: line.from,
      to: toB,
      enter: ({ name, node }) => {
        if (name !== "ListItem" || node.from < line.from) return;
        add(node.parent);
      },
    });
  });
  return lists;
}

/**
 * Keeps ordered lists numbered, as Obsidian's smart lists do: an edit of this device's in an
 * ordered list (`listsReached`) numbers that list's items on from its first, whatever its number.
 * Lists the edit doesn't reach keep their numbers, as do all lists while another device's edit,
 * an undo or a composition (an IME's, whose text a change beside it would break) applies.
 */
export const keepListsNumbered = EditorState.transactionFilter.of((tr: Transaction) => {
  const typed = tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move");
  if (!tr.docChanged || !typed || tr.isUserEvent("input.type.compose")) return tr;
  const tree = ensureSyntaxTree(tr.state, tr.state.doc.length, PARSE_BUDGET_MS);
  if (!tree) return tr;
  const changes = [...listsReached(tr, tree).values()].flatMap((list) => numbered(tr.state, list));
  return changes.length > 0 ? [tr, { changes, sequential: true }] : tr;
});
