---
"@lynstack/copypaste": minor
---

The clip's editor follows Obsidian 1.16:

- Cells copied from a spreadsheet, a web page or a Markdown table are pasted in a table's cells,
  each in its own, adding the rows and columns they need. One value pasted over several cells fills
  them all, where it filled the first and emptied the others.
- Lines pasted in a quote stay in it, and a list pasted after an item's marker doesn't repeat it.
- Bold, italic, strikethrough and code pressed away from any word write nothing until you type: the
  next text gets the format, and Enter leaves it. On Android they still open an empty pair.
- At the end of formatted text, a format's button removes the format. Its shortcut still moves past.
- In Chinese, Japanese, Thai, Lao, Khmer and Myanmar, a format goes on the text typed next, not on
  the whole run of characters around the caret, and brackets, quotes and Markdown's marks close as
  they are typed.
- A heading in a task (`- [ ] # Item`) shows as a heading.
