import React, { useRef, useState, useEffect } from 'react';
import { X, Trash2, PenTool, Type, Check } from 'lucide-react';
import { createId } from '../engine/sceneGraph.js';

export function SignatureModal({ savedSignatures = [], onSaveLibrary, onInsertSignature, onClose }) {
  const [mode, setMode] = useState('draw'); // 'draw' | 'type'
  const [inkColor, setInkColor] = useState('#1e293b');
  const [typedText, setTypedText] = useState('');
  const [typedFont, setTypedFont] = useState('"Brush Script MT", "Segoe Script", cursive');

  const canvasRef = useRef(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (mode !== 'draw' || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [mode]);

  const clearPad = () => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    cvs.getContext('2d').clearRect(0, 0, cvs.width, cvs.height);
  };

  const getPos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvasRef.current.width,
      y: ((e.clientY - rect.top) / rect.height) * canvasRef.current.height,
    };
  };

  const onDown = (e) => {
    drawingRef.current = true;
    const ctx = canvasRef.current.getContext('2d');
    const p = getPos(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const onMove = (e) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const onUp = () => {
    drawingRef.current = false;
  };

  const buildDataUrl = () => {
    if (mode === 'draw') {
      return canvasRef.current.toDataURL('image/png');
    }
    const cvs = document.createElement('canvas');
    cvs.width = 460;
    cvs.height = 140;
    const ctx = cvs.getContext('2d');
    ctx.font = `italic 48px ${typedFont}`;
    ctx.fillStyle = inkColor;
    ctx.textBaseline = 'middle';
    ctx.fillText(typedText.trim() || 'Signature', 20, 74);
    return cvs.toDataURL('image/png');
  };

  const handleUse = (saveToLib = true) => {
    const dataUrl = buildDataUrl();
    if (saveToLib) {
      const entry = { id: createId('sig'), dataUrl, width: 170, height: 54 };
      onSaveLibrary([entry, ...savedSignatures].slice(0, 6));
    }
    onInsertSignature({ dataUrl, width: 170, height: 54 });
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Signature</h2>
          <button className="btn-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="segmented-control">
              <button className={mode === 'draw' ? 'active' : ''} onClick={() => setMode('draw')}>
                <PenTool size={12} style={{ marginRight: 4 }} /> Draw
              </button>
              <button className={mode === 'type' ? 'active' : ''} onClick={() => setMode('type')}>
                <Type size={12} style={{ marginRight: 4 }} /> Type
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {['#1e293b', '#0984e3', '#1e40af', '#000000'].map((c) => (
                <button
                  key={c}
                  className={`swatch-dot ${inkColor === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setInkColor(c)}
                />
              ))}
            </div>
          </div>

          {mode === 'draw' ? (
            <div style={{ position: 'relative' }}>
              <canvas
                ref={canvasRef}
                width={480}
                height={150}
                onMouseDown={onDown}
                onMouseMove={onMove}
                onMouseUp={onUp}
                onMouseLeave={onUp}
                style={{
                  width: '100%',
                  height: 150,
                  background: '#ffffff',
                  border: '1.5px dashed var(--border-color)',
                  borderRadius: 12,
                  cursor: 'crosshair',
                }}
              />
              <button
                type="button"
                className="btn-icon small"
                onClick={clearPad}
                style={{ position: 'absolute', top: 8, right: 8, background: '#f8fafc', color: '#475569' }}
              >
                Clear
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="form-input"
                placeholder="Type your name..."
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
              />
              <select className="form-input" value={typedFont} onChange={(e) => setTypedFont(e.target.value)}>
                <option value='"Brush Script MT", "Segoe Script", cursive'>Calligraphic Script</option>
                <option value='Georgia, "Times New Roman", serif'>Academic Italic Serif</option>
              </select>
              <div
                style={{
                  background: '#ffffff',
                  borderRadius: 12,
                  border: '1px solid var(--border-color)',
                  padding: '20px 16px',
                  textAlign: 'center',
                  fontFamily: typedFont,
                  fontStyle: 'italic',
                  fontSize: '2.1rem',
                  color: inkColor,
                }}
              >
                {typedText || 'Your Signature'}
              </div>
            </div>
          )}

          {savedSignatures.length > 0 && (
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                Saved Signatures (click to stamp)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {savedSignatures.map((sig) => (
                  <div
                    key={sig.id}
                    style={{
                      position: 'relative',
                      background: '#ffffff',
                      border: '1px solid var(--border-color)',
                      borderRadius: 8,
                      padding: 6,
                      cursor: 'pointer',
                    }}
                    onClick={() => {
                      onInsertSignature(sig);
                      onClose();
                    }}
                  >
                    <img src={sig.dataUrl} alt="Saved signature" style={{ width: '100%', height: 42, objectFit: 'contain' }} />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveLibrary(savedSignatures.filter((s) => s.id !== sig.id));
                      }}
                      style={{
                        position: 'absolute',
                        top: 3,
                        right: 3,
                        border: 'none',
                        background: 'rgba(255,255,255,0.85)',
                        color: '#ef4444',
                        borderRadius: 4,
                        cursor: 'pointer',
                        padding: 2,
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary-compact" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary-compact" onClick={() => handleUse(true)}>
            <Check size={15} /> Place Signature on Page
          </button>
        </div>
      </div>
    </div>
  );
}
