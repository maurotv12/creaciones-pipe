'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  X,
  QrCode,
  AlertTriangle,
  CheckCircle2,
  Keyboard,
  RefreshCw,
} from 'lucide-react';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (decodedText: string) => void | Promise<void>;
  continuous?: boolean;
  title?: string;
  description?: string;
  lastFeedback?: { ok: boolean; message: string } | null;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  continuous = false,
  title = 'Escanear Código QR',
  description = 'Apunta la cámara del celular o cámara web al código QR de la etiqueta.',
  lastFeedback = null,
}) => {
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [isInsecureOrigin, setIsInsecureOrigin] = useState(false);

  const scannerRef = useRef<any>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
  }, [onScan, onClose]);

  const playBeep = () => {
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.13);
    } catch {
      // Ignorar si AudioContext está bloqueado
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      const insecure =
        window.location.protocol !== 'https:' &&
        host !== 'localhost' &&
        host !== '127.0.0.1';
      setIsInsecureOrigin(insecure);
    }

    let cancelled = false;
    const initCameras = async () => {
      setCameraError(null);
      setStarting(true);
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        const list = await Html5Qrcode.getCameras();
        if (cancelled) return;

        if (!list || list.length === 0) {
          setCameraError('No se detectó ninguna cámara disponible en este dispositivo.');
          setStarting(false);
          return;
        }

        setCameras(list);
        const rear = list.find((c) => /back|rear|trasera|environment/i.test(c.label));
        const chosenId = selectedCameraId && list.some((c) => c.id === selectedCameraId)
          ? selectedCameraId
          : (rear?.id || list[0].id);
        setSelectedCameraId(chosenId);
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.message?.includes('NotAllowed') || err?.message?.includes('Permission')
              ? 'Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador o digita el código del lote (ej. 26-0015 o 26-15) abajo.'
              : 'No se pudo iniciar la cámara en este navegador. Puedes digitar el código del lote (ej. 26-0015 o 26-15) manualmente abajo.'
          );
          setStarting(false);
        }
      }
    };

    initCameras();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !selectedCameraId) return;

    let cancelled = false;
    const startScanner = async () => {
      setStarting(true);
      setCameraError(null);
      try {
        const { Html5Qrcode } = await import('html5-qrcode');

        // Detener instancia previa si existiera
        if (scannerRef.current) {
          try {
            if (scannerRef.current.isScanning) {
              await scannerRef.current.stop();
            }
            scannerRef.current.clear();
          } catch {
            // Ignorar
          }
          scannerRef.current = null;
        }

        if (cancelled) return;

        const scanner = new Html5Qrcode('creacionespipe-qr-reader');
        scannerRef.current = scanner;

        await scanner.start(
          selectedCameraId,
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
          },
          async (decodedText: string) => {
            const now = Date.now();
            if (
              lastScanRef.current.code === decodedText &&
              now - lastScanRef.current.time < 1600
            ) {
              return;
            }
            lastScanRef.current = { code: decodedText, time: now };
            playBeep();
            await onScanRef.current(decodedText);
            if (!continuous) {
              onCloseRef.current();
            }
          },
          () => {
            // Ignorar errores frame a frame sin QR visible
          }
        );
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.message || 'Error iniciando la vista de cámara. Usa el ingreso manual abajo.'
          );
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        (async () => {
          try {
            if (active.isScanning) {
              await active.stop();
            }
            active.clear();
          } catch {
            // Ignorar
          }
        })();
      }
    };
  }, [isOpen, selectedCameraId, continuous]);

  if (!isOpen) return null;

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const value = manualCode.trim();
    setManualCode('');
    playBeep();
    await onScan(value);
    if (!continuous) {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 backdrop-blur-sm p-4 overflow-y-auto print:hidden">
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 my-auto">
        {/* Cabecera */}
        <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">{title}</h3>
              <p className="text-[11px] text-slate-300">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isInsecureOrigin && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Están accediendo sin <strong>HTTPS</strong> por IP local. En celulares Android/iPhone el navegador puede bloquear la cámara; en ese caso usa el campo manual abajo o abre con HTTPS.
              </span>
            </div>
          )}

          {/* Selector de cámara si hay más de una */}
          {cameras.length > 1 && (
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-slate-500 shrink-0" />
              <select
                value={selectedCameraId}
                onChange={(e) => setSelectedCameraId(e.target.value)}
                className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                {cameras.map((cam, idx) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.label || `Cámara ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Visor de Cámara */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 min-h-[240px] flex items-center justify-center">
            <div id="creacionespipe-qr-reader" className="w-full" />
            {starting && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/80 text-white text-xs gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-blue-400" />
                <span>Encendiendo cámara...</span>
              </div>
            )}
            {cameraError && (
              <div className="p-5 text-center text-xs text-rose-200 space-y-2">
                <Camera className="w-8 h-8 mx-auto text-rose-400" />
                <p className="font-semibold">{cameraError}</p>
              </div>
            )}
          </div>

          {/* Feedback de última lectura (útil en modo continuo en Caja POS) */}
          {lastFeedback && (
            <div
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                lastFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {lastFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{lastFeedback.message}</span>
            </div>
          )}

          {/* Ingreso manual de respaldo */}
          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-100 space-y-2">
            <label className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5" />
              <span>O digita el código corto del lote (atajo: 26-15):</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Ej: 26-0015 o 26-15"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
              >
                Aplicar
              </button>
            </div>
          </form>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            {continuous ? 'Terminar y Cerrar Escáner' : 'Cancelar'}
          </button>
        </div>
      </div>
    </div>
  );
};
