import { describe, expect, it } from 'vitest';
import { classifyExtractError } from '../src/lib/extract-error';

describe('classifyExtractError', () => {
  it('recognises a Data.p4k held by another process', () => {
    expect(
      classifyExtractError(
        'PermissionError: [WinError 32] The process cannot access the file because it is being used by another process',
      ),
    ).toBe('locked');
    expect(classifyExtractError("EBUSY: resource busy or locked, open 'Data.p4k'")).toBe('locked');
  });

  it('recognises a missing file', () => {
    expect(classifyExtractError("FileNotFoundError: [Errno 2] No such file or directory: 'Data.p4k'")).toBe('missing');
    expect(classifyExtractError("ENOENT: no such file or directory, stat 'C:\\x\\Data.p4k'")).toBe('missing');
  });

  it('prefers disk-full and memory over the generic permission match', () => {
    expect(classifyExtractError('OSError: [WinError 112] There is not enough space on the disk')).toBe('disk_full');
    expect(classifyExtractError('OSError: [Errno 28] No space left on device')).toBe('disk_full');
    expect(classifyExtractError('MemoryError')).toBe('memory');
  });

  it('falls back to unknown for empty or unrelated text', () => {
    expect(classifyExtractError('')).toBe('unknown');
    expect(classifyExtractError(undefined)).toBe('unknown');
    expect(classifyExtractError('KeyError: foo')).toBe('unknown');
  });
});
