/* The public address a visitor copies or shares. A reel's own page is /reels/:id; a post's is /posts/:id (the canonical /p/:id also lands there). */
const PATH = { post: 'posts', research: 'research', question: 'qna' }

export function shareUrlFor(sheet, origin = (typeof window !== 'undefined' ? window.location.origin : '')) {
  if (sheet?.url) return sheet.url
  if (sheet?.contentType === 'REEL') return `${origin}/reels/${sheet.id}`
  return `${origin}/${PATH[sheet?.kind] || 'posts'}/${sheet?.id}`
}
