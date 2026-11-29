/**
 * Coarse class of a failed local extraction, so the run card can say what to do
 * ("close the game", "free disk space") instead of dumping the sidecar's raw
 * Python/Node error. The raw text stays available as folded technical details.
 *
 * Pure string matching on the error text main hands back (`ExtractFinal.error`);
 * no extraction logic lives here.
 */

export type ExtractErrorCode = 'locked' | 'missing' | 'disk_full' | 'memory' | 'unknown';

const LOCKED = /WinError 32|WinError 33|being used by another process|\bEBUSY\b|\bEACCES\b|\bEPERM\b|PermissionError|Access is denied|sharing violation/i;
const MISSING = /FileNotFoundError|\bENOENT\b|WinError 2\b|WinError 3\b|No such file or directory|cannot find the (file|path) specified/i;
const DISK_FULL = /\bENOSPC\b|WinError 112|No space left on device|not enough space on the disk|disk (is )?full/i;
const MEMORY = /MemoryError|\bENOMEM\b|out of memory|Cannot allocate memory/i;

export function classifyExtractError(raw: string | null | undefined): ExtractErrorCode {
  const text = (raw ?? '').trim();
  if (!text) return 'unknown';
  // Disk-full and memory first: "WinError 112" must not fall through to a
  // generic permission match, and MemoryError is unambiguous.
  if (DISK_FULL.test(text)) return 'disk_full';
  if (MEMORY.test(text)) return 'memory';
  if (LOCKED.test(text)) return 'locked';
  if (MISSING.test(text)) return 'missing';
  return 'unknown';
}
