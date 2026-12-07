/**
 * A propose_edit that quotes a whole sentence as the anchor, deletes nothing,
 * and inserts another whole sentence with no leading space is never what the
 * engineer wants. Either it is a rewording that forgot deleteText (the old
 * sentence stays and the new one is glued after it: "…contact.This
 * document…"), or it is an addition missing its space. The tool bounces it
 * with a hint instead of saving the card.
 */
export const REWORD_AS_INSERT_MESSAGE =
  "insertText is a full sentence glued straight after the anchor sentence, and deleteText is empty, so the old sentence would stay. To reword or replace the anchor, set deleteText to the text being replaced (usually the whole anchorText). To add a new sentence after it, start insertText with a space.";

const SENTENCE_END = /[.!?]["')\]]*$/;

export function isRewordWrittenAsInsert(edit: {
  anchorText: string;
  deleteText: string;
  insertText: string;
}): boolean {
  if (edit.deleteText.trim() !== "") return false;
  const anchor = edit.anchorText.trim();
  const insert = edit.insertText;
  if (!anchor || !insert || /^\s/.test(insert)) return false;
  if (!SENTENCE_END.test(anchor) || anchor.split(/\s+/).length < 4) return false;
  const sentence = insert.trim();
  return /^\p{Lu}/u.test(sentence) && SENTENCE_END.test(sentence) && !sentence.startsWith(anchor);
}
