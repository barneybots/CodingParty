import { useEffect, type RefObject } from 'react'

export function useSeenCompletion(
  workspaceId: string, boardId: string, taskId: number, at: number | undefined, visible: boolean,
  ref: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    const element = ref.current
    if (!element || !visible || at === undefined) return
    let intersects = false
    let recorded = false
    const show = (): void => {
      if (!intersects || recorded || document.visibilityState !== 'visible' || !document.hasFocus()) return
      recorded = true
      void window.spacepart.app.markCompletionSeen(workspaceId, boardId, taskId, at).catch((error) => {
        recorded = false
        console.error(error)
      })
    }
    const observer = new IntersectionObserver(([entry]) => {
      intersects = entry.isIntersecting && entry.intersectionRatio > 0
      show()
    })
    observer.observe(element)
    document.addEventListener('visibilitychange', show)
    window.addEventListener('focus', show)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', show)
      window.removeEventListener('focus', show)
    }
  }, [workspaceId, boardId, taskId, at, visible, ref])
}
