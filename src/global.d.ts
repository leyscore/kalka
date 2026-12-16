import type { KalkaWindowAPI } from './app/browser-bridge'

export {}

declare global {
  interface FilePickerAcceptType {
    description: string
    accept: Record<string, string[]>
  }

  interface FilePickerOptions {
    multiple?: boolean
    types?: FilePickerAcceptType[]
    suggestedName?: string
  }

  interface FileSystemHandle {
    /** File System Access permission prompt; Chromium only, and only during a user gesture. */
    requestPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  }

  interface DataTransferItem {
    /** File System Access drag support; Chromium only. */
    getAsFileSystemHandle?(): Promise<FileSystemHandle | null>
  }

  /** A colour the EyeDropper API picked, as `#rrggbb` in sRGB. */
  interface ColorSelectionResult {
    sRGBHex: string
  }

  /** The EyeDropper API: Chromium and Electron only, so guarded at run time. */
  interface EyeDropper {
    open(options?: { signal?: AbortSignal }): Promise<ColorSelectionResult>
  }

  /** One recognition result event of the Web Speech API. */
  interface SpeechRecognitionResultEvent extends Event {
    readonly resultIndex: number
    readonly results: SpeechRecognitionResultList
  }

  interface SpeechRecognitionFailureEvent extends Event {
    readonly error: string
  }

  /**
   * The Web Speech API's recognizer, which TypeScript's DOM library leaves out: Chromium and
   * Safari only (prefixed in both), so guarded at run time. `processLocally` asks for the
   * on-device model where the browser has one.
   */
  interface SpeechRecognizer extends EventTarget {
    lang: string
    continuous: boolean
    interimResults: boolean
    processLocally?: boolean
    start(): void
    stop(): void
    abort(): void
    onresult: ((event: SpeechRecognitionResultEvent) => void) | null
    onerror: ((event: SpeechRecognitionFailureEvent) => void) | null
    onend: (() => void) | null
  }

  interface SpeechRecognizerConstructor {
    new (): SpeechRecognizer
    /** Whether the browser can recognize these languages, on the device when asked. */
    available?(options: {
      langs: string[]
      processLocally: boolean
    }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
  }

  interface Window {
    SpeechRecognition?: SpeechRecognizerConstructor
    webkitSpeechRecognition?: SpeechRecognizerConstructor
    EyeDropper?: new () => EyeDropper
    kalka?: KalkaWindowAPI
    showOpenFilePicker?(options?: FilePickerOptions): Promise<FileSystemFileHandle[]>
    showSaveFilePicker?(options?: FilePickerOptions): Promise<FileSystemFileHandle>
    mockWindowOpen?(url: string): void
  }
}
