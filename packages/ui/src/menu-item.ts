// Ark (zag) places a menu, moves its highlight with the pointer and the arrow keys (which choose
// nothing) and closes it on a choice, Escape or a press outside, returning focus to its button.
// The highlight and a disabled item are its state's attributes, selected with their scope and
// part, as Ark v6 keeps them.
/** An item of a menu: a row, 44 px tall on a touch screen, that shows the highlight. */
export const MENU_ITEM =
  "relative flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 pointer-coarse:min-h-11 [&[data-scope=menu][data-part=item][data-highlighted]]:bg-accent [&[data-scope=menu][data-part=item][data-highlighted]]:text-accent-foreground [&[data-scope=menu][data-part=item][data-highlighted]]:outline-2 [&[data-scope=menu][data-part=item][data-highlighted]]:outline-ring [&[data-scope=menu][data-part=trigger-item][data-highlighted]]:bg-accent [&[data-scope=menu][data-part=trigger-item][data-highlighted]]:text-accent-foreground [&[data-scope=menu][data-part=trigger-item][data-highlighted]]:outline-2 [&[data-scope=menu][data-part=trigger-item][data-highlighted]]:outline-ring [&[data-scope=menu][data-part=item][data-disabled]]:cursor-default [&[data-scope=menu][data-part=item][data-disabled]]:text-muted-foreground";
