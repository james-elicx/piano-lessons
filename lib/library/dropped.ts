/** Everything that was dropped, with the files inside folders. Call it during the drop event. */
export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((item) => item.webkitGetAsEntry?.());
  // Taken now: after the event the browser empties it.
  const plain = [...data.files];
  if (!entries.some((entry) => entry?.isDirectory)) return plain;
  const files: File[] = [];
  for (const entry of entries) if (entry) await collect(entry, files);
  return files;
}

async function collect(entry: FileSystemEntry, files: File[]): Promise<void> {
  // What the system keeps for itself, such as .DS_Store.
  if (entry.name.startsWith(".")) return;
  if (entry.isFile) {
    files.push(
      await new Promise<File>((done, no) => (entry as FileSystemFileEntry).file(done, no)),
    );
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    // It gives a hundred at a time, and nothing at the end.
    const some = await new Promise<FileSystemEntry[]>((done, no) => reader.readEntries(done, no));
    if (!some.length) return;
    for (const inside of some) await collect(inside, files);
  }
}
