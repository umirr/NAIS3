import { useSyncExternalStore } from 'react'
import { restoreInProgress, subscribeRestore } from './operation-state'
import { useT } from '../lib/i18n'
import { Dialog, DialogContent, DialogTitle } from '../components/ui/dialog'
export function MobileOperationOverlay(): React.JSX.Element {
  const restoring = useSyncExternalStore(subscribeRestore, restoreInProgress)
  const t = useT()
  return (
    <Dialog open={restoring}>
      <DialogContent
        className="z-[300] [&>button]:hidden"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogTitle>{t('mobile.restoringWorkspace')}</DialogTitle>
        <p role="status">{t('ui.loading')}</p>
      </DialogContent>
    </Dialog>
  )
}
