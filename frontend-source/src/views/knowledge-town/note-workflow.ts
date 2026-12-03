export interface PendingNote { title: string; content: string }
export interface SavedNote { id: string; parse_status: string }
export class NotCreatedError extends Error {}
interface NoteIO {
  create: (title: string, content: string) => Promise<SavedNote>
  confirm: (title: string, content: string) => Promise<SavedNote | null>
  read: (id: string) => Promise<{ content: string }>
}

// A persisted pending record is checked, never sent a second time.
export async function resolveNote(note: PendingNote, alreadyPending: boolean, io: NoteIO): Promise<SavedNote> {
  try {
    const result = alreadyPending ? await io.confirm(note.title, note.content) : await io.create(note.title, note.content)
    if (!result) throw Error('尚未查到已保存记录，请查看文档列表；原稿已保留。')
    const original = await io.read(result.id)
    if (original.content !== note.content) throw Error('读回内容不一致，请到文档页检查；原稿已保留。')
    return result
  } catch (error) {
    // Confirmation is read-only and verifies exact title and content.
    try { const confirmed = await io.confirm(note.title, note.content); if (confirmed) return confirmed }
    catch { /* Keep the pending record when the connection is unavailable. */ }
    throw error
  }
}
