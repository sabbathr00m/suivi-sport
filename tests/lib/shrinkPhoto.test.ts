import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fitWithin, shrinkPhoto } from '../../src/lib/photo/shrinkPhoto'

test.each([
  ['paysage d’iPhone', 4032, 3024, { width: 1568, height: 1176 }],
  ['portrait d’iPhone', 3024, 4032, { width: 1176, height: 1568 }],
  ['48 Mpx', 8064, 6048, { width: 1568, height: 1176 }],
  ['déjà petite', 1000, 800, { width: 1000, height: 800 }],
])('une photo %s tient dans 1 568 px sans changer de proportions', (_, width, height, expected) => {
  expect(fitWithin(width, height)).toEqual(expected)
})

// jsdom ne décode ni ne dessine d'image : le décodage et le canevas du navigateur sont simulés.
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const drawImage = vi.fn()
const toBlob = vi.fn()

beforeEach(() => {
  drawImage.mockReset()
  toBlob.mockReset()
  toBlob.mockImplementation((done: (blob: Blob | null) => void) => done(new Blob([jpegBytes], { type: 'image/jpeg' })))
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 4032, height: 3024, close: vi.fn() })),
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('une photo, même HEIC, est réduite et réencodée en JPEG qualité 0,85', async () => {
  const heic = new File([new Uint8Array([0, 0, 0, 0x18])], 'IMG_0042.HEIC', { type: 'image/heic' })

  const photo = await shrinkPhoto(heic)

  expect(createImageBitmap).toHaveBeenCalledWith(heic, { imageOrientation: 'from-image' })
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1568, 1176)
  expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85)
  expect(photo).toEqual({ image: btoa(String.fromCharCode(...jpegBytes)), mediaType: 'image/jpeg' })
})

test('une photo que le téléphone ne sait pas décoder donne une erreur claire', async () => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => {
      throw new Error('format inconnu')
    }),
  )

  await expect(shrinkPhoto(new File(['?'], 'note.pdf', { type: 'application/pdf' }))).rejects.toThrow(
    'Cette photo ne peut pas être lue.',
  )
})
