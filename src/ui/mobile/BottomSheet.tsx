import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBackHandler } from './backHandler';

interface Props {
  open: boolean;
  onClose: () => void;
  testId?: string;
  disableDrag?: boolean;
  children: ReactNode;
}

export function BottomSheet({ open, onClose, testId, disableDrag = false, children }: Props) {
  useBackHandler(open, onClose);
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const sheetRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const startTime = useRef(0);
  const canDrag = useRef(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      setDragY(0);
      setDragging(false);
    } else if (rendered) {
      setClosing(true);
      const t = setTimeout(() => {
        setRendered(false);
        setClosing(false);
        setDragY(0);
      }, 210);
      return () => clearTimeout(t);
    }
  }, [open, rendered]);

  if (!rendered) return null;

  const triggerClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => {
      setRendered(false);
      setClosing(false);
      setDragY(0);
      onClose();
    }, 210);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (disableDrag) {
      canDrag.current = false;
      return;
    }
    const el = sheetRef.current;
    // Don't hijack drag-to-dismiss when touch starts inside a scrolled nested container
    let node = e.target as HTMLElement | null;
    while (node && node !== el) {
      if (node.scrollHeight > node.clientHeight + 1 && node.scrollTop > 1) {
        canDrag.current = false;
        return;
      }
      node = node.parentElement;
    }
    const atTop = !el || el.scrollTop <= 1;
    canDrag.current = atTop;
    if (!atTop) return;
    startY.current = e.touches[0].clientY;
    startTime.current = Date.now();
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!canDrag.current) return;
    const dy = e.touches[0].clientY - startY.current;
    if (dy > 0) {
      setDragging(true);
      setDragY(dy);
    } else if (dragging) {
      setDragY(0);
    }
  };

  const onTouchEnd = () => {
    if (!dragging) return;
    setDragging(false);
    const elapsed = Math.max(1, Date.now() - startTime.current);
    const velocity = dragY / elapsed; // px/ms
    if (dragY > 85 || (dragY > 35 && velocity > 0.45)) {
      triggerClose();
    } else {
      setDragY(0);
    }
  };

  return (
    <div
      className={`m-sheet-backdrop ${closing ? 'closing' : ''}`}
      onClick={e => {
        if (e.target === e.currentTarget) triggerClose();
      }}
    >
      <div
        ref={sheetRef}
        className={`m-sheet ${closing ? 'closing' : ''}`}
        data-testid={testId}
        onTouchStart={disableDrag ? undefined : onTouchStart}
        onTouchMove={disableDrag ? undefined : onTouchMove}
        onTouchEnd={disableDrag ? undefined : onTouchEnd}
        style={
          dragging
            ? { transform: `translateY(${dragY}px)`, transition: 'none' }
            : dragY > 0 && !closing
              ? { transform: `translateY(${dragY}px)` }
              : undefined
        }
      >
        <div className="m-sheet-handle" />
        {children}
      </div>
    </div>
  );
}
