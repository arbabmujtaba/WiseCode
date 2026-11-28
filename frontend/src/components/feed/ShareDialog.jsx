import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import PostComposer from './PostComposer';
import { postTypeMeta } from '../../lib/feed';

/**
 * Modal for sharing to the feed from anywhere (workspace, achievements, dashboard).
 * @param share  null when closed, otherwise the composer preset { type, problemId, badge, text }
 */
export default function ShareDialog({ share, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (share && !dialog.open) dialog.showModal();
    if (!share && dialog.open) dialog.close();
  }, [share]);

  const meta = share ? postTypeMeta(share.type) : null;

  return (
    <dialog ref={ref} className="modal" onClose={onClose} aria-labelledby="share-title">
      <div className="modal-box max-w-lg">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 id="share-title" className="flex items-center gap-2 text-lg font-bold">
            {meta && <meta.icon size={18} />} Share {meta?.label.toLowerCase()} to the feed
          </h3>
          <button className="btn btn-ghost btn-sm btn-circle" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {/* Remount for each share so the preset applies. */}
        {share && <PostComposer key={JSON.stringify(share)} initial={share} lockType onPosted={onClose} autoFocus />}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button aria-label="Close">close</button>
      </form>
    </dialog>
  );
}
