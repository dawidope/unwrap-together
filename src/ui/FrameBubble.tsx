import { useEffect, useState, type JSX } from 'react'

/** Object URL for the latest camera frame; revoked as soon as the next frame replaces it or the bubble goes away. */
function useFrameUrl(frame: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!frame) { setUrl(undefined); return }
    const next = URL.createObjectURL(frame)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [frame])
  return url
}

/**
 * One face as an honest flipbook: each frame replaces the last with a hard cut, and a tally dot shows while live.
 * With no frame yet it is an empty, breathing frame. `mirrored` is for your own face only.
 */
export function FrameBubble(p: { frame?: Blob; live: boolean; mirrored?: boolean; label: string }): JSX.Element {
  const url = useFrameUrl(p.frame)
  return (
    <div className={url ? 'ut-chip' : 'ut-chip ut-empty'} role="img" aria-label={p.label}>
      {url && <img className={p.mirrored ? 'ut-mirror' : undefined} src={url} alt="" />}
      {p.live && <span className="ut-tally" />}
    </div>
  )
}
