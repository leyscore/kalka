// kalka-speech: transcribes a recording with the speech model macOS 26 ships (SpeechAnalyzer),
// on the device, for the chat's dictation. Kalka's main process runs it; it never listens to
// the microphone itself.
//
//   kalka-speech status <locale>        {"available":true,"installed":false}
//   kalka-speech prepare <locale>       downloads the system's model for that language
//   kalka-speech transcribe <locale> <file.wav>   the text, on stdout
//
// Failures go to stderr with a non-zero exit, which Kalka reads as "use another engine".

import AVFoundation
import Foundation
import Speech

func write(_ text: String) {
  FileHandle.standardOutput.write(Data((text + "\n").utf8))
}

func fail(_ message: String, code: Int32 = 1) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(code)
}

@available(macOS 26.0, *)
func supportedLocale(_ identifier: String) async -> Locale? {
  guard SpeechTranscriber.isAvailable else { return nil }
  return await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: identifier))
}

@available(macOS 26.0, *)
func transcriber(for locale: Locale) -> SpeechTranscriber {
  SpeechTranscriber(locale: locale, preset: .transcription)
}

@available(macOS 26.0, *)
func status(_ identifier: String) async {
  guard let locale = await supportedLocale(identifier) else {
    write(#"{"available":false,"installed":false}"#)
    return
  }
  let installed = await SpeechTranscriber.installedLocales.contains {
    $0.identifier(.bcp47) == locale.identifier(.bcp47)
  }
  write(#"{"available":true,"installed":\#(installed)}"#)
}

@available(macOS 26.0, *)
func prepare(_ module: SpeechTranscriber) async throws {
  if let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
    try await request.downloadAndInstall()
  }
}

@available(macOS 26.0, *)
func transcribe(_ identifier: String, _ path: String) async throws {
  guard let locale = await supportedLocale(identifier) else { fail("unsupported", code: 2) }
  let module = transcriber(for: locale)
  try await prepare(module)
  let analyzer = SpeechAnalyzer(modules: [module])
  let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
  let text = Task {
    var parts: [String] = []
    for try await result in module.results where result.isFinal {
      parts.append(String(result.text.characters))
    }
    return parts.joined()
  }
  if let last = try await analyzer.analyzeSequence(from: file) {
    try await analyzer.finalizeAndFinish(through: last)
  } else {
    await analyzer.cancelAndFinishNow()
  }
  write(try await text.value.trimmingCharacters(in: .whitespacesAndNewlines))
}

/// Does what the words after the program's name ask for.
@available(macOS 26.0, *)
func run(_ arguments: [String]) async {
  do {
    switch arguments[1] {
    case "status":
      await status(arguments[2])
    case "prepare":
      guard let locale = await supportedLocale(arguments[2]) else { fail("unsupported", code: 2) }
      try await prepare(transcriber(for: locale))
    case "transcribe" where arguments.count >= 4:
      try await transcribe(arguments[2], arguments[3])
    default:
      fail("unknown command")
    }
  } catch {
    fail("\(error)")
  }
}

let arguments = CommandLine.arguments
guard arguments.count >= 3 else { fail("usage: kalka-speech status|prepare|transcribe <locale> [file]") }

// A `guard #available` at the top of a file does not reach the closures below it: only code inside
// this block, closures included, may call what macOS 26 brought.
if #available(macOS 26.0, *) {
  let asked = arguments
  let done = DispatchSemaphore(value: 0)
  Task.detached {
    await run(asked)
    done.signal()
  }
  done.wait()
} else if arguments[1] == "status" {
  write(#"{"available":false,"installed":false}"#)
} else {
  fail("unsupported", code: 2)
}
