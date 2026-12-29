import { describe, expect, it } from 'vitest';
import {
  executableKind,
  minimumGlibc,
} from '../scripts/verify-desktop-bundle.mjs';

const header = (write: (bytes: Buffer) => void): Buffer => {
  const bytes = Buffer.alloc(256);
  write(bytes);
  return bytes;
};

const elf = (machine: number) =>
  header((bytes) => {
    bytes.write('\x7fELF', 0, 'latin1');
    bytes.writeUInt16LE(machine, 18);
  });
const macho = (cpu: number) =>
  header((bytes) => {
    bytes.writeUInt32LE(0xfeedfacf, 0);
    bytes.writeUInt32LE(cpu, 4);
  });
const pe = (machine: number) =>
  header((bytes) => {
    bytes.write('MZ', 0, 'latin1');
    bytes.writeUInt32LE(128, 0x3c);
    bytes.write('PE\0\0', 128, 'latin1');
    bytes.writeUInt16LE(machine, 132);
  });

describe('desktop bundle verification', () => {
  it('tells processors apart for each executable format', () => {
    expect(executableKind(elf(0x3e))).toBe('elf-x86_64');
    expect(executableKind(elf(0xb7))).toBe('elf-aarch64');
    expect(executableKind(macho(0x01000007))).toBe(
      'macho-x86_64',
    );
    expect(executableKind(macho(0x0100000c))).toBe(
      'macho-aarch64',
    );
    expect(executableKind(pe(0x8664))).toBe('pe-x86_64');
    expect(executableKind(pe(0xaa64))).toBe('pe-aarch64');
  });

  it('does not recognize other or truncated files', () => {
    expect(executableKind(Buffer.from('#!/bin/sh\n'))).toBe(
      'unknown',
    );
    expect(executableKind(Buffer.alloc(256))).toBe(
      'unknown',
    );
    expect(
      executableKind(
        header((bytes) => {
          bytes.write('MZ', 0, 'latin1');
          bytes.writeUInt32LE(0xffffff, 0x3c);
        }),
      ),
    ).toBe('unknown');
  });

  it('reports the newest glibc version by number, not text', () => {
    expect(
      minimumGlibc(
        Buffer.from('GLIBC_2.9\0GLIBC_2.35\0GLIBC_2.4\0'),
      ),
    ).toBe('2.35');
    expect(minimumGlibc(Buffer.from('none'))).toBeNull();
  });
});
