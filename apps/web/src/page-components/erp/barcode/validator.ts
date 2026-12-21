// Ported 1:1 from the legacy app
// (src/page-components/erp/barcode/validator.ts).
const weights = [
  5417, 10597, 7019, 3943, 6359, 3049, 7321, 8573, 2269, 3533, 4793,
]

// EAN-13 X      XXXXXXXXXX   X              X
//        ^api   ^code        ^this parity   ^ EAN-13 parity

export function validateBarcodeParity(barcode: number): boolean {
  if (barcode > 9999999999999) return false
  const parity = Math.floor((barcode / 10) % 10)

  const computedParity = computeBarcodeParity(barcode / 100)
  return parity === computedParity
}

export function computeBarcodeParity(barcode: number): number {
  let parity = 0
  let b = Math.floor(barcode)

  for (let i = 0; i < 11; i++) {
    const digit = Math.floor(b % 10)
    // biome-ignore lint/style/noNonNullAssertion: already checked
    parity += Math.floor((digit * weights[i]!) % 10)
    b = Math.floor(b / 10)
  }
  return Math.floor((10 - (parity % 10)) % 10)
}
