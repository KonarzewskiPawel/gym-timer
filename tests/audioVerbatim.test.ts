import { describe, expect, it } from 'vitest';
import spec from '../SPEC.md?raw';
import audioSessionSource from '../src/audio/audioSession.ts?raw';
import beeperSource from '../src/audio/beeper.ts?raw';

/** Extracts the fenced ts block that follows the "### `<path>`" heading in Appendix A. */
function appendixBlock(path: string): string {
  const heading = `### \`${path}\`\n\`\`\`ts\n`;
  const start = spec.indexOf(heading);
  if (start < 0) throw new Error(`Appendix A block for ${path} not found`);
  const bodyStart = start + heading.length;
  const end = spec.indexOf('\n```', bodyStart);
  return spec.slice(bodyStart, end + 1);
}

describe('audio module (SPEC Appendix A)', () => {
  it('audioSession.ts is byte-for-byte identical to the verified module', () => {
    expect(audioSessionSource).toBe(appendixBlock('src/audio/audioSession.ts'));
  });

  it('beeper.ts is byte-for-byte identical to the verified module', () => {
    expect(beeperSource).toBe(appendixBlock('src/audio/beeper.ts'));
  });
});
