import { useEffect, useState } from 'react'
import { BookOpen, Check, Loader2, Save, X } from 'lucide-react'

interface GlossaryModalProps {
  open: boolean
  onClose: () => void
}

export function GlossaryModal({ open, onClose }: GlossaryModalProps) {
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setSaved(false)

    fetch('/api/glossary')
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string }
          throw new Error(data.error || 'Failed to load glossary')
        }
        return (await res.json()) as { content: string }
      })
      .then((data) => {
        if (!cancelled) {
          setContent(data.content)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load glossary')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open])

  if (!open) return null

  async function handleSave() {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const res = await fetch('/api/glossary', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error || 'Failed to save glossary')
      }
      const data = (await res.json()) as { content: string }
      setContent(data.content)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save glossary')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="glossary-modal-title"
    >
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-amber-400" />
            <div>
              <h2
                id="glossary-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Speech Glossary (Whisper initial_prompt)
              </h2>
              <p className="text-xs text-zinc-400">
                One term per line in <code className="text-zinc-300">config/glossary.txt</code>. Lines starting with <code className="text-zinc-300">#</code> are ignored.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200"
            aria-label="Close glossary modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {error && (
            <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex h-72 items-center justify-center text-xs text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
              Loading glossary...
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              dir="auto"
              spellCheck={false}
              placeholder="React&#10;TypeScript&#10;بص يا سيدي"
              className="h-80 w-full resize-none rounded-xl border border-zinc-800 bg-zinc-900/80 p-3.5 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
            />
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-900/40 px-5 py-3.5">
          <span className="text-xs text-zinc-500">
            Used to bias faster-whisper toward Egyptian Arabic &amp; English tech terms.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              Close
            </button>
            <button
              type="button"
              disabled={loading || saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving...
                </>
              ) : saved ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Saved
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  Save Glossary
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
