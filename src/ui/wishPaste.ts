/** Pictures on the clipboard (from a screenshot tool or "Copy image"), given a name a person can tell apart; other pasted things are left to the text box. */
export function pastedPictures(items: { kind: string; type: string; getAsFile(): File | null }[], now = new Date()): File[] {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const files: File[] = [];
  for (const item of items) {
    if (item.kind !== "file" || !/^image\/(png|jpeg|gif|webp)$/.test(item.type)) continue;
    const file = item.getAsFile();
    if (!file) continue;
    const ext = item.type === "image/jpeg" ? "jpg" : item.type.slice(6);
    files.push(new File([file], `pasted-picture-${stamp}${files.length ? `-${files.length + 1}` : ""}.${ext}`, { type: item.type }));
  }
  return files;
}

/** Whether an idea is long enough to be shown folded behind a Show more. */
export const isLongWish = (text: string): boolean => text.length > 360 || text.split("\n").length > 5;
