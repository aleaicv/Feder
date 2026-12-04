import React, { useState, useRef, useEffect } from 'react';

export function ResizablePanels({ left, center, right, initialLeftWidth = 256, initialRightWidth = 290 }) {
  const [leftWidth, setLeftWidth] = useState(initialLeftWidth);
  const [rightWidth, setRightWidth] = useState(initialRightWidth);
  const containerRef = useRef(null);
  const leftWidthRef = useRef(leftWidth);
  const rightWidthRef = useRef(rightWidth);

  useEffect(() => { leftWidthRef.current = leftWidth; }, [leftWidth]);
  useEffect(() => { rightWidthRef.current = rightWidth; }, [rightWidth]);

  const startResizeLeft = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftWidthRef.current;
    const totalW = containerRef.current?.offsetWidth || 1200;

    const onMove = (ev) => {
      const maxW = Math.min(440, totalW - 360 - (right ? rightWidthRef.current : 0));
      setLeftWidth(Math.max(190, Math.min(maxW, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
  };

  const startResizeRight = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightWidthRef.current;
    const totalW = containerRef.current?.offsetWidth || 1200;

    const onMove = (ev) => {
      const maxW = Math.min(460, totalW - 360 - (left ? leftWidthRef.current : 0));
      setRightWidth(Math.max(220, Math.min(maxW, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
  };

  return (
    <div
      ref={containerRef}
      style={{ display: 'flex', flex: 1, width: '100%', height: '100%', overflow: 'hidden', minHeight: 0 }}
    >
      {left && (
        <>
          <div style={{ width: leftWidth, minWidth: 190, flexShrink: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {left}
          </div>
          <div className="resizer" onMouseDown={startResizeLeft} />
        </>
      )}

      <div style={{ flex: 1, minWidth: 280, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {center}
      </div>

      {right && (
        <>
          <div className="resizer" onMouseDown={startResizeRight} />
          <div style={{ width: rightWidth, minWidth: 220, flexShrink: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {right}
          </div>
        </>
      )}
    </div>
  );
}
