// Ported 1:1 from the legacy app
// (src/page-components/erp/barcode/Scanner.tsx).
//
// Heavy client deps carried over for functionality (stage C decision,
// kickoff allows it): @ericblade/quagga2 1.8.4 + react-webcam 7.2.0 — the
// exact legacy versions, added to apps/web's dependencies.
//
// Reachability note (recorded, stage C): the legacy barcode ROUTER is a
// dead unmounted copy-paste stub of expense (stage B finding — not ported),
// and this page is linked from NOTHING in the legacy UI (no nav entry, no
// button). It is ported faithfully anyway; in the new app it is reachable
// by direct URL only (/erp/barcode/scanner), same as legacy.
// Stage-C note: the legacy `import React, {...}` default import is dropped
// (the new app's tsconfig flags the unused default; JSX runs on the
// automatic runtime). The legacy `week` scratch variable in CalendarWeek
// (unused there too) is dropped for the same reason — recorded in the
// commit body.
import { useState, useRef, useEffect } from "react"
import Webcam from "react-webcam"
import Quagga, { type QuaggaJSResultObject } from "@ericblade/quagga2"
import { validateBarcodeParity } from "./validator"

const BarcodeReader = () => {
  const webcamRef = useRef<Webcam>(null)
  const scannedRef = useRef(false)
  const [scanned, setScanned] = useState(false)
  const [result, setResult] = useState<string>("")
  const [webcamReady, setWebcamReady] = useState(false)
  const [codes, setCodes] = useState<number[]>([])

  useEffect(() => {
    if (webcamRef.current?.video) {
      setWebcamReady(true)
    }
  }, [webcamRef])

  useEffect(() => {
    if (!webcamReady) return

    Quagga.init(
      {
        inputStream: {
          name: "Live",
          type: "LiveStream",
          target: webcamRef.current
            ? (webcamRef.current.video as Element)
            : undefined,
          constraints: {
            width: 640,
            height: 480,
            facingMode: "environment", // or user
          },
        },
        locator: {
          patchSize: "medium",
          halfSample: true,
        },
        numOfWorkers: navigator.hardwareConcurrency || 2,
        decoder: {
          readers: ["ean_reader"], // barcode type to scan for
        },
        locate: true,
      },
      (err) => {
        if (err) {
          console.error(err)
          return
        }
        console.log("Initialization finished. Ready to start")
        Quagga.start()
      },
    )

    const onDetected = (data: QuaggaJSResultObject) => {
      // Synchronous ref guard instead of a functional updater: the updater
      // form ran setCodes/setResult INSIDE it, and React's dev StrictMode
      // double-invokes updaters with the threaded current value, so every
      // scanned code was appended twice (the PC1 theme-toggle class). The
      // ref flips once before any re-render, so rapid repeat detections of
      // the same code still register a single entry.
      if (scannedRef.current) return
      scannedRef.current = true
      setScanned(true)
      if (data.codeResult.code !== null) {
        const code = Number.parseInt(data.codeResult.code)
        if (validateBarcodeParity(code)) {
          setCodes((prev) => [...prev, code])
          setResult(data.codeResult.code)
        } else {
          setResult("[Kod błędny]")
        }
      }
    }

    Quagga.onDetected(onDetected)

    return () => {
      Quagga.offDetected(onDetected)
      Quagga.stop()
    }
  }, [webcamReady, scanned])

  return (
    <div>
      <Webcam
        ref={webcamRef}
        style={{
          width: "100%",
          height: "auto",
        }}
      />
      {scanned && <p>Scanned Result: {result}</p>}
      {codes.map((code) => (
        // explicit light text: the hardcoded dark chip otherwise inherits the
        // light theme's dark foreground (unreadable dark-on-dark; PC3/PC4 class)
        <div className="rounded bg-slate-800 p-2 text-slate-100">{code}</div>
      ))}
    </div>
  )
}

export default BarcodeReader
