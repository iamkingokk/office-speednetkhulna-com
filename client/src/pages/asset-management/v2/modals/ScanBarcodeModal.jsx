import React, { useState, useEffect, useRef, useCallback } from 'react';

const DESIRED_FORMATS = [
  'qr_code',
  'code_39',
  'code_128',
  'ean_13',
  'ean_8',
  'upc_a',
  'codabar',
  'data_matrix',
];

const extractScannedCode = (rawValue) => {
  const val = String(rawValue || '').trim();
  if (!val) return '';
  if (val.includes('/asset-track/')) {
    const m = val.match(/\/asset-track\/([^/?#]+)/i);
    if (m?.[1]) return decodeURIComponent(m[1]).trim();
  }
  return val;
};

const ScanBarcodeModal = ({ onDetected, onClose }) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const handledRef = useRef(false);

  const [cameraSupported, setCameraSupported] = useState(true);
  const [detectorSupported, setDetectorSupported] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Initializing camera scanner...');
  const [manualCode, setManualCode] = useState('');
  const [openOnlinePage, setOpenOnlinePage] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const handleScanSuccess = useCallback(
    (rawText) => {
      if (handledRef.current) return;
      const code = extractScannedCode(rawText);
      if (!code) return;
      handledRef.current = true;
      stopCamera();
      if (onDetected) {
        onDetected(code, openOnlinePage);
      }
    },
    [onDetected, openOnlinePage, stopCamera]
  );

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    let active = true;

    const startScanner = async () => {
      const hasDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
      setDetectorSupported(hasDetector);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraSupported(false);
        setStatusMessage('Webcam access is unavailable here. Use Image Scan or Hardware USB Scanner below.');
        return;
      }

      if (!hasDetector) {
        setStatusMessage(
          'Live camera auto-detection requires Chromium/Chrome/Edge or Android mobile. You can scan with a USB/Bluetooth barcode scanner below.'
        );
        return;
      }

      try {
        let formats = DESIRED_FORMATS;
        if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          const filtered = DESIRED_FORMATS.filter((f) => supported.includes(f));
          if (filtered.length > 0) formats = filtered;
        }

        const detector = new window.BarcodeDetector({ formats });
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
        setStatusMessage('Point camera at any Code-39 Barcode or QR sticker...');

        let lastRun = 0;
        const scanLoop = async (ts) => {
          if (!active || handledRef.current) return;
          if (ts - lastRun >= 220 && videoRef.current && videoRef.current.readyState >= 2) {
            lastRun = ts;
            try {
              const found = await detector.detect(videoRef.current);
              if (found && found.length > 0 && found[0].rawValue) {
                handleScanSuccess(found[0].rawValue);
                return;
              }
            } catch {
              // ignore transient frame read errors
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };
        rafRef.current = requestAnimationFrame(scanLoop);
      } catch (err) {
        if (!active) return;
        setCameraSupported(false);
        setStatusMessage(
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access or use Upload Barcode Image / USB Scanner below.'
            : 'No camera detected. Upload a barcode image or scan using a hardware scanner below.'
        );
      }
    };

    startScanner();

    return () => {
      active = false;
      stopCamera();
      document.body.style.overflow = prevOverflow;
    };
  }, [handleScanSuccess, stopCamera]);

  const handleImageFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!('BarcodeDetector' in window)) {
      setStatusMessage('Image barcode decoding requires Chrome, Edge, or Android browser. Enter code manually below.');
      return;
    }

    try {
      setStatusMessage('Scanning uploaded barcode/QR image...');
      let formats = DESIRED_FORMATS;
      if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const filtered = DESIRED_FORMATS.filter((f) => supported.includes(f));
        if (filtered.length > 0) formats = filtered;
      }
      const detector = new window.BarcodeDetector({ formats });
      const bitmap = await createImageBitmap(file);
      const barcodes = await detector.detect(bitmap);
      if (typeof bitmap.close === 'function') bitmap.close();

      if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
        handledRef.current = false;
        handleScanSuccess(barcodes[0].rawValue);
      } else {
        setStatusMessage('No readable barcode or QR code found in that image. Try a sharper photo.');
      }
    } catch {
      setStatusMessage('Could not decode barcode from image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const cleaned = extractScannedCode(manualCode);
    if (!cleaned) return;
    handledRef.current = false;
    handleScanSuccess(cleaned);
  };

  return (
    <div className="v2-modal-backdrop" onClick={onClose}>
      <div
        className="v2-modal-card"
        style={{ maxWidth: '540px', width: '94%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="v2-modal-header">
          <div>
            <h5 className="mb-0">
              <i className="fa-solid fa-camera me-2 text-primary" />
              Scan Barcode or QR Label
            </h5>
            <small className="text-muted">
              Scan via camera, upload barcode photo, or use a USB/Bluetooth barcode scanner
            </small>
          </div>
          <button type="button" className="v2-close-btn" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <div className="v2-modal-body">
          {cameraSupported && detectorSupported && (
            <div className="scanner-viewfinder-wrap mb-3">
              <video ref={videoRef} className="scanner-video" muted playsInline />
              {cameraActive && (
                <>
                  <div className="scanner-reticle" />
                  <div className="scanner-laser" />
                </>
              )}
              {!cameraActive && (
                <div className="text-white small px-3 text-center">
                  <div className="spinner-border spinner-border-sm me-2" />
                  Starting camera...
                </div>
              )}
            </div>
          )}

          <div className="alert alert-light border small py-2 px-3 mb-3 d-flex align-items-center gap-2">
            <i className={`fa-solid ${cameraActive ? 'fa-circle-dot text-success' : 'fa-circle-info text-primary'}`} />
            <span>{statusMessage}</span>
          </div>

          <form onSubmit={handleManualSubmit} className="mb-3">
            <label className="form-label small fw-semibold mb-1">
              USB Scanner Input / Code Lookup
            </label>
            <div className="d-flex gap-2">
              <input
                type="text"
                className="form-control form-control-sm"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Scan or type SN-DSK-001 / SNK-PRD-0001 / URL..."
                autoFocus
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!manualCode.trim()}>
                <i className="fa-solid fa-magnifying-glass me-1" /> Show Details
              </button>
            </div>
          </form>

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top">
            <label className="btn btn-outline-secondary btn-sm mb-0" style={{ cursor: 'pointer' }}>
              <i className="fa-solid fa-image me-1" /> Scan from Photo / Image
              <input
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={handleImageFileChange}
              />
            </label>

            <label className="form-check form-switch small mb-0 d-flex align-items-center gap-2">
              <input
                type="checkbox"
                className="form-check-input mt-0"
                checked={openOnlinePage}
                onChange={(e) => setOpenOnlinePage(e.target.checked)}
              />
              <span>Open in Online Page</span>
            </label>
          </div>
        </div>

        <div className="v2-modal-footer">
          <button type="button" className="btn-secondary-v2" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ScanBarcodeModal;
