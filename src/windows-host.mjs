import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import koffi from 'koffi'

// Hold the original GUI process handle. A later PID reuse cannot prolong a grant.
export function openDesktopHost() {
  if (process.platform !== 'win32') throw new Error('Windows required')
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const query = String.raw`
    $session = (Get-Process -Id $PID).SessionId
    Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue |
      Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -ne 0 -and
        $_.Path -match '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$' } |
      Select-Object -ExpandProperty Id
  `
  const pid = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', query],
    { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim()
  if (!/^[1-9]\d{0,9}$/.test(pid)) throw new Error('No unique desktop')
  const kernel = koffi.load('kernel32.dll')
  const open = kernel.func('void* __stdcall OpenProcess(uint32_t, int, uint32_t)')
  const wait = kernel.func('uint32_t __stdcall WaitForSingleObject(void*, uint32_t)')
  const close = kernel.func('int __stdcall CloseHandle(void*)')
  const handle = open(0x00100000, 0, Number(pid))
  if (!handle) throw new Error('Desktop unavailable')
  let closed = false
  return {
    pid:Number(pid),
    alive: () => !closed && wait(handle, 0) === 258,
    close() { if (!closed) close(handle); closed = true }
  }
}
